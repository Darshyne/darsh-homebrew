/**
 * The library: everything the workshop holds or manages in a world, as rows a window can sort, group, search and filter.
 * Pure: no Foundry, no translation. runtime/library.mjs gathers the facts (index entries, the creations store, the packs, the
 * copies on actors), this file turns them into rows; apps/library.mjs draws them.
 *
 * A row never assumes an Item: `document` says which Foundry document it stands for ("Item" or "Actor"), `kind` how the GM sorts
 * it. Today the rows are the creations, the items imported packs brought, and the actors of the world that carry a managed
 * item, and the creatures created from a stat block: an Actor row of origin "creation", kind
 * "creature" (`creatureRow`).
 */
import { searchKey, searchWords, matchesSearch } from "./creations.mjs";

/** How the GM sorts rows, in this order (the kind filter, the grouping by kind). */
export const LIBRARY_KINDS = Object.freeze(["spell", "feature", "weapon", "equipment", "consumable", "otherItem", "creature", "actor", "condition"]);

/**
 * The states a row can be in, from the most to the least worrying (an actor takes the most worrying of what it carries).
 *   error        the creation's automation does not build or does not validate: DAS · Core never receives it
 *   orphan       the creation's item no longer exists
 *   textChanged  the text its automation was read from changed since
 *   unknown      the item's compendium is missing: nothing can be said
 *   inactive     the pack that brought it is switched off or cannot act in this world
 *   partial      the pack acts, weakened (an older DAS · Core)
 *   empty        a creation with no automation yet
 *   valid        nothing to report
 */
export const LIBRARY_STATES = Object.freeze(["error", "orphan", "textChanged", "unknown", "inactive", "partial", "empty", "valid"]);

/** Where a row comes from: a creation of the workshop, an imported pack, the world itself (its actors). */
export const LIBRARY_ORIGINS = Object.freeze(["creation", "pack", "world"]);

export const LIBRARY_SORTS = Object.freeze(["name", "kind", "origin", "state", "date"]);
export const LIBRARY_GROUPS = Object.freeze(["none", "kind", "origin"]);
export const LIBRARY_LAYOUTS = Object.freeze(["grid", "list"]);

/** The window's choices as a user keeps them (a user setting). Anything unknown falls back to the default. */
export function normalizePrefs(raw) {
  const r = (raw && (typeof raw === "object")) ? raw : {};
  const pick = (value, list, fallback) => (list.includes(value) ? value : fallback);
  const subset = (value, list) => (Array.isArray(value) ? value.filter(v => list.includes(v)) : []);
  return {
    layout: pick(r.layout, LIBRARY_LAYOUTS, "grid"),
    sort: pick(r.sort, LIBRARY_SORTS, "name"),
    dir: (r.dir === "desc") ? "desc" : "asc",
    group: pick(r.group, LIBRARY_GROUPS, "kind"),
    kinds: subset(r.kinds, LIBRARY_KINDS),
    states: subset(r.states, LIBRARY_STATES)
  };
}

/**
 * The kind of a document, as the library sorts it.
 * @param {{document: string, type?: string, origin?: string}} doc
 */
export function kindOf({ document, type, origin }) {
  if ( document === "Actor" ) return (origin === "creation") ? "creature" : "actor";
  switch ( type ) {
    case "spell": return "spell";
    case "feat": return "feature";
    case "weapon": return "weapon";
    case "equipment": return "equipment";
    case "consumable": return "consumable";
    default: return "otherItem";
  }
}

/** The most worrying of these states (`valid` for none). */
export function worstState(states) {
  let best = LIBRARY_STATES.length - 1;
  for ( const s of states ) {
    const i = LIBRARY_STATES.indexOf(s);
    if ( (i >= 0) && (i < best) ) best = i;
  }
  return LIBRARY_STATES[best];
}

/**
 * A creation's state.
 * @param {object} args
 * @param {object} args.creation        the stored creation
 * @param {boolean|null} args.exists    its item exists (true), is gone (false), cannot be told (null: compendium missing)
 * @param {string[]} [args.errors]      what building or validating its automation reported
 * @param {boolean} [args.textChanged]  the text its automation was read from changed
 */
export function creationState({ creation, exists, errors=[], textChanged=false }) {
  if ( exists === false ) return "orphan";
  if ( errors.length ) return "error";
  if ( textChanged ) return "textChanged";
  if ( exists === null ) return "unknown";
  const hasBase = !!creation?.keepBase && !!creation?.base && (Object.keys(creation.base).length > 0);
  if ( !(creation?.recipes?.length) && !hasBase ) return "empty";
  return "valid";
}

