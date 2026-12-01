import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { Experiment, Setup, Task } from "./config.ts";
import { container, imageId, local, type ProcessResult } from "./docker.ts";
import { createRun, outcome, saveRecord } from "./history.ts";

type Usage = {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cost?: { usd: number; kind: "actual" | "estimated" };
  humanInterventions?: string[];
};

type Status = "running" | "pass" | "fail" | "timeout" | "error";

export type Record = {
  id: string;
  experimentId: string;
  experimentRunId: string;
  type: "coding-agent";
  startedAt: string;
  finishedAt?: string;
  attempt: number;
  status: Status;
  task: Task;
  prompt: string;
  setup: Setup;
  runnerVersion: string;
  starterHash: string;
  verifierHash: string;
  agentImage: string;
  verifierImage: string;
  durationMs?: number;
  agent?: Omit<ProcessResult, "stdout" | "stderr">;
  assertions: {
    id: string;
    exitCode: number | null;
    durationMs: number;
    status: "pass" | "fail" | "timeout";
  }[];
  usage?: Usage;
  error?: string;
  artifacts: string[];
};

function validate(experiment: Experiment) {
  const { tasks, setups, repeats } = experiment;
  if (
    !Number.isSafeInteger(repeats) ||
    repeats < 1 ||
    !setups.length ||
    !tasks.length ||
    tasks.some((task) => !task.verifier.checks.length)
  ) {
    throw new Error(
      "Configure a positive repeat count, at least one setup, at least one task, and at least one check per task",
    );
  }
  for (const entries of [
    setups,
    tasks,
    ...tasks.map((task) => task.verifier.checks),
  ]) {
    const ids = entries.map(({ id }) => id);
    if (
      ids.some((id) => !/^[a-z0-9][a-z0-9-]*$/.test(id)) ||
      new Set(ids).size !== ids.length
    ) {
      throw new Error(
        "Setup, task, and check IDs must be unique lowercase names",
      );
    }
  }
  for (const task of tasks) {
    for (const milliseconds of [task.timeoutMs, task.verifier.timeoutMs]) {
      if (
        !Number.isSafeInteger(milliseconds) ||
        milliseconds < 1 ||
        milliseconds > 2_147_483_647
      ) {
        throw new Error(
          "Timeouts must be positive integers supported by Node timers",
        );
      }
    }
    if (
      "commit" in task.starter &&
      !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(task.starter.commit)
    ) {
      throw new Error(
        `Use the full starting Git commit for task ${task.id}, not a branch or tag`,
      );
    }
  }
}

async function hashTree(path: string) {
  const hash = createHash("sha256");
  async function visit(directory: string, prefix = "") {
    for (const name of (await readdir(directory)).sort()) {
      const entry = join(directory, name);
      const info = await lstat(entry);
      const relative = prefix + name;
      const content = info.isSymbolicLink()
        ? await readlink(entry)
        : info.isFile()
          ? createHash("sha256")
              .update(await readFile(entry))
              .digest("hex")
          : null;
      hash.update(JSON.stringify([relative, info.mode, content]));
      if (info.isDirectory()) await visit(entry, `${relative}/`);
    }
  }
  await visit(path);
  return hash.digest("hex");
}

async function materialize(task: Task, destination: string) {
  if ("fixture" in task.starter) {
    await cp(resolve(task.starter.fixture), destination, {
      recursive: true,
      verbatimSymlinks: true,
    });
    return;
  }
  await mkdir(destination);
  const archive = `${destination}.tar`;
  local("git", [
    "-C",
    resolve(task.starter.repository),
    "archive",
    "--format=tar",
    "-o",
    archive,
    task.starter.commit,
  ]);
  local("tar", ["-xf", archive, "-C", destination]);
  await rm(archive);
}

