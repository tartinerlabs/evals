import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import type { Experiment, Record } from "./config.ts";
import { local } from "./docker.ts";
import {
  listRecords,
  passAt1,
  protocol,
  regressions,
  runDirectory,
  setupChanges,
  strip,
} from "./history.ts";
import { report } from "./report.ts";
import { run } from "./runner.ts";
import { runs } from "./schema.ts";

const data = resolve(".eval-data");
const history = join(data, "runs");

async function main() {
  const [command, argument, extra] = process.argv.slice(2);
  if ((extra !== undefined && command !== "compare") || process.argv.length > 5)
    throw new Error("Unexpected extra argument");
  switch (command) {
    case "run": {
      if (!argument) throw new Error("Usage: pnpm eval:run <experiment.ts>");
      const experiment: Experiment = (
        await import(pathToFileURL(resolve(argument)).href)
      ).default;
      const results = await run(experiment, history);
      console.log(`Experiment run: ${results[0].experimentRunId}`);
      if (
        results.some(({ status }) => status === "error" || status === "timeout")
      )
        process.exitCode = 1;
      return;
    }
    case "list": {
      const records = (await listRecords<Record>(history)).sort((a, b) =>
        b.startedAt.localeCompare(a.startedAt),
      );
      if (!records.length) console.log("No runs recorded");
      else
        console.table(
          records.map(({ id, experimentRunId, startedAt, setup, status }) => ({
            id,
            experimentRunId,
            startedAt,
            setup: setup.id,
            status,
          })),
        );
      return;
    }
    case "show":
    case "export": {
      if (!argument) throw new Error(`Usage: pnpm eval:${command} <run-id>`);
      process.stdout.write(
        await readFile(
          join(runDirectory(history, argument), "run.json"),
          "utf8",
        ),
      );
      return;
    }
    case "compare": {
      if (!argument)
        throw new Error(
          "Usage: pnpm eval:compare <experiment-run-id> [other-experiment-run-id]",
        );
      const records = (await listRecords<Record>(history)).filter(
        ({ experimentRunId }) =>
          experimentRunId === argument || experimentRunId === extra,
      );
      for (const id of new Set(extra ? [argument, extra] : [argument])) {
        if (!records.some(({ experimentRunId }) => experimentRunId === id))
          throw new Error(`No attempts for experiment run ${id}`);
      }
      const taskIds = (id: string) =>
        [
          ...new Set(
            records
              .filter(({ experimentRunId }) => experimentRunId === id)
              .map(({ task }) => task.id),
          ),
        ]
          .sort()
          .join();
      if (extra && taskIds(argument) !== taskIds(extra))
        throw new Error(
          "These runs used different task lists. Use eval:show to inspect the settings.",
        );
      for (const group of Map.groupBy(records, ({ task }) => task.id).values())
        if (new Set(group.map(protocol)).size > 1)
          throw new Error(
            `Task ${group[0].task.id} used different settings, budgets, or verifiers across these runs. Use eval:show to inspect the settings.`,
          );
      const changed = setupChanges(records);
      if (changed.length)
        throw new Error(
          `These setups changed across the runs: ${changed.join("; ")}. Give a changed setup a new ID so its history stays separate.`,
        );
      const rows = [
        ...Map.groupBy(
          records,
          ({ setup, experimentRunId }) => `${experimentRunId}/${setup.id}`,
        ).values(),
      ];
      console.table(
        rows.map((attempts) => {
          const durations = attempts
            .flatMap(({ agent }) => (agent ? [agent.durationMs] : []))
            .sort((a, b) => a - b);
          const middle = Math.floor(durations.length / 2);
          const median =
            durations.length % 2
              ? durations[middle]
              : durations.length
                ? (durations[middle - 1] + durations[middle]) / 2
                : undefined;
          const score = passAt1(attempts);
          return {
            ...setupLabel(attempts[0], extra !== undefined),
            tasks: score.tasks,
            "pass@1":
              score.rate === undefined
                ? "unavailable"
                : `${(score.rate * 100).toFixed(1)}% (${score.scoredTasks}/${score.tasks})`,
            attempts: attempts.length,
            pass: attempts.filter(({ status }) => status === "pass").length,
            fail: attempts.filter(({ status }) => status === "fail").length,
            timeout: attempts.filter(({ status }) => status === "timeout")
              .length,
            error: attempts.filter(({ status }) => status === "error").length,
            running: attempts.filter(({ status }) => status === "running")
              .length,
            medianAgentMs: median ?? "unavailable",
          };
        }),
      );
      const tasks = Map.groupBy(records, ({ task }) => task.id);
      if (tasks.size > 1) {
        console.log("Passes per task (pass/scored attempts):");
        console.table(
          [...tasks].map(([task, attempts]) => ({
            task,
            ...Object.fromEntries(
              rows.map((row) => {
                const { experimentRunId, setup } = row[0];
                const scored = attempts.filter(
                  (attempt) =>
                    attempt.experimentRunId === experimentRunId &&
                    attempt.setup.id === setup.id &&
                    ["pass", "fail", "timeout"].includes(attempt.status),
                );
                return [
                  extra
                    ? `${experimentRunId.slice(0, 8)}/${setup.id}`
                    : setup.id,
                  `${scored.filter(({ status }) => status === "pass").length}/${scored.length}`,
                ];
              }),
            ),
          })),
        );
      }
      if (records.some(({ usage }) => usage)) {
        console.table(
          rows.map((attempts) => ({
            ...setupLabel(attempts[0], extra !== undefined),
            inputTokens: totalReported(
              attempts.map(({ usage }) => usage?.inputTokens),
            ),
            outputTokens: totalReported(
              attempts.map(({ usage }) => usage?.outputTokens),
            ),
            reasoningTokens: totalReported(
              attempts.map(({ usage }) => usage?.reasoningTokens),
            ),
            actualUSD: totalReported(
              attempts.map(({ usage }) =>
                usage?.cost?.kind === "actual" ? usage.cost.usd : undefined,
              ),
            ),
            estimatedUSD: totalReported(
              attempts.map(({ usage }) =>
                usage?.cost?.kind === "estimated" ? usage.cost.usd : undefined,
              ),
            ),
          })),
        );
      }
      if (extra) {
        const of = (id: string) =>
          records.filter(({ experimentRunId }) => experimentRunId === id);
        const found = regressions(of(argument), of(extra));
        if (found.length) {
          console.log(
            `Regressions from ${argument.slice(0, 8)} (baseline) to ${extra.slice(0, 8)}:`,
          );
          for (const line of found) console.log(`  ${line}`);
          process.exitCode = 1;
        } else console.log("No regressions against the baseline.");
      }
      return;
    }
    case "report": {
      const output = join(data, "report.html");
      await writeFile(
        output,
        report(await listRecords<Record>(history), protocol),
        { mode: 0o600 },
      );
      console.log(`Report written to ${output}`);
      return;
    }
    case "promptfoo": {
      if (!argument) throw new Error("Usage: pnpm eval:promptfoo <run-id>");
      const record: Record = JSON.parse(
        await readFile(
          join(runDirectory(history, argument), "run.json"),
          "utf8",
        ),
      );
      await projectToPromptfoo(record);
      return;
    }
    case "push": {
      const url = process.env.DATABASE_URL;
      if (!url) throw new Error("Set DATABASE_URL (vercel env pull)");
      // The runs table comes from Drizzle migrations: pnpm db:migrate.
      const records = (await listRecords<Record>(history)).filter(
        ({ experimentRunId }) => !argument || experimentRunId === argument,
      );
      if (argument && !records.length)
        throw new Error(`No attempts for experiment run ${argument}`);
      const finished = records.filter(({ status }) => status !== "running");
      if (finished.length)
        await drizzle({ connection: url, casing: "snake_case" })
          .insert(runs)
          .values(
            finished.map(strip).map((record) => ({
              id: record.id,
              experimentRunId: record.experimentRunId,
              experimentId: record.experimentId,
              taskId: record.task.id,
              setupId: record.setup.id,
              model: record.setup.model,
              status: record.status,
              startedAt: new Date(record.startedAt),
              record,
            })),
          )
          .onConflictDoUpdate({
            target: runs.id,
            set: {
              status: sql.raw(`excluded.${runs.status.name}`),
              record: sql.raw(`excluded.${runs.record.name}`),
            },
          });
      console.log(
        `Pushed ${finished.length} attempts; skipped ${records.length - finished.length} still running`,
      );
      // The web app caches records(); expire it so the push shows up at once.
      const site = process.env.EVALS_URL;
      const secret = process.env.REVALIDATE_SECRET;
      if (!finished.length) return;
      if (!site || !secret) {
        console.log(
          "Set EVALS_URL and REVALIDATE_SECRET to refresh the web app's cache",
        );
        return;
      }
      const response = await fetch(new URL("/revalidate", site), {
        method: "POST",
        headers: { authorization: `Bearer ${secret}` },
      });
      if (!response.ok)
        throw new Error(`Revalidating ${site} failed: ${response.status}`);
      console.log(`Revalidated ${site}`);
      return;
    }
    default:
      throw new Error(
        "Available commands: run, list, show, compare, export, report, push, promptfoo",
      );
  }
}

