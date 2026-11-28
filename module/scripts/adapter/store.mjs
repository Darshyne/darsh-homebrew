/**
 * Les réglages de l'atelier : le rangement des créations (SPEC §8.4), celui des packs importés (§8.5, à part des créations) et le
 * compendium du monde où vivent leurs items.
 * Un réglage monde se relit sur tous les clients à chaque écriture (`onChange`) : c'est ce qui tient la table du moteur à
 * jour chez les joueurs, sans socket.
 */
import { MODULE_ID } from "../shared.mjs";
import { normalizeStore, withCreation } from "../core/creations.mjs";
import { normalizePacksStore } from "../core/packs.mjs";
import { normalizeStatesStore, withState } from "../core/states.mjs";

export const STORE_SETTING = "creations";
export const PACKS_SETTING = "packs";
export const PACK_SETTING = "pack";
export const INSTALLED_SETTING = "installed";
export const STATES_SETTING = "states";

/** @param {Function} onChange  appelée sur chaque client quand une création ou un pack change */
export function registerSettings(onChange) {
  game.settings.register(MODULE_ID, STORE_SETTING, { scope: "world", config: false, type: Object, default: {}, onChange });
  game.settings.register(MODULE_ID, PACKS_SETTING, { scope: "world", config: false, type: Object, default: {}, onChange });
  game.settings.register(MODULE_ID, PACK_SETTING, { scope: "world", config: false, type: String, default: "" });
  game.settings.register(MODULE_ID, INSTALLED_SETTING, { scope: "world", config: false, type: Boolean, default: false });
}

/** The world's homebrew conditions setting; `onChange` runs on every client when one changes. */
export function registerStatesSetting(onChange) {
  game.settings.register(MODULE_ID, STATES_SETTING, { scope: "world", config: false, type: Object, default: {}, onChange });
}

/** The world's homebrew conditions: `{ v, entries }`. */
export function readStates() {
  return normalizeStatesStore(game.settings.get(MODULE_ID, STATES_SETTING));
}

/** Writes (or removes, with `null`) one homebrew condition. GM only. */
export async function saveState(id, state) {
  return game.settings.set(MODULE_ID, STATES_SETTING, withState(readStates(), id, state));
}

/** Replaces every homebrew condition of the world at once (import). GM only. */
export async function saveStates(entries) {
  return game.settings.set(MODULE_ID, STATES_SETTING, normalizeStatesStore({ entries }));
}

export function readStore() {
  return normalizeStore(game.settings.get(MODULE_ID, STORE_SETTING));
}

/** Une création de ce monde, ou null. */
export function creationOf(identifier) {
  return readStore().entries[identifier] ?? null;
}

/** Écrit (ou retire, avec `null`) une création. MJ seulement. */
export async function saveCreation(identifier, creation) {
  return game.settings.set(MODULE_ID, STORE_SETTING, withCreation(readStore(), identifier, creation));
}

/** Retire plusieurs créations en une seule écriture (un seul `onChange`, donc un seul enregistrement auprès du moteur). MJ seulement. */
export async function removeCreations(identifiers) {
  if ( !identifiers.length ) return;
  let store = readStore();
  for ( const id of identifiers ) store = withCreation(store, id, null);
  return game.settings.set(MODULE_ID, STORE_SETTING, store);
}

/** Les packs importés dans ce monde. */
export function readPacks() {
  return normalizePacksStore(game.settings.get(MODULE_ID, PACKS_SETTING));
}

/** Écrit le rangement des packs. MJ seulement. */
export async function savePacks(store) {
  return game.settings.set(MODULE_ID, PACKS_SETTING, normalizePacksStore(store));
}
