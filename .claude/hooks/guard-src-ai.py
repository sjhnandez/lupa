"""PreToolUse guard (plan 0.2 rule 1, 11.5, 11.7): src/ai/ is written by the maintainer only.

File tools (Edit, Write, MultiEdit, NotebookEdit) are blocked on any path that resolves under
src/ai/. A shell command is read the way bash would read it (quotes, $'…', comments, heredocs,
$(…), braces), following `cd` from the folder the call runs in and variables set in the same
command. Then:

1. If any word reaches src/ai (its path, a path relative to where the command is by then, a glob
   or an unknown variable that could match it, or the src folder itself), every part of the command
   must be a read-only program or `cd`, git may not rewrite files, and output may only be redirected
   to /dev/null or /tmp. Commands that don't reach src/ai run as usual.
2. A heredoc's body is data to a read-only program, such as `git commit -F -` or `cat`. A shell's
   body is checked as commands. For any other program (python3, node, gh) the body may not
   mention src/ai, or a glob that reaches it.
3. Git commands that throw away changes in the whole working tree name no path: `git reset --hard`,
   `git clean -f`, `git restore .`, `git checkout -- .` and the like are blocked wherever src/ai/ is
   in that tree. Changing branches, merging and pulling are not: git refuses to overwrite changes.

A command with unbalanced quotes can't be read. It is blocked if its text, with quotes,
backslashes and line continuations removed as bash would, mentions src in any case, and runs
otherwise.

This is a seatbelt, not a sandbox: a script in a file, or a path that a program puts together
itself, isn't seen. The permission rules in settings.json deny the file tools too, and the
`authorship` CI job is the backstop for anything a shell command hides. Exit code 2 blocks the call.
Apart from the unreadable case above, any error inside the guard also blocks (it fails closed).
"""

import itertools
import json
import os
import re
import sys
from dataclasses import dataclass, field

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
SHELLS = {"bash", "sh", "zsh", "dash", "ksh"}
# Programs that run the command that follows them.
WRAPPERS = {"env", "command", "exec", "nohup", "nice", "time", "timeout", "xargs", "mise", "stdbuf", "sudo"}
KEYWORDS = {"do", "then", "else", "elif", "if", "while", "until", "!"}
OPERATORS = (
    "&>>", "<<<", "<<-", "&&", "||", ";;", "|&", "&>", ">>", ">|", ">&", "<>", "<<", "<&", "<(", ">(",
    ";", "|", "&", "(", ")", "<", ">",
)
OUTPUT = {">", ">>", ">|", "&>", "&>>", ">&", "<>"}

AI_FILE = re.compile(r"(^|/)src/ai(/|$)")
AI_MENTION = re.compile(r"(^|[^\w.-])src/ai($|[^\w-])")
SRC_DIR = re.compile(r"(^|[^\w.-])src/?$")
ASSIGNMENT = re.compile(r"([A-Za-z_]\w*)\+?=(.*)", re.S)
# Where the paths inside a quoted text or a script end.
BETWEEN_PATHS = re.compile(r"[\s'\"`()=,:;<>|&]+")

# What bash treats as special, told apart from the same characters in quotes.
STAR, QUESTION, BRACKET, OPEN, COMMA, CLOSE, VAR, END, ANY = map(chr, range(0xE000, 0xE009))
SPECIAL = {"*": STAR, "?": QUESTION, "[": BRACKET, "{": OPEN, ",": COMMA, "}": CLOSE}
PLAIN = str.maketrans({**{mark: char for char, mark in SPECIAL.items()}, ANY: "$", VAR: "$", END: ""})
ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "a": "\a", "b": "\b", "e": "\x1b", "E": "\x1b", "f": "\f", "v": "\v"}
MOST_ALTERNATIVES = 256


class Blocked(Exception):
    pass


class Unparseable(Exception):
    pass


# --- Reading a command ---------------------------------------------------------------------------


@dataclass
class Token:
    """`op`, `word`, `heredoc` (its body), `commands` (the tokens of a substitution) or `text`."""

    kind: str
    text: str = ""
    inner: list["Token"] = field(default_factory=list)


