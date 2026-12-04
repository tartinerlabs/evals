import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { beforeAll, expect, test } from "vitest";

// Hidden tests from the upstream fix (df91d12c5d3df3f63d8a88bfe0bce6d5640b55e2), run with the package's own
// vitest config, unit project only (browser tests need Playwright).
const PKG = "apps/web";
const files: Record<string, string> = {
  "apps/web/src/__tests__/proxy.test.ts": "import { NextRequest } from \"next/server\";\nimport { describe, expect, it, vi } from \"vitest\";\n\nvi.mock(\"@upstash/redis\", () => ({\n  Redis: { fromEnv: vi.fn() },\n}));\n\nvi.mock(\"@upstash/ratelimit\", () => ({\n  Ratelimit: class {\n    static slidingWindow = vi.fn();\n    limit = vi.fn();\n  },\n}));\n\nvi.mock(\"@web/app/admin/lib/auth\", () => ({\n  auth: { api: { getSession: vi.fn() } },\n}));\n\nvi.mock(\"next/headers\", () => ({\n  headers: vi.fn(),\n}));\n\nfunction makeServerActionRequest() {\n  return new NextRequest(\"http://localhost/blog/example\", {\n    method: \"POST\",\n    headers: {\n      accept: \"text/x-component\",\n      \"content-type\": \"text/plain;charset=UTF-8\",\n      \"next-action\": \"abc123\",\n    },\n  });\n}\n\ndescribe(\"proxy\", () => {\n  it(\"should not echo request headers onto the response\", async () => {\n    const { proxy } = await import(\"@web/proxy\");\n\n    const response = await proxy(makeServerActionRequest());\n\n    expect(response.headers.get(\"content-type\")).toBeNull();\n    expect(response.headers.get(\"next-action\")).toBeNull();\n    expect(response.headers.get(\"accept\")).toBeNull();\n    expect(response.headers.get(\"Content-Security-Policy\")).toBeNull();\n  });\n\n  it(\"should forward x-nonce to the app via the request headers\", async () => {\n    const { proxy } = await import(\"@web/proxy\");\n\n    const response = await proxy(makeServerActionRequest());\n\n    expect(response.headers.get(\"x-middleware-request-x-nonce\")).toBeTruthy();\n    expect(response.headers.get(\"x-nonce\")).toBeNull();\n  });\n});\n"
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
    run(`node node_modules/vitest/vitest.mjs run --project unit --coverage.enabled=false ${"\"src/__tests__/proxy.test.ts\""}`, PKG);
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
