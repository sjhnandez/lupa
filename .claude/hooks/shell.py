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
import math
import os
import re
import signal
from collections.abc import Callable
from dataclasses import dataclass, field

SHELLS = {"bash", "sh", "zsh", "dash", "ksh"}
# Programs that run the command that follows them.
WRAPPERS = {
    "env", "command", "builtin", "exec", "nohup", "nice", "ionice", "setsid", "time", "timeout", "xargs",
    "mise", "stdbuf", "sudo", "find", "flock", "watch", "parallel", "su", "script",
    "pnpm", "pnpx", "npx",
}
# The ones that take a whole command as one word.
TAKES_SCRIPT = {"env", "flock", "watch", "parallel", "su", "script"}
# Words after which a new command starts.
OPENERS = {"do", "then", "else", "elif", "if", "while", "until", "!", "time", "coproc"}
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

# What bash treats as special, told apart from the same characters in quotes. A variable is VAR or, out
# of quotes, LOOSE, then its name and END. BREAK is where bash splits a value into words. ANY stands for
# text that can't be known, such as the value of a variable set elsewhere.
STAR, QUESTION, BRACKET, OPEN, COMMA, CLOSE, VAR, LOOSE, END, ANY, BREAK = map(chr, range(0xE000, 0xE00B))
# One of these after ANY says which substitution it was, so that its text can be looked up if it's known.
FIRST_SOURCE, LAST_SOURCE = 0xF0000, 0xFFFFF
SOURCE = re.compile(f"{ANY}?([{chr(FIRST_SOURCE)}-{chr(LAST_SOURCE)}])")
VARIABLE = re.compile(f"([{VAR}{LOOSE}])([^{END}]*){END}")
SPECIAL = {"*": STAR, "?": QUESTION, "[": BRACKET, "{": OPEN, ",": COMMA, "}": CLOSE}
PLAIN = str.maketrans({**{mark: char for char, mark in SPECIAL.items()}, ANY: "$", VAR: "$", LOOSE: "$", END: "", BREAK: " "})
ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "a": "\a", "b": "\b", "e": "\x1b", "E": "\x1b", "f": "\f", "v": "\v"}
MOST_ALTERNATIVES = 256
MOST_FOLDERS = 16
MOST_PARTS = 20000
MOST_CALLS_DEEP = 3
MOST_ROUNDS = 3
MOST_SECONDS = 10

Folders = frozenset[str | None]
NOWHERE: Folders = frozenset()


class Unparseable(Exception):
    pass


class TooMuch(Exception):
    """A command that would take too long to follow. Unlike one that can't be read, it always blocks."""


def give_up_after(seconds: int) -> None:
    """Blocks the call if the guard is still busy by then: a hook that Claude Code stops for taking too
    long doesn't block anything. It exits on the spot, since an error could be caught on its way."""

    def give_up(*_: object) -> None:
        os.write(2, f"Blocked: checking this command took more than {seconds} s.\n".encode())
        os._exit(2)

    signal.signal(signal.SIGALRM, give_up)
    signal.alarm(seconds)


SOURCES = itertools.count(FIRST_SOURCE)


# --- Tokens --------------------------------------------------------------------------------------


@dataclass
class Token:
    """`op`, `word`, `heredoc` (its body), `commands` (the tokens of a substitution, whose mark is in
    `text`), `text` (what a ${…} mentions), `arithmetic`, or `changes` (a variable that one sets)."""

    kind: str
    text: str = ""
    inner: list["Token"] = field(default_factory=list)


def substitution(inner: list[Token], out: list[Token]) -> str:
    """Puts its commands in `out`, and gives the mark for its text."""
    mark = chr(next(SOURCES))
    out.append(Token("commands", mark, inner))
    return mark