class Reader:
    def __init__(self, text: str):
        self.text = re.sub("[\ue000-\ue008]", "", text)
        self.at = 0

    def rest(self, prefix: str) -> bool:
        return self.text.startswith(prefix, self.at)

    def read(self, in_parentheses: bool = False) -> list[Token]:
        """The tokens up to the end, or up to the `)` that closes a substitution."""
        out: list[Token] = []
        heredocs: list[tuple[Token, str, bool, bool]] = []
        word: str | None = None
        depth = 0

        def finish() -> None:
            nonlocal word
            if word in (OPEN, CLOSE):
                out.append(Token("op", word.translate(PLAIN)))
            elif word is not None:
                out.extend(Token("word", w) for w in braces(word))
            word = None

        while self.at < len(self.text):
            char = self.text[self.at]
            if char == "\n":
                finish()
                self.at += 1
                out.append(Token("op", ";"))
                for heredoc in heredocs:
                    self.heredoc_body(*heredoc, out)
                heredocs = []
            elif char.isspace():
                finish()
                self.at += 1
            elif char == "#" and word is None:
                end = self.text.find("\n", self.at)
                self.at = len(self.text) if end < 0 else end
            elif char == "\\":
                if not self.rest("\\\n"):
                    word = (word or "") + self.text[self.at + 1 : self.at + 2]
                self.at += 2
            elif char == "'":
                end = self.text.find("'", self.at + 1)
                if end < 0:
                    raise Unparseable("no closing quote")
                word = (word or "") + self.text[self.at + 1 : end]
                self.at = end + 1
            elif char == '"':
                self.at += 1
                word = (word or "") + self.double_quoted(out)
            elif char == "$" and self.rest("$'"):
                word = (word or "") + self.escaped_text()
            elif char == "$" and self.rest('$"'):
                self.at += 1
            elif char in "$`":
                word = (word or "") + self.expansion(out)
            elif char == ")" and in_parentheses and depth == 0:
                finish()
                self.at += 1
                return out
            elif operator := next((o for o in OPERATORS if self.rest(o)), None):
                # In `2>file` the 2 is no word.
                if operator[0] in "<>" and word is not None and word.isdigit():
                    word = None
                finish()
                self.at += len(operator)
                depth += operator.endswith("(") - (operator == ")")
                if operator in ("<<", "<<-"):
                    heredocs.append(self.heredoc_start(operator == "<<-"))
                    out.append(heredocs[-1][0])
                else:
                    out.append(Token("op", operator))
            else:
                word = (word or "") + SPECIAL.get(char, char)
                self.at += 1
        if in_parentheses:
            raise Unparseable("no closing parenthesis")
        finish()
        return out

    def double_quoted(self, out: list[Token], to_the_end: bool = False) -> str:
        """What is in double quotes. With `to_the_end`, a heredoc's body, where a quote is a quote."""
        text = ""
        while self.at < len(self.text):
            char = self.text[self.at]
            if char == '"' and not to_the_end:
                self.at += 1
                return text
            if char == "\\" and self.text[self.at + 1 : self.at + 2] in tuple('$`"\\\n'):
                text += self.text[self.at + 1].replace("\n", "")
                self.at += 2
            elif char in "$`":
                text += self.expansion(out)
            else:
                text += char
                self.at += 1
        if to_the_end:
            return text
        raise Unparseable("no closing quote")

    def escaped_text(self) -> str:
        """$'…', with its escapes: $'\\x73rc' is src."""
        body = re.compile(r"\$'((?:[^'\\]|\\.)*)'", re.S).match(self.text, self.at)
        if not body:
            raise Unparseable("no closing quote")
        self.at = body.end()

        def decode(match: re.Match[str]) -> str:
            code = match[1]
            if code[0] in "xuU":
                return chr(int(code[1:], 16))
            if code[0] in "01234567":
                return chr(int(code, 8) & 0xFF)
            return ESCAPES.get(code, code)

        escape = r"\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|.)"
        return re.sub(escape, decode, body[1], flags=re.S)

    def expansion(self, out: list[Token]) -> str:
        """$name, ${…}, $(…), $((…)) or `…`. A substitution's own commands go to `out`."""
        if self.rest("`"):
            body = re.compile(r"`((?:[^`\\]|\\.)*)`", re.S).match(self.text, self.at)
            if not body:
                raise Unparseable("no closing backtick")
            self.at = body.end()
            out.append(Token("commands", inner=Reader(re.sub(r"\\([`\\$])", r"\1", body[1])).read()))
            return ANY
        if self.rest("$(("):
            self.at = self.closing(self.at + 1, "()")
            return ANY
        if self.rest("$("):
            self.at += 2
            out.append(Token("commands", inner=self.read(in_parentheses=True)))
            return ANY
        if self.rest("${"):
            end = self.closing(self.at + 1, "{}")
            inside = self.text[self.at + 2 : end - 1]
            self.at = end
            if re.fullmatch(r"\w+", inside):
                return f"{VAR}{inside}{END}"
            # Such as ${x:-src/ai} or ${x:-$(rm …)}
            default = re.sub(r"^[!#]?\w+(\[[^\]]*\])?:?[-=+?]?", "", inside)
            out.append(Token("text", Reader(default).double_quoted(out, to_the_end=True)))
            return ANY
        name = re.compile(r"\$([A-Za-z_]\w*|[0-9@*#?$!-])").match(self.text, self.at)
        self.at = name.end() if name else self.at + 1
        return f"{VAR}{name[1]}{END}" if name else "$"

    def closing(self, start: int, pair: str) -> int:
        """Where the bracket that opens at `start` has been closed."""
        depth = 0
        for at in range(start, len(self.text)):
            depth += (self.text[at] == pair[0]) - (self.text[at] == pair[1])
            if depth == 0:
                return at + 1
        raise Unparseable("no closing bracket")

    def heredoc_start(self, tabs: bool) -> tuple[Token, str, bool, bool]:
        mark = re.compile(r"[ \t]*((?:'[^'\n]*'|\"[^\"\n]*\"|\\.|[^\s;|&<>()'\"\\])+)").match(self.text, self.at)
        if not mark:
            raise Unparseable("a heredoc without an end mark")
        self.at = mark.end()
        end = re.sub(r"['\"\\]", "", mark[1])
        return Token("heredoc"), end, tabs, end == mark[1]

    def heredoc_body(self, token: Token, end: str, tabs: bool, expands: bool, out: list[Token]) -> None:
        lines: list[str] = []
        while self.at < len(self.text):
            stop = self.text.find("\n", self.at)
            stop = len(self.text) if stop < 0 else stop
            line = self.text[self.at : stop]
            if (line.lstrip("\t") if tabs else line) == end:
                self.at = stop
                break
            lines.append(line)
            self.at = stop + 1
        token.text = "\n".join(lines)
        if expands:
            Reader(token.text).double_quoted(out, to_the_end=True)


