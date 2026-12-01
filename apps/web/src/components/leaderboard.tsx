"use client";

import { useState } from "react";
import { count, percent, seconds, usd } from "@/lib/format";
import type { SetupResult } from "@/lib/results";

// Full class names so Tailwind picks them up.
const fills = [
  "fill-blue-500",
  "fill-orange-500",
  "fill-emerald-500",
  "fill-amber-500",
  "fill-pink-500",
  "fill-violet-500",
  "fill-cyan-500",
  "fill-red-500",
];
const backgrounds = [
  "bg-blue-500",
  "bg-orange-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-pink-500",
  "bg-violet-500",
  "bg-cyan-500",
  "bg-red-500",
];

const metrics = [
  { id: "costUsd", label: "Cost", axis: "Avg cost per task", format: usd },
  { id: "tokens", label: "Tokens", axis: "Avg tokens per task", format: count },
  {
    id: "durationS",
    label: "Duration",
    axis: "Avg agent time per task",
    format: seconds,
  },
] as const;

const width = 800;
const height = 380;
const pad = { top: 20, right: 120, bottom: 44, left: 52 };

export function Leaderboard({ rows }: { rows: SetupResult[] }) {
  const [metric, setMetric] = useState<(typeof metrics)[number]>(metrics[0]);
  const color = (row: SetupResult) =>
    rows.findIndex(({ key }) => key === row.key) % fills.length;
  const plotted = rows.filter(
    (row) => row.rate !== undefined && row[metric.id] !== undefined,
  );
  const max = Math.max(...plotted.map((row) => row[metric.id] ?? 0), 0) * 1.1;
  const x = (value: number) =>
    pad.left + (max ? value / max : 0.5) * (width - pad.left - pad.right);
  const y = (rate: number) =>
    pad.top + (1 - rate) * (height - pad.top - pad.bottom);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-1 self-start rounded-lg border border-neutral-200 p-1 text-xs dark:border-neutral-800">
        {metrics.map((option) => (
          <button
            className={`rounded-md px-3 py-1.5 ${
              option.id === metric.id
                ? "bg-neutral-900 text-white dark:bg-white dark:text-black"
                : "text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            }`}
            key={option.id}
            onClick={() => setMetric(option)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>

      <figure className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-950">
        <figcaption className="mb-2 text-neutral-500 text-xs">
          pass@1 vs {metric.axis.toLowerCase()}
          {plotted.length < rows.length &&
            ` · ${rows.length - plotted.length} setup${rows.length - plotted.length === 1 ? "" : "s"} without ${metric.label.toLowerCase()} data not plotted`}
        </figcaption>
        <svg
          aria-label={`pass@1 vs ${metric.axis}`}
          className="h-auto w-full"
          role="img"
          viewBox={`0 0 ${width} ${height}`}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
            <g key={tick}>
              <line
                className="stroke-neutral-200 dark:stroke-neutral-800"
                x1={pad.left}
                x2={width - pad.right}
                y1={y(tick)}
                y2={y(tick)}
              />
              <text
                className="fill-neutral-500 text-[11px]"
                textAnchor="end"
                x={pad.left - 8}
                y={y(tick) + 4}
              >
                {tick * 100}%
              </text>
            </g>
          ))}
          {max > 0 &&
            [0, 0.25, 0.5, 0.75, 1].map((tick) => (
              <text
                className="fill-neutral-500 text-[11px]"
                key={tick}
                textAnchor="middle"
                x={x((tick * max) / 1.1)}
                y={height - pad.bottom + 18}
              >
                {metric.format((tick * max) / 1.1)}
              </text>
            ))}
          <text
            className="fill-neutral-500 text-xs"
            textAnchor="middle"
            x={(pad.left + width - pad.right) / 2}
            y={height - 6}
          >
            {metric.axis}
          </text>
          {plotted.map((row) => {
            const cx = x(row[metric.id] ?? 0);
            const cy = y(row.rate ?? 0);
            return (
              <g key={row.key}>
                <title>
                  {`${row.setupId}: ${percent(row.rate)} · ${metric.format(row[metric.id])}`}
                </title>
                <circle
                  className={`${fills[color(row)]} stroke-white dark:stroke-neutral-950`}
                  cx={cx}
                  cy={cy}
                  r={6}
                  strokeWidth={2}
                />
                <text
                  className="fill-neutral-700 text-xs dark:fill-neutral-300"
                  x={cx + 10}
                  y={cy - 8}
                >
                  {row.setupId}
                </text>
              </g>
            );
          })}
        </svg>
      </figure>

      <div className="overflow-x-auto">
        <table className="w-full min-w-3xl border-collapse text-sm">
          <thead>
            <tr className="border-b border-neutral-200 text-left text-neutral-500 text-xs uppercase tracking-wider dark:border-neutral-800">
              <th className="w-10 py-3 pr-2 font-normal">#</th>
              <th className="py-3 pr-4 font-normal">Setup</th>
              <th className="w-2/5 py-3 pr-4 font-normal" />
              <th className="py-3 pr-4 text-right font-normal">pass@1</th>
              <th className="py-3 pr-4 text-right font-normal">Cost / task</th>
              <th className="py-3 pr-4 text-right font-normal">
                Tokens / task
              </th>
              <th className="py-3 text-right font-normal">Time / task</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                className="border-b border-neutral-200 dark:border-neutral-800"
                key={row.key}
              >
                <td className="py-3 pr-2 text-neutral-500 tabular-nums">
                  {index + 1}
                </td>
                <td className="py-3 pr-4 whitespace-nowrap">
                  <span className="font-medium">{row.setupId}</span>{" "}
                  <span className="text-neutral-500">
                    {row.model}
                    {row.reasoning !== "none" && ` [${row.reasoning}]`}
                  </span>
                </td>
                <td className="py-3 pr-4">
                  <div className="h-3 overflow-hidden rounded-sm bg-neutral-100 dark:bg-neutral-900">
                    <div
                      className={`h-full rounded-sm ${backgrounds[color(row)]}`}
                      style={{ width: `${(row.rate ?? 0) * 100}%` }}
                    />
                  </div>
                </td>
                <td className="py-3 pr-4 text-right font-medium tabular-nums">
                  {percent(row.rate)}
                </td>
                <td className="py-3 pr-4 text-right text-neutral-500 tabular-nums">
                  {usd(row.costUsd)}
                </td>
                <td className="py-3 pr-4 text-right text-neutral-500 tabular-nums">
                  {count(row.tokens)}
                </td>
                <td className="py-3 text-right text-neutral-500 tabular-nums">
                  {seconds(row.durationS)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
