"""PreToolUse guard (ADR 0016): the session merges its own pull requests, never one that touches
src/ai/, and never past branch protection.

A shell command is read by shell.py the way bash would read it, scripts for a shell included. Then:

- `gh pr merge` with `--admin` is blocked: it would merge past a failing or pending check.
- `gh pr merge [<number> | <url> | <branch>]` is blocked when the pull request's files, as
  GitHub lists them (renames by their old path too), include anything under src/ai/. Without a
  target, it is the current branch's pull request, as gh resolves it in the folder it runs in.
- Merging through the API (`gh api .../pulls/N/merge`, or the GraphQL `mergePullRequest` and
  `enablePullRequestAutoMerge` mutations) is blocked outright: use `gh pr merge`, which this
  guard can check.

Commands that don't merge a pull request run as usual. The guard fails closed: it blocks if the
command mentions merging and can't be read, if the pull request or its repository can't be told from
the command, or if GitHub can't be asked for the files. Exit code 2 blocks the call.
"""

import itertools
import json
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from shell import (  # noqa: E402 - python3 -I leaves this folder out of the path
    ANY, MOST_SECONDS, PLAIN, Part, Unparseable, give_up_after, read_command, unquoted,
)  # fmt: skip

AI_FILE = re.compile(r"^src/ai(/|$)")
API_MERGE = re.compile(r"pulls/[^/\s]+/merge\b|mergePullRequest|enablePullRequestAutoMerge", re.IGNORECASE)
HTTP_CLIENTS = {"curl", "wget", "http", "xh"}
# Options of `gh pr merge` that take a value, so the value isn't read as the pull request.
WITH_VALUE = {
    "-b", "--body", "-F", "--body-file", "-t", "--subject", "-A", "--author-email", "--match-head-commit",
}  # fmt: skip
# For all the questions together, below the 60 s that a hook may take.
MOST_SECONDS_FOR_GITHUB = 45
REPO = {"-R", "--repo"}


class Blocked(Exception):
    pass


def merge_call(part: Part) -> tuple[list[str], list[str | None], set[str]] | None:
    """The pull requests that a `gh pr merge` names, the repository it may be about and its options,
    or None if the part isn't one."""
    at = next((at for at, word in enumerate(part.words) if word.rsplit("/", 1)[-1] == "gh"), None)
    is_gh = at is not None
    if at is None:
        if not part.words or ANY not in part.words[0]:
            return None
        at = 0  # `$GH pr merge`: a program that can't be told is gh if it's used like it
    named: list[str] = []
    options: set[str] = set()
    repo = next((s.split("=", 1)[1] for s in [*part.settings, *part.words[:at]] if s.startswith("GH_REPO=")), None)
    rest = part.words[at + 1 :]
    while rest:
        word = rest.pop(0)
        name, has_value, value = word.partition("=")
        if name in REPO:
            repo = value if has_value else rest.pop(0) if rest else None
        elif word.startswith("-R"):
            repo = word[2:]
        elif word in WITH_VALUE:
            rest[:1] = []
        elif word.startswith("-"):
            options.add(name)
        else:
            named.append(word)
        if len(named) == 2 and not all(word in (wanted, ANY) for word, wanted in zip(named, ("pr", "merge"))):
            return None
    if len(named) < 2:
        return None
    if ANY in named[:2]:
        if not is_gh:
            return None
        raise Blocked("can't tell which gh command this is; write it out")
    # A GH_REPO that this shell knows may not be exported, so the folder's own repository counts too.
    return named[2:], [repo] if repo else [None, *part.variables.get("GH_REPO", ())], options


def changes_branch(part: Part) -> bool:
    names = {os.path.basename(word) for word in part.words}
    return bool(names & {"git", "gh"}) and bool(names & {"checkout", "switch", "co"})


def gh(args: list[str], folder: str) -> str:
    result = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=60, cwd=folder)
    if result.returncode != 0:
        raise Blocked(f"couldn't ask GitHub ({' '.join(args[:3])}): {result.stderr.strip()[:200]}")
    return result.stdout