def braces(word: str) -> list[str]:
    """{a,b} as bash expands it. A range of letters could be anything; one of numbers spells no name."""
    match = re.search(f"{OPEN}([^{OPEN}{CLOSE}]*){CLOSE}", word)
    if not match:
        return [word.translate({ord(OPEN): "{", ord(COMMA): ",", ord(CLOSE): "}"})]
    before, after = word[: match.start()], word[match.end() :]
    if COMMA in match[1]:
        choices = match[1].split(COMMA)
    else:
        is_range = ".." in match[1]
        choices = ["0" if match[1][0].isdigit() else STAR] if is_range else ["{" + match[1] + "}"]
    words = [w for choice in choices for w in braces(before + choice + after)]
    if len(words) > MOST_ALTERNATIVES:
        raise Blocked("a command with too many alternatives in braces to check")
    return words


# --- Does a path reach src/ai? -------------------------------------------------------------------


def pattern(segment: str) -> re.Pattern[str]:
    """One part of a path as a glob, whether bash expands it or the program that gets it."""
    text = segment.translate(str.maketrans({STAR: "*", QUESTION: "?", BRACKET: "["}))
    out, at = "", 0
    while at < len(text):
        char = text[at]
        choice = re.compile(r"\[([!^]?)(\]?[^\]]*)\]").match(text, at)
        if choice:
            inside = re.sub(r"([\\\[&~|])", r"\\\1", choice[2])
            out += f"[{'^' if choice[1] else ''}{inside}]"
            at = choice.end()
            continue
        out += ".*" if char in ("*", ANY) else "." if char == "?" else re.escape(char)
        at += 1
    try:
        return re.compile(out, re.S)
    except re.error:  # a class such as [z-a], which matches nothing
        return re.compile(re.escape(text))


