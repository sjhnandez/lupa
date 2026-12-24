"""PreToolUse guard (plan 0.2 rule 1, 11.5, 11.7): src/ai/ is written by the maintainer only.

File tools (Edit, Write, MultiEdit, NotebookEdit) are blocked on any path that resolves under
src/ai/. A shell command is read by shell.py the way bash would read it, starting from the folder the
call runs in and keeping every folder that each part of it could be running in. Then:

1. If any word reaches src/ai (its path, a path relative to where the command may be by then, a glob
   or an unknown value that could match it, or the src folder itself), every part of the command must
   be a read-only program or `cd`, git may only run subcommands that leave the files alone, and output
   may only be redirected to /dev/null or /tmp. Commands that don't reach src/ai run as usual.
2. A heredoc's body is data to a read-only program, such as `git commit -F -` or `cat`. A shell's body
   is checked as commands. For any other program (python3, node, gh) the body may not mention src/ai,
   or a path that reaches it.
3. Commands that change a whole folder don't name what is in it. `git reset --hard`, `git clean -f`,
   `git restore .`, `git checkout -- .`, `git stash` and the like, and `find . -delete`, are blocked
   when src/ai/ is in what they cover, or when the folder they run in can't be told. Changing branches,
   merging and pulling are not: git refuses to overwrite changes. Nor may `rm`, `mv` or `rsync --delete`
   take away a checkout, or a folder above one.

A command that can't be read, such as one with unbalanced quotes, is blocked if its text, with quotes,
backslashes and line continuations removed as bash would, mentions src in any case or a command from
rule 3, and runs otherwise. One that takes too long to follow is blocked.

This is a seatbelt, not a sandbox: a script in a file, or a path that a program puts together
itself, isn't seen, and issue 169 lists commands that are known to get past. The permission rules in settings.json deny the file tools too, and the
`authorship` CI job is the backstop for anything a shell command hides. Exit code 2 blocks the call.
Apart from the unreadable case above, any error inside the guard also blocks (it fails closed).
"""

import glob as files
import itertools
import json
import os
import re
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from shell import (  # noqa: E402 - python3 -I leaves this folder out of the path
    ANY, ASSIGNMENT, BRACKET, CLOSE, COMMA, MOST_SECONDS, OPEN, PLAIN, QUESTION, STAR,
    Part, Unparseable, braces, give_up_after, is_literal, parts_of, read_command,
    repository_of, resolve, unquoted,
)  # fmt: skip

