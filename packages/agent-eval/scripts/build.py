"""Build agent-eval fixtures for validated motormetrics fix commits.

For each task: archive the fix's parent commit as the starter, ship the
lockfile as pnpm-lock.eval.yaml (agent-eval never uploads pnpm-lock.yaml),
and write an EVAL.ts that drops the commit's test files in and runs them with
the package's own vitest config (unit project), then the whole unit project.
"""

import io
import json
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

REPO = Path.home() / "Projects/@motormetrics/motormetrics"
EVALS = Path(sys.argv[1])

TASKS = {
    "mm-trends-missing-month": (
        "b3e13e1e8",
        """Blog post trend charts draw a missing month as zero.

`getPostTrends()` in `apps/web/src/queries/posts/trends.ts` builds the small trend chart shown with each blog post. For a PQP post the chart has two series, Category A and Category B. When a month has a Category A figure but no Category B figure, that month is still charted, and Category B is drawn as 0 for it.

Expected behaviour:

- A month is charted only when every series on the chart has a figure for it.
- A month missing one series is left out of all series, rather than drawn as zero.
- Charts whose series all have figures for every month are unchanged.
""",
    ),
    "mm-ev-zero-rates": (
        "697d845bb",
        """EV charging pages treat $0.00 per-kWh rates as the cheapest chargers.

The EV charging feed contains per-kWh rates of $0.00. These are placeholders in the feed, not free chargers, but they currently win every "cheapest" figure.

Leave per-kWh rates of $0.00 (or less) out of:

- the cheapest AC and DC rates and the median per-kWh rate from `deriveChargingStats()` in `apps/web/src/app/(main)/(dashboard)/cars/electric-vehicles/charging/components/price-stats.ts`;
- each location's minimum per-kWh price in `groupLocations()` in `apps/web/src/queries/ev-charging/locations.ts`;
- the price rankings from `getEvChargingPriceRankings()` in `apps/web/src/queries/ev-charging/price-rankings.ts`.

For example, with one AC connector at $0.00 and another at $0.50, the cheapest AC rate and the median are both $0.50, and the cheapest ranking lists only the $0.50 location.
""",
    ),
    "mm-makes-period-change": (
        "01d21b508",
        """Makes table change column ignores the selected period

On `/cars/makes`, the period menu (This month / Year to date / Last 12 months) changes the counts and shares, but not the "Change" column. That column always shows the year-to-date change, whatever period is selected.

Both builders in `apps/web/src/app/(main)/(dashboard)/cars/makes/components/make-rows.ts` recompute `count` for the selected period but pass the year-to-date `yoyChange` through unchanged:

- `buildTotalsFromStats()` returns `yoyChange: stat.yoyChange` for every period.
- `buildTotalsFromFuelRows()` always works the change out from the current year to date against the previous year to date.

Expected behaviour: the change matches the selected period.

- This month: against the same month a year earlier.
- Year to date: against the same months a year earlier (as now).
- Last 12 months: against the 12 months before that.

If a period's change isn't available (no registrations in the prior period), the change is `null` rather than a year-to-date figure.

Interface:

- Export `priorWindow(latestMonth: string, range: Range): { start: string; end: string }` from `make-rows.ts`, returning the prior period as `YYYY-MM` months. For `"2025-03"`: `"month"` gives `2024-03` to `2024-03`, `"ytd"` gives `2024-01` to `2024-03`, and `"12m"` gives `2023-04` to `2024-03`.
- `buildTotalsFromStats(stats, range, monthCountByMake, priorCountByMake = {})` takes a fourth argument, each make's registrations over `priorWindow()`. The `"ytd"` range keeps the query's `yoyChange`; the `"month"` and `"12m"` ranges measure the percentage change of `count` against `priorCountByMake`.
- The page data loader should fetch those prior-period counts and pass them in.
""",
    ),
    "mm-proxy-echoes-headers": (
        "df91d12c5",
        """The proxy echoes request headers onto the response outside Vercel.

When the app runs outside Vercel (`process.env.VERCEL` unset, e.g. local or self-hosted), `proxy()` in `apps/web/src/proxy.ts` copies every request header it builds onto the response as well as passing it to the app. A server action POST therefore gets its own `content-type`, `next-action` and `accept` headers echoed back on the response, along with the `Content-Security-Policy` and `x-nonce` the proxy adds.

Expected behaviour:

- The headers the proxy builds (including `x-nonce`) are passed to the app as request headers only, in every environment.
- The response does not carry the request's `content-type`, `next-action` or `accept`, nor the `Content-Security-Policy` or `x-nonce` headers.
""",
    ),
}

