import { passAt1 } from "./history.ts";
import type { Record } from "./runner.ts";

type Point = {
  run: number;
  value: number;
  tip: string;
};

type Series = { id: string; color: number; points: Point[] };

const width = 720;
const height = 240;
const margin = { top: 16, right: 128, bottom: 32, left: 52 };
const slots = 8;

const html = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );

function median(values: number[]) {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function niceMax(value: number) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * magnitude >= value / 4) ?? 10;
  return Math.ceil(value / (step * magnitude)) * step * magnitude;
}

function chart(
  title: string,
  runs: string[],
  series: Series[],
  max: number,
  format: (value: number) => string,
) {
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  const x = (run: number) =>
    margin.left +
    (runs.length === 1 ? plotWidth / 2 : (run / (runs.length - 1)) * plotWidth);
  const y = (value: number) =>
    margin.top + plotHeight - (value / max) * plotHeight;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => fraction * max);
  const grid = ticks
    .map(
      (tick) =>
        `<line class="${tick ? "grid" : "axis"}" x1="${margin.left}" x2="${width - margin.right}" y1="${y(tick)}" y2="${y(tick)}"/>` +
        `<text class="tick" x="${margin.left - 8}" y="${y(tick) + 4}" text-anchor="end">${format(tick)}</text>`,
    )
    .join("");
  const every = Math.ceil(runs.length / 8);
  const labels = runs
    .map((label, run) =>
      run % every && run !== runs.length - 1
        ? ""
        : `<text class="tick" x="${x(run)}" y="${height - 10}" text-anchor="middle">${html(label)}</text>`,
    )
    .join("");
  const lines = series
    .map(
      ({ color, points }) =>
        `<polyline class="line s${color}" points="${points.map((p) => `${x(p.run)},${y(p.value)}`).join(" ")}"/>`,
    )
    .join("");
  const marks = series
    .flatMap(({ color, points }) =>
      points.map(
        (p) =>
          `<g class="mark" data-tip="${html(p.tip)}"><circle class="hit" cx="${x(p.run)}" cy="${y(p.value)}" r="11"/><circle class="dot s${color}" cx="${x(p.run)}" cy="${y(p.value)}" r="4"/></g>`,
      ),
    )
    .join("");
  const ends = series
    .filter(({ points }) => points.length)
    .map(({ id, points }) => {
      const last = points[points.length - 1];
      return { id, x: x(last.run), y: y(last.value) };
    })
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++)
    ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
  const direct =
    series.length <= 4
      ? ends
          .map(
            (end) =>
              `<text class="direct" x="${width - margin.right + 10}" y="${end.y + 4}">${html(end.id)}</text>`,
          )
          .join("")
      : "";
  return `<figure><figcaption>${html(title)}</figcaption><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${html(title)}">${grid}${labels}${lines}${marks}${direct}</svg></figure>`;
}

function legend(series: Series[]) {
  if (series.length < 2) return "";
  return `<ul class="legend">${series.map(({ id, color }) => `<li><span class="key s${color}"></span>${html(id)}</li>`).join("")}</ul>`;
}

function usd(attempts: Record[]) {
  const costs = attempts.flatMap(({ usage }) =>
    usage?.cost ? [usage.cost] : [],
  );
  if (!costs.length) return "—";
  const total = costs.reduce((sum, { usd }) => sum + usd, 0);
  const kind = costs.every(({ kind }) => kind === "actual") ? "" : " (est.)";
  return `$${total.toFixed(3)}${kind} (${costs.length}/${attempts.length})`;
}

