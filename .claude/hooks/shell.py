"""Reads a shell command the way bash would, for the two PreToolUse guards (guard-src-ai.py and
guard-merge.py). Nothing is run.

`Reader` turns the text into tokens: quotes, $'…', comments, heredocs, $(…), `…`, <(…), ${…}, $((…))
and braces. `Walk` follows the tokens and lists every program with its arguments, its variables filled
in and every folder it could be running in. A folder isn't always certain: a `cd` may fail, may be
skipped by `&&`, or may happen in only one branch, so a program keeps all the folders that are
possible, and `None` among them stands for one that can't be told.

A shell's script counts as commands too: `bash -c`, `eval`, and what a heredoc, a here-string or an
`echo` in the same pipeline feeds to a shell.

Anything this can't make sense of raises `Unparseable`, and each guard decides what that means.
"""

import itertools
import os
import re
from collections.abc import Callable
from dataclasses import dataclass, field

SHELLS = {"bash", "sh", "zsh", "dash", "ksh"}
# Programs that run the command that follows them.
WRAPPERS = {
    "env", "command", "builtin", "exec", "nohup", "nice", "ionice", "setsid", "time", "timeout", "xargs",
    "mise", "stdbuf", "sudo", "find", "flock", "watch", "parallel",
}
# Words after which a new command starts.
OPENERS = {"do", "then", "else", "elif", "if", "while", "until", "!", "time"}
CLOSERS = {"do", "done", "then", "elif", "else", "fi", "esac"}
OPERATORS = (
    ";;&", "&>>", "<<<", "<<-", "&&", "||", ";;", ";&", "|&", "&>", ">>", ">|", ">&", "<>", "<<", "<&",
    ";", "|", "&", "(", "<", ">",
)
OUTPUT = {">", ">>", ">|", "&>", "&>>", ">&", "<>"}
REDIRECTS = OUTPUT | {"<", "<&", "<<<"}
NEXT_CASE = {";;", ";&", ";;&"}

ASSIGNMENT = re.compile(r"([A-Za-z_]\w*)(?:\[[^\]]*\])?(\+?)=(.*)", re.S)
ARRAY_START = re.compile(r"([A-Za-z_]\w*)\+?=")

# What bash treats as special, told apart from the same characters in quotes. ANY stands for text
# that can't be known, such as the value of a variable set elsewhere.
STAR, QUESTION, BRACKET, OPEN, COMMA, CLOSE, VAR, END, ANY = map(chr, range(0xE000, 0xE009))
SPECIAL = {"*": STAR, "?": QUESTION, "[": BRACKET, "{": OPEN, ",": COMMA, "}": CLOSE}
PLAIN = str.maketrans({**{mark: char for char, mark in SPECIAL.items()}, ANY: "$", VAR: "$", END: ""})
ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "a": "\a", "b": "\b", "e": "\x1b", "E": "\x1b", "f": "\f", "v": "\v"}
MOST_ALTERNATIVES = 256
MOST_FOLDERS = 16
MOST_PARTS = 5000
MOST_CALLS_DEEP = 3
MOST_ROUNDS = 3

Folders = frozenset[str | None]
NOWHERE: Folders = frozenset()


class Unparseable(Exception):
    pass


# --- Tokens --------------------------------------------------------------------------------------


@dataclass
class Token:
    """`op`, `word`, `heredoc` (its body), `commands` (the tokens of a substitution), `text` (what a
    ${…} mentions) or `arithmetic`."""

    kind: str
    text: str = ""
    inner: list["Token"] = field(default_factory=list)


