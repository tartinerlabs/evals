#!/usr/bin/env bash
# For each candidate commit: archive its parent, install offline, add the
# commit's test files, run them (expect fail), apply the commit's source
# changes, run them again (expect pass), then run the package suite (P2P).
set -u
REPO=~/Projects/@motormetrics/motormetrics
OUT=$(cd "$(dirname "$0")" && pwd)
for short in "$@"; do
  h=$(git -C "$REPO" rev-parse "${short}")
  p=$(git -C "$REPO" rev-parse "${h}^")
  dir="$OUT/work/${short}"
  rm -rf "$dir" && mkdir -p "$dir"
  git -C "$REPO" archive "${p}" | tar -x -C "$dir"
  files=$(git -C "$REPO" show --name-only --format= "${h}")
  tests=$(echo "$files" | grep -E '\.(test|spec)\.tsx?$')
  srcs=$(echo "$files" | grep -vE '\.(test|spec)\.tsx?$')
  pkg=$(echo "$tests" | head -1 | cut -d/ -f1-2)
  log="$OUT/logs/${short}.log"; mkdir -p "$OUT/logs"
  (cd "$dir" && pnpm --config.minimum-release-age-strict=true install --offline --frozen-lockfile >"$log" 2>&1) || { echo "${short} INSTALL_FAIL"; continue; }
  for f in $tests; do mkdir -p "$dir/$(dirname "$f")"; git -C "$REPO" cat-file -p "${h}:${f}" > "$dir/$f"; done
  rel=$(for f in $tests; do echo "${f#${pkg}/}"; done | tr '\n' ' ')
  run() { (cd "$dir/$pkg" && pnpm exec vitest run --coverage.enabled=false $1 >>"$log" 2>&1); }
  echo "== parent" >>"$log"; run "$rel"; before=$?
  for f in $srcs; do
    if git -C "$REPO" cat-file -e "${h}:${f}" 2>/dev/null; then mkdir -p "$dir/$(dirname "$f")"; git -C "$REPO" cat-file -p "${h}:${f}" > "$dir/$f"; else rm -f "$dir/$f"; fi
  done
  echo "== fix" >>"$log"; run "$rel"; after=$?
  echo "== suite" >>"$log"; run ""; suite=$?
  summary=$(grep -E '^\s+Tests ' "$log" | sed 's/\x1b\[[0-9;]*m//g' | tr -s ' ' | tr '\n' '|')
  echo "${short} pkg=${pkg} parent_exit=${before} fix_exit=${after} suite_exit=${suite} ${summary}"
done
