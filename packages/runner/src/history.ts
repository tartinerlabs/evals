import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Record } from "./config.ts";

export async function saveRecord(directory: string, data: unknown) {
  const temporary = join(directory, "run.json.tmp");
  await writeFile(temporary, `${JSON.stringify(data, null, 2)}\n`, {
    mode: 0o600,
  });
  await rename(temporary, join(directory, "run.json"));
}

export async function createRun(root: string, id: string) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const directory = join(root, id);
  await mkdir(directory, { mode: 0o700 });
  return directory;
}

export function outcome(checks: readonly boolean[]): "pass" | "fail" {
  return checks.length > 0 && checks.every(Boolean) ? "pass" : "fail";
}

// Mean over tasks of each task's pass rate. Errors and unfinished attempts are
// excluded, matching the report's pass rate; tasks with no scored attempt are
// left out of the mean, and `scoredTasks` says how many were counted.
export function passAt1(
  attempts: readonly { task: { id: string }; status: string }[],
) {
  const rates = [
    ...Map.groupBy(attempts, ({ task }) => task.id).values(),
  ].flatMap((group) => {
    const scored = group.filter(({ status }) =>
      ["pass", "fail", "timeout"].includes(status),
    );
    return scored.length
      ? [
          scored.filter(({ status }) => status === "pass").length /
            scored.length,
        ]
      : [];
  });
  return {
    rate: rates.length
      ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length
      : undefined,
    scoredTasks: rates.length,
    tasks: new Set(attempts.map(({ task }) => task.id)).size,
  };
}

type Scored = { task: { id: string }; setup: { id: string }; status: string };

// Regressions from a baseline to a candidate experiment run, for each setup
// that ran in both: a lower pass@1, or a task whose pass rate fell. A task that
// had scored attempts in the baseline but none in the candidate (every attempt
// errored) counts as a regression too.
export function regressions(
  baseline: readonly Scored[],
  candidate: readonly Scored[],
) {
  const found: string[] = [];
  const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`;
  const bySetup = (attempts: readonly Scored[]) =>
    Map.groupBy(attempts, ({ setup }) => setup.id);
  const before = bySetup(baseline);
  for (const [setup, after] of bySetup(candidate)) {
    const was = before.get(setup);
    if (!was) continue;
    const old = passAt1(was).rate;
    const now = passAt1(after).rate;
    if (old !== undefined && (now === undefined || now < old))
      found.push(
        `${setup}: pass@1 ${percent(old)} → ${now === undefined ? "unavailable" : percent(now)}`,
      );
    const tasks = (attempts: readonly Scored[]) =>
      Map.groupBy(attempts, ({ task }) => task.id);
    const latest = tasks(after);
    for (const [task, attempts] of tasks(was)) {
      const oldRate = passAt1(attempts).rate;
      const newRate = passAt1(latest.get(task) ?? []).rate;
      if (oldRate !== undefined && (newRate === undefined || newRate < oldRate))
        found.push(
          `${setup} / ${task}: ${percent(oldRate)} → ${newRate === undefined ? "unavailable" : percent(newRate)}`,
        );
    }
  }
  return found;
}

export function runDirectory(root: string, id: string) {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))
    throw new Error("Invalid run ID");
  return join(root, id);
}

export async function listRecords<T extends object>(
  root: string,
): Promise<T[]> {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const directories = await readdir(root, { withFileTypes: true });
  const results = await Promise.all(
    directories
      .filter((item) => item.isDirectory())
      .map(async ({ name }) => {
        try {
          return {
            record: JSON.parse(
              await readFile(join(root, name, "run.json"), "utf8"),
            ) as T,
          };
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT")
            return undefined;
          throw error;
        }
      }),
  );
  return results.flatMap((item) => (item ? [item.record] : []));
}

// Attempts share a protocol when their scores are comparable: same task text,
// snapshot, verifier, budgets and scoring version.
export function protocol(record: Record) {
  const { task, starterHash, verifierHash, verifierImage, runnerVersion } =
    record;
  return JSON.stringify([
    task.id,
    task.version,
    record.prompt ?? task.prompt,
    task.acceptanceCriteria,
    task.timeoutMs,
    starterHash,
    verifierHash,
    verifierImage,
    task.verifier.version,
    task.verifier.timeoutMs,
    task.verifier.checks,
    runnerVersion,
  ]);
}

const hash = (value: string) =>
  `sha256:${createHash("sha256").update(value).digest("hex")}`;

// Copy of a record safe to upload: prompt and acceptance-criteria text become
// hashes, so equal prompts still give equal protocols.
export function strip(record: Record): Record {
  return {
    ...record,
    // Older records have no top-level prompt; protocol() falls back to task.prompt.
    prompt: record.prompt === undefined ? record.prompt : hash(record.prompt),
    task: {
      ...record.task,
      prompt: hash(record.task.prompt),
      acceptanceCriteria: [
        hash(JSON.stringify(record.task.acceptanceCriteria)),
      ],
    },
  };
}
