#!/usr/bin/env bash
# PreToolUse guard (ADR 0016): no merge of a pull request that touches src/ai/, and no --admin.
# The checks live in guard-merge.py; this wrapper makes sure a missing Python blocks the call
# (exit code 2) instead of letting it through, so the guard fails closed.
if ! command -v python3 >/dev/null 2>&1; then
  echo "Blocked: python3 isn't available, so the merge guard can't check this call." >&2
  exit 2
fi
# Any other failure blocks too: only 0 and 2 mean something to Claude Code.
python3 -I "$(dirname "${BASH_SOURCE[0]}")/guard-merge.py" || exit 2
