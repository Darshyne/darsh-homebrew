/**
 * The engine's verdict on an item (`api.content.verdict`), put in the workshop's words: who brings each rule, and what to tell the
 * GM. Pure: no Foundry, no translation — codes that apps/verdict.mjs translates.
 */

/** Who can bring a rule, as the workshop names it. */
export const ORIGIN_KINDS = Object.freeze(["text", "enchant", "engine", "pack", "creations", "module", "world", "item"]);

/** The statuses the engine gives. */
export const STATUSES = Object.freeze(["rules", "data", "none"]);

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
 *   unresolved: Array<{kind: string, id: string|null, key: string, selector: string}>,
 *   activities: Array<{type: string, count: number}>, effects: number}}
 */
export function describeVerdict(verdict, { ownSource }) {
  if ( !verdict ) return null;
  const status = STATUSES.includes(verdict.status) ? verdict.status : "none";
  const origins = (verdict.layers ?? []).map(layer => ({ ...originOf(layer, ownSource),
    keys: layer.keys.map(key => ({ key, redundant: (layer.redundant ?? []).includes(key) })), unresolved: [...(layer.unresolved ?? [])] }));
  // Role selectors that found no activity or effect on this item: the rule that cited them is not applied to it.
  const unresolved = (verdict.unresolved ?? []).map(u => ({ ...originOf(u, ownSource), key: u.key, selector: u.selector }));
  const notes = [];
  if ( (status === "rules") && !verdict.applies ) notes.push("NotApplied");
  if ( verdict.dataOnly ) notes.push("DataOnly");
  if ( !verdict.identifier ) notes.push("NoIdentifier");
  if ( origins.some(o => (o.kind !== "engine") && o.keys.some(k => k.redundant)) ) notes.push("Redundant");
  if ( unresolved.length ) notes.push("Unresolved");
  return {
    status, identifier: verdict.identifier ?? null,
    identifierFrom: IDENTIFIER_FROM.includes(verdict.identifierFrom) ? verdict.identifierFrom : null,
    alias: (verdict.identifierFrom === "alias") ? (verdict.alias ?? null) : null,
    notes, origins, unresolved,
    activities: Object.entries(verdict.data?.activities ?? {}).map(([type, count]) => ({ type, count })),
    effects: verdict.data?.effects ?? 0
  };
}

/**
 * The items of an actor, for the list: those with nothing to automate (`none`) are counted, not listed; the others go from the
 * least to the most covered, then by name.
 * @param {Array<{id: string, name: string, verdict: object|null}>} rows
 * @param {{ownSource: string}} context
 * @returns {{counts: Record<string, number>, rows: Array<{id: string, name: string, view: object}>}}
 */
export function summarizeActor(rows, context) {
  const counts = { rules: 0, data: 0, none: 0 };
  const out = [];
  for ( const { id, name, verdict } of rows ) {
    const view = describeVerdict(verdict, context);
    if ( !view ) continue;
    counts[view.status]++;
    if ( view.status !== "none" ) out.push({ id, name, view });
  }
  const rank = { data: 0, rules: 1 };
  out.sort((a, b) => (rank[a.view.status] - rank[b.view.status]) || String(a.name).localeCompare(String(b.name)));
  return { counts, rows: out };
}
