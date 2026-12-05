/**
 * The window of the items DAS leaves alone (DAS · Core's world list of dnd5e identifiers, `api.vanilla`): its rows and its
 * search. Pure: the name index (core/recognize.mjs) and the list are handed over.
 */
import { nameKey, findByIdentifier, SOURCE_RANKS } from "./recognize.mjs";

/** Why DAS · Core refuses to list an item, as it says it. */
export const REFUSAL_REASONS = Object.freeze(["invalid", "reserved"]);

/**
 * One row per listed identifier, by name: the best-ranked item of the world or its compendiums that carries the identifier gives
 * its name, its picture and its uuid (none found: the identifier alone).
 * @param {string[]} list                              The listed identifiers.
 * @param {object} index                               The name index (`buildNameIndex`).
 * @param {(identifier: string) => boolean} [hasRule]  Does DAS · Core hold a rule under this identifier?
 * @returns {Array<{identifier: string, name: string|null, img: string|null, uuid: string|null, type: string|null, rule: boolean}>}
 */
export function listedRows(list, index, hasRule=() => false) {
  const rows = [...new Set(list ?? [])].map(identifier => {
    const [hit] = findByIdentifier(index, { identifier, limit: 1 });
    return { identifier, name: hit?.name ?? null, img: hit?.img ?? null, uuid: hit?.uuid ?? null, type: hit?.type ?? null, rule: !!hasRule(identifier) };
  });
  return rows.sort((a, b) => String(a.name ?? a.identifier).localeCompare(String(b.name ?? b.identifier)));
}

/** The rows a search keeps: its words are all in the name or in the identifier. An empty search keeps everything. */
export function filterRows(rows, query) {
  const words = nameKey(query).split(" ").filter(Boolean);
  if ( !words.length ) return rows;
  return rows.filter(row => {
    const text = `${nameKey(row.name ?? "")} ${nameKey(row.identifier)}`;
    return words.every(word => text.includes(word));
  });
}

/** Types of item that are never used nor carry a rule of their own: left out of the search. */
const NOT_LISTABLE = new Set(["class", "subclass", "background", "race", "container"]);

/**
 * The items a search finds to put on the list: every word of the search in the name (or in its original English name), one hit
 * per identifier (the best-ranked source), what is already listed left out. Fewer than two letters: nothing.
 * @param {object} index            The name index.
 * @param {string} query
 * @param {object} [options]
 * @param {string[]} [options.listed]  Identifiers already on the list.
 * @param {number} [options.limit]
 * @returns {Array<object>}  Index entries (`uuid`, `name`, `img`, `type`, `identifier`, `packLabel`, `packageTitle`, `rank`).
 */
export function findCandidates(index, query, { listed=[], limit=12 }={}) {
  const words = nameKey(query).split(" ").filter(Boolean);
  if ( words.join("").length < 2 ) return [];
  const taken = new Set(listed);
  const best = new Map();
  const rank = hit => { const r = SOURCE_RANKS.indexOf(hit.rank); return (r < 0) ? SOURCE_RANKS.length : r; };
  for ( const [key, hits] of index?.byDocument?.Item ?? [] ) {
    if ( !words.every(word => key.includes(word)) ) continue;
    for ( const hit of hits ) {
      if ( NOT_LISTABLE.has(hit.type) || (hit.identifier && taken.has(hit.identifier)) ) continue;
      const slot = hit.identifier ?? hit.uuid;
      const held = best.get(slot);
      if ( !held || (rank(hit) < rank(held)) ) best.set(slot, hit);
    }
  }
  const exact = nameKey(query);
  return [...best.values()].sort((a, b) => ((nameKey(b.name) === exact) - (nameKey(a.name) === exact))
    || (nameKey(a.name).length - nameKey(b.name).length) || String(a.name).localeCompare(String(b.name))).slice(0, limit);
}
