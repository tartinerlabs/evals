# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A local benchmark runner for coding agents: it runs a **model + harness** setup in Docker against a task's starting snapshot, captures the patch it submits, and scores it with deterministic verifier commands. README.md is the user-facing guide (adapter contract, metrics.json format, data handling) — read it before changing runner behavior.

## Commands

pnpm only (`devEngines` pins pnpm 12.25.1 and Node 26.14.0). There is no build step: Node runs the `.ts` sources directly via type stripping, so `tsconfig.json` uses `erasableSyntaxOnly` — no enums, namespaces, or parameter properties, and imports must use the `.ts` extension.

```sh
pnpm check                                         # biome check . && turbo run typecheck (noEmit)
pnpm test                                          # turbo run test (vitest per package)
pnpm dev                                           # turbo run dev; apps/web serves https://evals.localhost via portless (reads apps/web/.env.local)
PORTLESS=0 pnpm dev                                # skip the portless proxy, plain next dev on its default port
pnpm build                                         # turbo run build, then db:migrate against DATABASE_URL (must be exported)
pnpm --filter @tartinerlabs/evals-runner exec vitest run src/history.test.ts -t "<test name>"   # single test
pnpm exec biome check --write .                    # apply formatting/import ordering
```

Eval CLI (`src/cli.ts`; needs a local Docker daemon). Root `eval:*` scripts proxy to the runner package, so paths like `experiments/<name>.ts` resolve from `packages/runner/`:

```sh
docker pull node:26.14.0-bookworm-slim             # image used by the smoke experiment
pnpm eval:smoke                                    # zero API calls; expect 2 pass + 2 fail
pnpm eval:run experiments/<name>.ts                # loads .env and .env.local if present; may incur API cost
pnpm eval:list | eval:show <run-id> | eval:export <run-id>
pnpm eval:compare <baseline-run-id> [<candidate-run-id>]  # with two IDs, exits 1 on a significant regression
pnpm eval:promptfoo <run-id>                       # replays scored statuses through promptfoo's echo provider
```

`eval:run` exits 1 only on `error`/`timeout`; a failing patch is a valid result.

## Architecture

pnpm workspace: `packages/runner` (`@tartinerlabs/evals-runner`) is the CLI and benchmark runner; `apps/` holds the web app. Root keeps shared tooling (biome, husky, commitlint, lint-staged, typescript, turbo via `turbo.json`) plus the runner's `.env`/`.env.local` and the `.vercel` link. Nested Biome configs use `"root": false` and `"extends": "//"`. Paths below are relative to `packages/runner/`.

- `src/config.ts` — the `Experiment` / `Task` / `Setup` types. Experiment files in `experiments/` default-export an `Experiment` (`satisfies Experiment`) with a `tasks` list; several tasks make it a benchmark. `*.local.ts` files are gitignored and hold real-harness configs; `agent.example.ts` is the template.
- `src/runner.ts` — `run()` drives everything:
  1. `validate()` the experiment (lowercase unique IDs, full 40/64-char commit SHA, timeouts within Node timer range).
  2. Resolve image tags to local image IDs (`docker image inspect`; containers use `--pull never`).
  3. For each task, materialize the starter once into a temp `prepare-*` dir under `.eval-data/` — either a `fixture` directory copy or `git archive` of a commit — and copy the verifier checks dir; hash both (`starterHash`, `verifierHash`).
  4. For each task × repeat × setup, `attempt()`: copy baseline into a fresh `git init` repo (hooks and global/system git config disabled), run the agent container with `/workspace` (rw) and `/submission` mounted and the prompt + acceptance criteria on stdin, read `/submission/metrics.json` (optional) and `/submission/solution.patch` (size-limited, no symlinks), apply the patch to a _separate_ copy, then run each check in the verifier image with `/workspace` and `/checks` read-only and network off.
  5. Status: `timeout` if agent or any check timed out; `error` for thrown failures (non-zero harness exit, verifier exit 125/126/127, bad patch); otherwise `pass` only if ≥1 check and all checks pass (`outcome()` in `history.ts`).
- `src/docker.ts` — `local()` (sync spawn, throws on non-zero) and `container()` (hardened `docker create` + `start --attach`: `--cap-drop ALL`, `no-new-privileges`, pids limit, default `--network none`). Only env var _names_ listed in `setup.env` are forwarded, and they must exist in `process.env`; `EVAL_MODEL` / `EVAL_REASONING` are injected by the runner. Logs are capped at 1 MiB.
- `src/sandbox.ts` — `sandbox()`, the Vercel Sandbox counterpart of `container()`, used when an experiment sets `runtime: "sandbox"`: one fresh non-persistent sandbox per command, mounts uploaded as tarballs, top-level files of `output` mounts (`/submission`) copied back, commands run as root via `sudo`. Images must be VCR digest references (`sandboxImage()`), recorded as-is instead of local image IDs.
- `src/history.ts` — on-disk store at `.eval-data/runs/<uuid>/run.json` (atomic write via rename, mode 0600) plus artifact files (`agent.*.log`, `check-<id>.*.log`, `solution.patch`). Records are written as `running` first, then overwritten on completion; artifacts are created with `wx` so they never overwrite. `runDirectory()` enforces UUID format to block path traversal.
- `src/cli.ts` — `compare` refuses to mix runs whose task lists differ, or whose per-task "protocol" differs (task id/version/prompt/criteria/timeouts, starter + verifier hashes, verifier image, check list, `runnerVersion`). It reports pass@1 (`passAt1()` in `history.ts`: mean of per-task pass rates, errors excluded) and a per-task table when there are several tasks. It also refuses runs where a setup ID's model, reasoning, harness, command or agent image changed (`setupChanges()` in `history.ts`). With two runs, `regressions()` in `history.ts` makes it exit 1 when a shared setup's pooled pass rate or a per-task pass rate dropped significantly (one-sided Fisher exact test, alpha 0.05, per-task alpha divided by task count), or a task lost all scored attempts. Bump `runnerVersion` in `runner.ts` when changing scoring semantics so old and new runs aren't compared.
- `scripts/capture-patch.sh` — reference adapter copied into harness images: runs the harness command, then writes `git diff --binary` against the starting commit to `/submission/solution.patch`.
- `datasets/<task>/v<N>/` — `starter/` (agent-visible snapshot) and `checks/` (hidden verifier tests). Keep reference fixes and hidden tests out of `starter/`. Bump task `version` when prompt/snapshot/criteria change and verifier `version` when checks change.

`.eval-data/`, `.env*` (except `.env.example`), and `*.local.ts` are gitignored and may contain proprietary prompts, patches, or credentials.
