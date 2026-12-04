import { type Agent, getAgent, registerAgent } from "@vercel/agent-eval";
// Not in the package's public exports; imported by path so this agent reuses
// the built-in orchestration and changes only the install steps.
import { runWithDefinition } from "../node_modules/@vercel/agent-eval/dist/lib/agents/plugin/orchestrator.js";

export const PNPM_CLAUDE_CODE = "pnpm/claude-code";
const PNPM_DEFAULT = "12.4.0";

// agent-eval never uploads pnpm-lock.yaml, so fixtures ship it under this name.
// The first install step moves it into place and folds it into the git
// baseline, so the agent sees the repo as it really is and the lockfile is not
// counted as an agent change.
export const LOCKFILE = "pnpm-lock.eval.yaml";

const base = getAgent("vercel-ai-gateway/claude-code");
if (!base.definition)
  throw new Error("built-in Claude Code agent has no definition");

const definition = {
  ...base.definition,
  name: PNPM_CLAUDE_CODE,
  displayName: "Claude Code (AI Gateway, pnpm)",
  install(options: Parameters<NonNullable<Agent["definition"]>["install"]>[0]) {
    const cli =
      (options.agentOptions?.cliPackage as string | undefined) ??
      "@anthropic-ai/claude-code";
    return [
      {
        kind: "shell",
        script: `if [ -f ${LOCKFILE} ]; then mv ${LOCKFILE} pnpm-lock.yaml && git add -A && git commit -q --amend --no-edit; fi`,
        errorPrefix: "lockfile restore failed",
        errorBody: "last10",
        scope: "project",
      },
      // The repo's devEngines asks for pnpm, so npm refuses to run in it.
      // agent-eval itself validates with `npx vitest`; force lets that through.
      {
        kind: "shell",
        script: "echo force=true >> ~/.npmrc",
        errorPrefix: "npmrc write failed",
        errorBody: "stderr",
        scope: "project",
      },
      // The pnpm version the repo pins in devEngines, else a known-good default.
      {
        kind: "shell",
        script: `npm install -g "pnpm@$(node -p "require('./package.json').devEngines?.packageManager?.version ?? '${PNPM_DEFAULT}'")"`,
        errorPrefix: "pnpm install failed",
        errorBody: "last10",
        scope: "project",
      },
      {
        kind: "command",
        cmd: "pnpm",
        args: ["install", "--frozen-lockfile"],
        retryOnce: true,
        errorPrefix: "pnpm install --frozen-lockfile failed",
        errorBody: "last10",
        scope: "project",
      },
      {
        kind: "command",
        cmd: "npm",
        args: ["install", "-g", cli],
        errorPrefix: "Claude Code install failed",
        errorBody: "stderr",
      },
    ];
  },
} satisfies NonNullable<Agent["definition"]>;

registerAgent({
  ...base,
  name: definition.name,
  displayName: definition.displayName,
  run: (fixturePath, options) =>
    runWithDefinition(definition, fixturePath, options),
  definition,
});
