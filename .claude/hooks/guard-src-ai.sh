#!/usr/bin/env bash
# PreToolUse guard (plan 0.2 rule 1, 11.5, 11.7): src/ai/ is written by the maintainer only.
# The checks live in guard-src-ai.py; this wrapper makes sure a missing Python blocks the call
# (exit code 2) instead of letting it through, so the guard fails closed.
if ! command -v python3 >/dev/null 2>&1; then
  echo "Blocked: python3 isn't available, so the src/ai/ guard can't check this call." >&2
  exit 2
fi
# Any other failure blocks too: only 0 and 2 mean something to Claude Code.
python3 -I "$(dirname "${BASH_SOURCE[0]}")/guard-src-ai.py" || exit 2