def is_literal(segment: str) -> bool:
    return not re.search(f"[*?\\[{STAR}{QUESTION}{BRACKET}{ANY}]", segment)


def has_letters(segment: str) -> bool:
    return bool(re.sub(f"[*?{STAR}{QUESTION}{ANY}]", "", segment))


def parts_of(path: str, cwd: str | None) -> tuple[list[str], bool]:
    """The parts of a path, from the root of the disk if that is known."""
    if path.startswith("~/"):
        path = os.path.expanduser("~") + path[1:]
    is_rooted = path.startswith("/")
    if not is_rooted and cwd is not None and not path.startswith(ANY):
        path, is_rooted = f"{cwd}/{path}", True
    parts: list[str] = []
    for part in path.split("/"):
        if part == ".." and parts and ANY not in parts[-1] and parts[-1] != "..":
            parts.pop()
        elif part not in ("", "."):
            parts.append(part)
    return parts, is_rooted


def could_hold_src(parts: list[str], is_rooted: bool, needs_proof: bool) -> bool:
    """Whether the folder with these parts can be a checkout of this project. Without proof, a folder
    that isn't known, or isn't there, can."""
    if is_rooted and all(map(is_literal, parts)):
        folder = "/" + "/".join(parts)
        if os.path.isdir(folder):
            return os.path.isdir(os.path.join(folder, "src", "ai"))
    return not needs_proof


def path_reaches(path: str, cwd: str | None, is_quoted_text: bool = False) -> bool:
    parts, is_rooted = parts_of(path, cwd)
    for at, part in enumerate(parts):
        after = parts[at + 1] if at + 1 < len(parts) else None
        if after is None and is_quoted_text:
            continue
        pair = [part] if after is None else [part, after]
        if all(map(is_literal, pair)):
            if pair in (["src"], ["src", "ai"]):
                return True
            continue
        if not all(pattern(p).fullmatch(name) for p, name in zip(pair, ("src", "ai"))):
            continue
        # `$a/$b` says nothing. `*/*` does where src/ai is two folders down.
        is_vague = not any(map(has_letters, pair))
        if is_vague and (is_quoted_text or any(ANY in p for p in pair)):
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


def text_reaches(text: str) -> bool:
    """Whether a text, such as a script, names src/ai or a glob that reaches it."""
    if AI_MENTION.search(text):
        return True
    paths = (piece for piece in BETWEEN_PATHS.split(text) if "/" in piece)
    return any(path_reaches(path, None, is_quoted_text=True) for path in paths)


def word_reaches(word: str, cwd: str | None) -> bool:
    plain = normalized(word.translate(PLAIN))
    if AI_MENTION.search(plain) or SRC_DIR.search(plain):
        return True
    if re.search(r"\s", word):
        return text_reaches(word)
    option = re.fullmatch(r"-[\w-]*(?:=(.*))?", word, re.S)
    if option:
        return bool(option[1]) and path_reaches(option[1], cwd)
    assigned = ASSIGNMENT.fullmatch(word)
    return path_reaches(word, cwd) or bool(assigned and assigned[2] and path_reaches(assigned[2], cwd))


# --- Following a command -------------------------------------------------------------------------


