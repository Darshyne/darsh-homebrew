/**
 * The engine's verdict on an item (`api.content.verdict`), put in the workshop's words: who brings each rule, and what to tell the
 * GM. Pure: no Foundry, no translation — codes that apps/verdict.mjs translates.
 */

/** Who can bring a rule, as the workshop names it. */
export const ORIGIN_KINDS = Object.freeze(["text", "enchant", "engine", "pack", "creations", "module", "world", "item"]);

/** The statuses the engine gives. `engine`: no rule, but DAS · Core handles the item in its own code (`verdict.handled`). */
export const STATUSES = Object.freeze(["rules", "engine", "data", "none"]);

/**
 * What the GM wants to know of an item — is there something left to do? — from the most to the least in need of attention:
 *  - `toAutomate`: its text asks for something no rule covers (the mechanics are named);
 *  - `unrecognised`: an English text in which the reader recognised nothing: DAS cannot tell;
 *  - `notEnglish`: rules are read in English only: DAS cannot tell;
 *  - `noText`: no description to read: DAS cannot tell;
 *  - `notRead`: no rule, and this DAS · Core cannot read texts;
 *  - `dnd5eEnough`: no rule needed — what the reader recognised is done by the item's dnd5e data;
 *  - `automated`: DAS · Core reads rules for the item, or handles it in its own code;
 *  - `withoutDas`: the item is on the world's list of items DAS leaves alone (DAS · Core's `verdict.withoutDas`): dnd5e alone,
 *    whatever rules exist — the GM's own choice, nothing left to do.
 * Like the verdict, none of these says "tested".
 */
/**
 * Whether the "Homebrew" entry of an item's sheet shows the item as already automated (greyed, still clickable). Only what costs
 * nothing at a menu's opening: the engine's verdict, never a reading of the text. A creation of the workshop is the GM's own
 * work and stays bright; an item with no rule stays bright too (its text may ask for something, unread here).
 * @param {{status?: string, applies?: boolean}|null} verdict   what `api.content.verdict(item)` returned
 * @param {{creation?: boolean}} [context]
 * @returns {boolean}
 */
export function entryDone(verdict, { creation=false }={}) {
  if ( creation || !verdict || verdict.withoutDas ) return false;
  return ((verdict.status === "rules") && (verdict.applies !== false)) || (verdict.status === "engine");
}

/**
 * The same for an actor's sheet, whose entry covers every item: done when every item that does something (any status but
 * "none": an item without activity nor rule, a class, a background) is done.
 * @param {Array<{verdict: object|null, creation?: boolean}>} items
 * @returns {boolean}
 */
export function actorEntryDone(items) {
  const counted = (items ?? []).filter(i => i?.verdict && (i.verdict.status !== "none"));
  return !!counted.length && counted.every(i => entryDone(i.verdict, { creation: !!i.creation }));
}

export const ASSESSMENTS = Object.freeze(["toAutomate", "unrecognised", "notEnglish", "noText", "notRead", "dnd5eEnough", "automated", "withoutDas"]);

/** What is worth a line of its own under the status. */
export const NOTE_CODES = Object.freeze(["NotApplied", "DataOnly", "NoIdentifier", "Redundant", "Unresolved"]);

/** Where the engine took the identifier from. */
export const IDENTIFIER_FROM = Object.freeze(["scroll", "source", "item", "compendium", "name", "alias"]);

/**
 * The origin of a layer of the verdict.
 * @param {{layer: string, source: string|null}} layer
 * @param {string} ownSource   The source the workshop registers its creations under.
 * @returns {{kind: string, id: string|null}}  `id`: the pack id, or the module id.
 */
export function originOf({ layer, source }, ownSource) {
  if ( layer === "shipped" ) return { kind: "engine", id: null };
  if ( layer !== "registered" ) return { kind: layer, id: null };
  if ( source === ownSource ) return { kind: "creations", id: null };
  if ( typeof source === "string" && source.startsWith("pack:") ) return { kind: "pack", id: source.slice(5) };
  return { kind: "module", id: source ?? null };
}

/**
 * @param {object|null} verdict     What `api.content.verdict(item)` returned.
 * @param {{ownSource: string}} context
 * @returns {null|{status: string, identifier: string|null, identifierFrom: string|null, alias: string|null, notes: string[],
 *   origins: Array<{kind: string, id: string|null, keys: Array<{key: string, redundant: boolean}>, unresolved: string[]}>,
 *   unresolved: Array<{kind: string, id: string|null, key: string, selector: string, reason: "none"|"several"}>,
 *   selectors: Array<{kind: string, id: string|null, key: string, selector: string, target: string}>, handled: string[],
 *   activities: Array<{type: string, count: number}>, effects: number, withoutDas: boolean}}
 *   `withoutDas`: on the world's list of items DAS leaves alone — nothing of the rest is read in play.
 */
