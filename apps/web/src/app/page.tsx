import { Suspense } from "react";
import { EvalsTable } from "@/components/evals-table";
import { records } from "@/lib/db";
import { date } from "@/lib/format";
import { experiments } from "@/lib/results";

export default function EvalsPage() {
  return (
    <main className="flex flex-col gap-16">
      <section className="flex flex-col items-center gap-4 py-8 text-center">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Coding Agent Evals
        </h1>
        <p className="text-lg text-neutral-500">
          How well model + harness setups solve real coding tasks, scored by
          hidden verifier checks.
        </p>
        <Suspense fallback={<p className="text-sm text-neutral-500">…</p>}>
          <LastRun />
        </Suspense>
      </section>
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Evals />
      </Suspense>
      <footer className="flex max-w-3xl flex-col gap-3 text-neutral-500 text-xs leading-relaxed">
        <p>
          pass@1 is the mean of per-task pass rates: each task scores the share
          of its scored attempts that passed every check. Execution errors are
          excluded; timeouts count as failures.
        </p>
        <p>
          A setup is current when its latest run used the same tasks, snapshots,
          verifiers, budgets and runner version as its experiment&apos;s latest
          run. Others keep their last result and are shown with its date.
        </p>
        <p>
          Duration is agent run time. Cost comes from the harness&apos;s
          metrics.json; est. marks estimated costs. Averages weigh each task
          equally. N/A means no data was reported.
        </p>
      </footer>
    </main>
  );
}

async function LastRun() {
  const all = experiments(await records());
  if (!all.length) return null;
  return (
    <p className="text-sm text-neutral-500">
      Last run date:{" "}
      <span className="text-neutral-900 dark:text-white">
        {date(all[0].lastRunAt)}
      </span>
    </p>
  );
}

async function Evals() {
  const all = experiments(await records());
  if (!all.length)
    return (
      <p className="text-neutral-500">
        No runs pushed yet. Run pnpm eval:push.
      </p>
    );
  const current = all.flatMap(({ current }) => current);
  const previous = all.flatMap(({ previous }) => previous);
  return (
    <>
      <section className="flex flex-col gap-4">
        <div>
          <h2 className="text-3xl font-semibold tracking-tight">
            Current evals
          </h2>
          <p className="mt-2 text-neutral-500 text-sm">
            Each setup&apos;s latest run on its experiment&apos;s current
            protocol.
          </p>
        </div>
        <EvalsTable rows={current} />
      </section>
      {previous.length > 0 && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">
              Previously measured
            </h2>
            <p className="mt-2 text-neutral-500 text-sm">
              Superseded setups. Last results, dated — not rerun.
            </p>
          </div>
          <EvalsTable dated rows={previous} />
        </section>
      )}
    </>
  );
}
