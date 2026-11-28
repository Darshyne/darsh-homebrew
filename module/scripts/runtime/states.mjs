/**
 * Homebrew conditions (core/states.mjs) in play: registered as statuses (token HUD, dnd5e condition list) and given their rules
 * through the engine's public rule hooks. Sources, later ones winning: neighbour modules (`api.states.register`, hook
 * `darsh-homebrew.registerStates`), then the world's own states (setting `states`, the GM's editor).
 */
import { MODULE_ID, log } from "../shared.mjs";
import { readStates } from "../adapter/store.mjs";
import { onEngineHook } from "../adapter/engine.mjs";
import { normalizeTable, combineStates, blocksReactions, targetRules, attackModes, saveVerdict, immuneTo } from "../core/states.mjs";

const WORLD_SOURCE = "world";
const sources = new Map();
let reserved = null;
let table = {};
const applied = new Set();

const statusesOf = actor => actor?.statuses ?? new Set();

/** The states in force, by id (each with its `source`). */
export function currentStates() {
  return table;
}

/** The ids neighbours and the GM cannot take: the conditions the system (or another module) declared before us. */
export function reservedIds() {
  return reserved ?? [];
}

/**
 * Registers (replaces) a module's homebrew conditions. `states`: `{ id: { name, img, description, rules } }`.
 * @returns {{ registered: string[], errors: {code, data}[] }}
 */
export function registerStates(source, states) {
  if ( (typeof source !== "string") || !source || (source === WORLD_SOURCE) ) throw new Error(`${MODULE_ID} | registerStates: invalid source "${source}"`);
  const { table: clean, errors } = normalizeTable(states, { reserved: reservedIds() });
  if ( errors.length ) log.warn(`states from ${source}:`, errors);
  sources.set(source, clean);
  refreshStates();
  return { registered: Object.keys(clean), errors };
}

export function unregisterStates(source) {
  const had = sources.delete(source);
  if ( had ) refreshStates();
  return had;
}

/** Recomputes the states in force and writes them into the status and condition lists. */
export function refreshStates() {
  if ( reserved === null ) return;
  const world = normalizeTable(readStates().entries, { reserved: reservedIds() }).table;
  table = combineStates([...sources.entries(), [WORLD_SOURCE, world]]);
  for ( const id of applied ) {
    if ( table[id] ) continue;
    delete CONFIG.statusEffects[id];
    delete CONFIG.DND5E.conditionTypes[id];
    applied.delete(id);
  }
  for ( const [id, state] of Object.entries(table) ) {
    const data = { name: state.name, img: state.img, ...(state.description ? { description: state.description } : {}) };
    CONFIG.DND5E.conditionTypes[id] = { ...data };
    CONFIG.statusEffects[id] = { id, ...data, flags: { [MODULE_ID]: { state: id } } };
    applied.add(id);
  }
  Hooks.callAll(`${MODULE_ID}.statesChanged`, table);
}

/** At `setup`: snapshot the existing conditions, collect neighbours' states, wire the rules. */
export function setupStates() {
  reserved = [...new Set([...Object.keys(CONFIG.DND5E.conditionTypes ?? {}), ...CONFIG.statusEffects.map(s => s.id)])];
  // Public hook `darsh-homebrew.registerStates(register)`, once at `setup` on every client:
  // call `register(source, { id: { name, img, description, rules } })` to declare homebrew conditions (core/states.mjs).
  Hooks.callAll(`${MODULE_ID}.registerStates`, (source, states) => registerStates(source, states));
  refreshStates();

  onEngineHook("preReactionAvailability", actor => {
    if ( blocksReactions(statusesOf(actor), table) ) return false;
  });
  onEngineHook("attackTargetRules", context => {
    const rules = targetRules(context.statuses ?? statusesOf(context.actor), table);
    context.acBonus += rules.acBonus;
    if ( rules.criticalOnHit ) context.criticalOnHit = true;
  });
  onEngineHook("attackModifiers", context => {
    const modes = attackModes(statusesOf(context.source), statusesOf(context.target), table);
    context.advantage.push(...modes.advantage);
    context.disadvantage.push(...modes.disadvantage);
  });
  onEngineHook("d20Verdict", context => {
    if ( (context.kind !== "save") || (context.verdict !== null) ) return;
    const verdict = saveVerdict(statusesOf(context.actor), context.ability, table);
    if ( verdict !== null ) context.verdict = verdict;
  });
  Hooks.on("preCreateActiveEffect", effect => {
    const actor = effect.parent;
    if ( actor?.documentName !== "Actor" ) return;
    const immunities = actor.system?.traits?.ci?.value;
    if ( [...(effect.statuses ?? [])].some(id => table[id] && immuneTo(id, immunities, table)) ) return false;
  });
}
