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

export type Experiment = {
  id: string;
  repeats: number;
  tasks: readonly Task[];
  setups: readonly Setup[];
};