class Reader:
    def __init__(self, text: str, at: int = 0):
        self.text = re.sub(f"[{STAR}-{BREAK}{chr(FIRST_SOURCE)}-{chr(LAST_SOURCE)}]", "", text)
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
            if word in (OPEN, CLOSE) and starts:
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
                is_name = last in ("function", "coproc")
                starts, last = is_name or (starts and word in OPENERS), word if starts else ""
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
                word = (word or "") + "/dev/fd/63" + substitution(self.read(in_parentheses=True), out)
            elif char == "(" and word is not None and ARRAY_START.fullmatch(word):
                name = ARRAY_START.fullmatch(word)[1]  # type: ignore[index]
                self.at += 1
                elements = self.read(in_parentheses=True)
                out += [t for t in elements if t.kind not in ("op", "word")]
                plus = "+" if word.endswith("+=") else ""
                word = f"{name}{plus}=" + "".join(BREAK + t.text for t in elements if t.kind == "word")
            elif char == "(" and word and word[-1] in f"!@+{STAR}{QUESTION}" and not (starts and word == "!"):
                self.at = self.closing(self.at, "()")  # an extended glob: !(docs)
                word = word[:-1] + STAR
            elif self.rest("((") and word is None and (starts or last == "for") and self.arithmetic(self.at, out):
                out.append(Token("arithmetic"))
                starts, last = True, ""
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
            return ANY + substitution(Reader(re.sub(r"\\([`\\$])", r"\1", body[1])).read(), out)
        if self.rest("$((") and self.arithmetic(self.at + 1, out):
            return ANY
        if self.rest("$("):
            self.at += 2
            return ANY + substitution(self.read(in_parentheses=True), out)
        if self.rest("${"):
            end = self.closing(self.at + 1, "{}", is_quoted)
            inside = self.text[self.at + 2 : end - 1]
            self.at = end
            name = re.fullmatch(r"(\w+(?:\[[^\]]*\])?|[@*]|(?:\w+\[[@*]\]|[@*]):\s*\d+(?::\d+)?)", inside)
            if name:
                return f"{VAR if is_quoted else LOOSE}{name[1]}{END}"
            # Such as ${x:-src/ai} or ${x:-$(rm …)}
            default = re.sub(r"^[!#]?\w+(\[[^\]]*\])?:?[-=+?]?", "", inside)
            out.append(Token("text", Reader(default).double_quoted(out, to_the_end=True)))
            named = re.match(r"(\w+):?[-=?]", inside)
            return f"{VAR if is_quoted else LOOSE}{named[1]}?{END}" if named else ANY
        name = re.compile(r"\$([A-Za-z_]\w*|[0-9@*#?$!-])").match(self.text, self.at)
        self.at = name.end() if name else self.at + 1
        return f"{VAR if is_quoted else LOOSE}{name[1]}{END}" if name else "$"

    def arithmetic(self, start: int, out: list[Token]) -> bool:
        """Passes the ((…)) that starts at `start`, where << is a shift. False if it's two subshells."""
        end = self.closing(start, "()")
        if self.closing(start + 1, "()") != end - 1:
            return False
        self.at = end
        inside = self.text[start + 2 : end - 2]
        out += [Token("changes", name) for name in changed_by(inside)]
        Reader(inside).double_quoted(out, to_the_end=True)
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


def changed_by(arithmetic: str) -> list[str]:
    """The variables that an expression such as n++ or n += 2 sets."""
    after = r"([A-Za-z_]\w*)\s*(?:\[[^\]]*\]\s*)?(?:\+\+|--|(?:<<|>>|[-+*/%&|^])?=(?!=))"
    return re.findall(after, arithmetic) + re.findall(r"(?:\+\+|--)\s*([A-Za-z_]\w*)", arithmetic)


def braces(word: str) -> list[str]:
    """{a,b} and {1..9} as bash expands them."""
    match = re.search(f"{OPEN}([^{OPEN}{CLOSE}]*){CLOSE}", word)
    if not match:
        return [word.translate({ord(OPEN): "{", ord(COMMA): ",", ord(CLOSE): "}"})]
    before, after = word[: match.start()], word[match.end() :]
    if COMMA in match[1]:
        choices = match[1].split(COMMA)
    else:
        choices = in_range(match[1]) if ".." in match[1] else ["{" + match[1] + "}"]
    words: list[str] = []
    for choice in choices:
        words += braces(before + choice + after)
        if len(words) > MOST_ALTERNATIVES:
            raise Unparseable("too many alternatives in braces")
    return words


