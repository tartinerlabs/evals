import type { ProcessResult } from "./docker.ts";

export type Command = readonly [string, ...string[]];

export type Setup = {
  id: string;
  provider: string;
  model: string;
  harness: string;
  harnessVersion: string;
  reasoning: string;
  image: string;
  command: Command;
  network?: "none" | "bridge";
  env?: readonly string[];
};

export type Task = {
  id: string;
  version: string;
  category: string;
  difficulty: string;
  prompt: string;
  starter: { repository: string; commit: string } | { fixture: string };
  acceptanceCriteria: readonly string[];
  verifier: {
    version: string;
    directory: string;
    image: string;
    timeoutMs: number;
    checks: readonly { id: string; command: Command }[];
  };
  timeoutMs: number;
};

export type Runtime = "docker" | "sandbox";

export type Experiment = {
  id: string;
  repeats: number;
  // Where attempts run: the local Docker daemon (default) or Vercel Sandbox.
  runtime?: Runtime;
  tasks: readonly Task[];
  setups: readonly Setup[];
};

export type Usage = {
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  cost?: { usd: number; kind: "actual" | "estimated" };
  humanInterventions?: string[];
};

export type Status = "running" | "pass" | "fail" | "timeout" | "error";

export type Record = {
  id: string;
  experimentId: string;
  experimentRunId: string;
  type: "coding-agent";
  startedAt: string;
  finishedAt?: string;
  attempt: number;
  status: Status;
  task: Task;
  prompt: string;
  setup: Setup;
  runnerVersion: string;
  runtime?: Runtime;
  starterHash: string;
  verifierHash: string;
  agentImage: string;
  verifierImage: string;
  durationMs?: number;
  agent?: Omit<ProcessResult, "stdout" | "stderr">;
  assertions: {
    id: string;
    exitCode: number | null;
    durationMs: number;
    status: "pass" | "fail" | "timeout";
  }[];
  usage?: Usage;
  error?: string;
  artifacts: string[];
};
