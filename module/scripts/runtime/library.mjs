/**
 * The library, outside any window: gather what the workshop holds or manages in this world and turn it into rows
 * (core/library.mjs), duplicate or export a creation. The library window (apps/library.mjs) and the test functions (`api.mcp`)
 * go through here.
 *
 * Fast by design: the workshop's compendium is read through its index (a few fields, no document loaded), the world's items and
 * actors are already in memory. The one check that needs a document — "the text this automation was read from changed" — runs
 * apart (`checkTexts`), only for the creations that kept a fingerprint, after the window has drawn its rows.
 */
import { MODULE_ID, loc, engineLoc } from "../shared.mjs";
import { compileTable, suggestIdentifier } from "../core/creations.mjs";
import { creationRow, packItemRow, actorRow, creatureRow, conditionRow, countCopies, copyIdentifier, kindOf } from "../core/library.mjs";
import { listConditions } from "./conditions.mjs";
import { readStore, readPacks, creationOf, readCreatures, readConditions } from "../adapter/store.mjs";
import { creaturesPack } from "../adapter/creatures-pack.mjs";
import { homebrewPack, itemExists } from "../adapter/compendium.mjs";
import { createCreation, saveAutomation, identityProblems } from "./workshop.mjs";
import { listPacks, exportCreations, exportImportedPack } from "./packs.mjs";
import { sourceTextChanged } from "./reader.mjs";
import * as engine from "../adapter/engine.mjs";

/** The index fields the library reads from the workshop's compendium. */
export const INDEX_FIELDS = Object.freeze(["img", "type", "system.identifier", "system.type.value", `flags.${MODULE_ID}`, "_stats.modifiedTime"]);

/** The translated name of an automation (its recipe type), as the creator shows it. */
const recipeName = type => engineLoc(`Recette.${type}.Nom`);

/** The label of a kind, for the search ("sort" finds the spells). */
export const kindLabel = kind => loc(`Bibliotheque.Genre.${kind}`);

/**
 * Everything the library shows, gathered now.
 * @param {{textChanged?: Record<string, boolean>}} [options]  creations already found with a changed text (from `checkTexts`)
 * @returns {Promise<{rows: object[], packs: object[], timing: {index: number, rows: number}, pack: string|null}>}
 *   `packs`: every imported pack (`{ id, title, version, state, itemCount, ruleCount, enabled, active }`), items or not.
 */
export async function collectLibrary({ textChanged={} }={}) {
  const t0 = performance.now();
  const pack = homebrewPack();
  const index = pack ? await pack.getIndex({ fields: [...INDEX_FIELDS] }) : null;
  const t1 = performance.now();
  const entries = index ? Array.from(index.values()) : [];
  const byUuid = new Map(entries.map(e => [e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, e]));

  const store = readStore();
  const { errors } = engine.recipes() ? compileTable(store, engine.build, engine.validate) : { errors: {} };

  // Managed identifiers and their items: the creations, then the items the packs brought.
  const packs = listPacks();
  const packById = new Map(packs.map(p => [p.id, p]));
  const packEntries = entries.filter(e => e.flags?.[MODULE_ID]?.pack && packById.has(e.flags[MODULE_ID].pack));
  const managed = {};
  for ( const [id, c] of Object.entries(store.entries) ) (managed[id] ??= []).push(c.uuid);
  for ( const e of packEntries ) if ( e.system?.identifier ) (managed[e.system.identifier] ??= []).push(e.uuid);

  // Copies in the world: world items, and items on the world's actors (already in memory).
  const documents = [];
  for ( const item of game.items ) documents.push({ identifier: item.system?.identifier ?? null, uuid: item.uuid });
  for ( const actor of game.actors ) for ( const item of actor.items ) {
    documents.push({ identifier: item.system?.identifier ?? null, uuid: item.uuid, actorUuid: actor.uuid });
  }
  const { byIdentifier, byActor } = countCopies(documents, managed);

  const rows = [];
  const rowOfIdentifier = {};
  for ( const [identifier, creation] of Object.entries(store.entries) ) {
    const entry = byUuid.get(creation.uuid) ?? null;
    const row = creationRow({ identifier, creation, entry, exists: creation.uuid ? itemExists(creation.uuid) : false,
      errors: errors[identifier] ?? [], textChanged: !!textChanged[identifier],
      recipeNames: creation.recipes.map(r => recipeName(r.type)), copies: byIdentifier[identifier],
      labels: [kindLabel(kindOf({ document: "Item", type: entry?.type }))] });
    rows.push(row);
    rowOfIdentifier[identifier] = row;
  }
  for ( const e of packEntries ) {
    const p = packById.get(e.flags[MODULE_ID].pack);
    const identifier = e.system?.identifier || null;
    const automated = !!identifier && (p.registered ?? []).includes(identifier);
    const row = packItemRow({ entry: e, pack: p, automated, copies: identifier ? byIdentifier[identifier] : undefined,
      labels: [kindLabel(kindOf({ document: "Item", type: e.type }))] });
    rows.push(row);
    if ( identifier && !rowOfIdentifier[identifier] ) rowOfIdentifier[identifier] = row;
  }
  // The creatures created from a stat block (their compendium's index: name, image, existence).
  const cPack = creaturesPack();
  const cIndex = cPack ? await cPack.getIndex({ fields: ["img", "type", "_stats.modifiedTime"] }) : null;
  for ( const [identifier, creature] of Object.entries(readCreatures().entries ?? {}) ) {
    const id = foundry.utils.parseUuid(creature.uuid ?? "")?.id ?? null;
    const entry = (cIndex && id) ? cIndex.get(id) ?? null : null;
    const features = Object.entries(creature.features ?? {});
    rows.push(creatureRow({ identifier, creature, entry, exists: cIndex ? !!entry : null,
      features: features.map(([, f]) => f.name), automated: features.filter(([fid]) => store.entries[fid]).map(([, f]) => f.name),
      labels: [kindLabel("creature")] }));
  }
  for ( const [actorUuid, identifiers] of Object.entries(byActor) ) {
    const actor = fromUuidSync(actorUuid);
    if ( !actor ) continue;
    const carried = identifiers.map(id => rowOfIdentifier[id]).filter(Boolean);
    rows.push(actorRow({ actor: { uuid: actor.uuid, name: actor.name, img: actor.img, type: actor.type, updated: actor._stats?.modifiedTime ?? null },
      carried: carried.map(r => r.key), states: carried.map(r => r.state), names: carried.map(r => r.name), labels: [kindLabel("actor")] }));
  }
  // The custom conditions: the world's own, and those the imported packs brought.
  if ( engine.statusesSupported() ) for ( const c of listConditions() ) {
    rows.push(conditionRow({ identifier: c.identifier, condition: c.condition, origin: c.origin,
      pack: c.originId ? { id: c.originId, title: c.originTitle } : null, inForce: c.inForce, bearers: c.bearers, usedBy: c.usedBy,
      labels: [kindLabel("condition")] }));
  }
  const t2 = performance.now();
  return {
    rows, pack: pack?.collection ?? null, timing: { index: Math.round(t1 - t0), rows: Math.round(t2 - t1) },
    packs: packs.map(p => ({ id: p.id, title: p.title, version: p.version, enabled: p.enabled, active: p.active, warnings: p.warnings,
      itemCount: packEntries.filter(e => e.flags[MODULE_ID].pack === p.id).length, ruleCount: p.ruleCount }))
  };
}