def files_of(target: str | None, repo: str | None, folder: str) -> list[str]:
    repo_args = ["-R", repo] if repo else []
    view = ["pr", "view", *([target] if target else []), *repo_args, "--json", "number,url"]
    pr = json.loads(gh(view, folder))
    owner_repo = re.sub(r"^https://github\.com/([^/]+/[^/]+)/pull/\d+$", r"\1", pr["url"])
    if owner_repo == pr["url"]:
        raise Blocked(f"couldn't read the repository from {pr['url']}")
    jq = ".[] | .filename, (.previous_filename // empty)"
    listed = gh(["api", f"repos/{owner_repo}/pulls/{pr['number']}/files", "--paginate", "--jq", jq], folder)
    return [line for line in listed.splitlines() if line]


def check_words(targets: list[str], repos: list[str | None], options: set[str]) -> None:
    if "--admin" in options:
        raise Blocked("`--admin` merges past branch protection; wait for the checks instead")
    if any(ANY in word for word in [*targets, *options, *filter(None, repos)]):
        raise Blocked("can't tell which pull request this merges; write its number in the command")


def check_files(part: Part, targets: list[str], repo: str | None, cwd: str) -> None:
    for target in targets or [None]:
        # A full link, or a target with -R, says the same everywhere.
        is_anywhere = target is not None and (repo is not None or target.startswith("https://"))
        folders = [cwd] if is_anywhere else part.folders
        for folder in folders:
            if folder is None or not os.path.isdir(folder):
                raise Blocked("can't tell which folder this merges from; name the pull request and add -R owner/repo")
            touched = [path for path in files_of(target, repo, folder) if AI_FILE.search(path)]
            if touched:
                raise Blocked(
                    f"this pull request touches src/ai/ ({', '.join(touched[:3])}), which only the maintainer merges"
                )


def check(command: str, cwd: str) -> None:
    try:
        walk = read_command(command, cwd)
    except Unparseable as problem:
        if "merge" in unquoted(command).lower():
            raise Blocked(f"couldn't read the command to check it ({problem})") from None
        return
    for part in walk.parts:
        if any(API_MERGE.search(word.translate(PLAIN)) for word in [*part.words, *part.settings, *part.mentions]):
            raise Blocked("merging through the API skips this guard; use `gh pr merge`")
    for pipeline in walk.pipelines:
        words = {os.path.basename(word) for part in pipeline for word in part.words}
        calls_api = {"gh", "api"} <= words or bool(words & HTTP_CLIENTS)
        if calls_api and any(API_MERGE.search(text) for part in pipeline for text in [*part.heredocs, *part.given]):
            raise Blocked("merging through the API skips this guard; use `gh pr merge`")
    merges = [(part, *call) for part in walk.parts if (call := merge_call(part))]
    for part, targets, repos, options in merges:
        check_words(targets, repos, options)
        earlier = walk.parts if part.repeats else itertools.takewhile(lambda other: other is not part, walk.parts)
        if not targets and any(map(changes_branch, earlier)):
            raise Blocked("can't tell which pull request this merges after changing branch; write its number")
    give_up_after(MOST_SECONDS_FOR_GITHUB)
    for part, targets, repos, _ in merges:
        for repo in repos:
            check_files(part, targets, repo, cwd)


def main() -> int:
    try:
        give_up_after(MOST_SECONDS)
        event = json.load(sys.stdin)
        if event.get("tool_name") != "Bash":
            return 0
        check(str(event.get("tool_input", {}).get("command", "")), event.get("cwd") or os.getcwd())
        return 0
    except Blocked as blocked:
        print(f"Blocked: {blocked} (CLAUDE.md rule 5, ADR 0016).", file=sys.stderr)
        return 2
    except Exception as error:  # fail closed on anything unexpected
        print(f"Blocked: the merge guard failed ({error!r}), so it can't clear this call.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