@dataclass
class Part:
    """One program with its arguments, in the folder where it runs."""

    words: list[str] = field(default_factory=list)
    outputs: list[str] = field(default_factory=list)
    heredocs: list[str] = field(default_factory=list)
    mentions: list[str] = field(default_factory=list)
    cwd: str | None = None

    @property
    def program(self) -> str:
        return os.path.basename(self.words[0]) if self.words else ""

    def command(self) -> list[str]:
        """The words from the program that runs in the end: git in `timeout 9 git status`."""
        if self.program in WRAPPERS:
            for at, word in enumerate(self.words):
                if os.path.basename(word) in {"git", *SHELLS}:
                    return self.words[at:]
        return self.words

    def reaches(self) -> bool:
        # A program's bare name is no path.
        is_name = bool(self.words) and is_literal(self.words[0]) and "/" not in self.words[0]
        said = [*self.words[is_name:], *self.outputs, *self.mentions]
        is_inside = self.cwd is not None and bool(AI_FILE.search(self.cwd))
        return (is_inside and self.program != "cd") or any(word_reaches(w, self.cwd) for w in said)

    def only_reads(self) -> bool:
        subcommand, _, _ = git_call(self.words, self.cwd) if self.program == "git" else ("", [], None)
        return self.program in READ_ONLY and subcommand not in GIT_TREE_WRITERS


class Walk:
    """Every part of a command, with its variables filled in and the folder it runs in."""

    def __init__(self, cwd: str | None, variables: dict[str, tuple[str, ...]] | None = None):
        self.cwd = cwd
        self.variables = dict(variables or {})
        self.parts: list[Part] = []

    def fill(self, word: str) -> list[str]:
        """The word with its variables filled in: one for each value they may have."""
        pieces = re.split(f"{VAR}([^{END}]*){END}", word)
        values = [
            (piece,) if at % 2 == 0 else self.variables.get(piece, (ANY,)) for at, piece in enumerate(pieces)
        ]
        count = 1
        for value in values:
            count *= len(value)
        if count > MOST_ALTERNATIVES:
            values = [value if at % 2 == 0 else (ANY,) for at, value in enumerate(values)]
        return ["".join(choice) for choice in itertools.product(*values)]

    def inside(self, tokens: list[Token]) -> None:
        """Commands in a shell of their own: what they change stays there."""
        walk = Walk(self.cwd, self.variables)
        walk.follow(tokens)
        self.parts += walk.parts

    def follow(self, tokens: list[Token]) -> None:
        pipeline: list[Part] = []
        part = Part()
        folders: list[str | None] = []
        after = ""  # the redirection whose file comes next
        in_pattern = False  # after `case … in` or `;;`, up to the `)`: text to match, not a command

        def end_part() -> None:
            nonlocal part
            if part.words or part.outputs or part.heredocs or part.mentions:
                part.cwd = self.cwd
                pipeline.append(part)
                self.parts.append(part)
                self.apply(part)
            part = Part()

        for token in [*tokens, Token("op", ";")]:
            if token.kind == "commands":
                self.inside(token.inner)
            elif token.kind == "text":
                part.mentions += self.fill(token.text)
            elif token.kind == "heredoc":
                part.heredocs.append(token)  # its body is read at the end of the line
            elif token.kind == "word":
                words = self.fill(token.text)
                if after in OUTPUT:
                    is_number = after == ">&" and re.fullmatch(r"\d+|-", token.text)
                    part.outputs += [] if is_number else words
                elif after == "<<<":
                    part.heredocs += [Token("heredoc", w.translate(PLAIN)) for w in words]
                    part.mentions += words
                elif after:
                    part.mentions += words
                elif part.words or token.text not in KEYWORDS:
                    part.words += words
                    in_pattern = in_pattern or (words[-1] == "in" and part.words[0] == "case")
                after = ""
            elif token.text in OUTPUT or token.text in ("<", "<&", "<<<"):
                after = token.text
            elif in_pattern and token.text in ("|", ")", ";") and "esac" not in part.words:
                in_pattern = token.text != ")"
                part = Part()
            else:
                in_pattern = token.text == ";;"
                end_part()
                after = ""
                if token.text.endswith("("):
                    folders.append(self.cwd)
                elif token.text == ")" and folders:
                    self.cwd = folders.pop()
                if token.text not in ("|", "|&", "(", ")", "{", "}"):
                    self.check_heredocs(pipeline)
                    pipeline = []

    def apply(self, part: Part) -> None:
        """What a part changes for the ones after it: the folder and the variables."""
        words = part.words
        assigned = [m for m in map(ASSIGNMENT.fullmatch, words) if m]
        if words and (len(assigned) == len(words) or part.program in {"export", "local", "declare", "readonly"}):
            for match in assigned:
                known = self.variables.get(match[1], ())
                self.variables[match[1]] = tuple(dict.fromkeys((*known, match[2])))
        elif part.program == "for" and len(words) > 3 and words[2] == "in":
            self.variables[words[1]] = tuple(words[3:])
        elif part.program in {"read", "mapfile", "readarray", "unset"}:
            for word in words[1:]:
                self.variables.pop(word, None)
        elif part.program in {"cd", "pushd"}:
            folder = next((w for w in words[1:] if not re.fullmatch(r"--|-[LPe@]+", w)), "~/")
            parts, is_rooted = parts_of(folder, self.cwd)
            is_known = is_rooted and folder != "-" and all(map(is_literal, parts))
            self.cwd = "/" + "/".join(parts) if is_known else None
        elif part.program == "eval":
            self.follow(Reader(" ".join(words[1:]).translate(PLAIN)).read())
        else:
            command = part.command()
            if command and os.path.basename(command[0]) in SHELLS:
                for option, script in zip(command[1:], command[2:]):
                    if re.fullmatch(r"-\w*c", option):
                        self.inside(Reader(script.translate(PLAIN)).read())

    def check_heredocs(self, pipeline: list[Part]) -> None:
        bodies = [heredoc.text for part in pipeline for heredoc in part.heredocs]
        if not bodies or all(part.only_reads() for part in pipeline):
            return
        runs_it = any(os.path.basename((part.command() or [""])[0]) in SHELLS for part in pipeline)
        for body in bodies:
            if runs_it:
                self.inside(Reader(body).read())
            elif text_reaches(body):
                reader = next(part.program for part in pipeline if not part.only_reads())
                raise Blocked(f"a heredoc for `{reader}` that mentions src/ai/ (write the text to a file first)")