/**
 * Which creations' source text changed since their automation was read from it. Loads only the items of the creations that
 * kept a fingerprint. @returns {Promise<Record<string, boolean>>}
 */
export async function checkTexts() {
  const out = {};
  if ( !engine.readerSupported() ) return out;
  for ( const [identifier, creation] of Object.entries(readStore().entries) ) {
    if ( !creation.source || !creation.uuid || (itemExists(creation.uuid) !== true) ) continue;
    const item = await fromUuid(creation.uuid);
    if ( item && sourceTextChanged(identifier, item) ) out[identifier] = true;
  }
  return out;
}

/**
 * A copy of a creation: a new item copied from its item (activities and effects kept), under a free identifier, with the same
 * automations. @returns {Promise<{identifier: string, uuid: string}>}
 */
export async function duplicateCreation(identifier) {
  const creation = creationOf(identifier);
  if ( !creation?.uuid ) throw new Error(`no creation "${identifier}"`);
  const taken = new Set(Object.keys(readStore().entries));
  let id = copyIdentifier(identifier, taken);
  const name = loc("Bibliotheque.NomCopie", { name: creation.name });
  // An identifier DAS · Core already automates elsewhere is skipped too: the copy must not take its place silently.
  while ( identityProblems({ name, identifier: id }).length ) { taken.add(id); id = copyIdentifier(identifier, taken); }
  const item = await createCreation({ sourceUuid: creation.uuid, name, identifier: id, base: creation.base, keepBase: creation.keepBase });
  await saveAutomation(id, { recipes: structuredClone(creation.recipes), ...(creation.source ? { source: creation.source } : {}) });
  return { identifier: id, uuid: item.uuid };
}

/** The pack file of one creation (its rules and its item): `{ name, text, skipped }`. */
export async function exportCreation(identifier) {
  const creation = creationOf(identifier);
  if ( !creation ) return null;
  return exportCreations({ identifiers: [identifier], title: creation.name, id: suggestIdentifier(creation.name) || identifier,
    authors: [game.user.name], license: "", includeItems: true });
}

/** The file of an imported pack. */
export const exportPack = id => exportImportedPack(id);

/** A condition of this world alone, as a pack file (format 3, no rule): `{ name, text, … }`. */
export function exportCondition(identifier) {
  const condition = readConditions().entries[identifier];
  if ( !condition ) return null;
  return exportCreations({ identifiers: [], conditions: [identifier], title: condition.name, id: suggestIdentifier(condition.name) || identifier.toLowerCase(),
    includeItems: false });
}

/** Is this pack id one of the imported packs? */
export const isImportedPack = id => !!readPacks().packs[id];
