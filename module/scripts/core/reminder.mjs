/**
 * The "left to handle by hand" reminder of an item created from a pasted text: what DAS does not automate, kept on the item
 * (`flags.darsh-homebrew.reminder`) and shown with the item's chat card when it is used (apps/reminder-card.mjs).
 *
 * Shape: `{ on: boolean, lines: Line[] }`, a line being one of
 *  - `{ kind: "manual", mechanic, reason, fragment }`  understood and not automated (core/summary.mjs `manual`);
 *  - `{ kind: "unread", fragment }`                    a rule sentence the reader did not understand;
 *  - `{ kind: "unticked", recipe, key, fragment }`     an automation DAS proposed and the GM left unticked (`key`: proposalKey).
 * Flat keys only (Foundry splits dotted flag keys). `fragment` is a short quote of the GM's own pasted text: it stays in his world.
 * Pure: no Foundry, no translation.
 */
import { proposalKey } from "./summary.mjs";

/** The kinds of line, in the order the card lists them. */
export const REMINDER_KINDS = Object.freeze(["manual", "unread", "unticked"]);

/** The longest quote kept on a line (characters); longer ones are cut at a word and end with "…". */
export const QUOTE_MAX = 240;

const isObject = v => !!v && (typeof v === "object") && !Array.isArray(v);
const str = v => ((typeof v === "string") ? v : "");

/** A sentence of the pasted text, on one line and short enough for a chat card. */
export function shortQuote(text, max=QUOTE_MAX) {
  const s = str(text).replace(/\s+/g, " ").trim();
  if ( s.length <= max ) return s;
  const cut = s.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return `${(at > max / 2) ? cut.slice(0, at) : cut}…`;
}

/**
 * The reminder of a pasted text, from its summary as the GM leaves it at "Create".
 * @param {ReturnType<import("./summary.mjs").summaryOf>} summary
 * @param {{on?: boolean}} [options]   the GM's switch in the review window
 * @returns {{on: boolean, lines: object[]}}
 */
export function reminderFrom(summary, { on=true }={}) {
  const lines = [];
  for ( const m of summary?.manual ?? [] ) {
    lines.push({ kind: "manual", mechanic: str(m.kind), reason: str(m.reason), fragment: shortQuote(m.fragment) });
  }
  for ( const u of summary?.unread ?? [] ) lines.push({ kind: "unread", fragment: shortQuote(u.fragment) });
  for ( const a of summary?.automated ?? [] ) {
    if ( a.checked ) continue;
    lines.push({ kind: "unticked", recipe: str(a.type), key: proposalKey({ type: a.type, values: a.values }), fragment: shortQuote(a.fragments?.[0]) });
  }
  return { on: on !== false, lines: dedupe(lines) };
}

/** The same statement read twice (two mechanics of one sentence with no label of their own) is listed once. */
function dedupe(lines) {
  const seen = new Set();
  return lines.filter(l => {
    const k = [l.kind, l.mechanic ?? "", l.recipe ?? "", l.fragment].join("|");
    if ( seen.has(k) ) return false;
    seen.add(k);
    return true;
  });
}

/**
 * A stored reminder, made safe: unknown kinds and malformed lines are dropped; missing → no line.
 * @returns {{on: boolean, lines: object[]}}
 */
export function reminderOf(raw) {
  if ( !isObject(raw) ) return { on: false, lines: [] };
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).filter(l => isObject(l) && REMINDER_KINDS.includes(l.kind)).map(l => {
    const line = { kind: l.kind, fragment: shortQuote(l.fragment) };
    if ( l.kind === "manual" ) Object.assign(line, { mechanic: str(l.mechanic), reason: str(l.reason) });
    if ( l.kind === "unticked" ) Object.assign(line, { recipe: str(l.recipe), key: str(l.key) });
    return line;
  }).filter(l => l.fragment || l.mechanic || l.recipe);
  return { on: raw.on !== false, lines };
}

/**
 * Is the reminder shown? Never while the world option is off (`reminderCards`, every card, for everyone; nothing stored is
 * touched); otherwise its own switch, unless the creation record of this world says otherwise (the GM switched it in the
 * creator: copies already on sheets follow).
 * @param {object} raw          the item's flag
 * @param {boolean} [stored]    the creation record's `reminder`, when it has one
 * @param {{enabled?: boolean}} [options]   `enabled`: the world option (false: no reminder on any card)
 */
export function remindsNow(raw, stored, { enabled=true }={}) {
  if ( enabled === false ) return false;
  const r = reminderOf(raw);
  if ( !r.lines.length ) return false;
  return (typeof stored === "boolean") ? stored : r.on;
}

/**
 * The reminder once these recipes are the creation's automation: a proposal the GM had left unticked and has now set is no longer
 * left to do. Statements with no recipe ("manual", "unread") cannot be matched to a recipe added by hand: they stay.
 * @param {object} raw
 * @param {Array<{type: string, values?: object}>} recipes
 * @returns {{reminder: {on: boolean, lines: object[]}, changed: boolean}}
 */
export function withoutAutomated(raw, recipes) {
  const r = reminderOf(raw);
  const set = new Set((recipes ?? []).map(x => proposalKey({ type: x.type, values: x.values ?? {} })));
  const lines = r.lines.filter(l => !((l.kind === "unticked") && set.has(l.key)));
  return { reminder: { on: r.on, lines }, changed: lines.length !== r.lines.length };
}
