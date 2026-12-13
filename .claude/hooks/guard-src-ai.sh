#!/usr/bin/env bash
# PreToolUse guard (plan 0.2 rule 1, 11.5, 11.7): src/ai/ is written by Sebastian only.
#
# Blocks file tools (Edit, Write, MultiEdit, NotebookEdit) on any path under src/ai/, and shell
# commands that would write there: redirection, tee, sed -i, perl -i, mv, cp, rm, touch, mkdir,
# ln, chmod, truncate, dd of=, rsync, install, patch and the git commands that rewrite files.
# Reading src/ai/ (cat, grep, git diff, git log) stays allowed. src/ai-contract/ is not affected.
#
# Exit code 2 blocks the tool call and shows the message to Claude. If the input can't be read,
# the guard blocks too: failing closed is the point of a guard.
set -uo pipefail

block() {
  echo "Blocked: $1. src/ai/ is Sebastian's code (plan 0.2 rule 1, 11.7). Read and review it, and suggest changes in a review comment instead." >&2
  exit 2
}

command -v jq >/dev/null 2>&1 || block "jq is not installed, so this guard can't read the tool call"

input="$(cat)"
tool="$(jq -r '.tool_name // empty' <<<"$input" 2>/dev/null)" || block "the tool call could not be parsed"

# src/ai as a whole path segment: followed by "/", the end, whitespace, a quote or a shell
# separator. "src/ai-contract" and "src/aim" never match.
AI_SEGMENT='src/ai($|/|[[:space:]"'"'"'`;|&)<>])'

case "$tool" in
  Edit | Write | MultiEdit | NotebookEdit)
    path="$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' <<<"$input")"
    if [[ "$path" =~ (^|/)src/ai(/|$) ]]; then
      block "$tool on $path"
    fi
    ;;
  Bash)
    cmd="$(jq -r '.tool_input.command // empty' <<<"$input")"
    grep -Eq "$AI_SEGMENT" <<<"$cmd" || exit 0

    writes=(
      '>>?[[:space:]]*[^[:space:]&|;]*src/ai($|/|[[:space:]"'"'"';|&)])'
      '(^|[^[:alnum:]_-])tee([[:space:]]+-[[:alnum:]-]+)*[^|;&]*src/ai'
      '(^|[^[:alnum:]_-])(sed|perl)[^|;&]*[[:space:]](-[[:alnum:]]*i|--in-place)[^|;&]*src/ai'
      '(^|[^[:alnum:]_-])(mv|cp|rm|rmdir|touch|mkdir|ln|chmod|chown|truncate|install|rsync|patch|unlink|shred)[[:space:]][^|;&]*src/ai'
      '(^|[^[:alnum:]_-])dd[[:space:]][^|;&]*of=[^[:space:]]*src/ai'
      '(^|[^[:alnum:]_-])git[[:space:]]+(checkout|restore|rm|mv|apply|stash|reset|clean)[[:space:]][^|;&]*src/ai'
    )
    for pattern in "${writes[@]}"; do
      if grep -Eq "$pattern" <<<"$cmd"; then
        block "a shell command that would write under src/ai/"
      fi
    done
    ;;
esac

exit 0
