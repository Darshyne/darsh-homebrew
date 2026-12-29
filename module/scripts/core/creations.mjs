/**
 * The workshop's creations, without Foundry (SPEC §8.4): their stored shape, the default values of the recipes, and the content
 * table drawn from them for the engine.
 *
 * Store (world setting `creations`):
 *   { v: 1, entries: { <identifier>: { uuid, name, recipes: [{ type, values }], base, keepBase, recipesVersion } } }
 *
 * `base`: the automation taken over from the starting object ("starting from…"), kept as is and not editable; `keepBase`
 * says whether it applies. The recipes (the engine's core/recipes.mjs) are added to it.
 *
 * Pure functions: the building of an entry is passed as an argument (`build`, the engine's), so that this module does not
 * know the schema.
 */

import { normalizeChoice, isIdentifierKey } from "./animations.mjs";

export const STORE_VERSION = 1;

const isObject = v => (typeof v === "object") && (v !== null) && !Array.isArray(v);

/**
 * The text a draft was read from, as a creation keeps it: `{ fingerprint, language }` — the fingerprint the engine's reader
 * gave the text (`t1:…`), and the language it read ("en", "fr", or null). null when there is none or when it is malformed.
 */
export function normalizeSource(raw) {
  if ( !isObject(raw) || (typeof raw.fingerprint !== "string") || !/^t\d+:[0-9a-f]{8,}$/.test(raw.fingerprint) ) return null;
  return { fingerprint: raw.fingerprint, language: (typeof raw.language === "string") ? raw.language : null };
}

/** Has the text a creation was drafted from changed? Never true without a stored fingerprint, or when the current one is unknown. */
export function sourceChanged(creation, currentFingerprint) {
  const stored = normalizeSource(creation?.source)?.fingerprint;
  return !!stored && (typeof currentFingerprint === "string") && !!currentFingerprint && (stored !== currentFingerprint);
}

/** The store, always well formed (an empty setting or one of another version gives an empty store). */
export function normalizeStore(raw) {
  if ( !isObject(raw) || (raw.v !== STORE_VERSION) || !isObject(raw.entries) ) return { v: STORE_VERSION, entries: {} };
  const entries = {};
  for ( const [id, c] of Object.entries(raw.entries) ) {
    if ( !isObject(c) ) continue;
    entries[id] = {
      uuid: typeof c.uuid === "string" ? c.uuid : null,
      name: typeof c.name === "string" ? c.name : id,
      recipes: Array.isArray(c.recipes) ? c.recipes.filter(r => isObject(r) && (typeof r.type === "string")) : [],
      base: isObject(c.base) ? c.base : null,
      keepBase: c.keepBase !== false,
      recipesVersion: Number.isInteger(c.recipesVersion) ? c.recipesVersion : 1
    };
    // Optional (Homebrew ++ lot 4): the text this creation's automation was drafted from. A creation without it stays as it was.
    const source = normalizeSource(c.source);
    if ( source ) entries[id].source = source;
    // Optional (creatures): the creature this feature belongs to (core/creatures.mjs). A creation without it stays as it was.
    if ( (typeof c.creature === "string") && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.creature) ) entries[id].creature = c.creature;
    // Optional (animations): the identifier of the model it was made from, and the GM's animation choice (core/animations.mjs).
    if ( isIdentifierKey(c.from) ) entries[id].from = c.from;
    const animation = c.animation ? normalizeChoice(c.animation) : null;
    if ( animation ) entries[id].animation = animation;
    // Optional (reminder in chat, core/reminder.mjs): the GM's switch for this creation, which copies on sheets follow.
    if ( typeof c.reminder === "boolean" ) entries[id].reminder = c.reminder;
  }
  return { v: STORE_VERSION, entries };
}

/** The store with a creation added or replaced (`null` removes it). Does not modify the original. */
export function withCreation(store, identifier, creation) {
  const next = normalizeStore(store);
  if ( creation === null ) delete next.entries[identifier];
  else next.entries[identifier] = normalizeStore({ v: STORE_VERSION, entries: { [identifier]: creation } }).entries[identifier];
  return next;
}

/**
 * A dnd5e identifier drawn from a name: lower case, no accents, words separated by hyphens (like `formatIdentifier`).
 * « Trait de givre » → « trait-de-givre ».
 */
