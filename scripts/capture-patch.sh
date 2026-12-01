#!/bin/sh
set -eu

if [ "$#" -eq 0 ]; then
  echo "Usage: capture-patch.sh <harness command> [arguments...]" >&2
  exit 2
fi

workspace=$(pwd -P)
base=$(git -c "safe.directory=$workspace" rev-parse HEAD)
"$@"
git -c "safe.directory=$workspace" add --all
git -c "safe.directory=$workspace" diff --binary --no-ext-diff "$base" -- > /submission/solution.patch
