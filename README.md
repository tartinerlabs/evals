# Tartiner Labs coding-agent evaluations

Compare the **model plus the harness you actually use**. An evaluation asks a repeatable question: given this issue and starting code, does this setup produce a patch that passes the same checks within the same budget?

An **experiment** specifies one or more tasks, the setups being compared, and the number of repeats. Every setup attempts every task. An experiment with several tasks works as a benchmark: its headline score is **pass@1**, the average over tasks of each task's pass rate, which estimates how often a single attempt by that setup solves a task. An **attempt** is one fresh execution of one setup. An **assertion** is the result of a deterministic verifier command, such as a regression suite, type check, or linter. An attempt passes when every configured check exits successfully. The logs retain the test runner's individual output. Timeouts and execution errors have their own statuses.

## First run

Requirements are macOS, Docker Desktop or another local Docker daemon, and Git. The workspace pins pnpm 12.25.1 and Node.js 26.14.0 in `package.json`. Run these commands from the project root.

```sh
pnpm install --frozen-lockfile
docker pull node:26.14.0-bookworm-slim
pnpm check
pnpm test
pnpm eval:smoke
pnpm eval:list
```

The pull downloads a public image. The smoke benchmark makes zero model API calls. It should record two passes and two intentional failures, then print an **experiment run ID**. Each row has its own **run ID**.

```sh
pnpm eval:compare <experiment-run-id>
pnpm eval:compare <experiment-run-id> <other-experiment-run-id>
pnpm eval:show <run-id>
pnpm --silent eval:export <run-id> > packages/runner/.eval-data/result.json
pnpm eval:promptfoo <run-id>
```

`eval:run` exits with status 1 for an execution error or timeout. A submitted patch that fails a check is a benchmark result, so a completed comparison can still exit successfully. The Promptfoo command replays already-scored outcomes through its local Echo provider and stores them in its own local SQLite database. The attempt archive is the source of truth. The replay uses status labels only, without sending prompts, patches, or logs to a provider.

## Run your own harness

1. Copy `packages/runner/experiments/agent.example.ts` to `packages/runner/experiments/agent.local.ts`. Experiment paths passed to `eval:run` are relative to `packages/runner/`. Edit the two setups to describe the actual model, harness build, and reasoning settings. Keep the same harness image and command when you want the harness behavior to be held constant. The template routes both setups through [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) with one `AI_GATEWAY_API_KEY`, using its model IDs: Gemini 4 Neon (`google/gemini-4-neon`) and Claude Opus 5.5 (`anthropic/claude-opus-5.5`). Use whatever model routing IDs your adapter actually needs.
2. Build a local Linux image containing your harness, its dependencies, Git, and an executable adapter. Give the image a versioned tag or use its immutable ID. The runner resolves tags to local image IDs before executing either setup. If your harness requires macOS or an interactive UI, it needs a different execution adapter.
3. Select a previously resolved issue. Set the full Git commit from before the fix, the issue prompt, the timeout, and the acceptance criteria. The runner exports the committed files with `git archive` and creates a fresh repository for each agent. Original history, uncommitted files, and submodule contents are absent. Use a suitable committed snapshot for tasks whose baseline depends on submodules or Git LFS.
4. Write executable verifier checks in the private checks directory. Keep the reference patch and hidden tests out of the starting snapshot and harness image. Build a verifier image containing the needed test dependencies. The verifier sees `/checks` and the patched source at `/workspace`, both read-only, with networking disabled. Use `/tmp` for build output and preinstall dependencies in the verifier image where possible. Commands run from `/workspace`. A regression suite should fail on the original snapshot and pass with the known fix before you use it to compare agents.
5. Put the credentials for your harness in a local `.env` or export them in your terminal. Only the names listed in each setup's `env` are passed through. Run `pnpm eval:run experiments/agent.local.ts` when you are ready to incur API charges.

### Adapter contract

The adapter reads the issue prompt and public acceptance criteria from standard input, runs from `/workspace`, and receives `EVAL_MODEL` and `EVAL_REASONING`. Use a noninteractive invocation of your harness and map these values to its actual configuration. The included [patch adapter](packages/runner/scripts/capture-patch.sh) forwards standard input to your command and captures tracked, new, and binary changes in `/submission/solution.patch`. An empty patch represents no changes. Copy the adapter into your harness image, adjusting the source path to your Docker build context.

```dockerfile
COPY --chmod=755 packages/runner/scripts/capture-patch.sh /usr/local/bin/eval-harness
```

Set each setup's `command` to the adapter path followed by the harness executable and its arguments. If your harness expects model flags or the prompt as an argument, give the adapter a small launcher that translates its environment and standard input. Pin the launcher and its configuration in the image.

### Routing through AI Gateway

Point the harness at the gateway inside the setup's `command`, so the route is recorded with the setup. Forward `AI_GATEWAY_API_KEY` in `env`, or `VERCEL_OIDC_TOKEN` in its place: in a linked project (`vercel link`), `vercel env pull` writes that short-lived token to `.env.local`, which `eval:run` also loads. Pull it again when it expires. The key is expanded inside the container and never written to the record. Claude Code with a Claude subscription keeps `CLAUDE_CODE_OAUTH_TOKEN` and adds the gateway key as a header:

```ts
env: ["CLAUDE_CODE_OAUTH_TOKEN", "AI_GATEWAY_API_KEY"],
command: [
  "/usr/local/bin/eval-harness",
  "sh",
  "-ec",
  'export ANTHROPIC_BASE_URL=https://ai-gateway.vercel.sh/claude-code ANTHROPIC_CUSTOM_HEADERS="x-ai-gateway-api-key: Bearer $AI_GATEWAY_API_KEY"; exec claude --print "$(cat)" --model "$EVAL_MODEL" --effort "$EVAL_REASONING" --permission-mode acceptEdits',
],
```

