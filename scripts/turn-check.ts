/**
 * Claude Code hooks for plan 0.2 rule 6 (ADR 0013), wired in .claude/settings.json:
 *
 *   node scripts/turn-check.ts turn-start   UserPromptSubmit: remember the tree as the turn starts
 *   node scripts/turn-check.ts stop         Stop: if files changed and the checks haven't passed
 *                                           on them, exit 2 so the turn continues with a reminder
 *
 * Both read the hook's JSON on stdin. Neither may ever trap a session: turn-start always exits 0
 * and prints nothing (its output would be added to the prompt), and stop lets the turn end when
 * it is already continuing because of this hook (`stop_hook_active`) or when anything fails.
 */
import { readFileSync } from 'node:fs';

import { recordTurnStart, STOP_MESSAGE, turnNeedsChecks } from './turn-check-lib.ts';

type HookInput = { cwd?: unknown; stop_hook_active?: unknown };

function readInput(): HookInput {
  try {
    return JSON.parse(readFileSync(0, 'utf8')) as HookInput;
  } catch {
    return {};
  }
}

const input = readInput();
const cwd = typeof input.cwd === 'string' ? input.cwd : process.cwd();

switch (process.argv[2]) {
  case 'turn-start': {
    try {
      recordTurnStart(cwd);
    } catch {
      // Not a git repository, or git failed: the Stop hook falls back to comparing with HEAD.
    }
    process.exit(0);
    break;
  }
  case 'stop': {
    if (input.stop_hook_active === true) process.exit(0);
    let needsChecks = false;
    try {
      needsChecks = turnNeedsChecks(cwd);
    } catch {
      process.exit(0); // a reminder that can't run must not block the session
    }
    if (needsChecks) {
      console.error(STOP_MESSAGE);
      process.exit(2);
    }
    process.exit(0);
    break;
  }
  default:
    console.error('Usage: node scripts/turn-check.ts <turn-start|stop>');
    process.exit(1);
}