/** A pack's state as the library shows it on the items it brought: `on` → valid, weakened → partial, otherwise inactive. */
export function packItemState({ enabled, active, warnings=[] }) {
  if ( !enabled || !active ) return "inactive";
  return warnings.length ? "partial" : "valid";
}

/** The text a row answers to in the search: its name, identifier, automations and the labels the window adds. */
function searchOf(row, labels=[]) {
  return searchKey([row.name, row.identifier, ...(row.recipes ?? []), ...labels].filter(Boolean).join(" "));
}

/**
 * The row of a creation.
 * @param {object} args
 * @param {string} args.identifier
 * @param {object} args.creation        the stored creation (`{ uuid, name, recipes, base, keepBase, source? }`)
 * @param {object|null} args.entry      its item's index entry (`{ name, img, type, system, _stats }`), null when unknown
 * @param {boolean|null} args.exists
 * @param {string[]} [args.errors]
 * @param {boolean} [args.textChanged]
 * @param {string[]} [args.recipeNames] the names of its automations, translated by the caller
 * @param {{items: number, actors: number}} [args.copies]
 * @param {string[]} [args.labels]      more words it answers to in the search
 */
export function creationRow({ identifier, creation, entry=null, exists, errors=[], textChanged=false, recipeNames=[], copies={ items: 0, actors: 0 }, labels=[] }) {
  const document = entry?.documentName ?? "Item";
  const row = {
    key: `creation:${identifier}`, document, uuid: creation?.uuid ?? null,
    name: entry?.name ?? creation?.name ?? identifier, img: entry?.img ?? null,
    type: entry?.type ?? null, subtype: entry?.system?.type?.value ?? null,
    kind: kindOf({ document, type: entry?.type, origin: "creation" }),
    identifier, origin: "creation", originId: null,
    state: creationState({ creation, exists, errors, textChanged }), errors: [...errors],
    recipes: [...recipeNames], automations: (creation?.recipes?.length ?? 0) + ((creation?.keepBase && creation?.base) ? 1 : 0),
    copies: { items: copies.items ?? 0, actors: copies.actors ?? 0 }, count: 0,
    updated: entry?._stats?.modifiedTime ?? null, hasSource: !!creation?.source
  };
  row.search = searchOf(row, labels);
  return row;
}

/**
 * The row of an item an imported pack brought.
 * @param {object} args
 * @param {object} args.entry           its index entry (`{ _id, uuid, name, img, type, system, _stats }`)
 * @param {{id: string, title: string, enabled: boolean, active: boolean, warnings?: object[]}} args.pack
 * @param {boolean} [args.automated]    the pack has rules under its identifier
 * @param {{items: number, actors: number}} [args.copies]
 * @param {string[]} [args.labels]
 */
export function packItemRow({ entry, pack, automated=false, copies={ items: 0, actors: 0 }, labels=[] }) {
  const identifier = entry?.system?.identifier || null;
  const row = {
    key: `pack:${pack.id}:${entry._id ?? entry.uuid}`, document: "Item", uuid: entry.uuid ?? null,
    name: entry.name ?? "", img: entry.img ?? null, type: entry.type ?? null, subtype: entry.system?.type?.value ?? null,
    kind: kindOf({ document: "Item", type: entry.type, origin: "pack" }),
    identifier, origin: "pack", originId: pack.id, originTitle: pack.title,
    state: packItemState(pack), errors: [], recipes: [], automations: automated ? 1 : 0,
    copies: { items: copies.items ?? 0, actors: copies.actors ?? 0 }, count: 0,
    updated: entry._stats?.modifiedTime ?? null, hasSource: false
  };
  row.search = searchOf(row, [pack.title, pack.id, ...labels]);
  return row;
}

/**
 * The row of an actor of the world that carries managed items (copies of creations, or of pack items).
 * @param {object} args
 * @param {{uuid: string, name: string, img?: string, type?: string, updated?: number|null}} args.actor
 * @param {string[]} args.carried       the rows (keys) it carries a copy of
 * @param {string[]} args.states        their states
 * @param {string[]} [args.names]       their names (for the search)
 */
export function actorRow({ actor, carried, states, names=[], labels=[] }) {
  const row = {
    key: `actor:${actor.uuid}`, document: "Actor", uuid: actor.uuid, name: actor.name ?? "", img: actor.img ?? null,
    type: actor.type ?? null, subtype: null, kind: kindOf({ document: "Actor", type: actor.type, origin: "world" }),
    identifier: null, origin: "world", originId: null,
    state: worstState(states), errors: [], recipes: [], automations: 0,
    copies: { items: 0, actors: 0 }, count: carried.length, carried: [...carried],
    updated: actor.updated ?? null, hasSource: false
  };
  row.search = searchOf(row, [...names, ...labels]);
  return row;
}

