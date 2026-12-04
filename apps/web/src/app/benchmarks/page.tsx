import Link from "next/link";
import { Suspense } from "react";
import { records } from "@/lib/db";
import { date, percent } from "@/lib/format";
import { experiments } from "@/lib/results";

export default function BenchmarksPage() {
  return (
    <main className="flex flex-col gap-10">
      <div>
        <h1 className="text-4xl font-semibold tracking-tight">Benchmarks</h1>
        <p className="mt-2 text-neutral-500">
          Experiments with several tasks, ranked by pass@1.
        </p>
      </div>
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <Benchmarks />
      </Suspense>
    </main>
  );
}

async function Benchmarks() {
  const all = experiments(await records()).filter(
    ({ taskIds }) => taskIds.length > 1,
  );
  if (!all.length)
    return (
      <p className="text-neutral-500">
        No benchmarks yet. Push an experiment with more than one task.
      </p>
    );
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {all.map((benchmark) => {
        const top = benchmark.current[0];
        return (
          <li key={benchmark.id}>
            <Link
              className="flex h-full flex-col gap-4 rounded-xl border border-neutral-200 p-6 hover:border-neutral-400 dark:border-neutral-800 dark:hover:border-neutral-600"
              href={`/benchmarks/${encodeURIComponent(benchmark.id)}`}
              prefetch="navigation"
            >
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="text-xl font-semibold">{benchmark.id}</h2>
                <span className="text-neutral-500 text-xs">
                  {date(benchmark.lastRunAt)}
                </span>
              </div>
              <p className="font-mono text-neutral-500 text-xs">
                {benchmark.taskIds.length} tasks · {benchmark.current.length}{" "}
                setups · {benchmark.runs} runs
              </p>
              {top && (
                <p className="mt-auto text-sm">
                  Top: <span className="font-medium">{top.setupId}</span>{" "}
                  <span className="text-neutral-500">{percent(top.rate)}</span>
                </p>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
