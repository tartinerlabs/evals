import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { Record } from "./config.ts";
import {
  createRun,
  dropPValue,
  listRecords,
  outcome,
  passAt1,
  protocol,
  regressions,
  runDirectory,
  saveRecord,
  setupChanges,
  strip,
} from "./history.ts";

test("two attempts remain readable and an existing ID cannot be reused", async () => {
  const root = await mkdtemp(join(tmpdir(), "tartiner-evals-history-"));
  const firstId = "5e238428-032f-4bd8-a3da-ac03ef09cc68";
  const secondId = "644c355b-30ee-460b-a42e-a78db4bf8743";
  try {
    await saveRecord(await createRun(root, firstId), { status: "pass" });
    const firstFile = join(runDirectory(root, firstId), "run.json");
    const original = await readFile(firstFile, "utf8");
    await saveRecord(await createRun(root, secondId), { status: "fail" });
    await expect(createRun(root, firstId)).rejects.toMatchObject({
      code: "EEXIST",
    });
    expect(await readFile(firstFile, "utf8")).toBe(original);
    expect(await listRecords(root)).toHaveLength(2);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("correctness requires at least one passing check and no failed checks", () => {
  expect(outcome([true, true])).toBe("pass");
  expect(outcome([true, false])).toBe("fail");
  expect(outcome([])).toBe("fail");
});

test("history accepts run IDs without allowing path traversal", () => {
  expect(() => runDirectory(".", "../secret")).toThrow("Invalid run ID");
});

test("pass@1 averages per-task pass rates and ignores errors", () => {
  const attempt = (id: string, status: string) => ({ task: { id }, status });
  expect(
    passAt1([
      attempt("a", "pass"),
      attempt("a", "pass"),
      attempt("b", "pass"),
      attempt("b", "fail"),
      attempt("b", "error"),
      attempt("c", "error"),
    ]),
  ).toEqual({ rate: 0.75, scoredTasks: 2, tasks: 3 });
  expect(passAt1([attempt("a", "running")]).rate).toBeUndefined();
});

test("regressions flag only drops unlikely to be noise", () => {
  const attempt = (setup: string, task: string, status: string) => ({
    setup: { id: setup },
    task: { id: task },
    status,
  });
  const many = (setup: string, task: string, pass: number, fail: number) => [
    ...Array.from({ length: pass }, () => attempt(setup, task, "pass")),
    ...Array.from({ length: fail }, () => attempt(setup, task, "fail")),
  ];
  const baseline = [
    ...many("x", "a", 10, 0),
    ...many("x", "b", 10, 0),
    ...many("y", "a", 0, 10),
    ...many("gone", "a", 10, 0),
  ];
  expect(regressions(baseline, baseline)).toEqual([]);
  // One unlucky attempt in ten is noise, not a regression.
  expect(
    regressions(baseline, [...many("x", "a", 10, 0), ...many("x", "b", 9, 1)]),
  ).toEqual([]);
  // Every attempt erroring leaves nothing to score, which is always flagged.
  expect(
    regressions(baseline, [
      ...many("x", "a", 10, 0),
      ...Array.from({ length: 10 }, () => attempt("x", "b", "error")),
      ...many("y", "a", 10, 0),
      ...many("new", "a", 0, 10),
    ]),
  ).toEqual(["x / b: 100.0% → unavailable"]);
  expect(
    regressions(baseline, [...many("x", "a", 10, 0), ...many("x", "b", 0, 10)]),
  ).toEqual([
    "x: pass@1 100.0% → 50.0% (p=0.000)",
    "x / b: 100.0% → 0.0% (p=0.000)",
  ]);
});

test("the drop p-value matches a one-sided Fisher exact test", () => {
  expect(
    dropPValue({ pass: 2, scored: 2 }, { pass: 1, scored: 2 }),
  ).toBeCloseTo(0.5, 10);
  // 8/10 → 3/10: scipy.stats.fisher_exact([[3, 7], [8, 2]], "less") ≈ 0.0349.
  expect(
    dropPValue({ pass: 8, scored: 10 }, { pass: 3, scored: 10 }),
  ).toBeCloseTo(0.0349, 4);
  expect(
    dropPValue({ pass: 5, scored: 10 }, { pass: 5, scored: 10 }),
  ).toBeGreaterThan(0.5);
});

test("setupChanges names setups whose model, level, harness, or image moved", () => {
  const record = (
    id: string,
    setup: { model?: string; reasoning?: string; harnessVersion?: string },
    agentImage = "sha256:a",
  ) => ({
    agentImage,
    setup: {
      id,
      provider: "anthropic",
      model: "claude-opus-5-5",
      harness: "claude-code",
      harnessVersion: "1",
      reasoning: "medium",
      command: ["claude"] as const,
      ...setup,
    },
  });
  expect(
    setupChanges([record("opus", {}), record("opus", {}), record("other", {})]),
  ).toEqual([]);
  expect(
    setupChanges([
      record("opus", {}),
      record("opus", { reasoning: "high" }),
      record("sonnet", { model: "claude-sonnet-5-5" }),
      record(
        "sonnet",
        { model: "claude-sonnet-5-5", harnessVersion: "2" },
        "sha256:b",
      ),
    ]),
  ).toEqual(["opus (reasoning)", "sonnet (harnessVersion, image)"]);
});

test("strip hides prompt text but keeps protocols comparable", () => {
  const attempt = (prompt: string) =>
    ({
      prompt,
      starterHash: "s",
      verifierHash: "v",
      verifierImage: "i",
      runnerVersion: "2",
      task: {
        id: "t",
        version: "1",
        prompt,
        acceptanceCriteria: ["secret criterion"],
        timeoutMs: 1,
        verifier: { version: "1", timeoutMs: 1, checks: [] },
      },
    }) as unknown as Record;
  const a = strip(attempt("secret prompt"));
  const serialized = JSON.stringify(a);
  expect(serialized).not.toContain("secret");
  expect(a.prompt).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(protocol(a)).toBe(protocol(strip(attempt("secret prompt"))));
  expect(protocol(a)).not.toBe(protocol(strip(attempt("other prompt"))));
});

test("strip keeps older records without a top-level prompt comparable", () => {
  const current = {
    prompt: "secret prompt",
    starterHash: "s",
    verifierHash: "v",
    verifierImage: "i",
    runnerVersion: "2",
    task: {
      id: "t",
      version: "1",
      prompt: "secret prompt",
      acceptanceCriteria: [],
      timeoutMs: 1,
      verifier: { version: "1", timeoutMs: 1, checks: [] },
    },
  } as unknown as Record;
  const older = { ...current, prompt: undefined } as unknown as Record;
  expect(strip(older).prompt).toBeUndefined();
  expect(protocol(strip(older))).toBe(protocol(strip(current)));
});