/**
 * The row of a creature the workshop created from a stat block: an Actor of origin "creation", kind "creature". Its automations
 * are its features' (each one is a creation of its own, listed too).
 * @param {object} args
 * @param {string} args.identifier
 * @param {{uuid?: string, name?: string}} args.creature  the stored creature
 * @param {{name?: string, img?: string, type?: string, _stats?: object}|null} [args.entry]  its actor's index entry
 * @param {boolean|null} args.exists    its actor exists (true), is gone (false), cannot be told (null: compendium missing)
 * @param {string[]} [args.features]    its features' names
 * @param {string[]} [args.automated]   the names of its features that have an automation
 * @param {string[]} [args.labels]
 */
export function creatureRow({ identifier, creature, entry=null, exists, features=[], automated=[], labels=[] }) {
  const row = {
    key: `creature:${identifier}`, document: "Actor", uuid: creature?.uuid ?? null,
    name: entry?.name ?? creature?.name ?? identifier, img: entry?.img ?? null, type: entry?.type ?? "npc", subtype: null,
    kind: "creature", identifier, origin: "creation", originId: null,
    state: (exists === false) ? "orphan" : (exists === null) ? "unknown" : automated.length ? "valid" : "empty",
    errors: [], recipes: [...automated], automations: automated.length,
    copies: { items: 0, actors: 0 }, count: features.length, creature: true,
    updated: entry?._stats?.modifiedTime ?? null, hasSource: true
  };
  row.search = searchOf(row, [...features, ...labels]);
  return row;
}

/**
 * The row of a custom condition: no Foundry document stands behind it (`document: "Condition"`), it opens the condition window.
 * @param {object} args
 * @param {string} args.identifier
 * @param {object} args.condition       the stored condition
 * @param {"creation"|"pack"} args.origin
 * @param {{id: string, title: string}|null} [args.pack]
 * @param {boolean} [args.inForce]      DAS · Core declares it (false: its pack is off, or another source declares the same identifier)
 * @param {number} [args.bearers]       the creatures that carry it
 * @param {string[]} [args.usedBy]      the creations whose automations cite it
 * @param {string[]} [args.labels]
 */
export function conditionRow({ identifier, condition, origin, pack=null, inForce=true, bearers=0, usedBy=[], labels=[] }) {
  const row = {
    key: `condition:${pack ? `${pack.id}:` : ""}${identifier}`, document: "Condition", uuid: null,
    name: condition?.name || identifier, img: condition?.img || null, type: null, subtype: condition?.kind ?? null,
    kind: "condition", identifier, origin, originId: pack?.id ?? null, ...(pack ? { originTitle: pack.title } : {}),
    state: inForce ? "valid" : "inactive", errors: [], recipes: [...usedBy], automations: usedBy.length,
    copies: { items: 0, actors: 0 }, count: bearers, condition: true,
    updated: null, hasSource: false
  };
  row.search = searchOf(row, labels);
  return row;
}

/**
 * Copies of managed items in the world: world items and items on actors that carry a managed identifier, but are not the
 * managed item itself (another uuid). Counted per identifier, never listed one by one.
 * @param {Array<{identifier: string|null, uuid: string, actorUuid?: string|null}>} documents
 * @param {Record<string, string[]>} managed  identifier → the uuids of the managed items under it (never counted as copies)
 * @returns {{byIdentifier: Record<string, {items: number, actors: number}>, byActor: Record<string, string[]>}}
 *   `byActor`: actor uuid → the identifiers it carries a copy of
 */
export function countCopies(documents, managed) {
  const byIdentifier = {};
  const actorSets = {};
  const byActor = {};
  for ( const doc of documents ) {
    const id = doc.identifier;
    if ( !id || !Object.hasOwn(managed, id) || managed[id].includes(doc.uuid) ) continue;
    const c = byIdentifier[id] ??= { items: 0, actors: 0 };
    if ( doc.actorUuid ) {
      const set = actorSets[id] ??= new Set();
      if ( !set.has(doc.actorUuid) ) { set.add(doc.actorUuid); c.actors++; }
      const carried = byActor[doc.actorUuid] ??= [];
      if ( !carried.includes(id) ) carried.push(id);
    }
    else c.items++;
  }
  return { byIdentifier, byActor };
}

/**
 * The rows that answer the search and the filters.
 * @param {object[]} rows
 * @param {{query?: string, kinds?: string[], states?: string[]}} filters  empty lists: no filter
 */
export function filterRows(rows, { query="", kinds=[], states=[] }={}) {
  const words = searchWords(query);
  return rows.filter(r => matchesSearch(r.search, words) && (!kinds.length || kinds.includes(r.kind)) && (!states.length || states.includes(r.state)));
}