class Reader:
    def __init__(self, text: str, at: int = 0):
        self.text = re.sub("[\ue000-\ue008]", "", text)
        self.at = at

    def rest(self, prefix: str) -> bool:
        return self.text.startswith(prefix, self.at)

    def read(self, in_parentheses: bool = False) -> list[Token]:
        """The tokens up to the end, or up to the `)` that closes a substitution."""
        out: list[Token] = []
        heredocs: list[tuple[Token, str, bool, bool]] = []
        word: str | None = None
        depth = 0
        starts = True  # whether a command may start here
        last = ""
        cases: list[str] = []  # for each open `case`: in its subject, a pattern or a body

        def finish() -> None:
            nonlocal word, starts, last
            if word is None:
                return
            if word in (OPEN, CLOSE):
                out.append(Token("op", word.translate(PLAIN)))
                starts, last = True, ""
            else:
                out.extend(Token("word", w) for w in braces(word))
                if word == "case" and starts:
                    cases.append("subject")
                elif word == "in" and cases and cases[-1] == "subject":
                    cases[-1] = "pattern"
                elif word == "esac" and cases and (starts or cases[-1] == "pattern"):
                    cases.pop()
                starts, last = starts and word in OPENERS, word
            word = None

        while self.at < len(self.text):
            char = self.text[self.at]
            if char == "\n":
                finish()
                self.at += 1
                out.append(Token("op", ";"))
                starts, last = True, ""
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
            elif self.rest("<(") or self.rest(">("):
                self.at += 2
                out.append(Token("commands", inner=self.read(in_parentheses=True)))
                word = (word or "") + "/dev/fd/63"
            elif char == "(" and word is not None and ARRAY_START.fullmatch(word):
                name = ARRAY_START.fullmatch(word)[1]  # type: ignore[index]
                self.at += 1
                elements = self.read(in_parentheses=True)
                out += [Token("word", f"{name}={t.text}") if t.kind == "word" else t for t in elements if t.kind != "op"]
                word = f"{name}=" if not elements else None
                starts = starts and word is not None
            elif char == "(" and word and word[-1] in f"!@+{STAR}{QUESTION}" and not (starts and word == "!"):
                self.at = self.closing(self.at, "()")  # an extended glob: !(docs)
                word = word[:-1] + STAR
            elif self.rest("((") and word is None and (starts or last == "for") and self.arithmetic(self.at, out):
                out.append(Token("arithmetic"))
                starts, last = False, ""
            elif char == ")":
                finish()
                self.at += 1
                if cases and cases[-1] == "pattern":
                    cases[-1] = "body"
                elif in_parentheses and depth == 0:
                    return out
                else:
                    depth -= 1
                out.append(Token("op", ")"))
                starts, last = True, ""
            elif operator := next((o for o in OPERATORS if self.rest(o)), None):
                # In `2>file` the 2 is no word.
                if operator[0] in "<>" and word is not None and word.isdigit():
                    word = None
                finish()
                self.at += len(operator)
                depth += operator == "(" and not (cases and cases[-1] == "pattern")
                if cases and operator in NEXT_CASE:
                    cases[-1] = "pattern"
                if operator in ("<<", "<<-"):
                    heredocs.append(self.heredoc_start(operator == "<<-"))
                    out.append(heredocs[-1][0])
                else:
                    out.append(Token("op", operator))
                    if operator not in REDIRECTS:
                        starts, last = True, ""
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
                text += self.expansion(out, is_quoted=True)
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
            if code[0] in "xuU" and len(code) > 1:
                return chr(int(code[1:], 16))
            if code[0] in "01234567":
                return chr(int(code, 8) & 0xFF)
            return ESCAPES.get(code, code)

        escape = r"\\(x[0-9a-fA-F]{1,2}|u[0-9a-fA-F]{1,4}|U[0-9a-fA-F]{1,8}|[0-7]{1,3}|.)"
        return re.sub(escape, decode, body[1], flags=re.S)

    def expansion(self, out: list[Token], is_quoted: bool = False) -> str:
        """$name, ${…}, $(…), $((…)) or `…`. A substitution's own commands go to `out`."""
        if self.rest("`"):
            body = re.compile(r"`((?:[^`\\]|\\.)*)`", re.S).match(self.text, self.at)
            if not body:
                raise Unparseable("no closing backtick")
            self.at = body.end()
            out.append(Token("commands", inner=Reader(re.sub(r"\\([`\\$])", r"\1", body[1])).read()))
            return ANY
        if self.rest("$((") and self.arithmetic(self.at + 1, out):
            return ANY
        if self.rest("$("):
            self.at += 2
            out.append(Token("commands", inner=self.read(in_parentheses=True)))
            return ANY
        if self.rest("${"):
            end = self.closing(self.at + 1, "{}", is_quoted)
            inside = self.text[self.at + 2 : end - 1]
            self.at = end
            name = re.fullmatch(r"(\w+)(?:\[[^\]]*\])?", inside)
            if name:
                return f"{VAR}{name[1]}{END}"
            # Such as ${x:-src/ai} or ${x:-$(rm …)}
            default = re.sub(r"^[!#]?\w+(\[[^\]]*\])?:?[-=+?]?", "", inside)
            out.append(Token("text", Reader(default).double_quoted(out, to_the_end=True)))
            return ANY
        name = re.compile(r"\$([A-Za-z_]\w*|[0-9@*#?$!-])").match(self.text, self.at)
        self.at = name.end() if name else self.at + 1
        return f"{VAR}{name[1]}{END}" if name else "$"

    def arithmetic(self, start: int, out: list[Token]) -> bool:
        """Passes the ((…)) that starts at `start`, where << is a shift. False if it's two subshells."""
        end = self.closing(start, "()")
        if self.closing(start + 1, "()") != end - 1:
            return False
        self.at = end
        Reader(self.text[start + 2 : end - 2]).double_quoted(out, to_the_end=True)
        return True

    def closing(self, start: int, pair: str, is_quoted: bool = False) -> int:
        """Where the bracket that opens at `start` has been closed: not by one that is escaped or in
        quotes. A plain { doesn't nest in ${…}."""
        at, depth = start + 1, 1
        while at < len(self.text):
            char = self.text[at]
            if char == "\\":
                at += 2
                continue
            if char == "'" and not is_quoted:
                at = self.text.find("'", at + 1) + 1
                if at == 0:
                    break
                continue
            if char == '"':
                nested = Reader(self.text, at + 1)
                nested.double_quoted([])
                at = nested.at
                continue
            if char == "`" or self.text.startswith(("$(", "${"), at):
                nested = Reader(self.text, at)
                nested.expansion([], is_quoted)
                at = nested.at
                continue
            depth += (char == pair[0] == "(") - (char == pair[1])
            at += 1
            if depth == 0:
                return at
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
    words: list[str] = []
    for choice in choices:
        words += braces(before + choice + after)
        if len(words) > MOST_ALTERNATIVES:
            raise Unparseable("too many alternatives in braces")
    return words