READ_ONLY = {
    "cat", "less", "more", "head", "tail", "grep", "egrep", "fgrep", "rg", "wc", "ls", "stat",
    "diff", "cmp", "nl", "cut", "jq", "sha256sum", "md5sum", "echo", "printf", "true", "false",
    "test", "[", "[[", "realpath", "basename", "dirname", "readlink", "du", "find", "git", "pwd", ":",
}  # fmt: skip
FOLDER_CHANGES = {"cd", "pushd", "popd", "exit"}
FIND_RUNS = {"-exec", "-execdir", "-ok", "-okdir"}
FIND_WRITES = {"-delete", "-fprint", "-fprint0", "-fprintf", "-fls", *FIND_RUNS}
# The git subcommands that leave the files in the working tree alone. "" is `git --version`.
GIT_READS = {
    "", "add", "annotate", "blame", "branch", "cat-file", "check-attr", "check-ignore", "commit",
    "count-objects", "describe", "diff", "diff-files", "diff-index", "diff-tree", "fetch",
    "for-each-ref", "fsck", "grep", "hash-object", "help", "interpret-trailers", "log", "ls-files",
    "ls-remote", "ls-tree", "merge-base", "name-rev", "notes", "push", "range-diff", "reflog", "remote",
    "rev-list", "rev-parse", "shortlog", "show", "show-branch", "show-ref", "status", "symbolic-ref",
    "tag", "var", "verify-commit", "version", "whatchanged",
}  # fmt: skip
GIT_GLOBALS_WITH_VALUE = {
    "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--attr-source",
}  # fmt: skip
# The options that take a value as the next word, so that it isn't read as a path.
GIT_VALUES = {
    "checkout": {"-b", "-B", "--orphan", "--conflict"},
    "checkout-index": {"--prefix", "--stage"},
    "clean": {"-e", "--exclude"},
    "read-tree": {"--prefix", "--index-output", "--exclude-per-directory"},
    "restore": {"-s", "--source", "--conflict"},
    "stash": {"-m", "--message"},
    "switch": {"-c", "-C", "--create", "--force-create", "--orphan", "--conflict"},
}
GIT_CHANGES_ALL = {
    "checkout", "checkout-index", "clean", "read-tree", "reset", "restore", "rm", "sparse-checkout", "stash", "switch",
}  # fmt: skip
GIT_OTHERS = {
    "am", "apply", "archive", "bisect", "bundle", "cherry-pick", "clone", "config", "format-patch", "gc", "init",
    "merge", "merge-tree", "mv", "pull", "rebase", "revert", "submodule", "update-index", "update-ref", "worktree",
}  # fmt: skip
# Programs that remove what a folder holds. For mv, that is every path but the last.
REMOVERS = {"rm", "mv", "rsync", "rimraf", "trash", "shred"}
RSYNC_VALUES = {
    "-e", "--rsh", "-f", "--filter", "--exclude", "--include", "--exclude-from", "--include-from", "--files-from",
    "--backup-dir", "--suffix", "--log-file", "--partial-dir", "--compare-dest", "--copy-dest", "--link-dest", "-T",
    "--temp-dir", "-B", "--block-size", "--max-size", "--min-size", "--timeout", "--port", "--bwlimit", "--chmod",
}  # fmt: skip
# What may stand in a loop over files, or behind xargs, without changing the files it is given.
GIVEN_FILES_ONLY = {"read", "sh", "bash", "gh", "sort", "uniq", "awk", "tr", "xargs", "for", "cd", "exit", "break", "continue"}
# Programs that take a script as a word, as in `python3 -c "$(cat <<'EOF' … EOF)"`.
INTERPRETERS = re.compile(r"python[\d.]*|node|deno|bun|tsx|perl|ruby|php")
PATHS_FROM_FILE = "--pathspec-from-file"

AI_FILE = re.compile(r"(^|/)src/ai(/|$)")
AI_MENTION = re.compile(r"(^|[^\w.-])src/ai($|[^\w-])")
SRC_DIR = re.compile(r"(^|[^\w.-])src/?$")
# Where the paths inside a quoted text or a script end.
BETWEEN_PATHS = re.compile(r"[\s'\"`()=,:;<>|&]+")
IN_BRACES = re.compile(r"[^\s'\"`()=,:;<>|&]*\{[^{}\s]*,[^{}\s]*\}[^\s'\"`()=,:;<>|&]*")
# What to look for in a command that can't be read: its parts could be about a whole folder, or ../ai.
WHOLE_FOLDER = re.compile(
    r"\bgit\b.*\b(reset|clean|restore|checkout|switch|stash|rm|checkout-index|read-tree|sparse-checkout)\b"
    r"|\bfind\b.*\s-(delete|exec|execdir|ok|okdir)\b"
    r"|\b(rm|mv|rsync|rimraf|trash|shred|ai)\b",
    re.S,
)
MOST_FILES = 5000
# Stands for the top of a working tree that can't be told.
SOMEWHERE = "/\0"


class Blocked(Exception):
    pass


# --- Does a path reach src/ai? -------------------------------------------------------------------


def glob(text: str) -> re.Pattern[str]:
    """A glob, whether bash expands it or the program that gets it. A star may cross folders here, so
    a path is matched one part at a time where that matters."""
    text = text.translate({ord(STAR): "*", ord(QUESTION): "?", ord(BRACKET): "["})
    out, at = "", 0
    while at < len(text):
        char = text[at]
        choice = re.compile(r"\[([!^]?)(\]?(?:\[[:.=][^\]/]*[:.=]\]|[^\]/])*)\]").match(text, at)
        if choice and re.search(r"\[[:.=]", choice[2]):  # [[:lower:]]
            out += "."
            at = choice.end()
        elif choice:
            inside = re.sub(r"([\\\[&~|])", r"\\\1", choice[2])
            out += f"[{'^' if choice[1] else ''}{inside}]"
            at = choice.end()
        elif text.startswith("**/", at):
            out += "(?:.*/)?"
            at += 3
        else:
            out += ".*" if char in ("*", ANY) else "." if char == "?" else re.escape(char)
            at += 1
    try:
        return re.compile(out, re.S)
    except re.error:  # a class such as [z-a], which matches nothing
        return re.compile(re.escape(text))


