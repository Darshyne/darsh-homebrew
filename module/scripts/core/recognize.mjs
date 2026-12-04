/**
 * Recognizing what already exists: before the GM creates something, look its name up among the installed compendiums (and the
 * workshop's own, and the world's items) so that they are told "this already exists" instead of creating it twice.
 * Pure: runtime/recognize.mjs hands over the compendium indexes (never a document), this file builds a name index and answers.
 *
 * A name matches on the entry's name or on its original English name (Babele keeps it in the index as `originalName` when a
 * compendium is translated), case, accents and punctuation ignored. Only the same document type (Item or Actor), and, when
 * known, the same item types.
 */
import { searchKey } from "./creations.mjs";

/**
 * Where a match lives, in the order the GM reads them: official modules first (Foundry's premium content), then the game
 * system's own compendiums (the SRD), then this world (the workshop's compendium, the world's items and actors, the world's
 * compendiums), then any other module.
 */
export const SOURCE_RANKS = Object.freeze(["official", "system", "world", "module"]);

/** A name as the lookup compares it: lower case, no accents, any punctuation or space run made one space. */
export function nameKey(name) {
  return searchKey(name).replace(/[^a-z0-9]+/g, " ").trim();
}

/** The original English name an index entry keeps when Babele translated it (`originalName`, or its flag). */
export function originalNameOf(entry) {
  const original = entry?.originalName ?? entry?.flags?.babele?.originalName ?? null;
  return (typeof original === "string") && original && (original !== entry?.name) ? original : null;
}

/**
 * The name index: for each document type, name key → the entries under it.
 * @param {Array<{documentName: string, rank: string, packId?: string|null, packLabel?: string, packageId?: string|null,
 *   packageTitle?: string, entries: Iterable<{uuid: string, name: string, type?: string, img?: string, originalName?: string}>}>} collections
 * @returns {{byDocument: Record<string, Map<string, object[]>>, byIdentifier: Record<string, Map<string, object[]>>, entries: number}}
 *   `byIdentifier`: for each document type, dnd5e identifier → the entries that carry it.
 */
export function buildNameIndex(collections) {
  const byDocument = {};
  const byIdentifier = {};
  let entries = 0;
  for ( const c of collections ) {
    const map = byDocument[c.documentName] ??= new Map();
    const rank = SOURCE_RANKS.includes(c.rank) ? c.rank : "module";
    for ( const e of c.entries ) {
      if ( !e?.uuid || !e.name ) continue;
      const original = originalNameOf(e);
      // `system.identifier`: dnd5e adds it to every Item compendium index; the world's items give it from their data.
      const identifier = e.identifier ?? e.system?.identifier ?? null;
      const hit = { uuid: e.uuid, name: e.name, originalName: original, type: e.type ?? null, img: e.img ?? null, rank,
        packId: c.packId ?? null, packLabel: c.packLabel ?? "", packageId: c.packageId ?? null, packageTitle: c.packageTitle ?? "",
        identifier };
      entries++;
      if ( identifier ) {
        const ids = byIdentifier[c.documentName] ??= new Map();
        const list = ids.get(identifier);
        if ( list ) list.push(hit); else ids.set(identifier, [hit]);
      }
      const keys = new Set([nameKey(e.name), original ? nameKey(original) : ""].filter(Boolean));
      for ( const key of keys ) {
        const list = map.get(key);
        if ( list ) list.push(hit); else map.set(key, [hit]);
      }
    }
  }
  return { byDocument, byIdentifier, entries };
}

/**
 * The entries an index holds under this name, best first: official modules, the system, the world, other modules; within a
 * rank, the exact type first (when `types` is a list, other types are left out), then by compendium.
 * @param {{byDocument: Record<string, Map<string, object[]>>}} index
 * @param {object} query
 * @param {string} query.name
 * @param {string} [query.documentName]   "Item" or "Actor"
 * @param {string[]|null} [query.types]    the item (or actor) types that count; null: any
 * @param {string[]} [query.exclude]       uuids never returned (the document the GM is looking at)
 * @param {number} [query.limit]
 * @returns {Array<object>}  each hit, plus `matchedOn`: "name" or "original"
 */
export function findExisting(index, { name, documentName="Item", types=null, exclude=[], limit=12 }) {
  const key = nameKey(name);
  if ( !key ) return [];
  const list = index?.byDocument?.[documentName]?.get(key) ?? [];
  const seen = new Set(exclude);
  const out = [];
  for ( const hit of list ) {
    if ( seen.has(hit.uuid) ) continue;
    if ( Array.isArray(types) && types.length && !types.includes(hit.type) ) continue;
    seen.add(hit.uuid);
    out.push({ ...hit, matchedOn: (nameKey(hit.name) === key) ? "name" : "original" });
  }
  out.sort((a, b) => (SOURCE_RANKS.indexOf(a.rank) - SOURCE_RANKS.indexOf(b.rank))
    || String(a.packageTitle).localeCompare(String(b.packageTitle)) || String(a.packLabel).localeCompare(String(b.packLabel)));
  return out.slice(0, limit);
}

/**
 * The entries an index holds under a dnd5e identifier (whatever their name), best first as `findExisting` ranks them.
 * @param {{byIdentifier?: Record<string, Map<string, object[]>>}} index
 * @param {{identifier: string, documentName?: string, types?: string[]|null, limit?: number}} query
 * @returns {Array<object>}
 */
export function findByIdentifier(index, { identifier, documentName="Item", types=null, limit=12 }) {
  if ( !identifier ) return [];
  const list = (index?.byIdentifier?.[documentName]?.get(identifier) ?? [])
    .filter(hit => !(Array.isArray(types) && types.length && !types.includes(hit.type)));
  return [...list].sort((a, b) => (SOURCE_RANKS.indexOf(a.rank) - SOURCE_RANKS.indexOf(b.rank))
    || String(a.packageTitle).localeCompare(String(b.packageTitle)) || String(a.packLabel).localeCompare(String(b.packLabel))).slice(0, limit);
}

/**
 * The rank of a compendium, from its package: a game system, the world, an official module (a protected, premium package), or
 * another module.
 * @param {{packageType: string, protected?: boolean}} pkg
 */
export function rankOf({ packageType, protected: isProtected=false }) {
  if ( packageType === "system" ) return "system";
  if ( packageType === "world" ) return "world";
  return isProtected ? "official" : "module";
}

/**
 * A short signature of what an index was built from (each collection's id and size): a different signature means the index
 * must be built again (a compendium added, removed, or an entry created or deleted). Renames are caught by the hooks.
 */
export function indexSignature(collections) {
  return collections.map(c => `${c.packId ?? c.documentName}:${c.size ?? 0}`).join("|");
}