# --- The rules -----------------------------------------------------------------------------------


def git_call(words: list[str], cwd: str | None) -> tuple[str, list[str], str | None]:
    """The subcommand, its arguments, and the folder it works in."""
    rest = words[1:]
    while rest and rest[0].startswith("-"):
        option = rest.pop(0)
        if option in GIT_GLOBAL_WITH_VALUE and rest:
            value = rest.pop(0)
            if option in ("-C", "--work-tree"):
                parts, is_rooted = parts_of(value, cwd)
                cwd = "/" + "/".join(parts) if is_rooted and all(map(is_literal, parts)) else None
    return (rest[0], rest[1:], cwd) if rest else ("", [], cwd)


def top_with_ai(folder: str) -> str | None:
    """The top of the working tree this folder is in, if that tree has a src/ai."""
    while not os.path.exists(os.path.join(folder, ".git")):
        parent = os.path.dirname(folder)
        if parent == folder:
            return None
        folder = parent
    return folder if os.path.isdir(os.path.join(folder, "src", "ai")) else None


def covers_ai(pathspec: str, cwd: str, top: str) -> bool:
    """Whether a path given to git takes in src/ai. Git's stars cross folders."""
    magic = re.match(r":(?:\(([^)]*)\)|([/!^]*))", pathspec)
    if magic:
        kinds, signs = (magic[1] or "").split(","), magic[2] or ""
        if "exclude" in kinds or "!" in signs or "^" in signs:
            return False
        pathspec = pathspec[magic.end() :]
        if "top" in kinds or "/" in signs:
            cwd = top
    parts, _ = parts_of(pathspec, cwd)
    path, ai = "/" + "/".join(parts), f"{top}/src/ai"
    if ANY in path:
        return False
    if is_literal(path):
        return f"{ai}/".startswith(f"{path}/")
    return bool(pattern(path).match(f"{ai}/index.ts"))


