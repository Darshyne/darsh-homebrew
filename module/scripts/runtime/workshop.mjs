/**
 * What the workshop does, outside of any window: creating a creation's item, saving its automation, removing it.
 * The creator (apps/creator.mjs) and the test functions (`api.mcp`) go through here.
 */
import { MODULE_ID, loc, log } from "../shared.mjs";
import { isIdentifier, orphansOf, creationsOfItem, identifierStatus } from "../core/creations.mjs";
import { readStore, creationOf, saveCreation, removeCreations } from "../adapter/store.mjs";
import { homebrewPack, createItem, itemExists } from "../adapter/compendium.mjs";
import * as engine from "../adapter/engine.mjs";

/** The natures offered: dnd5e item type, and feature subtype (`system.type.value`). */
export const NATURES = Object.freeze({
  spell: { type: "spell" },
  classFeature: { type: "feat", subtype: "class" },
  speciesTrait: { type: "feat", subtype: "race" },
  feat: { type: "feat", subtype: "feat" },
  monsterFeature: { type: "feat", subtype: "monster" },
  weapon: { type: "weapon" },
  equipment: { type: "equipment" },
  consumable: { type: "consumable" }
});

/**
 * The item's data: the copy of the model without its identity (id, source, translation, rules set in flags), or a blank
 * item of the chosen nature.
 */