async function submission(path: string, limit: number) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!(await file.stat()).isFile())
      throw new Error("The submission must be a regular file");
    const buffer = Buffer.alloc(limit + 1);
    let offset = 0;
    while (offset <= limit) {
      const { bytesRead } = await file.read(
        buffer,
        offset,
        buffer.length - offset,
        null,
      );
      if (!bytesRead) return buffer.subarray(0, offset);
      offset += bytesRead;
    }
    throw new Error("The submission exceeds the size limit");
  } finally {
    await file.close();
  }
}

function parseUsage(buffer: Buffer): Usage {
  const data = JSON.parse(buffer.toString("utf8")) as Usage;
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Invalid metrics object");
  const usage: Usage = {};
  for (const key of [
    "inputTokens",
    "outputTokens",
    "reasoningTokens",
  ] as const) {
    const value = data[key];
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < 0)
      throw new Error(`Invalid ${key}`);
    usage[key] = value;
  }
  if (data.cost !== undefined) {
    const { usd, kind } = data.cost;
    if (
      !Number.isFinite(usd) ||
      usd < 0 ||
      (kind !== "actual" && kind !== "estimated")
    ) {
      throw new Error("Invalid cost metadata");
    }
    usage.cost = { usd, kind };
  }
  if (data.humanInterventions !== undefined) {
    if (
      !Array.isArray(data.humanInterventions) ||
      data.humanInterventions.some((item) => typeof item !== "string")
    ) {
      throw new Error(
        "Human interventions must be recorded as a list of strings",
      );
    }
    usage.humanInterventions = data.humanInterventions;
  }
  return usage;
}

async function artifact(
  directory: string,
  record: Record,
  name: string,
  data: string | Buffer,
) {
  await writeFile(join(directory, name), data, { mode: 0o600, flag: "wx" });
  record.artifacts.push(name);
}

async function logs(
  directory: string,
  record: Record,
  stage: string,
  result: ProcessResult,
) {
  await artifact(directory, record, `${stage}.stdout.log`, result.stdout);
  await artifact(directory, record, `${stage}.stderr.log`, result.stderr);
}

