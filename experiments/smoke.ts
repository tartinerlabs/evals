import type { Experiment, Setup } from "../src/config.ts";

const image = "node:26.14.0-bookworm-slim";

function fixture(id: string, implementation: string): Setup {
  return {
    id,
    image,
    provider: "local",
    model: "scripted-fixture",
    harness: "scripted-fixture",
    harnessVersion: "1",
    reasoning: "none",
    command: [
      "sh",
      "-ec",
      "cat >/dev/null; cat > /submission/solution.patch <<PATCH\ndiff --git a/total.mjs b/total.mjs\n--- a/total.mjs\n+++ b/total.mjs\n@@ -1,3 +1,3 @@\n export function total(values) {\n-  return values.length;\n+  return $1;\n }\nPATCH",
      "fixture",
      implementation,
    ],
  };
}

export default {
  id: "smoke",
  repeats: 2,
  tasks: [
    {
      id: "array-total",
      version: "1",
      category: "bug-fix",
      difficulty: "introductory",
      prompt:
        "Fix total(values) so it returns the sum of the supplied numbers.",
      starter: { fixture: "datasets/smoke/v1/starter" },
      acceptanceCriteria: [
        "Sum positive and negative values and return zero for an empty list.",
      ],
      timeoutMs: 15_000,
      verifier: {
        version: "1",
        directory: "datasets/smoke/v1/checks",
        image,
        timeoutMs: 15_000,
        checks: [
          { id: "unit", command: ["node", "--test", "/checks/total.test.mjs"] },
        ],
      },
    },
  ],
  setups: [
    fixture("passes", "values.reduce((sum, value) => sum + value, 0)"),
    fixture("fails", "0"),
  ],
} satisfies Experiment;