export async function itemData({ sourceUuid=null, nature="spell", name, img="", identifier, data: built=null }) {
  let data;
  // Item data built elsewhere (a pasted text read by the engine, runtime/reader.mjs): taken as is.
  if ( built ) data = structuredClone(built);
  else if ( sourceUuid ) {
    const source = await fromUuid(sourceUuid);
    if ( !source ) throw new Error(`template not found: ${sourceUuid}`);
    data = source.toObject();
    delete data._id;
    delete data.folder;
    delete data.ownership;
    delete data._stats;
    if ( data.flags ) { delete data.flags.babele; delete data.flags["dnd5e-combat"]; delete data.flags.core?.sourceId; }
    // A model's "left to handle by hand" reminder speaks of the model's pasted text, not of this new creation.
    delete data.flags?.[MODULE_ID]?.reminder;
  }
  else {
    const n = NATURES[nature] ?? NATURES.spell;
    data = { type: n.type, system: n.subtype ? { type: { value: n.subtype } } : {} };
  }
  data.name = String(name).trim();
  if ( img ) data.img = img;
  foundry.utils.setProperty(data, "system.identifier", identifier);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.creation`, true);
  return data;
}

/** What prevents creating under this identifier (empty: nothing). `DHB.<key>` translation keys and their data. */
export function identityProblems({ name, identifier, override=false }) {
  const out = [];
  if ( !String(name ?? "").trim() ) out.push(["Identite.NomRequis"]);
  if ( !isIdentifier(identifier) ) out.push(["Identite.IdentifiantFaux"]);
  else if ( identifierStatus(readStore(), identifier, itemExists) === "live" ) out.push(["Identite.DejaCree", { id: identifier }]);
  else if ( engine.takenElsewhere(identifier, MODULE_ID) && !override ) out.push(["Identite.DejaAutomatise", { id: identifier }]);
  return out;
}

/**
 * What is worth knowing without blocking: the identifier is taken by a creation whose item no longer exists, which will be
 * replaced (issue #4). Same shapes as `identityProblems`.
 */
export function identityNotices({ identifier }) {
  if ( !isIdentifier(identifier) || (identifierStatus(readStore(), identifier, itemExists) !== "orphan") ) return [];
  return [["Identite.Orphelin", { id: identifier, name: creationOf(identifier)?.name ?? identifier }]];
}

/**
 * Creates the item in the compendium and stores the creation, without a recipe. `base`: the automation taken over from the model.
 * @returns {Promise<Item>}
 */
export async function createCreation({ sourceUuid=null, nature="spell", name, img="", identifier, override=false, base, keepBase=true, data=null }) {
  const problems = identityProblems({ name, identifier, override });
  if ( problems.length ) throw new Error(problems.map(([k]) => k).join(", "));
  const pack = homebrewPack();
  if ( !pack ) throw new Error("Homebrew compendium missing");
  // No base given, so the model's: its automation in effect (all layers).
  const model = (sourceUuid && !data) ? await fromUuid(sourceUuid) : null;
  if ( base === undefined ) base = model ? engine.entryOf(model) : null;
  // The model's identifier: the creation plays as its model (DAS · Animations) until the GM chooses otherwise (core/animations.mjs).
  const from = model ? (engine.identifierOf?.(model) ?? model.system?.identifier ?? null) : null;
  const item = await createItem(pack, await itemData({ sourceUuid, nature, name, img, identifier, data }));
  if ( !item ) throw new Error("item creation refused");
  await saveCreation(identifier, { uuid: item.uuid, name: item.name, recipes: [], base, keepBase, recipesVersion: engine.recipes().version,
    ...((from && (from !== identifier)) ? { from } : {}) });
  return item;
}

/**
 * The entry these recipes would give, and its problems: `issues`, those of the build (translatable, see
 * `api.content.recipes.build`); `invalid`, those of the engine's schema validation (in English, rare with recipes);
 * `problems`, all of them as a list of English sentences.
 */
export function preview(identifier, { recipes=[], base=null, keepBase=true }) {
  const { entry, errors, issues=[] } = engine.build(recipes, { identifier, base: keepBase ? base : null });
  const invalid = (!errors.length && Object.keys(entry).length) ? engine.validate(entry) : [];
  return { entry, issues, invalid, problems: [...errors, ...invalid] };
}

/**
 * Saves the automation of an existing creation; refused if it has errors.
 * `source` (Homebrew ++ lot 4) : the text a draft was read from, `{ fingerprint, language }` — kept with the creation when given,
 * removed with `null`, left as it is when omitted.
 */
export async function saveAutomation(identifier, { recipes=[], keepBase=null, name=null, source, animation }={}) {
  const current = creationOf(identifier);
  if ( !current ) throw new Error(`no creation "${identifier}"`);
  const next = { ...current, recipes, keepBase: keepBase ?? current.keepBase, name: name ?? current.name, recipesVersion: engine.recipes().version };
  if ( source === null ) delete next.source;
  else if ( source !== undefined ) next.source = source;
  // The animation choice (core/animations.mjs): `undefined` leaves it, `null` goes back to the default (inherited or DAS · Animations').
  if ( animation === null ) delete next.animation;
  else if ( animation !== undefined ) next.animation = animation;
  const { problems } = preview(identifier, next);
  if ( problems.length ) return { saved: false, problems };
  await saveCreation(identifier, next);
  return { saved: true, problems: [] };
}

/**
 * Removes a creation; its item stays in the compendium, unless `deleteItem`. The creation is removed **before** the item: deleting
 * the item then has nothing left to clean up (see `onItemDeleted`).
 */
export async function removeCreation(identifier, { deleteItem=false }={}) {
  const current = creationOf(identifier);
  if ( !current ) return false;
  await saveCreation(identifier, null);
  if ( deleteItem && current.uuid ) await (await fromUuid(current.uuid))?.delete();
  return true;
}

/** The uuids of deleted items waiting for cleanup, and the write in progress (deletions are processed one after the other). */
const deleted = new Set();
let cleaning = Promise.resolve([]);

/**
 * An item has just been deleted (`deleteItem` hook, on every client): the active GM removes the creation it was the item of
 * (issue #4). Compared by exact uuid: a copy placed on a sheet carries the same identifier but not the same uuid.
 * Deleting a compendium folder calls the hook once per item: the uuids are gathered then removed in **one** write
 * (two parallel writes of the same setting would lose one of the two).
 * @returns {Promise<string[]>}  the names of the removed creations
 */
export function onItemDeleted(item) {
  if ( !game.user.isActiveGM || !item?.pack ) return Promise.resolve([]);
  deleted.add(item.uuid);
  cleaning = cleaning.then(async () => {
    if ( !deleted.size ) return [];
    const store = readStore();
    const ids = [...deleted].flatMap(uuid => creationsOfItem(store, uuid));
    deleted.clear();
    if ( !ids.length ) return [];
    const names = ids.map(id => store.entries[id].name);
    await removeCreations(ids);
    log.info(`creation(s) removed with their item: ${ids.join(", ")}`);
    ui.notifications.info(loc("Nettoyage.Supprimee", { n: names.length, names: names.join(", ") }));
    return names;
  }).catch(err => { log.error(err); return []; });
  return cleaning;
}

/**
 * Removes the creations whose item no longer exists (active GM, on load; issue #4). Those whose compendium is missing are
 * kept and reported. `notify`: tell the GM what was done.
 * @returns {Promise<{ removed: string[], unknown: string[] }>}  the identifiers
 */
export async function cleanOrphans({ notify=true }={}) {
  if ( !game.user.isActiveGM ) return { removed: [], unknown: [] };
  const store = readStore();
  const { orphans, unknown } = orphansOf(store, itemExists);
  const names = ids => ids.map(id => store.entries[id].name).join(", ");
  if ( orphans.length ) {
    await removeCreations(orphans);
    log.info(`orphan creation(s) removed: ${orphans.join(", ")}`);
    if ( notify ) ui.notifications.info(loc("Nettoyage.Orphelins", { n: orphans.length, names: names(orphans) }));
  }
  if ( unknown.length ) {
    log.warn(`creation(s) whose compendium is missing, kept: ${unknown.join(", ")}`);
    if ( notify ) ui.notifications.warn(loc("Nettoyage.PackAbsent", { n: unknown.length, names: names(unknown) }));
  }
  return { removed: orphans, unknown };
}