def has_letters(segment: str) -> bool:
    return bool(re.sub(f"[*?{STAR}{QUESTION}{ANY}]", "", segment))


def could_hold_src(parts: list[str], is_rooted: bool, needs_proof: bool) -> bool:
    """Whether the folder with these parts can be a checkout of this project. Without proof, a folder
    that isn't known, or isn't there, can."""
    if is_rooted and all(map(is_literal, parts)):
        folder = "/" + "/".join(parts)
        if os.path.isdir(folder):
            return os.path.isdir(os.path.join(folder, "src", "ai"))
    return not needs_proof


def files_of_ai(top: str) -> list[str]:
    """What is in src/ai, by its path from the top, with every folder on the way."""
    found = ["src", "src/ai", "src/ai/index.ts"]
    if top == SOMEWHERE:
        return found
    for folder, folders, files in os.walk(os.path.join(top, "src", "ai")):
        found += (os.path.relpath(os.path.join(folder, name), top) for name in [*folders, *files])
        if len(found) > MOST_FILES:
            break
    return found


def crosses_into_ai(parts: list[str], is_rooted: bool) -> bool:
    """Whether a `**`, which crosses folders, takes in the files of src/ai."""
    at = next(at for at, part in enumerate(parts) if "**" in part)
    rest = "/".join(parts[at:])
    is_in_src = at > 0 and parts[at - 1] == "src"
    if not is_in_src and not could_hold_src(parts[:at], is_rooted, needs_proof=True):
        return False
    known = files_of_ai("/" + "/".join(parts[: at - is_in_src]) if is_rooted else SOMEWHERE)
    return any(glob(rest).fullmatch(file.removeprefix("src/") if is_in_src else file) for file in known)


def path_reaches(path: str, cwd: str | None, is_quoted_text: bool = False, with_vague: bool = True) -> bool:
    """`with_vague`: also by a glob that names nothing, such as `*`."""
    if "{" in path and "," in path:  # braces in quotes, which some programs expand themselves
        marked = path.translate({ord("{"): OPEN, ord(","): COMMA, ord("}"): CLOSE})
        try:
            choices = braces(marked)
        except Unparseable:  # too many
            choices = [re.sub(r"\{.*\}", ANY, path, flags=re.S)]
        return any(path_reaches(choice.replace("{", ""), cwd, is_quoted_text, with_vague) for choice in choices)
    parts, is_rooted = parts_of(path, cwd)
    parts = [part.replace(STAR, "*") if part.count(STAR) > 1 else part for part in parts]
    if any("**" in part for part in parts) and crosses_into_ai(parts, is_rooted):
        return True
    if not is_rooted and "ai" in (parts[:-1] if is_quoted_text else parts):  # ../ai/x.ts from a folder that can't be told
        before = parts[: parts.index("ai")]
        if before[-1:] == [".."] and set(before) <= {"..", ANY}:
            return True
        if not before and not is_quoted_text:
            return True
    for at, part in enumerate(parts):
        after = parts[at + 1] if at + 1 < len(parts) else None
        if after is None and is_quoted_text:
            continue
        pair = [part] if after is None else [part, after]
        if all(map(is_literal, pair)):
            if pair in (["src"], ["src", "ai"]):
                return True
            continue
        if not all(glob(p).fullmatch(name) for p, name in zip(pair, ("src", "ai"))):
            continue
        # `$a/$b` says nothing. `*/*` does where src/ai is two folders down.
        is_vague = not any(map(has_letters, pair))
        if is_vague and (not with_vague or is_quoted_text or any(ANY in p for p in pair)):
            continue
        # In a last part, only what bash itself expands is a path: '*' in quotes is just a star.
        if after is None and not re.search(f"[{STAR}{QUESTION}{BRACKET}{ANY}]", part):
            continue
        if could_hold_src(parts[:at], is_rooted, needs_proof=is_vague):
            return True
    return False


def normalized(text: str) -> str:
    """Collapses //, ./ and .. so src//ai, ./src/ai and src/core/../ai all read src/ai."""
    head, sep, value = text.partition("=") if "=" in text else ("", "", text)
    if "/" in value:
        trailing = "/" if value.endswith("/") and len(value) > 1 else ""
        value = os.path.normpath(value) + trailing
    return f"{head}{sep}{value}"


