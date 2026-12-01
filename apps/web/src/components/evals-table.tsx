"use client";

import { Fragment, useState } from "react";
import { date, percent, seconds, usd } from "@/lib/format";
import type { SetupResult } from "@/lib/results";

type Column = "durationS" | "costUsd" | "rate";

const columns: { id: Column; label: string }[] = [
  { id: "durationS", label: "Avg duration" },
  { id: "costUsd", label: "Avg cost" },
  { id: "rate", label: "pass@1" },
];

export function EvalsTable({
  rows,
  dated = false,
}: {
  rows: SetupResult[];
  dated?: boolean;
}) {
  const [sort, setSort] = useState<{ by: Column; desc: boolean }>({
    by: "rate",
    desc: true,
  });
  const [open, setOpen] = useState<string>();
  const sorted = rows.toSorted((a, b) => {
    const x = a[sort.by];
    const y = b[sort.by];
    if (x === undefined) return 1;
    if (y === undefined) return -1;
    return sort.desc ? y - x : x - y;
  });
  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
      <table className="w-full min-w-3xl border-collapse text-sm">
        <thead>
          <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 text-left text-neutral-500">
            <th className="px-4 py-3 font-normal">Model</th>
            <th className="px-4 py-3 font-normal">Harness</th>
            <th className="px-4 py-3 font-normal">Experiment</th>
            {columns.map(({ id, label }) => (
              <th
                aria-sort={
                  sort.by === id
                    ? sort.desc
                      ? "descending"
                      : "ascending"
                    : "none"
                }
                className="px-4 py-3 text-right font-normal"
                key={id}
              >
                <button
                  className={`inline-flex items-center gap-1 hover:text-neutral-900 dark:hover:text-white ${sort.by === id ? "text-neutral-900 dark:text-white" : ""}`}
                  onClick={() =>
                    setSort({
                      by: id,
                      desc: sort.by === id ? !sort.desc : id === "rate",
                    })
                  }
                  type="button"
                >
                  {label}
                  <span aria-hidden className="w-3 text-xs">
                    {sort.by === id ? (sort.desc ? "↓" : "↑") : ""}
                  </span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => {
            const expanded = open === row.key;
            return (
              <Fragment key={row.key}>
                <tr className="whitespace-nowrap border-b border-neutral-200 dark:border-neutral-800 last:border-0 hover:bg-neutral-50 dark:hover:bg-neutral-900">
                  <td className="px-4 py-3">
                    <button
                      aria-expanded={expanded}
                      className="flex items-center gap-2 text-left"
                      onClick={() => setOpen(expanded ? undefined : row.key)}
                      type="button"
                    >
                      <span
                        aria-hidden
                        className={`text-neutral-500 transition-transform ${expanded ? "rotate-90" : ""}`}
                      >
                        ›
                      </span>
                      <span className="font-medium">{row.model}</span>
                      {row.reasoning !== "none" && (
                        <span className="text-neutral-500">
                          ({row.reasoning})
                        </span>
                      )}
                      {dated && (
                        <span className="text-neutral-500">
                          {date(row.startedAt)}
                        </span>
                      )}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-neutral-500">
                    {row.harness} {row.harnessVersion}
                  </td>
                  <td className="px-4 py-3 text-neutral-500">
                    {row.experimentId}
                    <span className="text-neutral-400 dark:text-neutral-600">
                      {" "}
                      / {row.setupId}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {seconds(row.durationS)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {usd(row.costUsd)}
                    {row.costEstimated && (
                      <span className="text-neutral-500"> est.</span>
                    )}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-medium tabular-nums ${tone(row.rate)}`}
                  >
                    {percent(row.rate)}
                  </td>
                </tr>
                {expanded && (
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                    <td className="px-4 pt-2 pb-4" colSpan={6}>
                      <p className="mb-2 text-neutral-500 text-xs">
                        Run{" "}
                        <a
                          className="font-mono underline-offset-4 hover:underline"
                          href={`/compare?base=${row.runId}`}
                        >
                          {row.runId.slice(0, 8)}
                        </a>{" "}
                        · {row.attempts} attempts · {row.errors} errors
                        (excluded from pass@1)
                      </p>
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="text-left text-neutral-500">
                            <th className="py-1.5 pr-4 font-normal">Task</th>
                            <th className="py-1.5 pr-4 text-right font-normal">
                              Passed
                            </th>
                            <th className="py-1.5 pr-4 text-right font-normal">
                              Errors
                            </th>
                            <th className="py-1.5 pr-4 text-right font-normal">
                              Avg duration
                            </th>
                            <th className="py-1.5 text-right font-normal">
                              Avg cost
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {row.perTask.map((task) => (
                            <tr
                              className="border-t border-neutral-200 dark:border-neutral-800"
                              key={task.id}
                            >
                              <td className="py-1.5 pr-4 font-mono">
                                {task.id}
                              </td>
                              <td
                                className={`py-1.5 pr-4 text-right tabular-nums ${tone(task.scored ? task.pass / task.scored : undefined)}`}
                              >
                                {task.pass}/{task.scored}
                              </td>
                              <td className="py-1.5 pr-4 text-right tabular-nums">
                                {task.errors}
                              </td>
                              <td className="py-1.5 pr-4 text-right tabular-nums">
                                {seconds(task.durationS)}
                              </td>
                              <td className="py-1.5 text-right tabular-nums">
                                {usd(task.costUsd)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const tone = (rate?: number) =>
  rate === undefined
    ? "text-neutral-500"
    : rate === 1
      ? "text-green-600 dark:text-green-400"
      : rate === 0
        ? "text-red-600 dark:text-red-400"
        : "";
