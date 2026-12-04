import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ExperimentConfig } from "@vercel/agent-eval";
import { gatewayCost } from "./gateway-cost.ts";
import { PNPM_CLAUDE_CODE } from "./pnpm-claude-code.ts";

type Sandbox = Parameters<NonNullable<ExperimentConfig["setup"]>>[0];

const CLAUDE_CODE = "@anthropic-ai/claude-code@2.1.333";

export const base = {
  agent: PNPM_CLAUDE_CODE,
  model: "claude-haiku-5-5",
  runs: 3,
  earlyExit: false,
  sandbox: "vercel",
  timeout: 1200,
  copyFiles: "changed",
  agentOptions: { cliPackage: CLAUDE_CODE },
  onRunComplete: gatewayCost,
  // agent-eval starts every attempt at once; Vercel Sandbox allows 10 at a
  // time on this plan, so batch by task with EVALS=<name,...>.
  evals: process.env.EVALS?.split(",") ?? "*",
} satisfies ExperimentConfig;

async function sh(sandbox: Sandbox, command: string): Promise<void> {
  const result = await sandbox.runCommand("sh", ["-c", command]);
  if (result.exitCode !== 0) {
    throw new Error(`setup failed: ${command}\n${result.stderr.slice(-2000)}`);
  }
}

// The user's Claude Code config: global rules, the quality and tooling skill
// plugins, and the package-manager mod.
export async function mine(sandbox: Sandbox): Promise<void> {
  const rules = join(homedir(), ".claude", "rules");
  await sh(sandbox, "mkdir -p ~/.claude/rules");
  for (const name of readdirSync(rules).filter((f) => f.endsWith(".md"))) {
    const b64 = readFileSync(join(rules, name)).toString("base64");
    await sh(sandbox, `echo ${b64} | base64 -d > ~/.claude/rules/${name}`);
  }
  const claude = `cd ~ && npx -y ${CLAUDE_CODE} plugin`;
  await sh(sandbox, `${claude} marketplace add tartinerlabs/skills`);
  await sh(sandbox, `${claude} marketplace add tartinerlabs/claude-code-mods`);
  for (const plugin of [
    "quality@tartinerlabs",
    "tooling@tartinerlabs",
    "package-manager@tartinerlabs-mods",
  ]) {
    await sh(sandbox, `${claude} install ${plugin}`);
  }
  await sh(sandbox, `${claude} list`);
}
