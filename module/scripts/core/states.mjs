/**
 * Homebrew conditions ("states"): a status the GM (or a neighbour module) declares, shown in the token HUD like a native
 * condition, and the rules the engine applies while a creature has it. Pure: no Foundry here.
 *
 * A state: `{ name, img, description, rules }`. Rules (all optional):
 *   noReactions    boolean            the creature cannot take Reactions
 *   criticalOnHit  boolean            any attack roll that hits it is a Critical Hit, whatever the distance
 *   acBonus        number             added to its AC against attack rolls (negative lowers it)
 *   attackedWith   "advantage"|"disadvantage"   attack rolls against it
 *   attacksWith    "advantage"|"disadvantage"   its own attack rolls
 *   saveAutoFail   ["str", ...]       it automatically fails saving throws of these abilities
 *   inheritImmunity ["paralyzed", ...] immunity to one of these conditions also prevents this state
 */
export const STATES_VERSION = 1;
export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
export const MODES = ["advantage", "disadvantage"];
export const RULE_KEYS = ["noReactions", "criticalOnHit", "acBonus", "attackedWith", "attacksWith", "saveAutoFail", "inheritImmunity"];

const ID = /^[a-z][a-z0-9-]{1,39}$/;
const DEFAULT_IMG = "icons/svg/aura.svg";

/** Rules, cleaned: unknown keys and invalid values dropped (each drop reported). */
export function normalizeRules(raw) {
  const rules = {};
  const errors = [];
  if ( (raw === undefined) || (raw === null) ) return { rules, errors };
  if ( typeof raw !== "object" || Array.isArray(raw) ) return { rules, errors: [{ code: "Rules" }] };
  for ( const [key, value] of Object.entries(raw) ) {
    if ( !RULE_KEYS.includes(key) ) { errors.push({ code: "UnknownRule", data: { key } }); continue; }
    if ( (value === undefined) || (value === null) || (value === false) ) continue;
    switch ( key ) {
      case "noReactions":
      case "criticalOnHit":
        if ( value === true ) rules[key] = true;
        else errors.push({ code: "BadRule", data: { key } });
        break;
      case "acBonus": {
        const n = Number(value);
        if ( Number.isInteger(n) && (Math.abs(n) <= 20) ) { if ( n ) rules.acBonus = n; }
        else errors.push({ code: "BadRule", data: { key } });
        break;
      }
      case "attackedWith":
      case "attacksWith":
        if ( MODES.includes(value) ) rules[key] = value;
        else if ( value !== "" ) errors.push({ code: "BadRule", data: { key } });
        break;
      case "saveAutoFail": {
        const list = Array.isArray(value) ? [...new Set(value)] : null;
        if ( list && list.every(a => ABILITIES.includes(a)) ) { if ( list.length ) rules.saveAutoFail = list; }
        else errors.push({ code: "BadRule", data: { key } });
        break;
      }
      case "inheritImmunity": {
        const list = Array.isArray(value) ? [...new Set(value)] : null;
        if ( list && list.every(id => (typeof id === "string") && ID.test(id)) ) { if ( list.length ) rules.inheritImmunity = list; }
        else errors.push({ code: "BadRule", data: { key } });
        break;
      }
    }
  }
  return { rules, errors };
}

/**
 * One state, checked. `reserved`: ids that must not be replaced (the system's own conditions).
 * @returns {{ state: object|null, errors: {code, data}[] }}  `state` null when the id or the name is unusable.
 */
export function normalizeState(id, raw, { reserved=[] }={}) {
  const errors = [];
  if ( (typeof id !== "string") || !ID.test(id) ) return { state: null, errors: [{ code: "Id", data: { id: String(id) } }] };
  if ( reserved.includes(id) ) return { state: null, errors: [{ code: "Reserved", data: { id } }] };
  if ( !raw || (typeof raw !== "object") ) return { state: null, errors: [{ code: "Shape", data: { id } }] };
  const name = (typeof raw.name === "string") ? raw.name.trim() : "";
  if ( !name ) return { state: null, errors: [{ code: "Name", data: { id } }] };
  const img = ((typeof raw.img === "string") && raw.img.trim()) ? raw.img.trim() : DEFAULT_IMG;
  const description = (typeof raw.description === "string") ? raw.description.trim() : "";
  const { rules, errors: ruleErrors } = normalizeRules(raw.rules);
  errors.push(...ruleErrors.map(e => ({ ...e, data: { ...e.data, id } })));
  return { state: { name, img, description, rules }, errors };
}

