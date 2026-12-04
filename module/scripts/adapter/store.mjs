/**
 * Les réglages de l'atelier : le rangement des créations (SPEC §8.4), celui des packs importés (§8.5, à part des créations) et le
 * compendium du monde où vivent leurs items.
 * Un réglage monde se relit sur tous les clients à chaque écriture (`onChange`) : c'est ce qui tient la table du moteur à
 * jour chez les joueurs, sans socket.
 */
import { MODULE_ID } from "../shared.mjs";
import { normalizeStore, withCreation } from "../core/creations.mjs";
import { normalizePacksStore } from "../core/packs.mjs";
import { normalizeCreatures } from "../core/creatures.mjs";
import { normalizeConditions, withCondition } from "../core/conditions.mjs";

export const STORE_SETTING = "creations";
export const PACKS_SETTING = "packs";
export const PACK_SETTING = "pack";
export const INSTALLED_SETTING = "installed";
/** The library window's choices (layout, order, grouping, filters), kept per user on the server. */
export const LIBRARY_SETTING = "library";
/** The workshop's creatures (core/creatures.mjs) and the world compendium that holds their actors. */
export const CREATURES_SETTING = "creatures";
export const CREATURES_PACK_SETTING = "creaturesPack";
/** The custom conditions of this world (core/conditions.mjs). */
export const CONDITIONS_SETTING = "conditions";

let registered = false;

/** @param {Function} onChange  appelée sur chaque client quand une création ou un pack change */
export function registerSettings(onChange) {
  // Called from `init`, or earlier by DAS · Core's status hook (runtime/registry.mjs): once.
  if ( registered ) return;
  registered = true;
  game.settings.register(MODULE_ID, CONDITIONS_SETTING, { scope: "world", config: false, type: Object, default: {}, onChange });
  game.settings.register(MODULE_ID, STORE_SETTING, { scope: "world", config: false, type: Object, default: {}, onChange });
  game.settings.register(MODULE_ID, PACKS_SETTING, { scope: "world", config: false, type: Object, default: {}, onChange });
  game.settings.register(MODULE_ID, PACK_SETTING, { scope: "world", config: false, type: String, default: "" });
  game.settings.register(MODULE_ID, INSTALLED_SETTING, { scope: "world", config: false, type: Boolean, default: false });
  game.settings.register(MODULE_ID, LIBRARY_SETTING, { scope: "user", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, CREATURES_SETTING, { scope: "world", config: false, type: Object, default: {} });
  game.settings.register(MODULE_ID, CREATURES_PACK_SETTING, { scope: "world", config: false, type: String, default: "" });
}

/**
 * The world option "Reminder cards" (GM, DAS settings window, Homebrew's Workshop tab): off, no "left to handle by hand" block
 * on any usage card, for anyone. The reminders stored on items and records are left as they are.
 */
export const REMINDERS_SETTING = "reminderCards";

let remindersRegistered = false;

/** @param {Function} onChange  called on every client when the GM switches the option */
export function registerReminderSetting(onChange) {
  if ( remindersRegistered ) return;
  remindersRegistered = true;
  game.settings.register(MODULE_ID, REMINDERS_SETTING, {
    name: "DHB.Reglages.Rappel.Nom", hint: "DHB.Reglages.Rappel.Aide",
    scope: "world", config: true, type: Boolean, default: true, onChange
  });
}

/** Is the reminder in chat on for this world? (On when the option is not registered yet.) */
export function remindersOn() {
  try { return game.settings.get(MODULE_ID, REMINDERS_SETTING) !== false; }
  catch { return true; }
}

/** Sets the world option (GM). */
export async function setRemindersOn(on) {
  return game.settings.set(MODULE_ID, REMINDERS_SETTING, !!on);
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

/** The workshop's creatures. */
export function readCreatures() {
  return normalizeCreatures(game.settings.get(MODULE_ID, CREATURES_SETTING));
}

/** Writes the creatures store. GM only. */
export async function saveCreatures(store) {
  return game.settings.set(MODULE_ID, CREATURES_SETTING, normalizeCreatures(store));
}

/** Writes the creations store as a whole (several changes in one write). GM only. */
export async function saveStore(store) {
  return game.settings.set(MODULE_ID, STORE_SETTING, store);
}

/** The custom conditions of this world. */
export function readConditions() {
  return normalizeConditions(game.settings.get(MODULE_ID, CONDITIONS_SETTING));
}

/** Writes (or removes, with `null`) a custom condition. GM only. */
export async function saveCondition(identifier, condition) {
  return game.settings.set(MODULE_ID, CONDITIONS_SETTING, withCondition(readConditions(), identifier, condition));
}

/** Writes the conditions store as a whole. GM only. */
export async function saveConditions(store) {
  return game.settings.set(MODULE_ID, CONDITIONS_SETTING, normalizeConditions(store));
}