function section(records: Record[]) {
  const { task } = records[0];
  const runs = [
    ...Map.groupBy(records, ({ experimentRunId }) => experimentRunId).values(),
  ]
    .map((attempts) => ({
      id: attempts[0].experimentRunId,
      startedAt: attempts.map(({ startedAt }) => startedAt).sort()[0],
      attempts,
    }))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const setups = [...new Set(records.map(({ setup }) => setup.id))].sort();
  const color = (id: string) => {
    const index = setups.indexOf(id);
    return index < slots ? index + 1 : 0;
  };
  const days = runs.map(({ startedAt }) => startedAt.slice(5, 10));
  const labels =
    new Set(days).size < days.length
      ? runs.map(({ startedAt }) => startedAt.slice(5, 16).replace("T", " "))
      : days;
  const rows: string[] = [];
  const rate: Series[] = setups.map((id) => ({
    id,
    color: color(id),
    points: [],
  }));
  const time: Series[] = setups.map((id) => ({
    id,
    color: color(id),
    points: [],
  }));
  runs.forEach((run, index) => {
    for (const [s, id] of setups.entries()) {
      const attempts = run.attempts.filter(({ setup }) => setup.id === id);
      if (!attempts.length) continue;
      const count = (status: string) =>
        attempts.filter((attempt) => attempt.status === status).length;
      const scored = count("pass") + count("fail") + count("timeout");
      const pass = count("pass");
      const duration = median(
        attempts.flatMap(({ agent }) => (agent ? [agent.durationMs] : [])),
      );
      const when = run.startedAt.slice(0, 16).replace("T", " ");
      if (scored)
        rate[s].points.push({
          run: index,
          value: (pass / scored) * 100,
          tip: `${id}: ${pass}/${scored} passed`,
        });
      if (duration !== undefined)
        time[s].points.push({
          run: index,
          value: duration / 1000,
          tip: `${id}: ${(duration / 1000).toFixed(1)}s`,
        });
      const { model, harness, harnessVersion, reasoning } = attempts[0].setup;
      rows.push(
        `<tr><td>${html(when)}</td><td><code title="${run.id}">${run.id.slice(0, 8)}</code></td><td><span class="key s${color(id)}"></span>${html(id)}</td><td>${html(`${model} · ${reasoning} · ${harness} ${harnessVersion}`)}</td><td class="n">${pass}/${scored}</td><td class="n">${count("fail")}</td><td class="n">${count("timeout")}</td><td class="n">${count("error")}</td><td class="n">${count("running")}</td><td class="n">${duration === undefined ? "—" : `${(duration / 1000).toFixed(1)}s`}</td><td class="n">${usd(attempts)}</td></tr>`,
      );
    }
  });
  for (const lines of [rate, time]) {
    const tips = runs.map((run, index) =>
      [
        run.startedAt.slice(0, 16).replace("T", " "),
        ...lines.flatMap(({ points }) =>
          points.filter((p) => p.run === index).map(({ tip }) => tip),
        ),
      ].join("\n"),
    );
    for (const { points } of lines)
      for (const point of points) point.tip = tips[point.run];
  }
  const slowest = Math.max(
    0,
    ...time.flatMap(({ points }) => points.map(({ value }) => value)),
  );
  return `<section><h2>${html(task.id)} <small>task v${html(task.version)} · verifier v${html(task.verifier.version)} · timeout ${task.timeoutMs / 1000}s · runner v${html(records[0].runnerVersion)} · starter ${records[0].starterHash.slice(0, 7)} · ${runs.length} experiment run${runs.length === 1 ? "" : "s"}</small></h2>
${legend(rate)}
<div class="charts">${chart("Pass rate per setup (% of scored attempts; execution errors excluded)", labels, rate, 100, (v) => `${v}%`)}${chart("Median agent time (seconds)", labels, time, niceMax(slowest), (v) => `${Number(v.toPrecision(3))}s`)}</div>
<table><thead><tr><th>Started</th><th>Run</th><th>Setup</th><th>Model · reasoning · harness</th><th class="n">Pass/scored</th><th class="n">Fail</th><th class="n">Timeout</th><th class="n">Error</th><th class="n">Running</th><th class="n">Median time</th><th class="n">Cost</th></tr></thead><tbody>${rows.reverse().join("")}</tbody></table></section>`;
}

const scoredStatuses = ["pass", "fail", "timeout"];