/** A table `{ id: state }`, cleaned; the unusable entries dropped and reported. */
export function normalizeTable(raw, options) {
  const table = {};
  const errors = [];
  if ( !raw || (typeof raw !== "object") || Array.isArray(raw) ) return { table, errors: raw ? [{ code: "Shape", data: { id: "" } }] : [] };
  for ( const [id, entry] of Object.entries(raw) ) {
    const { state, errors: e } = normalizeState(id, entry, options);
    errors.push(...e);
    if ( state ) table[id] = state;
  }
  return { table, errors };
}

/** The world setting: `{ v, entries }`. */
export function normalizeStatesStore(raw) {
  const entries = (raw && (typeof raw === "object")) ? (raw.entries ?? {}) : {};
  return { v: STATES_VERSION, entries: normalizeTable(entries).table };
}

/** The store with this state written (or removed, with `null`). */
export function withState(store, id, state) {
  const entries = { ...normalizeStatesStore(store).entries };
  if ( state === null ) delete entries[id];
  else entries[id] = state;
  return { v: STATES_VERSION, entries };
}

/**
 * The states in force: the sources in order, a later one replacing an earlier one's state of the same id.
 * @param {Array<[string, object]>} sources  `[source, table]` pairs, the world's own states last
 * @returns {Record<string, object & { source: string }>}
 */
export function combineStates(sources) {
  const out = {};
  for ( const [source, table] of sources ) {
    for ( const [id, state] of Object.entries(table ?? {}) ) out[id] = { ...state, source };
  }
  return out;
}

/** The states this creature has, among those in force. */
export function activeStates(statuses, table) {
  const out = [];
  for ( const id of statuses ?? [] ) if ( table[id] ) out.push({ id, ...table[id] });
  return out;
}

export function blocksReactions(statuses, table) {
  return activeStates(statuses, table).some(s => s.rules.noReactions);
}

/** What the target's states change for an attack against it: `{ acBonus, criticalOnHit }`. */
export function targetRules(statuses, table) {
  let acBonus = 0;
  let criticalOnHit = false;
  for ( const s of activeStates(statuses, table) ) {
    acBonus += s.rules.acBonus ?? 0;
    if ( s.rules.criticalOnHit ) criticalOnHit = true;
  }
  return { acBonus, criticalOnHit };
}

/** Advantage and Disadvantage on an attack from the attacker's and the target's states: the names, as shown on the roll. */
export function attackModes(sourceStatuses, targetStatuses, table) {
  const advantage = [];
  const disadvantage = [];
  for ( const s of activeStates(sourceStatuses, table) ) {
    if ( s.rules.attacksWith === "advantage" ) advantage.push(s.name);
    else if ( s.rules.attacksWith === "disadvantage" ) disadvantage.push(s.name);
  }
  for ( const s of activeStates(targetStatuses, table) ) {
    if ( s.rules.attackedWith === "advantage" ) advantage.push(s.name);
    else if ( s.rules.attackedWith === "disadvantage" ) disadvantage.push(s.name);
  }
  return { advantage, disadvantage };
}

/** `false` when a state makes this saving throw fail outright, otherwise null (the roll decides). */
export function saveVerdict(statuses, ability, table) {
  if ( !ability ) return null;
  return activeStates(statuses, table).some(s => s.rules.saveAutoFail?.includes(ability)) ? false : null;
}

/** Is a creature immune to this state? `immunities`: its condition immunities. */
export function immuneTo(id, immunities, table) {
  const has = c => (immunities instanceof Set) ? immunities.has(c) : (immunities ?? []).includes(c);
  if ( has(id) ) return true;
  return (table[id]?.rules.inheritImmunity ?? []).some(has);
}
