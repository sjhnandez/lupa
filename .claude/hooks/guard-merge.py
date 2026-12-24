"""PreToolUse guard (ADR 0016): the session merges its own pull requests, never one that touches
src/ai/, and never past branch protection.

A shell command that mentions merging a pull request is checked:

- `gh pr merge` with `--admin` is blocked: it would merge past a failing or pending check.
- `gh pr merge [<number> | <url> | <branch>]` is blocked when the pull request's files, as
  GitHub lists them (renames by their old path too), include anything under src/ai/. Without a
  target, it is the current branch's pull request, as gh resolves it.
- Merging through the API (`gh api .../pulls/N/merge`, or the GraphQL `mergePullRequest` and
  `enablePullRequestAutoMerge` mutations) is blocked outright: use `gh pr merge`, which this
  guard can check.

Commands that don't mention merging run as usual. The guard fails closed: if it can't split the
command or can't ask GitHub for the files, it blocks. Exit code 2 blocks the call.
"""

import json
import re
import shlex
import subprocess
import sys

AI_FILE = re.compile(r"^src/ai(/|$)")
API_MERGE = re.compile(
    r"pulls/[^/\s]+/merge\b|mergePullRequest|enablePullRequestAutoMerge", re.IGNORECASE
)
# A heredoc's body is data, not commands (as in guard-src-ai.py). The rest of its first line stays.
HEREDOC = re.compile(r"<<-?[ \t]*(['\"]?)(\w+)\1([^\n]*)\n.*?\n[ \t]*\2[ \t]*(?=\n|$)", re.S)
SEPARATORS = {"&&", "||", ";", "|", "&", "|&", "(", ")", "`", "{", "}", "$("}
# Options of `gh pr merge` that take a value, so the value isn't read as the pull request.
MERGE_OPTS_WITH_VALUE = {
    "-b", "--body", "-F", "--body-file", "-t", "--subject", "-A", "--author-email",
    "--match-head-commit", "-R", "--repo",
}


class Blocked(Exception):
    pass


def segments(command: str) -> list[list[str]]:
    """The command split into simple commands at shell separators."""
    lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|()`{}$")
    lexer.whitespace_split = True
    lexer.commenters = ""  # the newlines are gone, so a comment would hide every line after it
    parts: list[list[str]] = [[]]
    for token in lexer:
        if token in SEPARATORS or set(token) <= set(";&|()`{}$"):
            parts.append([])
        else:
            parts[-1].append(token)
    return [p for p in parts if p]


def merge_args(words: list[str]) -> list[str] | None:
    """The arguments after `gh [globals] pr merge`, or None if this isn't one."""
    for i, word in enumerate(words):
        if word.rsplit("/", 1)[-1] != "gh":
            continue
        rest = words[i + 1 :]
        if rest[:2] == ["pr", "merge"]:
            return rest[2:]
    return None


def target_and_repo(args: list[str]) -> tuple[str | None, str | None]:
    target = None
    repo = None
    i = 0
    while i < len(args):
        arg = args[i]
        if arg in ("-R", "--repo") and i + 1 < len(args):
            repo = args[i + 1]
            i += 2
            continue
        if arg.startswith("--repo="):
            repo = arg.split("=", 1)[1]
        elif arg in MERGE_OPTS_WITH_VALUE:
            i += 2
            continue
        elif not arg.startswith("-") and target is None:
            target = arg
        i += 1
    return target, repo


def gh(args: list[str]) -> str:
    result = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        raise Blocked(f"couldn't ask GitHub ({' '.join(args[:3])}): {result.stderr.strip()[:200]}")
    return result.stdout


def files_of(target: str | None, repo: str | None) -> list[str]:
    repo_args = ["-R", repo] if repo else []
    view = ["pr", "view", *([target] if target else []), *repo_args, "--json", "number,url"]
    pr = json.loads(gh(view))
    owner_repo = re.sub(r"^https://github\.com/([^/]+/[^/]+)/pull/\d+$", r"\1", pr["url"])
    if owner_repo == pr["url"]:
        raise Blocked(f"couldn't read the repository from {pr['url']}")
    jq = ".[] | .filename, (.previous_filename // empty)"
    listed = gh(["api", f"repos/{owner_repo}/pulls/{pr['number']}/files", "--paginate", "--jq", jq])
    return [line for line in listed.splitlines() if line]


def check(command: str) -> None:
    command = HEREDOC.sub(lambda m: m.group(3), command).replace("\n", " ; ")
    if "merge" not in command.lower():
        return
    if API_MERGE.search(command):
        raise Blocked("merging through the API skips this guard; use `gh pr merge`")
    try:
        parts = segments(command)
    except ValueError as error:
        raise Blocked(f"couldn't split the command to check it ({error})") from error
    for words in parts:
        args = merge_args(words)
        if args is None:
            continue
        if "--admin" in args:
            raise Blocked("`--admin` merges past branch protection; wait for the checks instead")
        target, repo = target_and_repo(args)
        touched = [path for path in files_of(target, repo) if AI_FILE.search(path)]
        if touched:
            raise Blocked(
                f"this pull request touches src/ai/ ({', '.join(touched[:3])}), "
                "which only the maintainer merges"
            )


def main() -> int:
    try:
        event = json.load(sys.stdin)
        if event.get("tool_name") != "Bash":
            return 0
        check(str(event.get("tool_input", {}).get("command", "")))
        return 0
    except Blocked as blocked:
        print(f"Blocked: {blocked} (CLAUDE.md rule 5, ADR 0016).", file=sys.stderr)
        return 2
    except Exception as error:  # fail closed on anything unexpected
        print(f"Blocked: the merge guard failed ({error!r}), so it can't clear this call.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