To bill through the gateway instead, set `ANTHROPIC_AUTH_TOKEN="$AI_GATEWAY_API_KEY"` and `ANTHROPIC_API_KEY=` in that export and drop the OAuth token. Harnesses that speak the OpenAI API use `https://ai-gateway.vercel.sh/v1` as their base URL. The gateway can serve one model from several providers; pin the provider where your harness lets you send `providerOptions.gateway.only`, and keep gateway and direct setups distinct when the difference matters to a comparison.

The adapter can also write `/submission/metrics.json` with any available fields:

```json
{
  "inputTokens": 1200,
  "outputTokens": 340,
  "reasoningTokens": 200,
  "cost": { "usd": 0.013, "kind": "estimated" },
  "humanInterventions": []
}
```

Use `actual` only for billing-backed values. Omit unavailable fields. Usage comes from the adapter, so preserve which provider accounting fields it uses, including whether output counts already include reasoning. For estimated costs, record the pricing source and date in your adapter configuration or harness version notes.

The benchmark mounts a fresh writable agent checkout and submission directory. The harness sees only those host mounts. In a live setup, bridge networking allows the agent to reach its provider and other network destinations. Supply scoped credentials and use a benchmark-safe harness configuration. The verifier gets no harness credentials, never mounts the submission directory, and applies the patch to a separate copy. Use trusted verifier commands and treat candidate code as untrusted when designing tests.

## Running in Vercel Sandbox

Set `runtime: "sandbox"` on an experiment to run each agent and verifier command in its own [Vercel Sandbox](https://vercel.com/docs/sandbox) microVM instead of the local Docker daemon. Everything else, including scoring and history, stays the same.

1. Link the project (`vercel link`) and run `vercel env pull` so `.env.local` holds `VERCEL_OIDC_TOKEN`, which the SDK uses to authenticate. The token expires after 12 hours. `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, and `VERCEL_PROJECT_ID` work in its place.
2. Push the harness and verifier images to Vercel Container Registry with `vercel vcr build docker . <name>:<tag> --push`, building for `linux/amd64`. Reference each by digest (`<name>@sha256:<digest>`), so the record names the exact image. Tags are rejected. Images need `sh`, `tar`, `find`, and `cp`.
3. Run `pnpm eval:run experiments/<name>.ts` as usual.

Each command gets a fresh, non-persistent sandbox that is stopped afterwards, so no snapshot keeps the starter, patch, or logs. The runner uploads the mounted directories as tarballs and copies the top-level files of `/submission` back. Commands run as root from `/workspace`, as they do in Docker, so configuration baked into `/root` is found. `network: "none"` maps to a deny-all policy and `"bridge"` to allow-all. The verifier always runs with deny-all. Each session lasts the command timeout plus five minutes, and Hobby plans cap sessions at 45 minutes. `/workspace` and `/checks` are not read-only inside the verifier sandbox, but they are disposable copies. Attempts still run one at a time. Sandbox compute is billed to the linked Vercel project, and starters, prompts, and patches leave your machine.

## History, backups, and comparisons

Each attempt lives under `packages/runner/.eval-data/runs/<run-id>/` with a manifest, submitted patch where available, and agent and verifier logs. The manifest includes timestamps, experiment and attempt IDs, model and harness configuration, image IDs, starting and verifier hashes, budget, individual check outcomes, duration, and any reported usage. Data is retained indefinitely until you delete it. A process interrupted before completion may leave a record marked `running`. Re-running creates new IDs and preserves previous attempts.

The data directory, local experiment files, and `.env` are ignored by Git. Keep private fixtures outside the tracked project or in ignored paths. Prompts, patches, logs, and exports can contain proprietary material or credentials. Keep exports in private storage. Stop evaluations and any local Promptfoo viewers before backing up `packages/runner/.eval-data/` to an encrypted destination. Restore by copying that directory back into the project and running `pnpm eval:list`. Store the versioned harness and verifier images separately if you need to reproduce a run after the images leave your local cache.

Add new checks with unique IDs, or add new task configurations based on the example. Bump the task version when the prompt, starting snapshot, or acceptance criteria change. Bump the verifier version when checks change. The compare command accepts one or two experiment run IDs. It checks that both batches used the same task list, and that each task used the same starting snapshot, verifier, and time limits. It also refuses runs where a setup ID changed its provider, model, reasoning level, harness, harness version, command, network, environment variable names, or agent image: give a changed setup a new ID so its history stays separate. pass@1 excludes execution errors, like the report's pass rate; `75.0% (2/3)` means only two of three tasks had a scored attempt. With more than one task, a second table shows passes per task. With two IDs, the first is the baseline: compare exits with status 1 and lists each regression when a setup present in both runs has a drop that is unlikely to be noise, so it can gate CI. A one-sided Fisher exact test on pass counts decides this: a setup's pooled pass rate is flagged at p < 0.05, and each task at p < 0.05 divided by the number of tasks, so checking many tasks does not multiply false alarms. A task whose attempts all errored is always flagged. Small samples rarely reach significance, so a real drop only shows with enough tasks and repeats. Usage totals show how many attempts reported each field. For example, `340 (1/3)` means one of three attempts reported those 340 tokens.

Start with a few repeats per setup and report the raw counts. An API outage and an incorrect patch are different outcomes. Keep timing, correctness, and cost separate. One issue is enough to establish that the workflow runs. A collection of representative bugs and changes from your repositories is needed to judge how well a setup serves your day-to-day work.
