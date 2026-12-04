/**
 * Custom conditions, without Foundry: the world setting that holds them, the draft the creator edits, what is handed to DAS · Core
 * (`api.statuses`), and what a summary or a pack says of them.
 *
 * World setting `conditions`: `{ v: 1, entries: { <identifier>: condition } }`, a condition being
 *   { name, img, description, kind: "condition" | "marker", hud, statuses, riders, effects, changes, immunity, exclusiveGroup? }
 * — the shape of a DAS · Core status definition without its `id`. Nothing here knows what DAS · Core does of it: it validates.
 *
 * The identifier is not kebab-case like an object's: dnd5e reads a dash in a status id as a level, so it is letters and digits
 * ("wolfMark"), which `suggestConditionId` draws from the name.
 */
import { searchKey } from "./creations.mjs";

export const CONDITIONS_VERSION = 1;
export const CONDITION_KINDS = Object.freeze(["condition", "marker"]);

/** The shape DAS · Core asks of a status id. */
export const CONDITION_ID = /^[a-z][a-zA-Z0-9]{1,31}$/;
export const isConditionId = id => (typeof id === "string") && CONDITION_ID.test(id);

/**
 * What dnd5e does by itself of a condition, as the creator offers it (keys of dnd5e's `conditionEffects`), by group. A key DAS ·
 * Core does not offer in this world is not drawn.
 */
export const EFFECT_GROUPS = Object.freeze({
  movement: ["noMovement", "halfMovement", "crawl"],
  rolls: ["attackDisadvantage", "abilityCheckDisadvantage", "abilitySaveDisadvantage", "dexteritySaveDisadvantage",
    "dexteritySaveAdvantage", "initiativeAdvantage", "initiativeDisadvantage"],
  other: ["halfHealth"]
});
export const EFFECT_KEYS = Object.freeze(Object.values(EFFECT_GROUPS).flat());
export const EFFECT_GROUP_KEYS = Object.freeze(Object.keys(EFFECT_GROUPS));

/** The steps of the condition window. */
export const CONDITION_STEPS = Object.freeze(["start", "identity", "effects", "summary"]);
/** The groups the existing statuses are offered in ("counts as", "applies beside"). */
export const CHOICE_GROUPS = Object.freeze(["conditions", "custom", "others"]);
/** What stops a condition from being saved (`conditionProblems`, runtime/conditions.mjs). */
export const PROBLEM_CODES = Object.freeze(["NomVide", "IdentifiantForme", "IdentifiantPris", "Core", "MJSeul", "CoreAncien"]);
/** The lines of a summary (`summaryOf`), the dnd5e effects apart (`Effet.<key>`). */
export const SUMMARY_CODES = Object.freeze(["VraiEtat", "Marqueur", "MarqueurImmunite", "HorsHud", "CompteComme", "PoseAussi", "Changements",
  "Groupe", "RienDePlus"]);

const isObject = v => (typeof v === "object") && (v !== null) && !Array.isArray(v);
const strings = v => (Array.isArray(v) ? [...new Set(v.filter(s => (typeof s === "string") && s))] : []);

/** A stored condition, always well formed. */
export function normalizeCondition(raw) {
  const r = isObject(raw) ? raw : {};
  const kind = CONDITION_KINDS.includes(r.kind) ? r.kind : "condition";
  const out = {
    name: (typeof r.name === "string") ? r.name.trim() : "",
    img: (typeof r.img === "string") ? r.img : "",
    description: (typeof r.description === "string") ? r.description : "",
    kind,
    hud: r.hud !== false,
    statuses: strings(r.statuses),
    riders: strings(r.riders),
    effects: strings(r.effects),
    changes: Array.isArray(r.changes) ? r.changes.filter(isObject).map(normalizeChange).filter(c => c.key) : [],
    immunity: (kind === "condition") ? true : (r.immunity === true)
  };
  if ( (typeof r.exclusiveGroup === "string") && r.exclusiveGroup.trim() ) out.exclusiveGroup = r.exclusiveGroup.trim();
  return out;
}