/** Does this row answer the search and the filters? (The same test as `filterRows`, for one row.) */
export function rowMatches(row, { words=[], kinds=[], states=[] }={}) {
  return matchesSearch(row.search, words) && (!kinds.length || kinds.includes(row.kind)) && (!states.length || states.includes(row.state));
}

const ORIGIN_RANK = origin => LIBRARY_ORIGINS.indexOf(origin);

/** The key a row is grouped under: its kind, or its origin (`creation`, `pack:<id>`, `world`). */
export function groupKey(row, by) {
  if ( by === "kind" ) return row.kind;
  if ( by === "origin" ) return (row.origin === "pack") ? `pack:${row.originId}` : row.origin;
  return "all";
}

/** Names compared as the GM reads them: case and accents ignored, numbers in order ("Sword 2" before "Sword 10"). */
const byName = (a, b) => searchKey(a.name).localeCompare(searchKey(b.name), undefined, { numeric: true }) || String(a.key).localeCompare(String(b.key));

/**
 * The rows in order. `by`: name, kind (the order of LIBRARY_KINDS), origin (creations, packs by title, world), state (the most
 * worrying first), date (the last changed first in "desc"; a row without a date goes last). Ties: by name.
 */
export function sortRows(rows, by="name", dir="asc") {
  const sign = (dir === "desc") ? -1 : 1;
  const compare = {
    name: () => 0,
    kind: (a, b) => LIBRARY_KINDS.indexOf(a.kind) - LIBRARY_KINDS.indexOf(b.kind),
    origin: (a, b) => (ORIGIN_RANK(a.origin) - ORIGIN_RANK(b.origin)) || searchKey(a.originTitle ?? "").localeCompare(searchKey(b.originTitle ?? "")),
    state: (a, b) => LIBRARY_STATES.indexOf(a.state) - LIBRARY_STATES.indexOf(b.state),
    date: (a, b) => {
      if ( (a.updated == null) !== (b.updated == null) ) return (a.updated == null) ? 1 : -1;
      return (a.updated ?? 0) - (b.updated ?? 0);
    }
  }[by] ?? (() => 0);
  return [...rows].sort((a, b) => {
    const c = compare(a, b);
    if ( c ) return ((by === "date") && ((a.updated == null) !== (b.updated == null))) ? c : c * sign;
    return byName(a, b) * ((by === "name") ? sign : 1);
  });
}

/**
 * The rows in groups, each group in the rows' order: by kind (the order of LIBRARY_KINDS), by origin (creations, then each pack
 * by title, then the world). `extra`: groups to show even when empty (a pack without items).
 * @returns {Array<{key: string, rows: object[]}>}
 */
export function groupRows(rows, by="none", { extra=[] }={}) {
  if ( !LIBRARY_GROUPS.includes(by) || (by === "none") ) return [{ key: "all", rows: [...rows] }];
  const groups = new Map();
  for ( const key of extra ) groups.set(key, []);
  for ( const row of rows ) {
    const key = groupKey(row, by);
    if ( !groups.has(key) ) groups.set(key, []);
    groups.get(key).push(row);
  }
  const title = new Map(rows.filter(r => r.origin === "pack").map(r => [`pack:${r.originId}`, r.originTitle ?? r.originId]));
  const rank = key => {
    if ( by === "kind" ) return [LIBRARY_KINDS.indexOf(key), ""];
    if ( key.startsWith("pack:") ) return [1, searchKey(title.get(key) ?? key)];
    return [ORIGIN_RANK(key), ""];
  };
  return [...groups.entries()].map(([key, list]) => ({ key, rows: list }))
    .sort((a, b) => { const [ra, ta] = rank(a.key); const [rb, tb] = rank(b.key); return (ra - rb) || ta.localeCompare(tb); });
}

/**
 * What the count line says: how many rows in all, how many shown, and how many of each origin and kind (all rows).
 * @returns {{total: number, shown: number, origins: Record<string, number>, kinds: Record<string, number>, states: Record<string, number>}}
 */
export function countRows(rows, shown=rows) {
  const tally = key => rows.reduce((acc, r) => { acc[r[key]] = (acc[r[key]] ?? 0) + 1; return acc; }, {});
  return { total: rows.length, shown: shown.length, origins: tally("origin"), kinds: tally("kind"), states: tally("state") };
}

/** A free identifier for the copy of a creation: `<id>-copy`, then `<id>-copy-2`… */
export function copyIdentifier(identifier, taken) {
  const has = id => (taken instanceof Set ? taken.has(id) : taken.includes(id));
  const base = `${identifier}-copy`;
  if ( !has(base) ) return base;
  for ( let n = 2; ; n++ ) if ( !has(`${base}-${n}`) ) return `${base}-${n}`;
}
