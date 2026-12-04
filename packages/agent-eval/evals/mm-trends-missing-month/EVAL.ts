import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { beforeAll, expect, test } from "vitest";

// Hidden tests from the upstream fix (b3e13e1e8dd929f6b625598fecc0b530b962ba30), run with the package's own
// vitest config, unit project only (browser tests need Playwright).
const PKG = "apps/web";
const files: Record<string, string> = {
  "apps/web/src/queries/posts/trends.test.ts": "import type { SelectPost } from \"@motormetrics/database/schema\";\nimport { getPqpRates } from \"@web/queries/coe/pqp/rates\";\nimport { getPostTrends } from \"@web/queries/posts/trends\";\nimport type { Pqp } from \"@web/types/coe\";\nimport { beforeEach, describe, expect, it, vi } from \"vitest\";\n\nvi.mock(\"@web/queries/coe/pqp/rates\", () => ({ getPqpRates: vi.fn() }));\nvi.mock(\"@web/queries/coe/historical-results\", () => ({\n  getCoeResults: vi.fn(),\n}));\nvi.mock(\"@web/queries/cars/monthly-registrations\", () => ({\n  getMonthlyRegistrationTotals: vi.fn(),\n  getMonthlyRegistrationTotalsByFuelType: vi.fn(),\n}));\nvi.mock(\"@web/queries/deregistrations/all\", () => ({\n  getDeregistrations: vi.fn(),\n}));\n\nconst post = { dataType: \"pqp\", id: \"post-1\", month: \"2026-03\" } as SelectPost;\n\nconst rates = (categoryA: number, categoryB?: number) =>\n  ({\n    \"Category A\": categoryA,\n    ...(categoryB === undefined ? {} : { \"Category B\": categoryB }),\n  }) as Pqp.Rates;\n\ndescribe(\"getPostTrends\", () => {\n  beforeEach(() => {\n    vi.clearAllMocks();\n  });\n\n  it(\"should chart Category A and B on the same months\", async () => {\n    vi.mocked(getPqpRates).mockResolvedValue({\n      \"2026-02\": rates(100_000, 120_000),\n      \"2026-03\": rates(101_000, 121_000),\n    });\n\n    const trends = await getPostTrends([post]);\n\n    expect(trends[\"post-1\"]).toEqual({\n      caption: \"Category A and B PQP, 2 months to March 2026.\",\n      second: { labels: [\"Cat A\", \"Cat B\"], values: [120_000, 121_000] },\n      values: [100_000, 101_000],\n    });\n  });\n\n  it(\"should leave out a month that has no Category B figure\", async () => {\n    vi.mocked(getPqpRates).mockResolvedValue({\n      \"2026-01\": rates(99_000),\n      \"2026-02\": rates(100_000, 120_000),\n      \"2026-03\": rates(101_000, 121_000),\n    });\n\n    const trends = await getPostTrends([post]);\n\n    expect(trends[\"post-1\"].values).toEqual([100_000, 101_000]);\n    expect(trends[\"post-1\"].second?.values).toEqual([120_000, 121_000]);\n  });\n});\n"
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
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false ${"\"src/queries/posts/trends.test.ts\""}`, PKG);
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
