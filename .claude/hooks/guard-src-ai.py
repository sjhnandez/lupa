"""PreToolUse guard (plan 0.2 rule 1, 11.5, 11.7): src/ai/ is written by the maintainer only.

File tools (Edit, Write, MultiEdit, NotebookEdit) are blocked on any path that resolves under
src/ai/. A shell command is checked strictly when it names src/ai (after normalizing the path),
a glob that could reach it (src/*, src/a*), or the src directory itself: then every part of the
command must be a read-only program, git may not rewrite files, and output may only be
redirected to /dev/null or /tmp. Commands that don't name src/ai run as usual.

A command shlex can't split (unusual quoting such as $'it\'s') can't be checked part by part.
It is blocked if its text, with quotes, backslashes and line continuations removed as bash would
(so s''rc and s\\rc read src), mentions src in any case, and runs otherwise.

This is a seatbelt, not a sandbox: the permission rules in settings.json deny the file tools too,
and the `authorship` CI job is the backstop for anything a shell command hides.
Exit code 2 blocks the call. Apart from the shlex case above, any error inside the guard also
blocks (it fails closed).
"""

import json
import os
import re
import shlex
import sys

READ_ONLY = {
    "cat", "less", "more", "head", "tail", "grep", "egrep", "fgrep", "rg", "wc", "ls", "stat",
    "diff", "cmp", "nl", "cut", "jq", "sha256sum", "md5sum", "echo", "printf", "true", "false",
    "test", "[", "realpath", "basename", "dirname", "readlink", "du", "find", "git",
}
FIND_WRITES = {"-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls"}
GIT_TREE_WRITERS = {
    "checkout", "switch", "restore", "rm", "mv", "apply", "am", "stash", "reset", "clean",
    "cherry-pick", "revert", "merge", "rebase", "pull", "worktree", "submodule",
    "sparse-checkout", "update-index", "read-tree", "checkout-index",
}
GIT_GLOBAL_WITH_VALUE = {"-C", "-c", "--git-dir", "--work-tree", "--namespace"}
SEPARATORS = {"&&", "||", ";", "|", "&", "|&", "(", ")", ";;", "`", "{", "}"}
REDIRECTS = {">", ">>", ">|", "&>", "&>>", ">&", "<>"}

AI_FILE = re.compile(r"(^|/)src/ai(/|$)")
AI_MENTION = re.compile(r"(^|[^\w.-])src/ai($|[^\w-])")
AI_GLOB = re.compile(r"(^|[^\w.-])src/[^\s/]{0,2}[*?\[]")
SRC_DIR = re.compile(r"(^|[^\w.-])src/?$")
# A heredoc's body is data, not commands. The rest of its first line (a redirect, a pipe) stays.
HEREDOC = re.compile(r"<<-?[ \t]*(['\"]?)(\w+)\1([^\n]*)\n.*?\n[ \t]*\2[ \t]*(?=\n|$)", re.S)


class Blocked(Exception):
    pass


class Unparseable(Exception):
    pass


def normalize(token: str) -> str:
    """Collapses //, ./ and .. so src//ai, ./src/ai and src/core/../ai all read src/ai.
    For `name=value` and `--option=value` tokens, the value is normalized."""
    head, sep, value = token.partition("=") if "=" in token else ("", "", token)
    if "/" in value:
        trailing = "/" if value.endswith("/") and len(value) > 1 else ""
        value = os.path.normpath(value) + trailing
    return f"{head}{sep}{value}"


def check_file(path: str) -> None:
    resolved = os.path.realpath(path)
    if AI_FILE.search(resolved) or AI_FILE.search(os.path.normpath(path)):
        raise Blocked(f"editing {path}")


def tokens_of(command: str) -> list[str]:
    command = HEREDOC.sub(lambda m: m.group(3), command).replace("\n", " ; ")
    lexer = shlex.shlex(command, posix=True, punctuation_chars="();<>|&`{}")
    lexer.whitespace_split = True
    try:
        words = list(lexer)
    except ValueError as error:  # shlex's only error: unbalanced quotes or a trailing escape
        raise Unparseable(str(error)) from None
    return [normalize(t) for t in words]


def unquoted(command: str) -> str:
    """The text with what bash removes before it reads a word taken out: line continuations, the
    $ of $'…' and $"…", quotes and backslashes. Spellings such as s''rc, s\\rc and s$''rc read src."""
    text = re.sub(r"\\\n", "", command)
    text = re.sub(r"\$(?=['\"])", "", text)
    return re.sub(r"['\"\\]", "", text)


def names_ai(tokens: list[str]) -> bool:
    return any(AI_MENTION.search(t) or AI_GLOB.search(t) or SRC_DIR.search(t) for t in tokens)


def check_segment(words: list[str]) -> None:
    program = os.path.basename(words[0])
    if program not in READ_ONLY:
        raise Blocked(f"`{words[0]}` in a command that names src/ai/ (only read-only commands may)")
    if program == "find" and FIND_WRITES.intersection(words):
        raise Blocked("find with an action that writes or runs commands, on src/ai/")
    if program == "git":
        if any(w == "--output" or w.startswith("--output=") for w in words):
            raise Blocked("git writing its output to a file, in a command that names src/ai/")
        rest = words[1:]
        while rest and rest[0].startswith("-"):
            option = rest.pop(0)
            if option in GIT_GLOBAL_WITH_VALUE and rest:
                rest.pop(0)
        if rest and rest[0] in GIT_TREE_WRITERS:
            raise Blocked(f"git {rest[0]}, which rewrites files, in a command that names src/ai/")


def check_command(command: str) -> None:
    try:
        tokens = tokens_of(command)
    except Unparseable:
        # Without tokens the parts can't be checked one by one; only a command that can't spell
        # src runs.
        if re.search("src", unquoted(command), re.I):
            raise Blocked("a command the guard can't parse (check its quoting) that mentions src")
        return
    if not names_ai(tokens):
        return
    segment: list[str] = []
    expecting_target = None
    for token in [*tokens, ";"]:
        if expecting_target is not None:
            is_fd = expecting_target == ">&" and re.fullmatch(r"\d+|-", token)
            if not is_fd and token != "/dev/null" and not token.startswith("/tmp/"):
                raise Blocked(f"a redirection to {token} in a command that names src/ai/")
            expecting_target = None
            continue
        if token in REDIRECTS:
            expecting_target = token
            continue
        if token in {"<", "<<", "<<<"}:
            expecting_target = None
            continue
        if token in SEPARATORS:
            if segment:
                check_segment(segment)
            segment = []
            continue
        if not segment and re.fullmatch(r"\d+", token):
            continue
        segment.append(token)


def main() -> int:
    try:
        call = json.load(sys.stdin)
        tool = call.get("tool_name", "")
        tool_input = call.get("tool_input") or {}
        if tool in {"Edit", "Write", "MultiEdit", "NotebookEdit"}:
            path = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
            if path:
                check_file(path)
        elif tool == "Bash":
            check_command(tool_input.get("command") or "")
        return 0
    except Blocked as reason:
        message = str(reason)
    except Exception as error:  # noqa: BLE001 - any failure must block, not let the call through
        message = f"the guard couldn't check this call ({type(error).__name__}: {error})"
    print(
        f"Blocked: {message}. src/ai/ is the maintainer's code (plan 0.2 rule 1, 11.7). "
        "Read and review it, and suggest changes in a review comment instead.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    sys.exit(main())