def text_reaches(text: str, cwd: str | None) -> bool:
    """Whether a text, such as a script, names src/ai or a path that reaches it."""
    if AI_MENTION.search(text):
        return True
    pieces = (piece for piece in (*BETWEEN_PATHS.split(text), *IN_BRACES.findall(text)) if "/" in piece)
    return any(path_reaches(piece, cwd, is_quoted_text=True) for piece in pieces)


def word_reaches(word: str, cwd: str | None, with_vague: bool = True) -> bool:
    word = word.replace("{}", ANY)  # what xargs -I{} and find -exec put there
    plain = normalized(word.translate(PLAIN))
    if AI_MENTION.search(plain) or SRC_DIR.search(plain):
        return True
    if re.search(r"\s", word):
        return text_reaches(word, cwd)
    option = re.fullmatch(r"-[\w-]*(?:=(.*))?", word, re.S)
    if option:
        return bool(option[1]) and path_reaches(option[1], cwd, with_vague=with_vague)
    if "," in word and "{" not in word:  # a list, such as 'docs/**,!src/**'
        return any(word_reaches(piece.lstrip("!"), cwd, with_vague) for piece in word.split(","))
    assigned = ASSIGNMENT.fullmatch(word)
    values = [word, assigned[3]] if assigned and assigned[3] else [word]
    return any(path_reaches(value, cwd, with_vague=with_vague) for value in values)


def reaches(part: Part, with_vague: bool = True) -> bool:
    # A program's bare name is no path.
    is_name = bool(part.words) and is_literal(part.words[0]) and "/" not in part.words[0]
    said = [*part.words[is_name:], *part.settings, *part.outputs, *part.mentions]
    for folder in part.folders:
        if folder is not None and AI_FILE.search(folder) and part.words and part.program not in FOLDER_CHANGES:
            return True
        if any(word_reaches(word, folder, with_vague) for word in said):
            return True
    # The paths after `git -C folder` start from that folder.
    return any(word_reaches(word, call.cwd, with_vague) for call in calls_git(part) for word in call.args)


# --- Git -----------------------------------------------------------------------------------------