def check_whole_tree(part: Part) -> None:
    command = part.command()
    if not command or os.path.basename(command[0]) != "git":
        return
    subcommand, args, cwd = git_call(command, part.cwd)
    options = {a for a in args[: args.index("--") if "--" in args else None] if a.startswith("-")}
    letters = {letter for o in options if not o.startswith("--") for letter in o[1:]}
    paths = [a for a in args if not a.startswith("-")]

    def any_covers(default: str | None = None) -> bool:
        if cwd is None:
            return "." in (paths or [default])
        top = top_with_ai(cwd)
        where = paths or ([default] if default else [])
        return top is not None and any(covers_ai(path, cwd, top) for path in where)

    def is_ours() -> bool:
        return cwd is None or top_with_ai(cwd) is not None

    match subcommand:
        case "reset":
            drops = "--hard" in options and is_ours()
        case "clean":
            is_dry = "n" in letters or "--dry-run" in options
            drops = not is_dry and ("f" in letters or "--force" in options) and any_covers(".")
        case "restore":
            only_index = ("--staged" in options or "S" in letters) and not ("--worktree" in options or "W" in letters)
            drops = not only_index and any_covers()
        case "checkout" | "switch":
            forced = "f" in letters or bool(options & {"--force", "--discard-changes"})
            drops = (forced and is_ours()) or (subcommand == "checkout" and any_covers())
        case "rm":
            drops = not options & {"--cached", "--dry-run"} and "n" not in letters and any_covers()
        case "checkout-index":
            drops = ("a" in letters or "--all" in options) and is_ours()
        case "read-tree":
            drops = "u" in letters and is_ours()
        case _:
            drops = False
    if drops:
        raise Blocked(f"git {subcommand} on the whole working tree, which holds src/ai/ (name the paths it's for)")


def check_part(part: Part) -> None:
    for output in part.outputs:
        path = os.path.normpath(output.translate(PLAIN))
        if path != "/dev/null" and not path.startswith("/tmp/"):
            raise Blocked(f"a redirection to {path} in a command that names src/ai/")
    words, program = part.words, part.program
    if not words or program == "cd" or all(map(ASSIGNMENT.fullmatch, words)):
        return
    if program not in READ_ONLY:
        raise Blocked(f"`{words[0]}` in a command that names src/ai/ (only read-only commands may)")
    if program == "find" and FIND_WRITES.intersection(words):
        raise Blocked("find with an action that writes or runs commands, on src/ai/")
    if program == "git":
        if any(w == "--output" or w.startswith("--output=") for w in words):
            raise Blocked("git writing its output to a file, in a command that names src/ai/")
        subcommand, _, _ = git_call(words, part.cwd)
        if subcommand in GIT_TREE_WRITERS:
            raise Blocked(f"git {subcommand}, which rewrites files, in a command that names src/ai/")


def unquoted(command: str) -> str:
    """The text with what bash removes before it reads a word taken out: line continuations, the
    $ of $'…' and $"…", quotes and backslashes. Spellings such as s''rc, s\\rc and s$''rc read src."""
    text = re.sub(r"\\\n", "", command)
    text = re.sub(r"\$(?=['\"])", "", text)
    return re.sub(r"['\"\\]", "", text)


def check_command(command: str, cwd: str) -> None:
    walk = Walk(cwd, {"PWD": (cwd,), "HOME": (os.path.expanduser("~"),)})
    try:
        walk.follow(Reader(command).read())
    except Unparseable:
        # Its parts can't be checked one by one, so only a command that can't spell src runs.
        if re.search("src", unquoted(command), re.I):
            raise Blocked("a command the guard can't parse (check its quoting) that mentions src") from None
        return
    for part in walk.parts:
        check_whole_tree(part)
    if any(part.reaches() for part in walk.parts):
        for part in walk.parts:
            check_part(part)


def check_file(path: str, cwd: str) -> None:
    path = os.path.join(cwd, path)
    if AI_FILE.search(os.path.realpath(path)) or AI_FILE.search(os.path.normpath(path)):
        raise Blocked(f"editing {path}")


def main() -> int:
    try:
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