export function describeVerdict(verdict, { ownSource }) {
  if ( !verdict ) return null;
  const status = STATUSES.includes(verdict.status) ? verdict.status : "none";
  const origins = (verdict.layers ?? []).map(layer => ({ ...originOf(layer, ownSource),
    keys: layer.keys.map(key => ({ key, redundant: (layer.redundant ?? []).includes(key) })), unresolved: [...(layer.unresolved ?? [])] }));
  // Role selectors that found no activity or effect on this item, or several alike: the rule that cited them is not applied to it.
  const unresolved = (verdict.unresolved ?? []).map(u => ({ ...originOf(u, ownSource), key: u.key, selector: u.selector,
    reason: (u.reason === "several") ? "several" : "none" }));
  // And the ones that did designate one: which activity or effect id (DAS · Core 0.298.0 and later).
  const selectors = (verdict.selectors ?? []).map(s => ({ ...originOf(s, ownSource), key: s.key, selector: s.selector, target: s.id }));
  const notes = [];
  if ( (status === "rules") && !verdict.applies ) notes.push("NotApplied");
  if ( verdict.dataOnly ) notes.push("DataOnly");
  if ( !verdict.identifier ) notes.push("NoIdentifier");
  if ( origins.some(o => (o.kind !== "engine") && o.keys.some(k => k.redundant)) ) notes.push("Redundant");
  if ( unresolved.length ) notes.push("Unresolved");
  return {
    status, withoutDas: !!verdict.withoutDas, identifier: verdict.identifier ?? null,
    identifierFrom: IDENTIFIER_FROM.includes(verdict.identifierFrom) ? verdict.identifierFrom : null,
    alias: (verdict.identifierFrom === "alias") ? (verdict.alias ?? null) : null,
    notes, origins, unresolved, selectors,
    handled: Array.isArray(verdict.handled) ? verdict.handled.filter(code => typeof code === "string") : [],
    activities: Object.entries(verdict.data?.activities ?? {}).map(([type, count]) => ({ type, count })),
    effects: verdict.data?.effects ?? 0
  };
}

/**
 * The answer to "is there something left to do on this item?".
 * @param {object|null} view   `describeVerdict` of the item
 * @param {{draft: object, status: string}|null} read   the item's reading (runtime/reader.mjs `draftOfItem`), or null when not read
 * @returns {null|{state: string, missing: string[], unread: number}}  `missing`: the mechanic codes no rule covers, each once.
 */
export function assessItem(view, read) {
  if ( !view ) return null;
  if ( view.withoutDas ) return { state: "withoutDas", missing: [], unread: 0 };
  if ( (view.status === "rules") || (view.status === "engine") ) return { state: "automated", missing: [], unread: 0 };
  const draft = read?.draft;
  if ( !draft ) return { state: "notRead", missing: [], unread: 0 };
  const missing = [...new Set([...(draft.proposals ?? []).filter(p => p.state !== "covered").flatMap(p => p.kinds ?? []),
    ...(draft.gaps ?? []).map(g => g.kind)])];
  const unread = (draft.unread ?? []).length;
  let state = "unrecognised";
  if ( missing.length ) state = "toAutomate";
  else if ( draft.hasText === false ) state = "noText";
  else if ( !draft.language?.rulesRead ) state = "notEnglish";
  else if ( read.status === "automated" ) state = "dnd5eEnough";
  return { state, missing, unread };
}

/**
 * The items of an actor, for the list, those that need attention first (`ASSESSMENTS` order), then by name. An item with no
 * activity and no text to read (`none`, and nothing read) has nothing to show: it is counted (`hidden`), not listed.
 * @param {Array<{id: string, name: string, verdict: object|null, read?: object|null}>} rows   `read`: the item's reading, if any
 * @param {{ownSource: string}} context
 * @returns {{counts: Record<string, number>, hidden: number, rows: Array<{id: string, name: string, view: object, assessment: object}>}}
 *   `counts`: by assessment, every state present (0 when none).
 */
export function summarizeActor(rows, context) {
  const counts = Object.fromEntries(ASSESSMENTS.map(state => [state, 0]));
  let hidden = 0;
  const out = [];
  for ( const { id, name, verdict, read=null } of rows ) {
    const view = describeVerdict(verdict, context);
    if ( !view ) continue;
    const assessment = assessItem(view, read);
    if ( (view.status === "none") && ["noText", "notRead"].includes(assessment.state) ) { hidden++; continue; }
    counts[assessment.state]++;
    out.push({ id, name, view, assessment });
  }
  const rank = state => ASSESSMENTS.indexOf(state);
  out.sort((a, b) => (rank(a.assessment.state) - rank(b.assessment.state)) || String(a.name).localeCompare(String(b.name)));
  return { counts, hidden, rows: out };
}