class GitCall:
    """`git [globals] subcommand [options] [paths]`, run from one folder."""

    def __init__(self, words: list[str], settings: list[str], cwd: str | None):
        words = [word.translate({ord(BRACKET): "["}) for word in words]
        self.cwd = cwd
        self.tree: str | None = None  # where --work-tree says the files are
        self.has_tree = False
        self.config: list[str] = []
        for match in filter(None, map(ASSIGNMENT.fullmatch, settings)):
            if match[1] == "GIT_WORK_TREE":
                self.use("--work-tree", match[3])
        rest = words[1:]
        while rest and rest[0].startswith("-"):
            option, has_value, value = rest.pop(0).partition("=")
            if option in GIT_GLOBALS_WITH_VALUE and not has_value and rest:
                value = rest.pop(0)
            self.use(option, value)
        # `git $FLAGS status`: a word that can't be known may be an option, or nothing at all.
        skipped = 0
        while skipped < len(rest) and ANY in rest[skipped]:
            skipped += 1
        rest = rest[skipped:]
        self.is_unknown = skipped > 0 and rest[:1] not in ([name] for name in GIT_READS | GIT_CHANGES_ALL | GIT_OTHERS)
        self.subcommand = rest[0] if rest else ""
        self.args = rest[1:]
        self.options: set[str] = set()  # long ones as they are written, short ones one by one
        self.paths: list[str] = []
        self.after_dashes = 0  # how many of the paths come after `--`
        self.read_options(rest[1:])

    def use(self, option: str, value: str) -> None:
        if option == "-C":
            self.cwd = resolve(value, self.cwd)
        elif option == "--work-tree":
            self.tree, self.has_tree = resolve(value, self.cwd), True
        elif option in ("-c", "--config-env", "--exec-path"):
            self.config.append(value)

    def read_options(self, args: list[str]) -> None:
        with_value = GIT_VALUES.get(self.subcommand, set())
        while args:
            arg = args.pop(0)
            if arg == "--":
                self.paths += args
                self.after_dashes = len(args)
                return
            if arg.startswith("--"):
                name, has_value, _ = arg.partition("=")
                self.options.add(name)
                if name in with_value and not has_value and args:
                    args.pop(0)
            elif arg.startswith("-") and len(arg) > 1:
                for at, letter in enumerate(arg[1:], start=2):
                    self.options.add(f"-{letter}")
                    if f"-{letter}" in with_value:
                        if at == len(arg) and args:
                            args.pop(0)
                        break
            else:
                self.paths.append(arg)

    def has(self, *names: str) -> bool:
        """Whether an option is given. Git takes the start of a long one too: --har is --hard."""
        return any(
            option == name or (name.startswith("--") and len(option) > 3 and name.startswith(option))
            for option in self.options
            for name in names
        )

    def says(self, *names: str) -> bool:
        """The same for an option that makes a command harmless, which has to be written in full."""
        return bool(self.options.intersection(names))

    def is_ours(self) -> bool:
        """Whether src/ai is in the working tree, or that can't be told."""
        folder = self.tree if self.has_tree else self.cwd
        return folder is None or top_with_ai(folder) is not None

    def covers(self, default: str | None = None) -> bool:
        """Whether one of the paths takes in src/ai."""
        if self.has(PATHS_FROM_FILE):
            return self.is_ours()
        paths = self.paths or ([default] if default else [])
        if self.subcommand == "checkout" and not self.after_dashes and len(paths) == 1 and paths[0].strip(ANY) == "":
            return False  # `git checkout $branch`
        if paths and all(is_exclusion(path) for path in paths):
            paths = [":/"]  # everything but those
        folders = [self.cwd]
        if self.has_tree:
            folders.append(self.tree)  # git works from there if it is started somewhere else
        return any(covers_ai(path, folder) for path in paths for folder in folders)

    def drops_changes(self) -> bool:
        if self.is_unknown:
            return self.is_ours()
        match self.subcommand:
            case "reset":
                return self.has("--hard", "--merge") and self.is_ours()
            case "clean":
                is_dry = self.says("-n", "--dry-run")
                # clean.requireForce can be off
                forced = self.has("-f", "--force", "-i", "--interactive") or any("requireforce" in c.lower() for c in self.config)
                return forced and not is_dry and self.covers(".")
            case "restore":
                is_index_only = self.says("-S", "--staged") and not self.has("-W", "--worktree")
                return not is_index_only and self.covers()
            case "checkout":
                return (self.has("-f", "--force") and self.is_ours()) or self.covers()
            case "switch":
                return self.has("-f", "--force", "--discard-changes") and self.is_ours()
            case "rm":
                return not self.says("--cached", "--dry-run", "-n") and self.covers()
            case "stash":
                is_push = len(self.paths) == self.after_dashes  # no word before `--`
                action, *paths = ["push", *self.paths] if is_push else self.paths
                if action == "save" or (action == "push" and not paths and not self.has(PATHS_FROM_FILE)):
                    return self.is_ours()
                self.paths = paths
                return action == "push" and self.covers()
            case "checkout-index":
                return self.has("-a", "--all") and self.is_ours()
            case "read-tree":
                return self.has("-u") and self.is_ours()
            case "sparse-checkout":
                return self.paths[:1] in (["set"], ["reapply"], ["init"]) and self.is_ours()
            case "worktree":
                folders = [resolve(path, self.cwd) for path in self.paths[1:]]
                is_forced = self.paths[:1] == ["remove"] and self.has("-f", "--force")
                return is_forced and any(folder is None or top_with_ai(folder) for folder in folders)
        return False


def top_with_ai(folder: str) -> str | None:
    """The top of the working tree this folder is in, if that tree has a src/ai."""
    top = repository_of(folder)
    return top if top and os.path.isdir(os.path.join(top, "src", "ai")) else None


def is_exclusion(pathspec: str) -> bool:
    magic = re.match(r":(?:\(([^)]*)\)|([/!^]*))", pathspec)
    return bool(magic) and ("exclude" in (magic[1] or "").split(",") or bool(re.search(r"[!^]", magic[2] or "")))


