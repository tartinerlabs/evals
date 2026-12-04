#!/usr/bin/env bash
# Check each task's EVAL.ts the way the sandbox runs it: a git repo at the
# parent commit, the fix as an uncommitted change (expect both checks to pass),
# then no change at all (expect fail-to-pass to fail, pass-to-pass to pass).
set -u
S=$(cd "$(dirname "$0")/.." && pwd)
R=~/Projects/@motormetrics/motormetrics
summ() { (cd "$1" && pnpm exec vitest run --config vitest.config.ts 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "^ +(✓|×) (upstream|tests that)|^ +Tests " | tr -s ' ' | tr '\n' ';'); }
for pair in "$@"; do
  task=${pair%%:*}; short=${pair##*:}; w="$S/scripts/work/$short"; h=$(git -C "$R" rev-parse "$short")
  mapfile -t changed < <(git -C "$R" show --name-only --format= "$h")
  rm -rf "${w:?}/.git" "${w:?}/EVAL.ts" "${w:?}/vitest.config.ts" "${w:?}/ae.config.mts"
  for f in "${changed[@]}"; do
    if git -C "$R" cat-file -e "${h}^:${f}" 2>/dev/null; then git -C "$R" cat-file -p "${h}^:${f}" > "$w/$f"; else rm -f "${w:?}/${f:?}"; fi
  done
  # Mirror agent-eval's baseline: its own .gitignore and scaffolding folder.
  printf 'node_modules/\n__agent_eval__/\n' > "$w/.gitignore"; mkdir -p "$w/__agent_eval__" && echo x > "$w/__agent_eval__/run.mjs"
  (cd "$w" && git init -q && git -c core.hooksPath=/dev/null add -A && git -c user.email=e@x -c user.name=e -c core.hooksPath=/dev/null commit -qm base)
  cp "$S/evals/$task/EVAL.ts" "$w/"
  printf 'import { defineConfig } from "vitest/config";\nexport default defineConfig({ test: { include: ["EVAL.ts"], globals: false, hookTimeout: 900000 } });\n' > "$w/vitest.config.ts"
  for f in "${changed[@]}"; do
    case "$f" in *.test.ts|*.test.tsx) ;; *) git -C "$R" cat-file -p "${h}:${f}" > "$w/$f" ;; esac
  done
  echo "$task FIX:    $(summ "$w") src changes kept: $(git -C "$w" diff --name-only | grep -cvE '\.test\.')"
  (cd "$w" && git checkout -q -- . && git clean -qfd -e EVAL.ts -e vitest.config.ts -e node_modules)
  echo "$task PARENT: $(summ "$w")"
done