function setupLabel(record: Record, includeExperiment: boolean) {
  const { setup, experimentRunId } = record;
  return includeExperiment
    ? { experimentRunId, setup: setup.id }
    : { setup: setup.id };
}

function totalReported(values: (number | undefined)[]) {
  const reported = values.filter((value) => value !== undefined);
  if (!reported.length) return "unavailable";
  const total = reported.reduce((sum, value) => sum + value, 0);
  return `${Number(total.toPrecision(10))} (${reported.length}/${values.length})`;
}

async function projectToPromptfoo(record: Record) {
  if (record.status === "running")
    throw new Error("The run is still running or was interrupted");
  const temporary = await mkdtemp(join(data, "promptfoo-preview-"));
  const config = join(temporary, "config.json");
  const database = join(data, "promptfoo");
  await mkdir(database, { recursive: true, mode: 0o700 });
  try {
    await writeFile(
      config,
      JSON.stringify({
        description: `Coding agent attempt ${record.id}`,
        providers: ["echo"],
        prompts: ["{{status}}"],
        tests: [
          {
            description: "Overall outcome",
            vars: { status: record.status },
            assert: [{ type: "equals", value: "pass" }],
          },
          ...record.assertions.map(({ id, status }) => ({
            description: id,
            vars: { status },
            assert: [{ type: "equals", value: "pass" }],
          })),
        ],
      }),
      { mode: 0o600 },
    );
    const env = {
      ...process.env,
      PROMPTFOO_CONFIG_DIR: database,
      PROMPTFOO_CACHE_PATH: join(database, "cache"),
      PROMPTFOO_LOG_DIR: join(database, "logs"),
      PROMPTFOO_DISABLE_TELEMETRY: "1",
      PROMPTFOO_DISABLE_UPDATE: "1",
      PROMPTFOO_DISABLE_REMOTE_GENERATION: "true",
      PROMPTFOO_DISABLE_SHARING: "1",
      PROMPTFOO_SELF_HOSTED: "1",
      PROMPTFOO_PASS_RATE_THRESHOLD: "0",
    };
    const cli = join(dirname(data), "node_modules", ".bin", "promptfoo");
    console.log(
      local(
        cli,
        ["eval", "--config", config, "--no-cache", "--no-progress-bar"],
        { env },
      ),
    );
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