def covers_ai(pathspec: str, cwd: str | None) -> bool:
    """Whether a path given to git takes in src/ai. Git's stars cross folders. Where the folder can't
    be told, it could be any in a checkout of this project."""
    top = SOMEWHERE if cwd is None else top_with_ai(cwd)
    magic = re.match(r":(?:\(([^)]*)\)|([/!^]*))", pathspec)
    is_from_top = False
    if is_exclusion(pathspec):
        return False
    if magic:
        kinds, signs = (magic[1] or "").split(","), magic[2] or ""
        pathspec = pathspec[magic.end() :]
        is_from_top = "top" in kinds or "/" in signs
    if pathspec.startswith(("/", "~")) and not is_from_top:
        known = resolve(pathspec, None)
        top = top_with_ai(known if known and os.path.isdir(known) else os.path.dirname(known or "/")) or top
    if top is None:
        return False
    if set(filter(None, pathspec.split("/"))) <= {ANY, ".", ".."} and ANY in pathspec:
        return True  # such as "$(git diff --name-only)", or what xargs adds
    if cwd is None and set(filter(None, pathspec.split("/"))) == {".."}:
        return True  # some folders up
    parts, _ = parts_of(pathspec.lstrip("/") if is_from_top else pathspec, top if is_from_top or cwd is None else cwd)
    path = "/" + "/".join(parts)
    if ANY in path:
        return False
    if is_literal(path):
        return f"{top}/src/ai/".startswith(f"{path.rstrip('/')}/")
    return any(glob(path).fullmatch(f"{top}/{file}") for file in files_of_ai(top))


def calls_git(part: Part) -> list[GitCall]:
    """One for each folder it may run in."""
    command = part.command()
    name = os.path.basename(command[0]) if command else ""
    if name != "git" and ANY not in name:
        return []
    # It may be known to this shell and still not be exported.
    exported = ["", *(f"GIT_WORK_TREE={value}" for value in part.variables.get("GIT_WORK_TREE", ()))]
    settings = [*part.settings, *part.words[: len(part.words) - len(command)]]
    calls = [GitCall(command, [tree, *settings], folder) for folder in part.folders for tree in exported]
    if name == "git":
        return calls
    # `$GIT reset --hard`: a program that can't be told is git if it's used like it.
    return [call for call in calls if call.subcommand in GIT_CHANGES_ALL and not call.is_unknown]


def only_reads(part: Part) -> bool:
    if part.program == "git":
        return all(call.subcommand in GIT_READS for call in calls_git(part))
    return part.program in READ_ONLY


# --- The rules -----------------------------------------------------------------------------------


def find_changes(words: list[str]) -> bool:
    """Whether a find deletes, or runs a program that isn't read-only."""
    runs = [os.path.basename(after) for word, after in zip(words, [*words[1:], ""]) if word in FIND_RUNS]
    return "-delete" in words or any(program not in READ_ONLY - {"find", "git"} for program in runs)


def checkouts_near(folder: str) -> list[str]:
    """The checkouts with a src/ai that belong together with the one this folder is in, and with the
    one this hook is for."""
    hooks = os.path.dirname(os.path.abspath(__file__))
    tops = []
    for start in (folder, hooks, os.environ.get("CLAUDE_PROJECT_DIR") or hooks):
        top = top_with_ai(start)
        if top:
            main = top.split("/.claude/worktrees/")[0]
            tops += [top, main, *files.glob(files.escape(main) + "/.claude/worktrees/*")]
    return [t for t in dict.fromkeys(tops) if os.path.isdir(os.path.join(t, "src", "ai"))]


def holds(path: str, cwd: str | None, checkouts: list[str]) -> bool:
    """Whether a path is a checkout with a src/ai, or a folder above one."""
    parts, is_rooted = parts_of(path, cwd)
    if not is_rooted and not path.startswith(ANY):  # all of a folder that can't be told
        return all(part == ".." or not has_letters(part) for part in parts)
    if not is_rooted or any(ANY in part for part in parts):
        return False
    path = "/" + "/".join(parts)
    if is_literal(path):
        is_checkout = not path.startswith("/tmp/") and os.path.isdir(os.path.join(path, "src", "ai"))
        return is_checkout or any(f"{top}/".startswith(f"{path.rstrip('/')}/") for top in checkouts)
    above = {"/".join(top.split("/")[:end]) for top in checkouts for end in range(2, top.count("/") + 2)}
    return any(len(folder.split("/")) == len(parts) + 1 and glob(path).fullmatch(folder) for folder in above)