def unquoted(command: str) -> str:
    """The text with what bash removes before it reads a word taken out: line continuations, the
    $ of $'…' and $"…", quotes and backslashes. Spellings such as s''rc, s\\rc and s$''rc read src."""
    text = re.sub(r"\\\n", "", command)
    text = re.sub(r"\$(?=['\"])", "", text)
    return re.sub(r"['\"\\]", "", text)


# --- Paths ---------------------------------------------------------------------------------------


def is_literal(segment: str) -> bool:
    return not re.search(f"[*?\\[{STAR}{QUESTION}{BRACKET}{ANY}]", segment)


def parts_of(path: str, cwd: str | None) -> tuple[list[str], bool]:
    """The parts of a path, and whether they start at the root of the disk."""
    if re.match(r"~(/|$)", path):
        path = os.path.expanduser("~") + path[1:]
    elif re.match(r"~\+(/|$)", path):
        path = "." + path[2:]
    is_rooted = path.startswith("/")
    if not is_rooted and cwd is not None and not path.startswith(ANY):
        path, is_rooted = f"{cwd}/{path}", True
    parts: list[str] = []
    for part in path.split("/"):
        if part == ".." and parts and ANY not in parts[-1] and parts[-1] != "..":
            parts.pop()
        elif part == ".." and is_rooted and not parts:
            continue
        elif part not in ("", "."):
            parts.append(part)
    return parts, is_rooted


def resolve(path: str, cwd: str | None) -> str | None:
    """The folder or file a path names, or None if that can't be told."""
    parts, is_rooted = parts_of(path, cwd)
    return "/" + "/".join(parts) if is_rooted and all(map(is_literal, parts)) else None


# --- Following a command -------------------------------------------------------------------------


@dataclass
class Part:
    """One program with its arguments, and the folders it may run in."""

    words: list[str] = field(default_factory=list)
    # The variables set in front of it: LC_ALL=C git …
    settings: list[str] = field(default_factory=list)
    outputs: list[str] = field(default_factory=list)
    heredocs: list[Token] = field(default_factory=list)
    mentions: list[str] = field(default_factory=list)
    folders: Folders = NOWHERE

    @property
    def program(self) -> str:
        return os.path.basename(self.words[0]).translate(PLAIN) if self.words else ""

    def command(self) -> list[str]:
        """The words from the program that runs in the end: git in `timeout 9 git status`."""
        if self.program in WRAPPERS:
            for at, word in enumerate(self.words):
                if os.path.basename(word) in {"git", *SHELLS}:
                    return self.words[at:]
        return self.words

    def is_shell(self) -> bool:
        """Whether it runs commands that it reads from its input."""
        command = self.command()
        return bool(command) and os.path.basename(command[0]) in {*SHELLS, "source", "."}