// One benchmark section per experiment and protocol: every run in it covered
// the same tasks with the same snapshots, verifiers and limits, so pass@1 is
// comparable across runs and setups.
function benchmark(records: Record[], protocol: (record: Record) => string) {
  const runs = [
    ...Map.groupBy(records, ({ experimentRunId }) => experimentRunId).values(),
  ]
    .map((attempts) => ({
      id: attempts[0].experimentRunId,
      startedAt: attempts.map(({ startedAt }) => startedAt).sort()[0],
      attempts,
    }))
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const setups = [...new Set(records.map(({ setup }) => setup.id))].sort();
  const tasks = [...new Set(records.map(({ task }) => task.id))].sort();
  const color = (id: string) => {
    const index = setups.indexOf(id);
    return index < slots ? index + 1 : 0;
  };
  const days = runs.map(({ startedAt }) => startedAt.slice(5, 10));
  const labels =
    new Set(days).size < days.length
      ? runs.map(({ startedAt }) => startedAt.slice(5, 16).replace("T", " "))
      : days;
  const trend: Series[] = setups.map((id) => ({
    id,
    color: color(id),
    points: [],
  }));
  // Latest run of each setup, and the run before it, for the leaderboard and
  // regression flags.
  const latest = new Map<string, { index: number; attempts: Record[] }[]>();
  runs.forEach((run, index) => {
    const tips: string[] = [run.startedAt.slice(0, 16).replace("T", " ")];
    for (const [s, id] of setups.entries()) {
      const attempts = run.attempts.filter(({ setup }) => setup.id === id);
      if (!attempts.length) continue;
      latest.set(
        id,
        [...(latest.get(id) ?? []), { index, attempts }].slice(-2),
      );
      const score = passAt1(attempts);
      if (score.rate === undefined) continue;
      const value = score.rate * 100;
      tips.push(
        `${id}: ${value.toFixed(1)}% (${score.scoredTasks}/${score.tasks} tasks scored)`,
      );
      trend[s].points.push({ run: index, value, tip: "" });
    }
    for (const { points } of trend)
      for (const point of points)
        if (point.run === index) point.tip = tips.join("\n");
  });
  const taskRate = (attempts: Record[], task: string) => {
    const scored = attempts.filter(
      (attempt) =>
        attempt.task.id === task && scoredStatuses.includes(attempt.status),
    );
    return scored.length
      ? {
          pass: scored.filter(({ status }) => status === "pass").length,
          scored: scored.length,
        }
      : undefined;
  };
  const board = setups
    .flatMap((id) => {
      const history = latest.get(id);
      if (!history) return [];
      const current = history[history.length - 1];
      const previous = history.length > 1 ? history[0] : undefined;
      return [
        {
          id,
          current,
          previous,
          rate: passAt1(current.attempts).rate,
          before: previous && passAt1(previous.attempts).rate,
        },
      ];
    })
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
  const bars = board
    .map(({ id, rate, before, current }) => {
      const value = rate === undefined ? 0 : rate * 100;
      const delta =
        rate !== undefined && before !== undefined
          ? (rate - before) * 100
          : undefined;
      const change =
        delta === undefined || Math.abs(delta) < 0.05
          ? ""
          : `<span class="${delta < 0 ? "down" : "up"}">${delta < 0 ? "▼" : "▲"} ${Math.abs(delta).toFixed(1)} pts</span>`;
      const { model, harness, harnessVersion, reasoning } =
        current.attempts[0].setup;
      return `<div class="bar"><div class="label"><span class="key s${color(id)}"></span>${html(id)}<small>${html(`${model} · ${reasoning} · ${harness} ${harnessVersion}`)}</small></div><div class="track"><div class="fill s${color(id)}" style="width:${value}%"></div></div><div class="n">${rate === undefined ? "—" : `${value.toFixed(1)}%`} ${change}</div></div>`;
    })
    .join("");
  const cell = (rate?: { pass: number; scored: number }, before?: number) => {
    if (!rate) return `<td class="cell empty">—</td>`;
    const share = rate.pass / rate.scored;
    const flag =
      before === undefined || share === before
        ? ""
        : share < before
          ? ` <span class="down" title="was ${(before * 100).toFixed(0)}%">▼</span>`
          : ` <span class="up" title="was ${(before * 100).toFixed(0)}%">▲</span>`;
    return `<td class="cell" style="--share:${(share * 100).toFixed(0)}%">${rate.pass}/${rate.scored}${flag}</td>`;
  };
  const matrix = tasks
    .map(
      (task) =>
        `<tr><td>${html(task)}</td>${board
          .map(({ current, previous }) => {
            const before = previous && taskRate(previous.attempts, task);
            return cell(
              taskRate(current.attempts, task),
              before && before.pass / before.scored,
            );
          })
          .join("")}</tr>`,
    )
    .join("");
  const regressions = board.reduce(
    (count, { current, previous }) =>
      count +
      tasks.filter((task) => {
        const now = taskRate(current.attempts, task);
        const before = previous && taskRate(previous.attempts, task);
        return (
          now && before && now.pass / now.scored < before.pass / before.scored
        );
      }).length,
    0,
  );
  return `<section class="overview"><h2>Benchmark: ${html(records[0].experimentId)} <small>${tasks.length} task${tasks.length === 1 ? "" : "s"} · ${setups.length} setup${setups.length === 1 ? "" : "s"} · ${runs.length} experiment run${runs.length === 1 ? "" : "s"} · runner v${html(records[0].runnerVersion)} · protocol ${html(hash(protocol, records))}</small></h2>
<h3>pass@1 by setup <small>latest run of each setup; change vs that setup's previous run</small></h3>
<div class="bars">${bars}</div>
${legend(trend)}
${chart("pass@1 over time (mean of per-task pass rates; execution errors excluded)", labels, trend, 100, (v) => `${v}%`)}
<h3>Per-task results <small>pass/scored attempts in each setup's latest run${regressions ? ` · <span class="down">${regressions} task regression${regressions === 1 ? "" : "s"}</span>` : ""}</small></h3>
<table class="matrix"><thead><tr><th>Task</th>${board.map(({ id }) => `<th class="n"><span class="key s${color(id)}"></span>${html(id)}</th>`).join("")}</tr></thead><tbody>${matrix}</tbody></table></section>`;
}