async function attempt(
  baseline: string,
  checks: string,
  directory: string,
  record: Record,
) {
  const work = await mkdtemp(join(dirname(dirname(directory)), "work-"));
  const agent = join(work, "agent");
  const submitted = join(work, "submission");
  const workspace = join(work, "verifier");
  const gitEnv = {
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CEILING_DIRECTORIES: work,
  };
  try {
    await cp(baseline, agent, { recursive: true, verbatimSymlinks: true });
    await mkdir(submitted);
    const git = (args: string[]) =>
      local("git", ["-c", "core.hooksPath=/dev/null", ...args], {
        cwd: agent,
        env: gitEnv,
      });
    git(["init", "--template=", "--initial-branch=main"]);
    git(["add", "--force", "--all"]);
    git([
      "-c",
      "user.name=Evaluation",
      "-c",
      "user.email=eval@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--allow-empty",
      "-qm",
      "Starting snapshot",
    ]);
    const agentResult = await container({
      image: record.agentImage,
      command: record.setup.command,
      timeoutMs: record.task.timeoutMs,
      network: record.setup.network,
      env: record.setup.env,
      values: {
        EVAL_MODEL: record.setup.model,
        EVAL_REASONING: record.setup.reasoning,
      },
      input: record.prompt,
      mounts: [
        { source: agent, target: "/workspace" },
        { source: submitted, target: "/submission" },
      ],
    });
    record.agent = {
      exitCode: agentResult.exitCode,
      timeout: agentResult.timeout,
      durationMs: agentResult.durationMs,
    };
    await logs(directory, record, "agent", agentResult);
    try {
      record.usage = parseUsage(
        await submission(join(submitted, "metrics.json"), 65_536),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        await artifact(directory, record, "metrics-error.log", String(error));
      }
    }
    if (agentResult.timeout) return "timeout";
    if (agentResult.exitCode !== 0)
      throw new Error(`Harness exited with status ${agentResult.exitCode}`);

    const patch = await submission(
      join(submitted, "solution.patch"),
      4 * 1024 * 1024,
    );
    await artifact(directory, record, "solution.patch", patch);
    await cp(baseline, workspace, { recursive: true, verbatimSymlinks: true });
    if (patch.length > 0) {
      local("git", ["apply", "--whitespace=nowarn", "-"], {
        cwd: workspace,
        input: patch,
        env: gitEnv,
      });
    }
    for (const check of record.task.verifier.checks) {
      const result = await container({
        image: record.verifierImage,
        command: check.command,
        timeoutMs: record.task.verifier.timeoutMs,
        mounts: [
          { source: workspace, target: "/workspace", readOnly: true },
          { source: checks, target: "/checks", readOnly: true },
        ],
      });
      await logs(directory, record, `check-${check.id}`, result);
      if (
        !result.timeout &&
        (result.exitCode === null || [125, 126, 127].includes(result.exitCode))
      ) {
        throw new Error(
          `Verifier could not execute check ${check.id} (status ${result.exitCode})`,
        );
      }
      record.assertions.push({
        id: check.id,
        exitCode: result.exitCode,
        durationMs: result.durationMs,
        status: result.timeout
          ? "timeout"
          : result.exitCode === 0
            ? "pass"
            : "fail",
      });
    }
    if (record.assertions.some(({ status }) => status === "timeout"))
      return "timeout";
    return outcome(record.assertions.map(({ status }) => status === "pass"));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function run(
  experiment: Experiment,
  root: string,
): Promise<Record[]> {
  validate(experiment);
  const experimentRunId = randomUUID();
  const setups = experiment.setups.map((setup) => ({
    setup,
    agentImage: imageId(setup.image),
  }));
  await mkdir(dirname(root), { recursive: true, mode: 0o700 });
  const preparation = await mkdtemp(join(dirname(root), "prepare-"));
  const results: Record[] = [];
  try {
    const prepared = [];
    for (const task of experiment.tasks) {
      const baseline = join(preparation, task.id, "baseline");
      const checks = join(preparation, task.id, "checks");
      await mkdir(dirname(baseline));
      await materialize(task, baseline);
      await cp(await realpath(task.verifier.directory), checks, {
        recursive: true,
        verbatimSymlinks: true,
      });
      const [starterHash, verifierHash] = await Promise.all([
        hashTree(baseline),
        hashTree(checks),
      ]);
      prepared.push({
        task,
        baseline,
        checks,
        starterHash,
        verifierHash,
        verifierImage: imageId(task.verifier.image),
        prompt: [
          task.prompt,
          "",
          "Acceptance criteria",
          ...task.acceptanceCriteria.map((criterion) => `- ${criterion}`),
          "",
        ].join("\n"),
      });
    }
    for (const { task, baseline, checks, ...shared } of prepared) {
      for (let trial = 1; trial <= experiment.repeats; trial++) {
        for (const { setup, agentImage } of setups) {
          const id = randomUUID();
          const record: Record = {
            id,
            type: "coding-agent",
            experimentId: experiment.id,
            experimentRunId,
            attempt: trial,
            startedAt: new Date().toISOString(),
            task,
            prompt: shared.prompt,
            setup,
            runnerVersion: "2",
            starterHash: shared.starterHash,
            verifierHash: shared.verifierHash,
            agentImage,
            verifierImage: shared.verifierImage,
            status: "running",
            assertions: [],
            artifacts: [],
          };
          const directory = await createRun(root, id);
          await saveRecord(directory, record);
          const started = performance.now();
          try {
            record.status = await attempt(baseline, checks, directory, record);
          } catch (error) {
            record.status = "error";
            record.error =
              error instanceof Error ? error.message : String(error);
          }
          record.finishedAt = new Date().toISOString();
          record.durationMs = Math.round(performance.now() - started);
          await saveRecord(directory, record);
          results.push(record);
          console.log(
            `${record.status.padEnd(7)} ${task.id} ${setup.id} #${trial}  ${id}`,
          );
        }
      }
    }
  } finally {
    await rm(preparation, { recursive: true, force: true });
  }
  return results;
}