class Walk:
    """Every part of a command. `parts` lists them all, `pipelines` the ones that share their input."""

    def __init__(self, folders: Folders, parent: "Walk | None" = None):
        self.folders = folders
        self.is_over = False  # after `exit`
        self.variables: dict[str, tuple[str, ...]] = dict(parent.variables) if parent else {}
        self.functions: dict[str, list[Token]] = dict(parent.functions) if parent else {}
        # Every folder so far, for `cd -` and `popd`. None: the one before this command, if any.
        self.visited: set[str | None] = parent.visited if parent else {None}
        self.visited |= folders
        self.calls: tuple[str, ...] = parent.calls if parent else ()
        self.parts: list[Part] = []
        self.pipelines: list[list[Part]] = []
        self.own: list[Part] = []  # without the parts that have a shell, and an input, of their own
        self.tokens: list[Token] = []
        self.at = 0
        if parent is None:
            self.variables["HOME"] = (os.path.expanduser("~"),)

    # What comes next

    def next(self) -> Token | None:
        """The next token. The commands of a substitution are followed on the way."""
        while self.at < len(self.tokens):
            token = self.tokens[self.at]
            if token.kind == "commands":
                self.at += 1
                self.apart(token.inner)
            elif token.kind == "text":
                self.at += 1
                self.add(Part(mentions=self.fill(token.text)))
            else:
                return token
        return None

    def next_is(self, *texts: str, kind: str = "op") -> bool:
        token = self.next()
        return token is not None and token.kind == kind and token.text in texts

    def next_ends(self, ends: tuple[str, ...]) -> bool:
        token = self.next()
        return token is not None and token.kind in ("op", "word") and token.text in ends

    def expect(self, *texts: str) -> None:
        if not self.next_ends(texts):
            token = self.next()
            raise Unparseable(f"{' or '.join(texts)} expected, not {token.text if token else 'the end'}")
        self.at += 1

    def newlines(self) -> None:
        while self.next_is(";"):
            self.at += 1

    # Lists and pipelines

    def follow(self, tokens: list[Token]) -> None:
        """Commands in this shell: the folders and variables they change stay changed."""
        outer, self.tokens, self.at = (self.tokens, self.at), tokens, 0
        self.commands()
        if self.next() is not None:
            raise Unparseable(f"an unexpected {self.tokens[self.at].text.translate(PLAIN)}")
        self.tokens, self.at = outer

    def apart(self, tokens: list[Token]) -> None:
        """Commands in a shell of their own: what they change stays there."""
        walk = Walk(self.folders, self)
        walk.follow(tokens)
        self.parts += walk.parts
        self.pipelines += walk.pipelines

    def script(self, text: str, is_apart: bool = True) -> None:
        tokens = Reader(text).read()
        (self.apart if is_apart else self.follow)(tokens)

    def commands(self, *ends: str) -> None:
        """Commands one after the other, up to one of the words in `ends`. A failure doesn't stop them."""
        while True:
            while self.next_is(";", "&"):
                self.at += 1
            if self.next() is None or self.next_ends(ends):
                return
            before = self.folders
            succeeded, failed = self.and_or()
            if self.next_is("&"):
                self.folders = before
            elif succeeded | failed:
                self.go(succeeded | failed)
            else:
                # Nothing after `exit` runs, but it's checked as if it did.
                self.folders, self.is_over = before, True
            token = self.next()
            if token is not None and not self.next_is(";", "&") and not self.next_ends(ends):
                raise Unparseable(f"an unexpected {token.text.translate(PLAIN)}")

    def and_or(self) -> tuple[Folders, Folders]:
        """The folders it may leave the shell in, for when it succeeds and for when it fails."""
        succeeded, failed = self.pipeline()
        while self.next_is("&&", "||"):
            is_and = self.next_is("&&")
            self.at += 1
            self.folders = (succeeded if is_and else failed) or self.folders
            runs = bool(succeeded if is_and else failed)
            self.newlines()
            then_succeeded, then_failed = self.pipeline()
            if not runs:
                then_succeeded = then_failed = NOWHERE
            if is_and:
                succeeded, failed = then_succeeded, failed | then_failed
            else:
                succeeded, failed = succeeded | then_succeeded, then_failed
        return succeeded, failed

    def pipeline(self) -> tuple[Folders, Folders]:
        is_negated = False
        while self.next_is("!", "time", kind="word"):
            is_negated ^= self.next_is("!", kind="word")
            self.at += 1
            if self.next_is("-p", kind="word"):
                self.at += 1
        before, first = self.folders, len(self.own)
        succeeded, failed, is_whole = self.command()
        while self.next_is("|", "|&"):
            self.at += 1
            self.folders = before
            self.newlines()
            self.command()
            # Each command of a pipeline has a shell of its own.
            succeeded = failed = before
            is_whole = True
        self.folders = before
        if is_whole:
            self.feed(self.own[first:])
        return (failed, succeeded) if is_negated else (succeeded, failed)

    def feed(self, pipeline: list[Part]) -> None:
        """Parts that share their input. If one is a shell, it runs what the others give it."""
        self.pipelines.append(pipeline)
        if not any(part.is_shell() for part in pipeline):
            return
        for part in pipeline:
            for heredoc in part.heredocs:
                self.script(heredoc.text)
            if part.program in {"echo", "printf"} and len(pipeline) > 1:
                self.script(re.sub(r"\\n", "\n", " ".join(part.words[1:]).translate(PLAIN)))

    # One command

    def command(self) -> tuple[Folders, Folders, bool]:
        """Where it may leave the shell, and whether its parts share their input: always for a simple
        command, and for a compound one if it has a redirection."""
        token = self.next()
        if token is None:
            raise Unparseable("a command is missing")
        if token.kind == "arithmetic":
            self.at += 1
        elif token.kind == "op" and token.text == "(":
            before = self.folders
            self.at += 1
            self.commands(")")
            self.expect(")")
            self.folders, self.is_over = before, False
        elif token.kind == "op" and token.text == "{":
            self.at += 1
            self.commands("}")
            self.expect("}")
        elif token.kind == "word" and token.text in ("if", "while", "until", "for", "select", "case"):
            self.at += 1
            {"if": self.if_, "case": self.case, "for": self.for_, "select": self.for_}.get(token.text, self.loop)()
        elif token.kind == "word" and token.text in CLOSERS:
            raise Unparseable(f"an unexpected {token.text}")
        elif self.defines_function():
            pass
        else:
            return (*self.simple(), True)
        left = NOWHERE if self.is_over else self.folders
        self.is_over = False
        redirections = Part(folders=self.folders)
        while self.redirection(redirections):
            pass
        has_any = bool(redirections.outputs or redirections.heredocs or redirections.mentions)
        if has_any:
            self.add(redirections)
        return left, left, has_any

    def branch(self, *ends: str) -> Folders:
        """The folders after a branch that starts where the shell is now, which stays there."""
        before = self.folders
        self.commands(*ends)
        after = NOWHERE if self.is_over else self.folders
        self.folders, self.is_over = before, False
        return after

    def leave(self, after: Folders) -> None:
        self.is_over = not after
        self.go(after or self.folders)

    def if_(self) -> None:
        after = NOWHERE
        while True:
            self.commands("then")
            self.expect("then")
            after |= self.branch("elif", "else", "fi")
            if self.next_is("elif", kind="word"):
                self.at += 1
                continue
            if self.next_is("else", kind="word"):
                self.at += 1
                after |= self.branch("fi")
            else:
                after |= self.folders
            self.expect("fi")
            return self.leave(after)

    def repeat(self, body: Callable[[], None]) -> None:
        """Follows a loop until going round again leads to no other folder."""
        start = self.at
        for _ in range(MOST_ROUNDS):
            self.at, before = start, self.folders
            body()
            self.go(before | self.folders)
            self.is_over = False
            if self.folders == before:
                return
        self.go(self.folders | {None})

    def loop(self) -> None:
        def body() -> None:
            self.commands("do")
            self.expect("do")
            self.commands("done")
            self.expect("done")

        self.repeat(body)

    def for_(self) -> None:
        token = self.next()
        if token is not None and token.kind == "arithmetic":
            self.at += 1
        elif token is not None and token.kind == "word":
            self.at += 1
            values = [ANY]
            self.newlines()
            if self.next_is("in", kind="word"):
                self.at += 1
                values = self.words()
            self.know(token.text, values)
            self.add(Part(mentions=values))
        self.newlines()
        is_braced = self.next_is("{")
        self.expect("do", "{")

        def body() -> None:
            self.commands("}" if is_braced else "done")
            self.expect("}" if is_braced else "done")

        self.repeat(body)

    def case(self) -> None:
        subject = self.words(until="in")
        self.add(Part(mentions=subject))
        self.expect("in")
        after = self.folders
        while True:
            self.newlines()
            if self.next_is("esac", kind="word"):
                self.at += 1
                return self.leave(after)
            if self.next_is("("):
                self.at += 1
            while not self.next_is(")"):  # a pattern is text to match, not a command
                if self.next() is None:
                    raise Unparseable("case without esac")
                self.at += 1
            self.at += 1
            after |= self.branch("esac", *NEXT_CASE)
            if self.next_is(*NEXT_CASE):
                self.at += 1

    def words(self, until: str = "") -> list[str]:
        """The words up to an operator, or up to `until`."""
        found: list[str] = []
        while (token := self.next()) is not None and token.kind == "word":
            if until and token.text == until and found:
                break
            found += self.fill(token.text)
            self.at += 1
        return found

    def defines_function(self) -> bool:
        """`name() { …; }` or `function name { …; }`. Its commands are checked here, and at each call."""
        start = self.at
        is_function = self.next_is("function", kind="word")
        self.at += is_function
        name = self.next()
        if name is None or name.kind != "word":
            self.at = start
            return False
        following = [t.text for t in self.tokens[self.at + 1 : self.at + 3] if t.kind == "op"]
        if following == ["(", ")"]:
            self.at += 3
        elif is_function:
            self.at += 1
        else:
            self.at = start
            return False
        self.newlines()
        body = self.at
        before = self.folders
        self.command()
        self.folders = before
        self.functions[name.text] = self.tokens[body : self.at]
        return True

    def redirection(self, part: Part) -> bool:
        """Reads one redirection into `part`, if one comes next."""
        token = self.next()
        if token is None:
            return False
        if token.kind == "heredoc":
            self.at += 1
            part.heredocs.append(token)
            return True
        if token.kind != "op" or token.text not in REDIRECTS:
            return False
        self.at += 1
        target = self.next()
        if target is None or target.kind != "word":
            raise Unparseable("a redirection without a file")
        self.at += 1
        words = self.fill(target.text)
        if token.text in OUTPUT:
            is_number = token.text == ">&" and re.fullmatch(r"\d+-?|-", target.text)
            part.outputs += [] if is_number else words
        else:
            part.mentions += words
            if token.text == "<<<":
                part.heredocs += [Token("heredoc", word.translate(PLAIN)) for word in words]
        return True

    def simple(self) -> tuple[Folders, Folders]:
        part = Part(folders=self.folders)
        is_test = self.next_is(BRACKET * 2, kind="word")
        while (token := self.next()) is not None:
            if is_test and part.words[-1:] != ["]]"]:
                # In [[ … ]], < and && compare.
                part.words += self.fill(token.text)
                self.at += 1
            elif self.redirection(part):
                continue
            elif token.kind == "word":
                self.at += 1
                words = self.fill(token.text)
                if not part.words and ASSIGNMENT.fullmatch(token.text):
                    part.settings += words
                elif not part.words and VAR in token.text and len(words) == 1:
                    part.words += words[0].split() or [""]  # x='git reset --hard'; $x
                else:
                    part.words += words
            else:
                break
        if part.program == "xargs":
            self.fill_xargs(part)
        self.add(part)
        return self.effects(part)

    @staticmethod
    def fill_xargs(part: Part) -> None:
        """What xargs adds can't be known: where -I puts it, or at the end."""
        mark = ""
        for word, after in zip(part.words, [*part.words[1:], ""]):
            option = re.fullmatch(r"-I(.*)|--replace(?:=(.*))?|-i(.*)", word, re.S)
            if option:
                mark = option[1] or option[2] or option[3] or (after if word == "-I" else "{}")
                break
        if mark:
            part.words = [ANY if w == mark else w.replace(mark, ANY) for w in part.words]
        else:
            part.words.append(ANY)

    def add(self, part: Part) -> None:
        part.folders = part.folders or self.folders
        self.parts.append(part)
        self.own.append(part)
        if len(self.parts) > MOST_PARTS:
            raise Unparseable("too many commands")

    # What it changes

    def fill(self, word: str) -> list[str]:
        """The word with its variables filled in: one for each value they may have."""
        pieces = re.split(f"{VAR}([^{END}]*){END}", word)
        values = [(piece,) if at % 2 == 0 else self.value(piece) for at, piece in enumerate(pieces)]
        count = 1
        for value in values:
            count *= len(value)
        if count > MOST_ALTERNATIVES:
            values = [value if at % 2 == 0 else (ANY,) for at, value in enumerate(values)]
        return ["".join(choice) for choice in itertools.product(*values)]

    def value(self, name: str) -> tuple[str, ...]:
        if name == "PWD":
            return tuple(folder or ANY for folder in self.folders)
        if name == "OLDPWD":
            return tuple(folder or ANY for folder in self.visited)
        return self.variables.get(name, (ANY,))

    def know(self, name: str, values: list[str]) -> None:
        """Adds values that a variable may have: an earlier one may still hold, if this is skipped."""
        known = tuple(dict.fromkeys((*self.variables.get(name, ()), *values)))
        self.variables[name] = known if len(known) <= MOST_ALTERNATIVES else (ANY,)

    def assign(self, words: list[str]) -> None:
        for match in filter(None, map(ASSIGNMENT.fullmatch, words)):
            before = self.variables.get(match[1], (ANY,)) if match[2] else ("",)
            self.know(match[1], [value + match[3] for value in before])

    def go(self, folders: Folders) -> None:
        if len(folders) > MOST_FOLDERS:
            folders = frozenset({None, *sorted(filter(None, folders))[:MOST_FOLDERS]})
        self.folders = folders
        self.visited |= self.folders

    def effects(self, part: Part) -> tuple[Folders, Folders]:
        """What a part changes for the ones after it, and the folders it leaves the shell in."""
        here, words, program = self.folders, part.words, part.program
        if not words:
            self.assign(part.settings)
        elif program in {"export", "local", "declare", "readonly", "typeset"}:
            self.assign(words[1:])
        elif program in {"read", "mapfile", "readarray", "unset", "getopts"} or words[:2] == ["printf", "-v"]:
            for word in words[1:]:
                self.know(word, [ANY])
        elif program in {"cd", "pushd", "popd"}:
            return self.change_folder(program, words[1:])
        elif program == "exit":
            return NOWHERE, NOWHERE
        elif program == "eval":
            self.script(" ".join(words[1:]).translate(PLAIN), is_apart=False)
        elif program in self.functions and self.calls.count(program) < MOST_CALLS_DEEP:
            outer, self.calls = self.calls, (*self.calls, program)
            self.follow(self.functions[program])
            self.calls = outer
        else:
            command = part.command()
            if os.path.basename(command[0]) in SHELLS:
                self.shell_script(command[1:])
        after = NOWHERE if self.is_over else self.folders
        self.folders, self.is_over = here, False
        return after, after

    def shell_script(self, args: list[str]) -> None:
        """The script of `bash -c`, which is the first word after the options."""
        at, has_script = 0, False
        while at < len(args) and re.match(r"[-+]", args[at]):
            has_script = has_script or bool(re.fullmatch(r"-\w*c\w*", args[at]))
            at += 2 if re.fullmatch(r"[-+]\w*[oO]", args[at]) else 1
        if has_script and at < len(args):
            self.script(args[at].replace(ANY, "$_").translate(PLAIN))

    def change_folder(self, program: str, args: list[str]) -> tuple[Folders, Folders]:
        targets = [a for a in args if not re.fullmatch(r"--|-[LPen@]+", a)]
        if program == "popd" or targets[:1] == ["-"] or (program == "pushd" and re.match(r"[-+]\d|$", "".join(targets))):
            return frozenset(self.visited), self.folders
        found: set[str | None] = set()
        for target in targets or ["~"]:
            found |= {resolve(target, folder) for folder in self.folders}
        is_certain = all(folder is not None and os.path.isdir(folder) for folder in found)
        self.visited |= found
        return frozenset(found), NOWHERE if is_certain else self.folders
