import {
  passAt1,
  protocol,
  regressions,
  setupChanges,
} from "@tartinerlabs/evals-runner/history.ts";
import Link from "next/link";
import { Suspense } from "react";
import { records } from "@/lib/db";
import { percent } from "@/lib/format";

export default function ComparePage({ searchParams }: PageProps<"/compare">) {
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Compare</h1>
      <p>
        Open a run from{" "}
        <Link className="underline underline-offset-4" href="/runs">
          Runs
        </Link>
        , then add{" "}
        <code className="font-mono">
          &amp;candidate=&lt;experiment-run-id&gt;
        </code>{" "}
        to compare it against another run.
      </p>
      <Suspense fallback={<p>Loading…</p>}>
        <Comparison searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function Comparison({
  searchParams,
}: Pick<PageProps<"/compare">, "searchParams">) {
  const { base, candidate } = await searchParams;
  const ids = [base, candidate].filter(
    (id): id is string => typeof id === "string" && uuid.test(id),
  );
  if (!ids.length || ids[0] !== base) return <p>Pick a base run.</p>;
  const all = await records(ids);
  for (const id of ids)
    if (!all.some(({ experimentRunId }) => experimentRunId === id))
      return <p>No attempts for experiment run {id}.</p>;
  const tasks = (id: string) =>
    [
      ...new Set(
        all
          .filter(({ experimentRunId }) => experimentRunId === id)
          .map(({ task }) => task.id),
      ),
    ]
      .sort()
      .join();
  if (ids.length === 2 && tasks(ids[0]) !== tasks(ids[1]))
    return <p>These runs used different task lists.</p>;
  for (const group of Map.groupBy(all, ({ task }) => task.id).values())
    if (new Set(group.map(protocol)).size > 1)
      return (
        <p>
          Task {group[0].task.id} used different settings, budgets, or verifiers
          across these runs.
        </p>
      );
  const changed = setupChanges(all);
  if (changed.length)
    return <p>These setups changed across the runs: {changed.join("; ")}.</p>;
  const rows = [
    ...Map.groupBy(
      all,
      ({ experimentRunId, setup }) => `${experimentRunId}/${setup.id}`,
    ).values(),
  ];
  const of = (id: string) =>
    all.filter(({ experimentRunId }) => experimentRunId === id);
  const found = ids.length === 2 ? regressions(of(ids[0]), of(ids[1])) : [];
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-200 dark:border-neutral-800">
              <th className="px-3 py-2 text-left font-normal text-neutral-500">
                Run
              </th>
              <th className="px-3 py-2 text-left font-normal text-neutral-500">
                Setup
              </th>
              <th className="px-3 py-2 text-right font-normal text-neutral-500">
                pass@1
              </th>
              <th className="px-3 py-2 text-right font-normal text-neutral-500">
                Pass
              </th>
              <th className="px-3 py-2 text-right font-normal text-neutral-500">
                Fail
              </th>
              <th className="px-3 py-2 text-right font-normal text-neutral-500">
                Timeout
              </th>
              <th className="px-3 py-2 text-right font-normal text-neutral-500">
                Error
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((attempts) => {
              const count = (status: string) =>
                attempts.filter((attempt) => attempt.status === status).length;
              const { experimentRunId, setup } = attempts[0];
              const score = passAt1(attempts);
              return (
                <tr
                  className="border-b border-neutral-200 dark:border-neutral-800 whitespace-nowrap"
                  key={`${experimentRunId}/${setup.id}`}
                >
                  <td className="px-3 py-2">
                    {experimentRunId === ids[0] ? "base " : "candidate "}
                    {experimentRunId.slice(0, 8)}
                  </td>
                  <td className="px-3 py-2">{setup.id}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {percent(score.rate)} ({score.scoredTasks}/{score.tasks})
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {count("pass")}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {count("fail")}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {count("timeout")}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {count("error")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {ids.length === 2 &&
        (found.length ? (
          <>
            <h2 className="text-lg font-semibold">Regressions</h2>
            <ul className="list-disc pl-6">
              {found.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>No regressions against the base run.</p>
        ))}
    </>
  );
}
