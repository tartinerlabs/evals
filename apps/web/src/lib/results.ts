import type { Record } from "@tartinerlabs/evals-runner/config.ts";
import { passAt1, protocol } from "@tartinerlabs/evals-runner/history.ts";

// Plain data handed to client components, so nothing here pulls the runner's
// Node-only modules into the browser bundle.
export type TaskResult = {
  id: string;
  pass: number;
  scored: number;
  errors: number;
  durationS?: number;
  costUsd?: number;
  tokens?: number;
};

export type SetupResult = {
  key: string;
  experimentId: string;
  setupId: string;
  model: string;
  reasoning: string;
  harness: string;
  harnessVersion: string;
  runId: string;
  startedAt: string;
  rate?: number;
  scoredTasks: number;
  tasks: number;
  attempts: number;
  errors: number;
  durationS?: number;
  costUsd?: number;
  costEstimated: boolean;
  tokens?: number;
  perTask: TaskResult[];
};

export type Experiment = {
  id: string;
  current: SetupResult[];
  previous: SetupResult[];
  taskIds: string[];
  runs: number;
  attempts: number;
  lastRunAt: string;
  runnerVersion: string;
};

const mean = (values: (number | undefined)[]) => {
  const known = values.filter((value) => value !== undefined);
  return known.length
    ? known.reduce((sum, value) => sum + value, 0) / known.length
    : undefined;
};

const duration = ({ agent, durationMs }: Record) =>
  (agent?.durationMs ?? durationMs) === undefined
    ? undefined
    : (agent?.durationMs ?? durationMs ?? 0) / 1000;
const cost = ({ usage }: Record) => usage?.cost?.usd;
const tokens = ({ usage }: Record) =>
  usage?.inputTokens === undefined && usage?.outputTokens === undefined
    ? undefined
    : (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);

function task(id: string, attempts: Record[]): TaskResult {
  const scored = attempts.filter(({ status }) =>
    ["pass", "fail", "timeout"].includes(status),
  );
  return {
    id,
    pass: scored.filter(({ status }) => status === "pass").length,
    scored: scored.length,
    errors: attempts.filter(({ status }) => status === "error").length,
    durationS: mean(attempts.map(duration)),
    costUsd: mean(attempts.map(cost)),
    tokens: mean(attempts.map(tokens)),
  };
}

// One setup in one experiment run. Averages weigh each task equally, like pass@1.
function setup(attempts: Record[]): SetupResult {
  const first = attempts[0];
  const perTask = [...Map.groupBy(attempts, (a) => a.task.id)]
    .map(([id, group]) => task(id, group))
    .sort((a, b) => a.id.localeCompare(b.id));
  const score = passAt1(attempts);
  return {
    key: `${first.experimentId}/${first.setup.id}`,
    experimentId: first.experimentId,
    setupId: first.setup.id,
    model: first.setup.model,
    reasoning: first.setup.reasoning,
    harness: first.setup.harness,
    harnessVersion: first.setup.harnessVersion,
    runId: first.experimentRunId,
    startedAt: attempts.map((a) => a.startedAt).sort()[0],
    rate: score.rate,
    scoredTasks: score.scoredTasks,
    tasks: score.tasks,
    attempts: attempts.length,
    errors: attempts.filter(({ status }) => status === "error").length,
    durationS: mean(perTask.map((t) => t.durationS)),
    costUsd: mean(perTask.map((t) => t.costUsd)),
    costEstimated: attempts.some(
      ({ usage }) => usage?.cost && usage.cost.kind !== "actual",
    ),
    tokens: mean(perTask.map((t) => t.tokens)),
    perTask,
  };
}

const byRate = (a: SetupResult, b: SetupResult) =>
  (b.rate ?? -1) - (a.rate ?? -1) || a.setupId.localeCompare(b.setupId);

// Groups records by experiment. A setup is "current" when its latest run used
// the same protocol (tasks, snapshots, verifiers, budgets, runner version) as
// the experiment's latest run, so current scores are comparable; other setups
// are listed as previously measured with their last result.
export function experiments(records: Record[]): Experiment[] {
  return [...Map.groupBy(records, (r) => r.experimentId)]
    .map(([id, all]) => {
      const runs = [...Map.groupBy(all, (r) => r.experimentRunId).values()]
        .map((attempts) => ({
          attempts,
          startedAt: attempts.map((a) => a.startedAt).sort()[0],
          key: [...new Set(attempts.map(protocol))].sort().join("\n"),
        }))
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const latestKey = runs[runs.length - 1].key;
      const latest = new Map<string, { key: string; attempts: Record[] }>();
      for (const run of runs)
        for (const [setupId, attempts] of Map.groupBy(
          run.attempts,
          (a) => a.setup.id,
        ))
          latest.set(setupId, { key: run.key, attempts });
      const current: SetupResult[] = [];
      const previous: SetupResult[] = [];
      for (const { key, attempts } of latest.values())
        (key === latestKey ? current : previous).push(setup(attempts));
      const last = runs[runs.length - 1].attempts;
      return {
        id,
        current: current.sort(byRate),
        previous: previous.sort(byRate),
        taskIds: [...new Set(last.map((a) => a.task.id))].sort(),
        runs: runs.length,
        attempts: all.length,
        lastRunAt: runs[runs.length - 1].startedAt,
        runnerVersion: last[0].runnerVersion,
      };
    })
    .sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt));
}