export function suggestIdentifier(name) {
  return String(name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** An acceptable identifier: lower case letters, digits and hyphens, neither empty nor edged with hyphens. */
export function isIdentifier(id) {
  return (typeof id === "string") && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id);
}

/** Does the field make sense, given the other values (the recipe's `when`)? */
export function fieldVisible(recipe, field, values={}) {
  if ( !field.when ) return true;
  return Object.entries(field.when).every(([key, want]) => {
    const other = recipe.fields.find(f => f.key === key);
    return [want].flat().includes(values[key] ?? other?.default);
  });
}

/** The field kinds whose value is a list of ticked choices. */
const LIST_KINDS = ["multi", "statuses", "damageTypes", "creatureTypes"];

/** A text as the catalogue search compares it: lower case, accents dropped ("Dégâts" answers to "degats"). */
export function searchKey(text) {
  return String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** The words of a search, in the same form. */
export function searchWords(query) {
  return searchKey(query).split(/\s+/).filter(Boolean);
}

/** Does a search key (`searchKey` of a name and its hint) hold every word typed? No word: everything matches. */
export function matchesSearch(key, words) {
  return words.every(w => String(key ?? "").includes(w));
}

/** The starting values of a recipe: the defaults of its fields. */
export function defaultValues(recipe) {
  const values = {};
  for ( const f of recipe?.fields ?? [] ) {
    if ( f.default !== undefined ) values[f.key] = structuredClone(f.default);
    else if ( f.kind === "condition" ) values[f.key] = [];
    else if ( LIST_KINDS.includes(f.kind) ) values[f.key] = [];
  }
  return values;
}

/** The starting argument of a clause, according to the fact's kind of argument. */
export function defaultArg(kind, { identifier="" }={}) {
  switch ( kind ) {
    case "true": return true;
    case "range": return { distance: 5, units: "ft" };
    case "classLevel": return { class: "", level: 1 };
    case "damageTypes": return [];
    case "number": return 1;
    case "identifier": return identifier;
    default: return "";
  }
}

/** A value typed into a form field, cast to the field's type. */
export function parseFieldValue(kind, raw) {
  switch ( kind ) {
    case "boolean": return raw === true || raw === "true" || raw === "on";
    case "number": {
      const n = Number(raw);
      return (raw === "" || raw === null || !Number.isFinite(n)) ? null : n;
    }
    case "multi": return [raw].flat().filter(v => (v !== "") && (v !== null) && (v !== undefined));
    default: return raw ?? "";
  }
}

/** The entry of a creation: its base (if kept) and its recipes. */
export function compileCreation(identifier, creation, build) {
  const base = creation.keepBase ? creation.base : null;
  return build(creation.recipes, { identifier, base });
}

/**
 * The content table of all the creations, for `api.content.register`. A creation that yields nothing (no recipe,
 * no base) is not in it. Errors are returned per identifier; a creation in error is left out.
 * @returns {{table: Record<string, object>, errors: Record<string, string[]>}}
 */
export function compileTable(store, build, validate=() => []) {
  const table = {};
  const errors = {};
  for ( const [id, creation] of Object.entries(normalizeStore(store).entries) ) {
    const { entry, errors: built } = compileCreation(id, creation, build);
    const all = [...built, ...(Object.keys(entry).length ? validate(entry) : [])];
    if ( all.length ) errors[id] = all;
    else if ( Object.keys(entry).length ) table[id] = entry;
  }
  return { table, errors };
}

/**
 * The creations whose item no longer exists (issue #4). `exists(uuid)`: `true` (the item is there), `false` (it is gone), `null`
 * (impossible to tell: its compendium is missing). A creation without a uuid is an orphan. The `null` cases are never counted
 * among the orphans: a missing compendium would otherwise wipe all the world's rules at once.
 * @returns {{ orphans: string[], unknown: string[] }}
 */
export function orphansOf(store, exists) {
  const orphans = [];
  const unknown = [];
  for ( const [id, c] of Object.entries(normalizeStore(store).entries) ) {
    const found = c.uuid ? exists(c.uuid) : false;
    if ( found === false ) orphans.push(id);
    else if ( found !== true ) unknown.push(id);
  }
  return { orphans, unknown };
}

/** The identifiers of the creations whose item is exactly this uuid (never a copy placed on a sheet, which has its own). */
export function creationsOfItem(store, uuid) {
  if ( !uuid ) return [];
  return Object.entries(normalizeStore(store).entries).filter(([, c]) => c.uuid === uuid).map(([id]) => id);
}

/**
 * Where an identifier stands among the creations: `free`, `live` (taken by a creation whose item exists — or about which nothing
 * can be said), `orphan` (taken by a creation whose item no longer exists: it can be replaced).
 */
export function identifierStatus(store, identifier, exists) {
  const c = normalizeStore(store).entries[identifier];
  if ( !c ) return "free";
  const found = c.uuid ? exists(c.uuid) : false;
  return found === false ? "orphan" : "live";
}