/** One numeric change, as Foundry V14 stores it (`type`, not the old numeric `mode`). */
export function normalizeChange(c) {
  const out = { key: String(c.key ?? "").trim(), value: (typeof c.value === "number") ? c.value : String(c.value ?? ""), type: String(c.type ?? "add") };
  if ( Number.isFinite(c.priority) ) out.priority = c.priority;
  if ( (typeof c.phase === "string") && c.phase ) out.phase = c.phase;
  return out;
}

/** The setting, always well formed (an empty one, or one of another version, gives an empty store). */
export function normalizeConditions(raw) {
  if ( !isObject(raw) || (raw.v !== CONDITIONS_VERSION) || !isObject(raw.entries) ) return { v: CONDITIONS_VERSION, entries: {} };
  const entries = {};
  for ( const [id, c] of Object.entries(raw.entries) ) if ( isConditionId(id) && isObject(c) ) entries[id] = normalizeCondition(c);
  return { v: CONDITIONS_VERSION, entries };
}

/** The store with this condition written (or removed, with `null`). The original is not changed. */
export function withCondition(store, identifier, condition) {
  const next = normalizeConditions(structuredClone(store));
  if ( condition === null ) delete next.entries[identifier];
  else next.entries[identifier] = normalizeCondition(condition);
  return next;
}