def check_removal(part: Part, checkouts: list[str]) -> None:
    command = part.command(*REMOVERS)
    names = [os.path.basename(word) for word in part.words]
    if "rimraf" in names:  # pnpm exec rimraf
        command = part.words[names.index("rimraf") :]
    program = os.path.basename(command[0]) if command else ""
    if program not in REMOVERS or (program == "rsync" and not any(w.startswith("--del") for w in command)):
        return
    with_value = {"mv": {"-t", "--target-directory", "-S", "--suffix"}, "rsync": RSYNC_VALUES}.get(program, set())
    paths = [
        word for before, word in zip(command, command[1:]) if not word.startswith("-") and before not in with_value
    ]
    has_target = any(re.match(r"-\w*t|--target", word) for word in command[1:])
    if program == "mv" and not has_target:
        paths = paths[:-1]
    if program == "rsync":
        paths = paths[-1:]
    if any(holds(path, folder, checkouts) for path in paths for folder in part.folders):
        raise Blocked(f"`{program}` on a folder that holds src/ai/")


def check_whole_folder(part: Part, checkouts: list[str]) -> None:
    for call in calls_git(part):
        if call.is_unknown and call.drops_changes():
            raise Blocked("a git command that can't be told from the text (write its subcommand)")
        if call.drops_changes():
            raise Blocked(
                f"git {call.subcommand} on the whole working tree, which holds src/ai/ (name the paths it's for)"
            )
    find = part.command("find")
    if find and os.path.basename(find[0]) == "find" and find_changes(find):
        starts = []
        for word in find[1:]:
            if word in ("-L", "-P", "-H"):
                continue
            if re.match(r"[-(!]", word):
                break
            starts.append(word)
        for folder in part.folders:
            if any(covers_ai(start, folder) or holds(start, folder, checkouts) for start in starts or ["."]):
                raise Blocked("find with an action that writes, on a folder that holds src/ai/ (start it lower)")


def check_scripts(part: Part) -> None:
    """A script for another program, written in a substitution."""
    command = part.command(*(word for word in part.words if INTERPRETERS.fullmatch(os.path.basename(word))))
    if command and INTERPRETERS.fullmatch(os.path.basename(command[0])):
        if any(text_reaches(text, folder) for text in part.given for folder in part.folders):
            raise Blocked(f"a script for `{command[0]}` that mentions src/ai/")


def check_heredocs(pipeline: list[Part]) -> None:
    """The bodies that a program which isn't read-only gets. A shell's were read as commands."""
    readers = [part for part in pipeline if part.words and not only_reads(part) and part.program not in FOLDER_CHANGES]
    if not readers or any(part.is_shell() for part in pipeline):
        return
    for part in pipeline:
        for body in part.heredocs:
            if any(text_reaches(body, folder) for folder in part.folders):
                raise Blocked(
                    f"a heredoc for `{readers[0].program}` that mentions src/ai/ (write the text to a file first)"
                )


def paths_of_diff(part: Part, words: list[str]) -> list[str]:
    """The paths of a git diff or status: after `--`, or else the words that are a file or folder in
    every place it may run, or that can't be told. With only exclusions, it is about everything else."""
    if "--" in part.words:
        paths = part.words[part.words.index("--") + 1 :]
    else:
        folders = [folder or SOMEWHERE for folder in part.folders]
        paths = [
            word
            for word in words
            if ANY in word or all(folder != SOMEWHERE and os.path.exists(os.path.join(folder, word)) for folder in folders)
        ]
    return [] if all(map(is_exclusion, paths)) else paths


def lists_ai(part: Part) -> bool:
    """Whether it lists files, and src/ai is where it looks."""
    words = [word for word in part.words[1:] if not word.startswith("-")]
    match part.program:
        case "find":
            paths = list(itertools.takewhile(lambda word: not re.match(r"[-(!]", word), part.words[1:]))
        case "grep" | "egrep" | "fgrep" if any(re.match(r"-\w*[rR]|--recursive", word) for word in part.words):
            paths = words[1:]
        case "rg":
            paths = words[1:]
        case "ls":
            paths = words
        case "git" if words[:1] in (["ls-files"], ["grep"]):
            paths = words[2:] if words[0] == "grep" else words[1:]
        case "git" if words[:1] in (["diff"], ["status"]):
            paths = paths_of_diff(part, words[1:])
        case _:
            return False
    names = [word.partition("=")[2] for word in part.words if word.startswith("--include=")]
    takes_name = ("-name", "-iname", "-g", "--glob", "--include")
    names += [after for word, after in zip(part.words, part.words[1:]) if word in takes_name]
    for folder in part.folders:
        if any(covers_ai(path, folder) for path in paths or ["."]):
            known = files_of_ai(top_with_ai(folder) or SOMEWHERE) if folder else files_of_ai(SOMEWHERE)
            return not names or any(glob(name).fullmatch(os.path.basename(file)) for name in names for file in known)
    return False