EVAL_TS = """import {{ execSync }} from "node:child_process";
import {{ mkdirSync, readFileSync, writeFileSync }} from "node:fs";
import {{ dirname, relative, resolve }} from "node:path";
import {{ beforeAll, expect, test }} from "vitest";

// Hidden tests from the upstream fix ({commit}), run with the package's own
// vitest config, unit project only (browser tests need Playwright).
const PKG = {pkg};
const files: Record<string, string> = {files};
const hidden = new Set(Object.keys(files).map((path) => relative(PKG, path)));
const env = {{ ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }};

function run(command: string, cwd = "."): string {{
  return execSync(command, {{ cwd, encoding: "utf8", env, stdio: "pipe", timeout: 600_000 }});
}}

// Per-test results of the unit project, keyed "<file> > <full name>".
function unitResults(): Map<string, string> {{
  const out = `/tmp/vitest-${{process.pid}}-${{Date.now()}}.json`;
  try {{
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false --reporter=json --outputFile=${{out}}`, PKG);
  }} catch {{}}
  const report = JSON.parse(readFileSync(out, "utf8")) as {{
    testResults: {{ name: string; assertionResults: {{ fullName: string; status: string }}[] }}[];
  }};
  const results = new Map<string, string>();
  for (const file of report.testResults) {{
    const path = relative(resolve(PKG), file.name);
    for (const test of file.assertionResults) results.set(`${{path}} > ${{test.fullName}}`, test.status);
  }}
  return results;
}}

// Pass-to-pass baseline: which unit tests pass on the untouched starter in
// this sandbox. Tests that cannot pass here (no Redis, unlicensed packages)
// are then not held against the agent.
let baseline = new Map<string, string>();
beforeAll(() => {{
  // __agent_eval__/ is gitignored, and naming an ignored path makes git stash fail.
  const ours = ["EVAL.ts", "vitest.config.ts"].map((path) => `':(exclude)${{path}}'`).join(" ");
  const dirty = run(`git status --porcelain -- . ${{ours}}`).trim() !== "";
  if (dirty) run(`git stash push --include-untracked -q -- . ${{ours}}`);
  try {{
    baseline = unitResults();
  }} finally {{
    if (dirty) run("git stash pop -q");
  }}
  for (const [path, content] of Object.entries(files)) {{
    mkdirSync(dirname(path), {{ recursive: true }});
    writeFileSync(path, content);
  }}
}}, 900_000);

test("upstream fix tests pass (fail-to-pass)", () => {{
  try {{
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false ${{{tests}}}`, PKG);
  }} catch (error) {{
    const e = error as {{ stdout?: string; stderr?: string }};
    throw new Error(`${{e.stdout ?? ""}}\\n${{e.stderr ?? ""}}`.slice(-6000));
  }}
}}, 600_000);

test("tests that passed before still pass (pass-to-pass)", () => {{
  expect(baseline.size).toBeGreaterThan(0);
  const after = unitResults();
  const broken = [...baseline]
    .filter(([key, status]) => status === "passed" && !hidden.has(key.split(" > ")[0]))
    .map(([key]) => key)
    .filter((key) => after.get(key) !== "passed");
  expect(broken).toEqual([]);
}}, 600_000);
"""


def git(*args: str) -> bytes:
    return subprocess.run(["git", "-C", str(REPO), *args], check=True, capture_output=True).stdout


for task, (short, prompt) in TASKS.items():
    commit = git("rev-parse", short).decode().strip()
    parent = git("rev-parse", f"{commit}^").decode().strip()
    out = EVALS / task
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    tarfile.open(fileobj=io.BytesIO(git("archive", parent)), mode="r:").extractall(out, filter="data")
    (out / "pnpm-lock.yaml").rename(out / "pnpm-lock.eval.yaml")
    # agent-eval rejects a fixture whose root package.json is not an ES module.
    # Only .mjs and .ts files sit at this repo's root, so this changes nothing.
    pkg_json = out / "package.json"
    manifest = json.loads(pkg_json.read_text())
    if manifest.get("type") != "module":
        manifest = {"name": manifest.get("name"), "type": "module", **manifest}
        pkg_json.write_text(json.dumps(manifest, indent=2) + "\n")
    changed = git("show", "--name-only", "--format=", commit).decode().split()
    tests = [f for f in changed if f.endswith((".test.ts", ".test.tsx", ".spec.ts"))]
    pkg = "/".join(tests[0].split("/")[:2])
    contents = {f: git("cat-file", "-p", f"{commit}:{f}").decode() for f in tests}
    rel = " ".join(f'"{f[len(pkg) + 1:]}"' for f in tests)
    (out / "PROMPT.md").write_text(prompt)
    (out / "EVAL.ts").write_text(
        EVAL_TS.format(commit=commit, files=json.dumps(contents, indent=2), pkg=json.dumps(pkg), tests=json.dumps(rel))
    )
    print(task, parent[:9], pkg, tests)
