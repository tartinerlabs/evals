import type { Experiment, Setup } from "../src/config.ts";

const shared = {
  image: "my-harness:1",
  harness: "my-harness",
  harnessVersion: "1",
  command: ["/usr/local/bin/eval-harness", "my-harness", "--noninteractive"],
  network: "bridge",
} as const;

const setups = [
  {
    ...shared,
    id: "gemini-neon",
    provider: "google",
    model: "google/gemini-4-neon",
    reasoning: "high",
    env: ["AI_GATEWAY_API_KEY"],
  },
  {
    ...shared,
    id: "claude-opus",
    provider: "anthropic",
    model: "anthropic/claude-opus-5.5",
    reasoning: "high",
    env: ["AI_GATEWAY_API_KEY"],
  },
] satisfies Setup[];

export default {
  id: "my-first-issue",
  repeats: 3,
  setups,
  tasks: [
    {
      id: "my-first-issue",
      version: "1",
      category: "bug-fix",
      difficulty: "introductory",
      prompt: "Replace this with the original issue description.",
      acceptanceCriteria: [
        "Replace this with an observable expected behavior.",
      ],
      starter: {
        repository: "/absolute/path/to/repository",
        commit: "REPLACE_WITH_FULL_STARTING_COMMIT",
      },
      timeoutMs: 10 * 60_000,
      verifier: {
        version: "1",
        image: "my-verifier:1",
        directory: "/absolute/path/to/private-checks",
        timeoutMs: 60_000,
        checks: [{ id: "regression", command: ["/checks/verify.sh"] }],
      },
    },
  ],
} satisfies Experiment;
