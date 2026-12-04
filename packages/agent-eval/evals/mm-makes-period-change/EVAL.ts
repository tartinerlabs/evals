import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { beforeAll, expect, test } from "vitest";

// Hidden tests from the upstream fix (01d21b508a439581d8452cb6ff097fd42c6aa02e), run with the package's own
// vitest config, unit project only (browser tests need Playwright).
const PKG = "apps/web";
const files: Record<string, string> = {
  "apps/web/src/app/(main)/(dashboard)/cars/makes/components/make-rows.test.ts": "import {\n  buildTotalsFromFuelRows,\n  buildTotalsFromStats,\n  finaliseRows,\n  matchesFuelFilter,\n  priorWindow,\n  rollingMonths,\n  selectElectricOnlyMakes,\n} from \"@web/app/(main)/(dashboard)/cars/makes/components/make-rows\";\nimport { describe, expect, it } from \"vitest\";\n\nconst stats = [\n  {\n    make: \"TOYOTA\",\n    count: 1000,\n    share: 50,\n    trend: [{ value: 60 }, { value: 40 }],\n    yoyChange: 25,\n  },\n  {\n    make: \"BYD\",\n    count: 600,\n    share: 30,\n    trend: [{ value: 20 }, { value: 30 }],\n    yoyChange: null,\n  },\n  {\n    make: \"SAAB\",\n    count: 0,\n    share: 0,\n    trend: [],\n    yoyChange: null,\n  },\n];\n\ndescribe(\"rollingMonths\", () => {\n  it(\"returns the twelve months ending at the given month, oldest first\", () => {\n    const months = rollingMonths(\"2025-03\");\n\n    expect(months).toHaveLength(12);\n    expect(months[0]).toBe(\"2024-04\");\n    expect(months.at(-1)).toBe(\"2025-03\");\n  });\n});\n\ndescribe(\"priorWindow\", () => {\n  it(\"compares each range with the same period a year earlier\", () => {\n    expect(priorWindow(\"2025-03\", \"month\")).toEqual({\n      end: \"2024-03\",\n      start: \"2024-03\",\n    });\n    expect(priorWindow(\"2025-03\", \"ytd\")).toEqual({\n      end: \"2024-03\",\n      start: \"2024-01\",\n    });\n    expect(priorWindow(\"2025-03\", \"12m\")).toEqual({\n      end: \"2024-03\",\n      start: \"2023-04\",\n    });\n  });\n});\n\ndescribe(\"buildTotalsFromStats\", () => {\n  it(\"uses the year-to-date count for the ytd range\", () => {\n    const totals = buildTotalsFromStats(stats, \"ytd\", {});\n\n    expect(totals[0]).toMatchObject({ count: 1000, make: \"TOYOTA\" });\n  });\n\n  it(\"sums the rolling trend for the twelve-month range\", () => {\n    const totals = buildTotalsFromStats(stats, \"12m\", {});\n\n    expect(totals[0].count).toBe(100);\n    expect(totals[1].count).toBe(50);\n  });\n\n  it(\"takes the supplied per-month counts for the month range\", () => {\n    const totals = buildTotalsFromStats(stats, \"month\", { TOYOTA: 88 });\n\n    expect(totals[0].count).toBe(88);\n    // A make with no registrations that month falls to zero rather than\n    // borrowing the last value of its trend.\n    expect(totals[1].count).toBe(0);\n  });\n\n  it(\"carries the year-on-year change through unchanged\", () => {\n    const totals = buildTotalsFromStats(stats, \"ytd\", {});\n\n    expect(totals[0].yoyChange).toBe(25);\n    expect(totals[1].yoyChange).toBeNull();\n  });\n\n  it(\"measures the month range against the prior-period counts\", () => {\n    const totals = buildTotalsFromStats(\n      stats,\n      \"month\",\n      { BYD: 30, TOYOTA: 88 },\n      { BYD: 20, TOYOTA: 110 },\n    );\n\n    expect(totals[0].yoyChange).toBe(-20);\n    expect(totals[1].yoyChange).toBe(50);\n  });\n\n  it(\"measures the twelve-month range against the prior-period counts\", () => {\n    const totals = buildTotalsFromStats(stats, \"12m\", {}, { TOYOTA: 80 });\n\n    expect(totals[0].yoyChange).toBe(25);\n    // No prior-period registrations: no change rather than the ytd figure.\n    expect(totals[1].yoyChange).toBeNull();\n  });\n});\n\ndescribe(\"matchesFuelFilter\", () => {\n  it(\"should match an exact fuel type for the petrol and electric tabs\", () => {\n    expect(matchesFuelFilter(\"Petrol\", \"Petrol\")).toBe(true);\n    expect(matchesFuelFilter(\"Petrol\", \"Petrol-Electric\")).toBe(false);\n    expect(matchesFuelFilter(\"Electric\", \"Electric\")).toBe(true);\n  });\n\n  it(\"should match every hybrid variant for the hybrid tab\", () => {\n    expect(matchesFuelFilter(\"Hybrid\", \"Petrol-Electric\")).toBe(true);\n    expect(matchesFuelFilter(\"Hybrid\", \"Petrol-Electric (Plug-In)\")).toBe(true);\n    expect(matchesFuelFilter(\"Hybrid\", \"Diesel-Electric\")).toBe(true);\n    expect(matchesFuelFilter(\"Hybrid\", \"Electric\")).toBe(false);\n  });\n});\n\ndescribe(\"buildTotalsFromFuelRows\", () => {\n  const isElectric = (fuelType: string) => fuelType === \"Electric\";\n  const rows = [\n    // Inside the prior-year comparison window (Jan\u2013Feb 2024).\n    { count: 10, fuelType: \"Electric\", make: \"BYD\", month: \"2024-02\" },\n    // Later in 2024: outside that window, inside the rolling 12 months.\n    { count: 7, fuelType: \"Electric\", make: \"BYD\", month: \"2024-11\" },\n    { count: 20, fuelType: \"Electric\", make: \"BYD\", month: \"2025-01\" },\n    { count: 30, fuelType: \"Electric\", make: \"BYD\", month: \"2025-02\" },\n    // Returned by the same wildcard query but a different fuel type.\n    {\n      count: 99,\n      fuelType: \"Electric (Plug-In)\",\n      make: \"BYD\",\n      month: \"2025-02\",\n    },\n    { count: 5, fuelType: \"Electric\", make: \"TESLA\", month: \"2025-02\" },\n  ];\n\n  it(\"should ignore rows whose fuel type only matched the sql wildcard\", () => {\n    const totals = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"ytd\");\n    const byd = totals.find((item) => item.make === \"BYD\");\n\n    expect(byd?.count).toBe(50);\n  });\n\n  it(\"computes each range from the same rows\", () => {\n    const month = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"month\");\n    const rolling = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"12m\");\n\n    expect(month.find((item) => item.make === \"BYD\")?.count).toBe(30);\n    expect(rolling.find((item) => item.make === \"BYD\")?.count).toBe(57);\n  });\n\n  it(\"aligns the trend to the twelve months ending at the latest month\", () => {\n    const [byd] = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"ytd\");\n\n    expect(byd.trend).toHaveLength(12);\n    expect(byd.trend.at(-1)).toBe(30);\n    expect(byd.trend.at(-2)).toBe(20);\n  });\n\n  it(\"compares against the same months a year earlier, not the whole year\", () => {\n    const totals = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"ytd\");\n\n    // Jan\u2013Feb 2025 is 50 against Jan\u2013Feb 2024 of 10. Counting all of 2024\n    // would fold in the November 7 and understate this as +194%.\n    expect(totals.find((item) => item.make === \"BYD\")?.yoyChange).toBe(400);\n  });\n\n  it(\"measures the month and twelve-month ranges against a year earlier\", () => {\n    const month = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"month\");\n    const rolling = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"12m\");\n\n    // February 2025 is 30 against February 2024 of 10.\n    expect(month.find((item) => item.make === \"BYD\")?.yoyChange).toBe(200);\n    // March 2024 to February 2025 is 57 against March 2023 to February 2024\n    // of 10.\n    expect(rolling.find((item) => item.make === \"BYD\")?.yoyChange).toBe(470);\n  });\n\n  it(\"reports no change when the make has no prior-year registrations\", () => {\n    const totals = buildTotalsFromFuelRows(rows, isElectric, \"2025-02\", \"ytd\");\n\n    expect(totals.find((item) => item.make === \"TESLA\")?.yoyChange).toBeNull();\n  });\n});\n\ndescribe(\"finaliseRows\", () => {\n  const totals = [\n    { count: 200, make: \"BYD\", trend: [], yoyChange: 5 },\n    { count: 800, make: \"TOYOTA\", trend: [], yoyChange: null },\n    { count: 0, make: \"SAAB\", trend: [], yoyChange: null },\n  ];\n\n  it(\"ranks by count and drops makes with nothing registered\", () => {\n    const rows = finaliseRows(totals);\n\n    expect(rows.map((row) => row.make)).toEqual([\"TOYOTA\", \"BYD\"]);\n    expect(rows.map((row) => row.rank)).toEqual([1, 2]);\n  });\n\n  it(\"shares each make out of the visible total\", () => {\n    const rows = finaliseRows(totals);\n\n    expect(rows[0].share).toBe(80);\n    expect(rows[1].share).toBe(20);\n  });\n\n  it(\"attaches a logo url by slug when one exists\", () => {\n    const rows = finaliseRows(totals, { toyota: \"https://x/toyota.png\" });\n\n    expect(rows[0].logoUrl).toBe(\"https://x/toyota.png\");\n    expect(rows[1].logoUrl).toBeNull();\n  });\n});\n\ndescribe(\"selectElectricOnlyMakes\", () => {\n  it(\"keeps only makes whose whole year is battery-electric\", () => {\n    const summary = selectElectricOnlyMakes(\n      stats,\n      new Map([\n        [\"TOYOTA\", 400],\n        [\"BYD\", 600],\n      ]),\n    );\n\n    expect(summary.makes.map((make) => make.make)).toEqual([\"BYD\"]);\n  });\n\n  it(\"reports their combined share of all registrations\", () => {\n    const summary = selectElectricOnlyMakes(stats, new Map([[\"BYD\", 600]]));\n\n    expect(summary.sharePercent).toBeCloseTo(37.5);\n  });\n\n  it(\"reports a zero share when no make is electric-only\", () => {\n    const summary = selectElectricOnlyMakes(stats, new Map());\n\n    expect(summary.makes).toEqual([]);\n    expect(summary.sharePercent).toBe(0);\n  });\n});\n"
};
const hidden = new Set(Object.keys(files).map((path) => relative(PKG, path)));
const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };

function run(command: string, cwd = "."): string {
  return execSync(command, { cwd, encoding: "utf8", env, stdio: "pipe", timeout: 600_000 });
}

// Per-test results of the unit project, keyed "<file> > <full name>".
function unitResults(): Map<string, string> {
  const out = `/tmp/vitest-${process.pid}-${Date.now()}.json`;
  try {
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false --reporter=json --outputFile=${out}`, PKG);
  } catch {}
  const report = JSON.parse(readFileSync(out, "utf8")) as {
    testResults: { name: string; assertionResults: { fullName: string; status: string }[] }[];
  };
  const results = new Map<string, string>();
  for (const file of report.testResults) {
    const path = relative(resolve(PKG), file.name);
    for (const test of file.assertionResults) results.set(`${path} > ${test.fullName}`, test.status);
  }
  return results;
}

// Pass-to-pass baseline: which unit tests pass on the untouched starter in
// this sandbox. Tests that cannot pass here (no Redis, unlicensed packages)
// are then not held against the agent.
let baseline = new Map<string, string>();
beforeAll(() => {
  // __agent_eval__/ is gitignored, and naming an ignored path makes git stash fail.
  const ours = ["EVAL.ts", "vitest.config.ts"].map((path) => `':(exclude)${path}'`).join(" ");
  const dirty = run(`git status --porcelain -- . ${ours}`).trim() !== "";
  if (dirty) run(`git stash push --include-untracked -q -- . ${ours}`);
  try {
    baseline = unitResults();
  } finally {
    if (dirty) run("git stash pop -q");
  }
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}, 900_000);

test("upstream fix tests pass (fail-to-pass)", () => {
  try {
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false ${"\"src/app/(main)/(dashboard)/cars/makes/components/make-rows.test.ts\""}`, PKG);
  } catch (error) {
    const e = error as { stdout?: string; stderr?: string };
    throw new Error(`${e.stdout ?? ""}\n${e.stderr ?? ""}`.slice(-6000));
  }
}, 600_000);

test("tests that passed before still pass (pass-to-pass)", () => {
  expect(baseline.size).toBeGreaterThan(0);
  const after = unitResults();
  const broken = [...baseline]
    .filter(([key, status]) => status === "passed" && !hidden.has(key.split(" > ")[0]))
    .map(([key]) => key)
    .filter((key) => after.get(key) !== "passed");
  expect(broken).toEqual([]);
}, 600_000);
