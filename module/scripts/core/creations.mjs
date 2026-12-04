/**
 * Les créations de l'atelier, sans Foundry (SPEC §8.4) : leur forme rangée, les valeurs par défaut des recettes, et la table
 * de contenu qu'on en tire pour le moteur.
 *
 * Rangement (réglage monde `creations`) :
 *   { v: 1, entries: { <identifiant>: { uuid, name, recipes: [{ type, values }], base, keepBase, recipesVersion } } }
 *
 * `base` : l'automatisation reprise de l'objet de départ (« à partir de… »), gardée telle quelle et non éditable ; `keepBase`
 * dit si elle s'applique. Les recettes (core/recipes.mjs du moteur) s'y ajoutent.
 *
 * Fonctions pures : la construction d'une entrée est passée en argument (`build`, celle du moteur), pour que ce module ne
 * connaisse pas le schéma.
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

/** Le rangement, toujours bien formé (un réglage vide ou d'une autre version donne un rangement vide). */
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

/** Le rangement avec une création ajoutée ou remplacée (`null` la retire). Ne modifie pas l'original. */
export function withCreation(store, identifier, creation) {
  const next = normalizeStore(store);
  if ( creation === null ) delete next.entries[identifier];
  else next.entries[identifier] = normalizeStore({ v: STORE_VERSION, entries: { [identifier]: creation } }).entries[identifier];
  return next;
}

/**
 * Un identifiant dnd5e tiré d'un nom : minuscules, sans accents, mots séparés par des tirets (comme `formatIdentifier`).
 * « Trait de givre » → « trait-de-givre ».
 */
export function suggestIdentifier(name) {
  return String(name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Un identifiant acceptable : minuscules, chiffres et tirets, ni vide ni bordé de tirets. */
export function isIdentifier(id) {
  return (typeof id === "string") && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id);
}

/** Le champ a-t-il un sens, vu les autres valeurs (`when` de la recette) ? */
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

/** Les valeurs de départ d'une recette : les défauts de ses champs. */
export function defaultValues(recipe) {
  const values = {};
  for ( const f of recipe?.fields ?? [] ) {
    if ( f.default !== undefined ) values[f.key] = structuredClone(f.default);
    else if ( f.kind === "condition" ) values[f.key] = [];
    else if ( LIST_KINDS.includes(f.kind) ) values[f.key] = [];
  }
  return values;
}

/** L'argument de départ d'une clause, selon le genre d'argument du fait. */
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

/** Une valeur saisie dans un champ de formulaire, mise dans le type du champ. */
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

/** L'entrée d'une création : sa base (si gardée) et ses recettes. */
export function compileCreation(identifier, creation, build) {
  const base = creation.keepBase ? creation.base : null;
  return build(creation.recipes, { identifier, base });
}

/**
 * La table de contenu de toutes les créations, pour `api.content.register`. Une création qui ne donne rien (aucune recette,
 * pas de base) n'y figure pas. Les erreurs sont rendues par identifiant ; une création en erreur est écartée.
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
 * Les créations dont l'item n'existe plus (issue #4). `exists(uuid)` : `true` (l'item est là), `false` (il n'y est plus), `null`
 * (impossible à dire : son compendium manque). Une création sans uuid est orpheline. Les cas `null` ne sont jamais rangés parmi
 * les orphelins : un compendium absent viderait sinon toutes les règles du monde d'un coup.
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

/** Les identifiants des créations dont l'item est exactement ce uuid (jamais une copie posée sur une fiche, qui a le sien). */
export function creationsOfItem(store, uuid) {
  if ( !uuid ) return [];
  return Object.entries(normalizeStore(store).entries).filter(([, c]) => c.uuid === uuid).map(([id]) => id);
}

/**
 * Où en est un identifiant parmi les créations : `free` (libre), `live` (pris par une création dont l'item existe — ou dont on ne
 * peut rien dire), `orphan` (pris par une création dont l'item n'existe plus : elle peut être remplacée).
 */
export function identifierStatus(store, identifier, exists) {
  const c = normalizeStore(store).entries[identifier];
  if ( !c ) return "free";
  const found = c.uuid ? exists(c.uuid) : false;
  return found === false ? "orphan" : "live";
}