function hash(protocol: (record: Record) => string, records: Record[]) {
  let value = 0;
  for (const character of benchmarkKey(protocol, records[0], records))
    value = (Math.imul(value, 31) + character.charCodeAt(0)) | 0;
  return (value >>> 0).toString(16).padStart(8, "0").slice(0, 7);
}

// Key of the run's full protocol: the experiment plus the sorted per-task
// protocols of every task the experiment run covered.
function benchmarkKey(
  protocol: (record: Record) => string,
  record: Record,
  records: Record[],
) {
  return JSON.stringify([
    record.experimentId,
    [
      ...new Set(
        records
          .filter(
            ({ experimentRunId }) => experimentRunId === record.experimentRunId,
          )
          .map(protocol),
      ),
    ].sort(),
  ]);
}

export function report(
  records: Record[],
  protocol: (record: Record) => string,
) {
  const groups = [...Map.groupBy(records, protocol).values()].sort((a, b) =>
    a[0].task.id.localeCompare(b[0].task.id),
  );
  const byRun = Map.groupBy(records, ({ experimentRunId }) => experimentRunId);
  const benchmarks = [
    ...Map.groupBy(records, (record) =>
      benchmarkKey(protocol, record, byRun.get(record.experimentRunId) ?? []),
    ).values(),
  ].sort((a, b) =>
    (
      b
        .map(({ startedAt }) => startedAt)
        .sort()
        .at(-1) ?? ""
    ).localeCompare(
      a
        .map(({ startedAt }) => startedAt)
        .sort()
        .at(-1) ?? "",
    ),
  );
  const light = [
    "#2a78d6",
    "#eb6834",
    "#1baf7a",
    "#eda100",
    "#e87ba4",
    "#008300",
    "#6250d6",
    "#e34948",
  ];
  const dark = [
    "#3987e5",
    "#d95926",
    "#199e70",
    "#c98500",
    "#d55181",
    "#0ca30c",
    "#9085e9",
    "#e66767",
  ];
  const vars = (palette: string[]) =>
    palette.map((hex, i) => `--s${i + 1}:${hex};`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Eval report</title><style>
:root{color-scheme:light;--page:#f9f9f7;--surface:#fcfcfb;--ink:#0b0b0b;--ink2:#52514e;--muted:#898781;--grid:#e1e0d9;--axis:#c3c2b7;--border:rgba(11,11,11,.1);--s0:#898781;${vars(light)}}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;--page:#0d0d0d;--surface:#1a1a19;--ink:#f0efec;--ink2:#c3c2b7;--grid:#2c2c2a;--axis:#383835;--border:rgba(255,255,255,.1);${vars(dark)}}}
${Array.from({ length: slots + 1 }, (_, i) => `.s${i}{--c:var(--s${i})}`).join("")}
body{margin:0;padding:32px;background:var(--page);color:var(--ink);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:0 0 12px}small,.meta{color:var(--ink2);font-weight:400;font-size:13px}
section{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:20px;margin-top:24px;overflow-x:auto}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:16px}
figure{margin:0}figcaption{color:var(--ink2);font-size:13px;margin-bottom:4px}svg{width:100%;height:auto;display:block}
.grid{stroke:var(--grid);stroke-width:1}.axis{stroke:var(--axis);stroke-width:1}.tick{fill:var(--muted);font-size:11px}.direct{fill:var(--ink2);font-size:12px}
.line{fill:none;stroke:var(--c);stroke-width:2;stroke-linejoin:round}.dot{fill:var(--c);stroke:var(--surface);stroke-width:2}.hit{fill:transparent}.mark{cursor:default}.mark:hover .dot{r:5}
.legend{display:flex;flex-wrap:wrap;gap:16px;list-style:none;padding:0;margin:0 0 8px;color:var(--ink2);font-size:13px}
.key{display:inline-block;width:10px;height:10px;border-radius:3px;background:var(--c);margin-right:6px;vertical-align:-1px}
table{border-collapse:collapse;width:100%;margin-top:16px;font-size:13px}th{text-align:left;color:var(--ink2);font-weight:500}th,td{padding:6px 10px;border-bottom:1px solid var(--grid);white-space:nowrap}.n{text-align:right;font-variant-numeric:tabular-nums}
h3{font-size:14px;margin:20px 0 8px}.part{margin-top:40px}.overview{border-width:2px}
.bars{display:grid;gap:6px}.bar{display:grid;grid-template-columns:minmax(180px,280px) 1fr 140px;gap:12px;align-items:center}.label small{display:block;margin-left:16px;font-size:11px}
.track{height:14px;background:var(--grid);border-radius:4px;overflow:hidden}.fill{height:100%;background:var(--c);border-radius:4px}
.up{color:#1baf7a;font-weight:500}.down{color:#e34948;font-weight:500}
.matrix{width:auto}.cell{text-align:center;font-variant-numeric:tabular-nums;background:color-mix(in srgb,#1baf7a var(--share,0%),#e34948 calc(100% - var(--share,0%)));background-clip:padding-box;color:#fff;border:2px solid var(--surface)}.cell.empty{background:none;color:var(--muted)}.cell .up,.cell .down{color:inherit}
#tip{position:fixed;pointer-events:none;background:var(--surface);color:var(--ink);border:1px solid var(--border);border-radius:8px;padding:6px 10px;font-size:12px;white-space:pre;box-shadow:0 4px 16px rgba(0,0,0,.12);display:none}
</style></head><body><h1>Coding-agent eval report</h1><p class="meta">Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC from ${records.length} attempts. Each section groups runs that share a task, starting snapshot, verifier and time limits, so their numbers are comparable.</p>
${benchmarks.map((group) => benchmark(group, protocol)).join("")}
${groups.length ? `<h2 class="part">Per-task history</h2>${groups.map(section).join("")}` : "<p>No runs recorded.</p>"}
<div id="tip"></div><script>
const tip=document.getElementById("tip");
document.addEventListener("pointerover",e=>{const m=e.target.closest(".mark");if(!m){tip.style.display="none";return}tip.textContent=m.dataset.tip;tip.style.display="block"});
document.addEventListener("pointermove",e=>{tip.style.left=e.clientX+12+"px";tip.style.top=e.clientY+12+"px"});
</script></body></html>`;
}
