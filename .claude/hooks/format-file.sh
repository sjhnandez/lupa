#!/usr/bin/env bash
# PostToolUse hook (plan 11.5): formats the file Claude just wrote with Prettier.
# It never fails the edit: anything Prettier can't format is left as it is.
set -uo pipefail

path="$(jq -r '.tool_input.file_path // empty' 2>/dev/null)" || exit 0
[[ -n "$path" && -f "$path" ]] || exit 0

case "$(basename "$path")" in
  .env*) exit 0 ;;
esac

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
pnpm exec prettier --write --ignore-unknown --log-level=warn "$path" >/dev/null 2>&1 || true
exit 0