def in_range(text: str) -> list[str]:
    """What {1..9} or {a..e} stands for, or ANY if that is too much or can't be told."""
    ends = re.fullmatch(r"(-?\d+)\.\.(-?\d+)(?:\.\.-?\d+)?|([A-Za-z])\.\.([A-Za-z])", text)
    if not ends:
        return [ANY]
    first, last = (int(ends[1]), int(ends[2])) if ends[1] else (ord(ends[3]), ord(ends[4]))
    if abs(last - first) >= MOST_ALTERNATIVES // 2 or re.match(r"-?0\d", text):
        return [ANY]
    return [str(n) if ends[1] else chr(n) for n in range(min(first, last), max(first, last) + 1)]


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
    elif re.match(r"~-(/|$)", path):
        path = ANY + path[2:]  # $OLDPWD
    elif re.match(r"~\w", path):
        path = os.path.expanduser(path)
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
    heredocs: list[str] = field(default_factory=list)
    mentions: list[str] = field(default_factory=list)
    # What the substitutions in its words are known to say, such as "$(cat <<'EOF' … EOF)".
    given: list[str] = field(default_factory=list)
    folders: Folders = NOWHERE
    variables: dict[str, tuple[str, ...]] = field(default_factory=dict)
    repeats: bool = False  # in a loop, where what follows it may also come before it
    # The words and settings with the marks of substitutions still in them.
    marked: list[str] = field(default_factory=list)
    marked_settings: list[str] = field(default_factory=list)

    @property
    def program(self) -> str:
        return os.path.basename(self.words[0]).translate(PLAIN) if self.words else ""

    def command(self, *names: str) -> list[str]:
        """The words from the program that runs in the end: git in `timeout 9 git status`. It is looked
        for by its name, which is git or a shell if no other is given."""
        if self.program in WRAPPERS and self.program not in names:
            for at, word in enumerate(self.words):
                if os.path.basename(word) in (names or {"git", *SHELLS}):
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
        self.is_over = False  # after `exit`, or a jump
        self.jumped = NOWHERE  # where `break`, `continue` and `return` left the shell
        self.variables: dict[str, tuple[str, ...]] = dict(parent.variables) if parent else {}
        self.functions: dict[str, list[Token]] = dict(parent.functions) if parent else {}
        self.calls: tuple[str, ...] = parent.calls if parent else ()
        self.loops: int = parent.loops if parent else 0  # how many it is in
        self.parts: list[Part] = []
        self.pipelines: list[list[Part]] = []
        self.own: list[Part] = []  # without the parts that have a shell, and an input, of their own
        self.tokens: list[Token] = []
        self.at = 0
        # The rest is shared by all the shells of one command.
        # Every folder so far, for `cd -` and `popd`. None: the one before this command, if any.
        self.visited: set[str | None] = parent.visited if parent else {None}
        self.visited |= folders
        self.texts: dict[str, str] = parent.texts if parent else {}
        self.paths: dict[str, str] = parent.paths if parent else {}  # what `$(pwd)` gives
        self.called: set[str] = parent.called if parent else set()
        self.defined: list[tuple[str, Walk]] = parent.defined if parent else []
        self.traps: list[str] = parent.traps if parent else []
        if parent is None:
            self.variables["HOME"] = (os.path.expanduser("~"),)

    def finish(self) -> None:
        """What only counts at the end: scripts for `trap`, and functions that nothing calls by name."""
        for text in list(self.traps):
            self.script(text, frozenset(self.visited - {None}) or self.folders)
        for name, body in self.defined:
            if name not in self.called:
                self.take(body)

    # What comes next

    def next(self) -> Token | None:
        """The next token. The commands of a substitution are followed on the way."""
        while self.at < len(self.tokens):
            token = self.tokens[self.at]
            if token.kind == "commands":
                self.at += 1
                walk = self.apart(token.inner)
                self.texts[token.text] = "\n".join(filter(None, map(self.printed, walk.own)))
                if len(walk.own) == 1 and (path := printed_path(walk.own[0])):
                    self.paths[token.text] = path
            elif token.kind == "text":
                self.at += 1
                self.mention([token])
            elif token.kind == "changes":
                self.at += 1
                self.know(token.text, [ANY])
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

    def apart(self, tokens: list[Token], folders: Folders = NOWHERE, args: list[str] | None = None) -> "Walk":
        """Commands in a shell of their own: what they change stays there."""
        walk = Walk(folders or self.folders, self)
        if args is not None:
            walk.position(args)
        walk.follow(tokens)
        self.take(walk)
        return walk

    def take(self, walk: "Walk") -> None:
        self.parts += walk.parts
        self.pipelines += walk.pipelines
        if len(self.parts) > MOST_PARTS:
            raise TooMuch("too many commands to follow")

    def script(self, text: str, folders: Folders = NOWHERE, args: list[str] | None = None) -> None:
        self.apart(Reader(text).read(), folders, args)

    def commands(self, *ends: str) -> None:
        """Commands one after the other, up to one of the words in `ends`. A failure doesn't stop them."""
        while True:
            while self.next_is(";", "&"):
                self.at += 1
            if self.next() is None or self.next_ends(ends):
                return
            before, variables = self.folders, dict(self.variables)
            succeeded, failed = self.and_or()
            if self.next_is("&"):
                self.folders, self.variables = before, variables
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
        variables = dict(self.variables)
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
        self.doubt(variables)
        return succeeded, failed

    def pipeline(self) -> tuple[Folders, Folders]:
        is_negated = False
        while self.next_is("!", "time", "coproc", kind="word"):
            is_negated ^= self.next_is("!", kind="word")
            is_coproc = self.next_is("coproc", kind="word")
            self.at += 1
            if is_coproc and [(t.kind, t.text) for t in self.tokens[self.at + 1 : self.at + 2]] in ([("op", "{")], [("op", "(")]):
                self.at += 1  # its name
            if self.next_is("-p", kind="word"):
                self.at += 1
        before, first, variables = self.folders, len(self.own), dict(self.variables)
        succeeded, failed, is_whole = self.command()
        while self.next_is("|", "|&"):
            # Each command of a pipeline has a shell of its own.
            self.at += 1
            self.folders, self.variables = before, dict(variables)
            self.newlines()
            self.command()
            self.variables = dict(variables)
            succeeded = failed = before
            is_whole = True
        self.folders = before
        if is_whole:
            self.feed(self.own[first:])
        return (failed, succeeded) if is_negated else (succeeded, failed)

    def feed(self, pipeline: list[Part]) -> None:
        """Parts that share their input. A shell among them runs what the others give it."""
        self.pipelines.append(pipeline)
        folders = frozenset(folder for part in pipeline if part.is_shell() for folder in part.folders)
        if folders:
            for text in filter(None, map(self.printed, pipeline)):
                self.script(text, folders)

    def printed(self, part: Part) -> str:
        """What a part passes on, as far as that is written in the command."""
        texts = list(part.heredocs)
        if part.program in ("echo", "printf"):
            words = [self.spelled(word) for word in part.marked[1:]]
            while words and re.fullmatch(r"-[neE]+" if part.program == "echo" else "--", words[0]):
                words.pop(0)
            text = " ".join(words) if part.program == "echo" else formatted(*words[:1], words=words[1:])
            texts.append(text.replace("\\n", "\n"))
        return "\n".join(texts)

    def spelled(self, word: str) -> str:
        """A word as text, with what its substitutions are known to say."""
        text = SOURCE.sub(lambda mark: self.texts.get(mark[1]) or "$_", word)
        return text.replace(ANY, "$_").translate(PLAIN)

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
            before, variables = self.folders, dict(self.variables)
            self.at += 1
            self.commands(")")
            self.expect(")")
            self.folders, self.variables, self.is_over = before, variables, False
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
        redirections = []
        while found := self.redirection():
            redirections.append(found)
        for part in self.build(redirections):
            self.add(part)
        return left, left, bool(redirections)

    def branch(self, *ends: str) -> Folders:
        """The folders after a branch that starts where the shell is now, which stays there."""
        before, variables = self.folders, dict(self.variables)
        self.commands(*ends)
        after = NOWHERE if self.is_over else self.folders
        self.folders, self.is_over = before, False
        self.doubt(variables)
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
        """Follows a loop until going round again leads to no other folder and no other value."""
        start, outer, variables = self.at, self.jumped, dict(self.variables)
        self.loops += 1
        for _ in range(MOST_ROUNDS):
            self.at, before, known, self.jumped = start, self.folders, dict(self.variables), NOWHERE
            body()
            self.go(before | self.folders | self.jumped)
            self.is_over = False
            if self.folders == before and self.variables == known:
                break
        else:
            if self.folders != before:
                self.go(self.folders | {None})
        self.loops -= 1
        self.jumped = outer | self.jumped  # `break 2`
        self.doubt(variables)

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
            values = [Token("word", f"{VAR}@{END}")]
            self.newlines()
            if self.next_is("in", kind="word"):
                self.at += 1
                values = self.words()
            self.know(token.text, self.mention(values))
        self.newlines()
        is_braced = self.next_is("{")
        self.expect("do", "{")

        def body() -> None:
            self.commands("}" if is_braced else "done")
            self.expect("}" if is_braced else "done")

        self.repeat(body)

    def case(self) -> None:
        self.mention(self.words(until="in"))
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

    def words(self, until: str = "") -> list[Token]:
        """The words up to an operator, or up to `until`."""
        found: list[Token] = []
        while (token := self.next()) is not None and token.kind == "word":
            if until and token.text == until and found:
                break
            found.append(token)
            self.at += 1
        return found

    def mention(self, words: list[Token]) -> list[str]:
        """Words that name no program, such as the list of a `for`. Gives every value they can have."""
        part = Part()
        for token in words:
            for chosen in self.choices([token.text]):
                part.marked += self.fill(token.text, chosen)
        part.mentions = list(map(self.without_marks, part.marked))
        self.add(part)
        return list(dict.fromkeys(part.marked))

    def defines_function(self) -> bool:
        """`name() { …; }` or `function name { …; }`. Its commands are checked at each call."""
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
        body = Walk(self.folders, self)
        body.tokens, body.at = self.tokens, self.at
        body.variables.pop("@", None)
        body.command()
        self.functions[name.text] = self.tokens[self.at : body.at]
        self.defined.append((name.text, body))
        self.at = body.at
        return True

    def redirection(self) -> tuple[str, Token] | None:
        """One redirection, if one comes next: its operator, and its file or text."""
        token = self.next()
        if token is not None and token.kind == "heredoc":
            self.at += 1
            return "<<", token
        if token is None or token.kind != "op" or token.text not in REDIRECTS:
            return None
        self.at += 1
        target = self.next()
        if target is None or target.kind != "word":
            raise Unparseable("a redirection without a file")
        self.at += 1
        return token.text, target

    def simple(self) -> tuple[Folders, Folders]:
        found: list[tuple[str, Token]] = []
        is_test = self.next_is(BRACKET * 2, kind="word")
        while (token := self.next()) is not None:
            if is_test and (not found or found[-1][1].text != "]]"):
                found.append(("test", token))  # in [[ … ]], < and && compare
                self.at += 1
            elif redirection := self.redirection():
                found.append(redirection)
            elif token.kind == "word":
                found.append(("word", token))
                self.at += 1
            else:
                break
        succeeded = failed = NOWHERE
        for part in self.build(found):
            self.add(part)
            then_succeeded, then_failed = self.effects(part)
            succeeded, failed = succeeded | then_succeeded, failed | then_failed
        return succeeded, failed

    def build(self, found: list[tuple[str, Token]]) -> list[Part]:
        """The program with its redirections: once for each value its variables may have."""
        parts = []
        for chosen in self.choices([token.text for kind, token in found if kind != "<<"]) if found else []:
            part = Part()
            outputs, inputs = [], []
            for kind, token in found:
                is_assignment = bool(ASSIGNMENT.fullmatch(token.text))
                if kind == "<<":
                    part.heredocs.append(token.text)
                    continue
                words = self.fill(token.text, chosen, splits=kind == "word" and not is_assignment)
                if kind == "word" and is_assignment and not part.marked:
                    part.marked_settings += words
                elif kind in ("word", "test"):
                    part.marked += words
                elif kind in OUTPUT:
                    is_number = kind == ">&" and re.fullmatch(r"\d+-?|-", token.text)
                    outputs += [] if is_number else words
                else:
                    inputs += words
                    if kind == "<<<":
                        part.heredocs += map(self.spelled, words)
            while part.marked[:1] in (["builtin"], ["command"]) and part.marked[1:2] not in (["-v"], ["-V"]):
                part.marked = part.marked[2 if part.marked[1:2] in (["-p"], ["--"]) else 1 :]
            names = [os.path.basename(word) for word in part.marked]
            if names[:1] and names[0] in WRAPPERS and "xargs" in names:
                at = names.index("xargs")
                part.marked[at:] = with_input(part.marked[at:])
            part.words, part.settings, part.outputs, part.mentions = (
                list(map(self.without_marks, words)) for words in (part.marked, part.marked_settings, outputs, inputs)
            )
            part.settings = [
                f"{name}={element}"
                for name, _, value in (setting.partition("=") for setting in part.settings)
                for element in (value.split(BREAK)[1:] if value.startswith(BREAK) else [value])
            ]
            marks = SOURCE.findall("".join([*part.marked, *part.marked_settings]))
            part.given = [self.texts[mark] for mark in marks if self.texts.get(mark)]
            parts.append(part)
        return parts

    def without_marks(self, word: str) -> str:
        return SOURCE.sub(lambda mark: self.paths.get(mark[1], ANY) if mark[0][0] == ANY else "", word)

    def add(self, part: Part) -> None:
        part.folders, part.variables, part.repeats = self.folders, dict(self.variables), self.loops > 0
        self.parts.append(part)
        self.own.append(part)
        if len(self.parts) > MOST_PARTS:
            raise TooMuch("too many commands to follow")

    # Variables

    def choices(self, texts: list[str]) -> list[dict[str, str]]:
        """Every way to give a value to the variables in these words. The same variable has the same
        value in all of them. If there are too many ways, the ones with most values can't be known."""
        names = dict.fromkeys(name for text in texts for _, name in VARIABLE.findall(text))
        values = {name: self.value(name) for name in names}
        while math.prod(map(len, values.values())) > MOST_ALTERNATIVES:
            values[max(values, key=lambda name: len(values[name]))] = (ANY,)
        return [dict(zip(values, chosen)) for chosen in itertools.product(*values.values())]

    @staticmethod
    def fill(text: str, chosen: dict[str, str], splits: bool = True) -> list[str]:
        """The word with its variables filled in, split where bash would: out of quotes, and at "$@"."""

        def value(variable: re.Match[str]) -> str:
            is_loose = variable[1] == LOOSE
            found = chosen[variable[2]]
            if is_loose and splits:
                return re.sub(r"\s+", BREAK, found).translate({ord(c): SPECIAL[c] for c in "*?["})
            is_joined = variable[2].split(":")[0] == "*" or "[*]" in variable[2]
            return found.replace(BREAK, " ") if is_joined else found

        filled = VARIABLE.sub(value, text)
        if not splits:
            return [filled if f"={BREAK}" in text else filled.replace(BREAK, " ")]
        can_vanish = LOOSE in text or bool(re.search(f"[{VAR}]([^{END}]*\\[@\\]|@)[^{END}]*{END}", text))
        return [word for word in filled.split(BREAK) if word or not can_vanish]

    def value(self, name: str) -> tuple[str, ...]:
        if name == "PWD":
            return tuple(folder or ANY for folder in self.folders)
        if name == "OLDPWD":
            return tuple(folder or ANY for folder in self.visited)
        if name.endswith("?"):  # ${x:-…}
            return tuple(dict.fromkeys((*self.value(name[:-1]), ANY)))
        if ":" in name:  # ${@:2}, where the first is 1, or ${a[@]:1:3}, where it is 0
            name, start, *length = name.split(":")
            first = max(int(start) - (name in ("@", "*")), 0)
            last = first + int(length[0]) if length else None
            return tuple(BREAK.join(value.split(BREAK)[first:last]) for value in self.value(name))
        if name == "*":
            name = "@"
        if name.isdigit() and name != "0" and "@" in self.variables:
            args = [value.split(BREAK) for value in self.variables["@"]]
            return tuple(dict.fromkeys(a[int(name) - 1] if int(name) <= len(a) else "" for a in args))
        name, _, subscript = name.partition("[")
        values = self.variables.get(name, (ANY,))
        if subscript in ("@]", "*]"):
            return tuple(value.removeprefix(BREAK) for value in values)
        # One element of an array could be any of them.
        elements = [e for v in values for e in (v.split(BREAK)[1:] if v.startswith(BREAK) else [v])]
        return tuple(dict.fromkeys(elements)) or ("",)

    def position(self, args: list[str]) -> None:
        """Sets $1, $2 and so on."""
        self.variables["@"] = (BREAK.join(args),)

    def doubt(self, before: dict[str, tuple[str, ...]]) -> None:
        """What changed since `before` did so in a part that may have been skipped."""
        for name in self.variables.keys() - before.keys():
            if ANY not in self.variables[name]:
                self.variables[name] += (ANY,)
        if "@" in before:  # the arguments, which `shift` and `set --` replace
            self.variables["@"] = tuple(dict.fromkeys((*before["@"], *self.variables["@"])))

    def know(self, name: str, values: list[str]) -> None:
        """Adds values that a variable may have: an earlier one may still hold, if this is skipped."""
        known = tuple(dict.fromkeys((*self.variables.get(name, ()), *values)))
        self.variables[name] = known if len(known) <= MOST_ALTERNATIVES else (ANY,)

    def assign(self, words: list[str]) -> None:
        for match in filter(None, map(ASSIGNMENT.fullmatch, words)):
            before = self.variables.get(match[1], (ANY,)) if match[2] else ("",)
            self.know(match[1], [value + match[3] for value in before])

    # What it changes

    def go(self, folders: Folders) -> None:
        if len(folders) > MOST_FOLDERS:
            folders = frozenset({None, *sorted(filter(None, folders))[:MOST_FOLDERS]})
        self.folders = folders
        self.visited |= self.folders

    def effects(self, part: Part) -> tuple[Folders, Folders]:
        """What a part changes for the ones after it, and the folders it leaves the shell in."""
        here, words, program = self.folders, part.words, part.program
        args = part.marked[1:]
        if not words:
            self.assign(part.marked_settings)
        elif program in {"export", "local", "declare", "readonly", "typeset"}:
            self.assign(args)
        elif program in {"read", "mapfile", "readarray", "unset", "getopts"} or words[:2] == ["printf", "-v"]:
            for word in words[1:]:
                self.know(word, [ANY])
        elif program == "let":
            for name in changed_by(" ; ".join(words[1:])):
                self.know(name, [ANY])
        elif program in {"cd", "pushd", "popd"}:
            return self.change_folder(program, words[1:])
        elif program in {"exit", "break", "continue", "return"}:
            self.jumped |= NOWHERE if program == "exit" else self.folders
            return NOWHERE, NOWHERE
        elif program == "set" and "--" in args:
            self.position(args[args.index("--") + 1 :])
        elif program == "shift" and "@" in self.variables:
            count = int(args[0]) if args and args[0].isdigit() else 1
            self.variables["@"] = tuple(BREAK.join(v.split(BREAK)[count:]) for v in self.variables["@"])
        elif program == "trap" and len(args) > 1:
            self.traps.append(self.spelled(args[args[0] == "--"]))
        elif program == "eval":
            self.follow(Reader(" ".join(map(self.spelled, args))).read())
        elif program in ("source", ".") and args and SOURCE.search(args[0]):
            self.follow(Reader(self.printed_to(args[0])).read())
        elif program in self.functions:
            self.called.add(program)
            if self.calls.count(program) < MOST_CALLS_DEEP:
                calls, outer_args, jumped = self.calls, self.variables.get("@"), self.jumped
                self.calls, self.jumped = (*calls, program), NOWHERE
                self.position(args)
                self.follow(self.functions[program])
                self.calls = calls
                self.variables.pop("@")
                self.variables |= {"@": outer_args} if outer_args else {}
                after = (NOWHERE if self.is_over else self.folders) | self.jumped
                self.folders, self.is_over, self.jumped = here, False, jumped
                return after, after
        else:
            command = part.command()
            if os.path.basename(command[0]) in SHELLS:
                self.shell_script(part.marked[len(words) - len(command) + 1 :])
            elif program in TAKES_SCRIPT:
                for word in scripts_in(program, list(map(self.spelled, args))):
                    self.script(word)
        after = NOWHERE if self.is_over else self.folders
        self.folders, self.is_over = here, False
        return after, after

    def printed_to(self, file: str) -> str:
        """What is known to be in the file that a <(…) makes."""
        return "\n".join(self.texts.get(mark, "") for mark in SOURCE.findall(file))

    def shell_script(self, args: list[str]) -> None:
        """The script of `bash -c`, which is the first word after the options, or of `bash <(…)`."""
        at, has_script = 0, False
        while at < len(args) and re.match(r"[-+]", args[at]):
            has_script = has_script or bool(re.fullmatch(r"-\w*c\w*", args[at]))
            at += 2 if re.fullmatch(r"[-+]\w*[oO]|--rcfile|--init-file", args[at]) else 1
        if at < len(args) and has_script:
            self.script(self.spelled(args[at]), args=args[at + 2 :])
        elif at < len(args) and args[at].startswith("/dev/fd/"):
            self.script(self.printed_to(args[at]), args=args[at + 1 :])

    def change_folder(self, program: str, args: list[str]) -> tuple[Folders, Folders]:
        targets = [a for a in args if not re.fullmatch(r"--|-[LPen@]+", a)]
        if program == "popd" or targets[:1] == ["-"] or (program == "pushd" and re.match(r"[-+]\d|$", "".join(targets))):
            return frozenset(self.visited), self.folders
        found = {resolve((targets or ["~"])[0], folder) for folder in self.folders}
        is_certain = all(folder is not None and os.path.isdir(folder) for folder in found)
        self.visited |= found
        return frozenset(found), NOWHERE if is_certain else self.folders


