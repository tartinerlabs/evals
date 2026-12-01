import { passAt1 } from "@tartinerlabs/evals-runner/history.ts";
import Link from "next/link";
import { Suspense } from "react";
import { records } from "@/lib/db";
import { percent } from "@/lib/format";

export default function RunsPage() {
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Experiment runs</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <Runs />
      </Suspense>
    </main>
  );
}

async function Runs() {
  const all = await records();
  const runs = [
    ...Map.groupBy(all, ({ experimentRunId }) => experimentRunId),
  ].sort(([, a], [, b]) => b[0].startedAt.localeCompare(a[0].startedAt));
  if (!runs.length) return <p>No runs pushed yet. Run pnpm eval:push.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-neutral-200 dark:border-neutral-800">
            <th className="px-3 py-2 text-left font-normal text-neutral-500">
              Started (UTC)
            </th>
            <th className="px-3 py-2 text-left font-normal text-neutral-500">
              Experiment
            </th>
            <th className="px-3 py-2 text-left font-normal text-neutral-500">
              Setup
            </th>
            <th className="px-3 py-2 text-left font-normal text-neutral-500">
              Model
            </th>
            <th className="px-3 py-2 text-right font-normal text-neutral-500">
              pass@1
            </th>
            <th className="px-3 py-2 text-right font-normal text-neutral-500">
              Attempts
            </th>
            <th className="px-3 py-2 text-right font-normal text-neutral-500">
              Errors
            </th>
            <th className="px-3 py-2 text-left font-normal text-neutral-500">
              Run
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.flatMap(([id, attempts]) =>
            [...Map.groupBy(attempts, ({ setup }) => setup.id)].map(
              ([setup, group]) => (
                <tr
                  className="border-b border-neutral-200 dark:border-neutral-800 whitespace-nowrap"
                  key={`${id}/${setup}`}
                >
                  <td className="px-3 py-2">
                    {group[0].startedAt.slice(0, 16).replace("T", " ")}
                  </td>
                  <td className="px-3 py-2">{group[0].experimentId}</td>
                  <td className="px-3 py-2">{setup}</td>
                  <td className="px-3 py-2">{group[0].setup.model}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {percent(passAt1(group).rate)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {group.length}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {group.filter(({ status }) => status === "error").length}
                  </td>
                  <td className="px-3 py-2 font-mono">
                    <Link
                      className="underline underline-offset-4"
                      href={`/compare?base=${id}`}
                    >
                      {id.slice(0, 8)}
                    </Link>
                  </td>
                </tr>
              ),
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