/** "Marked by the Wolf" → `markedByTheWolf`: letters and digits, no accent, at most 32 characters. */
export function suggestConditionId(name) {
  const words = String(name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  const id = words.map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join("").replace(/^[0-9]+/, "");
  return (id.charAt(0).toLowerCase() + id.slice(1)).slice(0, 32);
}

/** What DAS · Core receives for a stored condition. */
export function definitionOf(identifier, condition) {
  const c = normalizeCondition(condition);
  const { exclusiveGroup, img, ...rest } = c;
  return { id: identifier, ...rest, ...(img ? { img } : {}), ...(exclusiveGroup ? { exclusiveGroup } : {}) };
}

/** The definitions of a whole store (or of a pack's `conditions` table), sorted by identifier. */
export function definitionsOf(entries) {
  return Object.keys(entries ?? {}).sort().map(id => definitionOf(id, entries[id]));
}

/**
 * A blank draft, or one started from an existing condition ("like Restrained, but…"): it counts as that condition, and takes
 * its icon.
 * @param {{id: string, img?: string}|null} [model]
 */
export function blankCondition(model=null) {
  return normalizeCondition({ img: model?.img ?? "", statuses: model ? [model.id] : [] });
}

/**
 * What stops a condition from being saved, as `[code, data]` (translated by the window: `DHB.Etat.Probleme.<code>`).
 * @param {{identifier: string, condition: object}} draft
 * @param {object} context
 * @param {(id: string) => boolean} context.exists        Is this identifier already a condition of this world?
 * @param {boolean} [context.editing]                     The draft edits that condition (its identifier is its own).
 * @param {string[]} [context.engineErrors]               What DAS · Core says of the definition (already asked).
 */
export function conditionProblems({ identifier, condition }, { exists=() => false, editing=false, engineErrors=[] }={}) {
  const problems = [];
  if ( !String(condition?.name ?? "").trim() ) problems.push(["NomVide", {}]);
  if ( !isConditionId(identifier) ) problems.push(["IdentifiantForme", {}]);
  else if ( !editing && exists(identifier) ) problems.push(["IdentifiantPris", { id: identifier }]);
  if ( isConditionId(identifier) && String(condition?.name ?? "").trim() ) for ( const error of engineErrors ) problems.push(["Core", { error }]);
  return problems;
}

/**
 * The summary of a condition in a GM's words: lines `[code, data]` (`DHB.Etat.Resume.<code>`), in the order they are read.
 * `nameOf(id)`: the visible name of a status.
 */
export function summaryOf(condition, { nameOf=id => id }={}) {
  const c = normalizeCondition(condition);
  const lines = [];
  lines.push([c.kind === "condition" ? "VraiEtat" : (c.immunity ? "MarqueurImmunite" : "Marqueur"), {}]);
  if ( !c.hud ) lines.push(["HorsHud", {}]);
  if ( c.statuses.length ) lines.push(["CompteComme", { list: c.statuses.map(nameOf).join(", ") }]);
  if ( c.riders.length ) lines.push(["PoseAussi", { list: c.riders.map(nameOf).join(", ") }]);
  for ( const key of EFFECT_KEYS ) if ( c.effects.includes(key) ) lines.push([`Effet.${key}`, {}]);
  if ( c.changes.length ) lines.push(["Changements", { n: c.changes.length, list: c.changes.map(ch => `${ch.key} ${ch.value}`).join(" ; ") }]);
  if ( c.exclusiveGroup ) lines.push(["Groupe", { group: c.exclusiveGroup }]);
  if ( lines.length === 1 && c.hud ) lines.push(["RienDePlus", {}]);
  return lines;
}

/**
 * The custom conditions some rules cite: an identifier found as a value anywhere in them (`status: "glued"`, a list of statuses,
 * the argument of "the target has the condition…"), or after `status:` in a key. The conditions those imply or apply beside
 * come along.
 * @param {object} rules                       `{ identifier: entry }`, or a list of recipes: any JSON value.
 * @param {Record<string, object>} entries     The conditions of the world.
 * @returns {string[]} sorted identifiers
 */
export function citedConditions(rules, entries) {
  const ids = new Set(Object.keys(entries ?? {}));
  const found = new Set();
  const visit = value => {
    if ( typeof value === "string" ) {
      if ( ids.has(value) ) found.add(value);
      else if ( value.startsWith("status:") && ids.has(value.slice(7)) ) found.add(value.slice(7));
    }
    else if ( Array.isArray(value) ) value.forEach(visit);
    else if ( isObject(value) ) for ( const [k, v] of Object.entries(value) ) { visit(k); visit(v); }
  };
  visit(rules);
  // What a cited condition counts as or applies beside, when it is custom too.
  for ( let grew = true; grew; ) {
    grew = false;
    for ( const id of [...found] ) for ( const other of [...(entries[id]?.statuses ?? []), ...(entries[id]?.riders ?? [])] ) {
      if ( ids.has(other) && !found.has(other) ) { found.add(other); grew = true; }
    }
  }
  return [...found].sort();
}

/** The text a condition answers to in a search. */
export const conditionSearch = (identifier, condition, labels=[]) => searchKey([condition?.name, identifier, ...labels].filter(Boolean).join(" "));

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  In a pack (format 3)                                                                                                      */
/* -------------------------------------------------------------------------------------------------------------------------- */

/**
 * Reads the `conditions` table of a pack: `{ conditions, errors }` — the good ones normalized, a wrong one an error line (the
 * import is then refused: a rule of the pack may inflict it). `validate(definition)`: DAS · Core's own check of shape, when it has one.
 */
export function readConditions(raw, validate=null) {
  if ( raw === undefined ) return { conditions: {}, errors: [] };
  if ( !isObject(raw) ) return { conditions: {}, errors: ["conditions: an object { identifier: condition } expected"] };
  const conditions = {};
  const errors = [];
  for ( const [id, c] of Object.entries(raw) ) {
    if ( !isConditionId(id) ) { errors.push(`conditions.${id}: letters and digits, starting with a lowercase letter`); continue; }
    if ( !isObject(c) || (typeof c.name !== "string") || !c.name.trim() ) { errors.push(`conditions.${id}: a name is required`); continue; }
    const condition = normalizeCondition(c);
    const found = validate ? validate(definitionOf(id, condition)) : [];
    if ( found.length ) errors.push(...found.map(e => `conditions.${id}: ${e}`));
    else Object.defineProperty(conditions, id, { value: condition, enumerable: true, writable: true, configurable: true });
  }
  return { conditions, errors };
}

/**
 * The condition identifiers several sources declare, in merge order: packs (in the order of the plan), then the world's own —
 * the last one wins. @returns {Array<{identifier: string, sources: string[]}>}
 */
export function conditionConflicts({ plan, world=[], worldSource="world" }) {
  const claims = new Map();
  const claim = (id, source) => { if ( !claims.has(id) ) claims.set(id, []); claims.get(id).push(source); };
  for ( const { source, conditions={} } of plan ) for ( const id of Object.keys(conditions) ) claim(id, source);
  for ( const id of world ) claim(id, worldSource);
  return Array.from(claims, ([identifier, sources]) => ({ identifier, sources })).filter(c => c.sources.length > 1)
    .sort((a, b) => a.identifier.localeCompare(b.identifier));
}