def repository_of(folder: str) -> str | None:
    """The top of the working tree this folder is in."""
    while not os.path.exists(os.path.join(folder, ".git")):
        parent = os.path.dirname(folder)
        if parent == folder:
            return None
        folder = parent
    return folder


def printed_path(part: Part) -> str | None:
    """What `pwd` and `git rev-parse --show-toplevel` print, if there is one folder they can run in."""
    folder = next(iter(part.folders)) if len(part.folders) == 1 else None
    if folder is None or part.settings:
        return None
    if part.words in (["git", "rev-parse", "--show-toplevel"], ["git", "rev-parse", "--show-toplevel", ANY]):
        return repository_of(folder)
    return folder if part.words in (["pwd"], ["pwd", "-P"], ["pwd", "-L"]) else None


def scripts_in(program: str, args: list[str]) -> list[str]:
    """The arguments that hold a whole command."""
    if program != "env":
        return [arg for arg in args if re.search(r"\s", arg)]
    found = []
    for arg, after in zip(args, [*args[1:], ""]):  # env -S 'git status'
        option = re.fullmatch(r"(?:-[a-zA-Z]*S|--split-string(?:=|$))(.*)", arg, re.S)
        found += [option[1] or after] if option else []
    return found


def formatted(template: str = "", words: list[str] | None = None) -> str:
    """What printf makes of its format and its words, going round as long as there are words left."""
    left, out = list(words or []), ""
    while True:
        count = len(left)

        def fill(directive: re.Match[str]) -> str:
            return "%" if directive[0] == "%%" else left.pop(0) if left else ""

        out += re.sub(r"%(?:%|[-+ #0-9.]*(?:\([^)]*\))?[a-zA-Z])", fill, template)
        if not left or len(left) == count:
            return out


def with_input(words: list[str]) -> list[str]:
    """The words of an xargs with what it adds, which can't be known: where -I puts it, or at the end."""
    for word, after in zip(words, [*words[1:], ""]):
        option = re.fullmatch(r"-I(.*)|--replace(?:=(.*))?|-i(.*)", word, re.S)
        if option:
            mark = option[1] or option[2] or option[3] or (after if word == "-I" else "{}")
            return [w.replace(mark, ANY) if mark else w for w in words]
    return [*words, ANY]


def read_command(command: str, cwd: str) -> Walk:
    """Everything a command run in `cwd` would do, as far as this can follow it."""
    walk = Walk(frozenset({cwd}))
    walk.follow(Reader(command).read())
    walk.finish()
    return walk
