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

// One-sided Fisher exact test: the chance of the candidate passing `after` or
// fewer of its scored attempts if both runs shared one pass rate.
export function dropPValue(
  before: { pass: number; scored: number },
  after: { pass: number; scored: number },
) {
  const logFactorial = (n: number) => {
    let sum = 0;
    for (let i = 2; i <= n; i++) sum += Math.log(i);
    return sum;
  };
  const choose = (n: number, k: number) =>
    logFactorial(n) - logFactorial(k) - logFactorial(n - k);
  const passes = before.pass + after.pass;
  const total = before.scored + after.scored;
  let p = 0;
  for (let k = Math.max(0, passes - before.scored); k <= after.pass; k++)
    p += Math.exp(
      choose(after.scored, k) +
        choose(before.scored, passes - k) -
        choose(total, passes),
    );
  return Math.min(1, p);
}

// Drops in pass rate unlikely to be noise. A setup is flagged when its pooled
// pass count falls with p < alpha; a task when p < alpha / task count, so
// checking many tasks does not multiply false alarms. A setup or task that had
// scored attempts in the baseline but none in the candidate is always flagged.
export function regressions(
  baseline: readonly Scored[],
  candidate: readonly Scored[],
  alpha = 0.05,
) {
  const found: string[] = [];
  const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`;
  const counts = (attempts: readonly Scored[]) => {
    const scored = attempts.filter(({ status }) =>
      ["pass", "fail", "timeout"].includes(status),
    );
    return {
      pass: scored.filter(({ status }) => status === "pass").length,
      scored: scored.length,
    };
  };
  const bySetup = (attempts: readonly Scored[]) =>
    Map.groupBy(attempts, ({ setup }) => setup.id);
  const tasks = (attempts: readonly Scored[]) =>
    Map.groupBy(attempts, ({ task }) => task.id);
  const check = (
    label: string,
    was: readonly Scored[],
    now: readonly Scored[],
    level: number,
  ) => {
    const old = passAt1(was).rate;
    const rate = passAt1(now).rate;
    if (old === undefined) return;
    if (rate === undefined) {
      found.push(`${label} ${percent(old)} → unavailable`);
      return;
    }
    if (rate >= old) return;
    const p = dropPValue(counts(was), counts(now));
    if (p < level)
      found.push(
        `${label} ${percent(old)} → ${percent(rate)} (p=${p.toFixed(3)})`,
      );
  };
  const before = bySetup(baseline);
  for (const [setup, after] of bySetup(candidate)) {
    const was = before.get(setup);
    if (!was) continue;
    check(`${setup}: pass@1`, was, after, alpha);
    const baseTasks = tasks(was);
    const latest = tasks(after);
    for (const [task, attempts] of baseTasks)
      check(
        `${setup} / ${task}:`,
        attempts,
        latest.get(task) ?? [],
        alpha / baseTasks.size,
      );
  }
  return found;
}

// What identifies a setup: changing any of these under the same setup ID would
// make a comparison measure the change rather than drift.
const setupFields = [
  "provider",
  "model",
  "reasoning",
  "harness",
  "harnessVersion",
  "command",
  "network",
  "env",
] as const;

// Setup IDs whose model, reasoning level, harness, or agent image differ
// across the given records, with the fields that changed.
export function setupChanges(
  records: readonly {
    setup: Pick<Record["setup"], "id" | (typeof setupFields)[number]>;
    agentImage: string;
  }[],
) {
  const found: string[] = [];
  for (const [id, group] of Map.groupBy(records, ({ setup }) => setup.id)) {
    const changed = [
      ...setupFields.filter(
        (field) =>
          new Set(
            group.map(({ setup }) => JSON.stringify(setup[field] ?? null)),
          ).size > 1,
      ),
      ...(new Set(group.map(({ agentImage }) => agentImage)).size > 1
        ? ["image"]
        : []),
    ];
    if (changed.length) found.push(`${id} (${changed.join(", ")})`);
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