def check_lists(pipeline: list[Part]) -> None:
    """`git ls-files | xargs sed -i …`: a list with src/ai in it, for a program that may write."""
    if len(pipeline) < 2 or not any(map(lists_ai, pipeline)):
        return
    has_read = any(part.program == "read" for part in pipeline)
    for part in pipeline:
        names = [os.path.basename(word) for word in part.words]
        if "xargs" in names and names[0] in {"xargs", "timeout", "env", "nice"}:
            rest = names[names.index("xargs") + 1 :]
            runs = next((name for name in rest if re.fullmatch(r"[a-z][\w.-]*", name)), "echo")
        elif has_read and any(ANY in word for word in part.words[1:]):
            runs = names[0]
        else:
            continue
        if runs not in READ_ONLY and runs not in GIVEN_FILES_ONLY:
            raise Blocked(f"`{runs}` on a list of files with src/ai/ in it (leave it out of the list)")


def check_part(part: Part) -> None:
    for output in part.outputs:
        path = os.path.normpath(output.translate(PLAIN))
        if path != "/dev/null" and not path.startswith("/tmp/"):
            raise Blocked(f"a redirection to {path} in a command that names src/ai/")
    words, program = part.words, part.program
    if not words or program in FOLDER_CHANGES:
        return
    if program not in READ_ONLY:
        raise Blocked(f"`{words[0].translate(PLAIN)}` in a command that names src/ai/ (only read-only commands may)")
    if program == "find" and FIND_WRITES.intersection(words):
        raise Blocked("find with an action that writes or runs commands, on src/ai/")
    for call in calls_git(part) if program == "git" else []:
        if call.subcommand not in GIT_READS:
            raise Blocked(f"git {call.subcommand}, which may write files, in a command that names src/ai/")
        if call.has("--output"):
            raise Blocked("git writing its output to a file, in a command that names src/ai/")
        if any(word_reaches(value, call.cwd) for value in call.config):
            raise Blocked("a git setting that names src/ai/")


def check_command(command: str, cwd: str) -> None:
    try:
        walk = read_command(command, cwd)
    except Unparseable as problem:
        # Its parts can't be checked one by one, so only a command that can't spell src runs, and none
        # that could change a whole folder.
        text = unquoted(command)
        if re.search("src", text, re.I):
            raise Blocked(f"a command the guard can't parse ({problem}) that mentions src") from None
        if WHOLE_FOLDER.search(text):
            raise Blocked(f"a command the guard can't parse ({problem}) that may change a whole folder") from None
        return
    checkouts = checkouts_near(cwd)
    for part in walk.parts:
        check_whole_folder(part, checkouts)
        check_removal(part, checkouts)
        check_scripts(part)
    for pipeline in walk.pipelines:
        check_heredocs(pipeline)
        check_lists(pipeline)
    names_ai = any(reaches(part, with_vague=False) for part in walk.parts)
    for part in walk.parts:
        # `ls *; pnpm test` doesn't name src/ai: only the part with the star is about it.
        if names_ai or reaches(part):
            check_part(part)


def check_file(path: str, cwd: str) -> None:
    path = os.path.join(cwd, path)
    if AI_FILE.search(os.path.realpath(path)) or AI_FILE.search(os.path.normpath(path)):
        raise Blocked(f"editing {path}")


def main() -> int:
    try:
        give_up_after(MOST_SECONDS)
        call = json.load(sys.stdin)
        tool = call.get("tool_name", "")
        tool_input = call.get("tool_input") or {}
        cwd = call.get("cwd") or os.getcwd()
        if tool in {"Edit", "Write", "MultiEdit", "NotebookEdit"}:
            path = tool_input.get("file_path") or tool_input.get("notebook_path") or ""
            if path:
                check_file(path, cwd)
        elif tool == "Bash":
            check_command(tool_input.get("command") or "", cwd)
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
