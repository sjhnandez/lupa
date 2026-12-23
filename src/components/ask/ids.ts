/**
 * The ids that the server's part of the ask bar and the browser's share (plan 4.5). They live apart from
 * both, since a server component can't read a value from a client module.
 */

/** The ask bar's form. The examples are its buttons, though they sit outside it. */
export const ASK_FORM_ID = 'ask';
/** What says that the AI is off, for the question box to point at. */
export const AI_OFF_ID = 'ask-off';
/** "Set from your question", for every control that the AI set to point at. */
export const AI_MARK_ID = 'set-from-question';
/** The explorer's results, for the link that skips to them. */
export const RESULTS_ID = 'results';
/** An example is sent as the value of a button with this name. */
export const EXAMPLE = 'example';
