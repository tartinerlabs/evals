import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Leaderboard } from "@/components/leaderboard";
import { records } from "@/lib/db";
import { date } from "@/lib/format";
import { experiments } from "@/lib/results";

export default function BenchmarkPage({
  params,
}: PageProps<"/benchmarks/[id]">) {
  return (
    <main className="flex flex-col gap-12">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        {params.then(({ id }) => (
          <Benchmark id={decodeURIComponent(id)} />
        ))}
      </Suspense>
    </main>
  );
}

async function Benchmark({ id }: { id: string }) {
  const benchmark = experiments(await records()).find(
    (experiment) => experiment.id === id,
  );
  if (!benchmark) notFound();
  const stats = [
    ["tasks", benchmark.taskIds.length],
    ["setups", benchmark.current.length],
    ["runs", benchmark.runs],
    ["attempts", benchmark.attempts],
  ] as const;
  return (
    <>
      <section className="flex flex-col gap-8 border-b border-neutral-200 pb-10 sm:flex-row sm:items-end sm:justify-between dark:border-neutral-800">
        <div className="flex flex-col gap-4">
          <Link
            className="text-neutral-500 text-sm hover:text-neutral-900 dark:hover:text-white"
            href="/benchmarks"
          >
            ← Benchmarks
          </Link>
          <h1 className="text-5xl font-semibold tracking-tight sm:text-6xl">
            {benchmark.id}
          </h1>
          <p className="max-w-xl text-lg text-neutral-500">
            Each setup&apos;s latest run on the benchmark&apos;s current
            protocol, scored by hidden verifier checks. Higher is better.
          </p>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-8 gap-y-1 font-mono text-sm">
          {stats.map(([label, value]) => (
            <div className="contents" key={label}>
              <dt className="text-neutral-500">{label}</dt>
              <dd className="text-right tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl font-semibold tracking-tight">Leaderboard</h2>
          <p className="text-neutral-500 text-xs">
            {benchmark.taskIds.length} tasks · updated{" "}
            {date(benchmark.lastRunAt)} · runner v{benchmark.runnerVersion}
          </p>
        </div>
        <Leaderboard rows={benchmark.current} />
        <p className="text-neutral-500 text-xs">
          pass@1 is the mean of per-task pass rates; execution errors are
          excluded. Tasks:{" "}
          <span className="font-mono">{benchmark.taskIds.join(", ")}</span>.
        </p>
      </section>
    </>
  );
}
