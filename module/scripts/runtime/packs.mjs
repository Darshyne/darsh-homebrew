/**
 * The automation packs, outside of any window (SPEC §8.5): reading a file and summarising it, importing it, enabling or
 * disabling it, removing it, exporting it again; exporting workshop creations as a pack. The packs window (apps/packs.mjs)
 * and the test functions (`api.mcp`) go through here.
 *
 * A pack's rules go into the world setting `packs` (one table per pack), never mixed with the creations; its items, if any
 * (a pack exported by the workshop can carry the items of its creations), go into the Homebrew compendium, in a folder named
 * after the pack, flagged `flags.darsh-homebrew.pack`.
 */
import { MODULE_ID, log } from "../shared.mjs";
import { compileTable, suggestIdentifier } from "../core/creations.mjs";
import { parseJson, summarizeImport, withPack, withoutPack, withEnabled, packStatus, buildPack, packToJson, packFileName, ENGINE_ID } from "../core/packs.mjs";
import { citedConditions } from "../core/conditions.mjs";
import { readStore, readPacks, savePacks, readConditions } from "../adapter/store.mjs";
import { homebrewPack } from "../adapter/compendium.mjs";
import * as engine from "../adapter/engine.mjs";
import * as anim from "../adapter/animations.mjs";
import { creationAnimations } from "../core/animations.mjs";

/** The summary of a pack file (JSON text or object), as seen by this world. */
export function previewPack(input) {
  const { raw, errors } = (typeof input === "string") ? parseJson(input) : { raw: input, errors: [] };
  if ( errors.length ) return { pack: null, errors, ruleErrors: {}, warnings: [], canImport: false };
  return summarizeImport(raw, {
    engine: { ...engine.validators(), ...anim.validators(), validateCondition }, store: readPacks(), env: engine.environment(),
    creations: Object.keys(readStore().entries), builtin: engine.builtinIds(), worldConditions: Object.keys(readConditions().entries)
  });
}

/**
 * DAS · Core's verdict on one condition of a pack, as it would be declared: under the pack's source, beside the pack's other
 * conditions (it may count as one of them). Without a DAS · Core that declares statuses, only the shape is checked.
 */
function validateCondition(definition, pack) {
  if ( !engine.statusesSupported() ) return [];
  const beside = Object.keys(pack?.conditions ?? {});
  return engine.validateStatus(definition, { source: `pack:${pack?.id}`, beside });
}

/**
 * Imports (or updates) a pack. Refused if it has the slightest error. The items it carries are created in the Homebrew
 * compendium; those of a previous version of the same pack are replaced.
 * @returns {Promise<{imported: boolean, summary: object, items: number}>}
 */
export async function importPack(input) {
  const summary = previewPack(input);
  if ( !summary.canImport ) return { imported: false, summary, items: 0 };
  const { pack } = summary;
  const documents = pack.items?.documents ?? [];
  const stored = { ...pack };
  delete stored.items;   // the items live in the compendium, not in the setting
  const items = await replaceItems(pack.id, pack.title, documents);
  if ( items !== null ) stored.itemCount = items;
  await savePacks(withPack(readPacks(), stored, { importedAt: Date.now() }));
  log.info(`pack ${pack.id} ${pack.version} imported (${summary.ruleCount} rule(s), ${items ?? 0} item(s))`);
  return { imported: true, summary, items: items ?? 0 };
}

/** Enables or disables an imported pack. */
export async function setPackEnabled(id, enabled) {
  if ( !readPacks().packs[id] ) return false;
  await savePacks(withEnabled(readPacks(), id, enabled));
  return true;
}

/** Removes a pack; its items stay in the compendium, unless `deleteItems`. */
export async function removePack(id, { deleteItems=false }={}) {
  if ( !readPacks().packs[id] ) return false;
  if ( deleteItems ) await replaceItems(id, null, []);
  await savePacks(withoutPack(readPacks(), id));
  return true;
}

/** The imported packs, with their state in this world (serialisable). */
export function listPacks() {
  const env = engine.environment();
  const registered = engine.registered();
  return Object.values(readPacks().packs).sort((a, b) => a.pack.id.localeCompare(b.pack.id)).map(rec => {
    const { pack } = rec;
    return {
      id: pack.id, title: pack.title, version: pack.version, authors: pack.authors, license: pack.license,
      enabled: rec.enabled, importedAt: rec.importedAt, ruleCount: Object.keys(pack.rules).length,
      conditionCount: Object.keys(pack.conditions ?? {}).length,
      sourceCount: Object.keys(pack.sources ?? {}).length, aliasCount: Object.keys(pack.aliases ?? {}).length, itemCount: pack.itemCount ?? 0, modules: pack.requires?.modules ?? [],
      ...packStatus(rec, env), registered: registered[`pack:${pack.id}`] ?? []
    };
  });
}

/** The file of an imported pack (with its items, if it had any), to export it again: `{ name, text }`. */
export async function exportImportedPack(id) {
  const rec = readPacks().packs[id];
  if ( !rec ) return null;
  const { itemCount, ...pack } = rec.pack;
  const documents = itemCount ? await itemsOf(id) : [];
  const out = { ...pack, ...(documents.length ? { items: { documents } } : {}) };
  return { name: packFileName(out), text: packToJson(out) };
}

/**
 * A pack drawn from workshop creations: their rules (kept base and recipes, compiled and validated by the engine), and, if
 * asked, their items. A creation in error, or without a rule, does not go in (listed in `skipped`).
 * @returns {Promise<{name: string, text: string, pack: object, skipped: Record<string, string[]>, conditions: string[]}>}
 */
export async function exportCreations({ identifiers, id, title, version="1.0.0", authors, license="MIT", includeItems=true, conditions=[] }) {
  const all = readStore();
  const chosen = { v: all.v, entries: Object.fromEntries((identifiers ?? Object.keys(all.entries)).filter(i => all.entries[i]).map(i => [i, all.entries[i]])) };
  const { table, errors } = compileTable(chosen, engine.build, engine.validate);
  const skipped = { ...errors };
  for ( const i of Object.keys(chosen.entries) ) if ( !table[i] && !skipped[i] ) skipped[i] = ["no rule"];
  const documents = [];
  if ( includeItems ) for ( const i of Object.keys(table) ) {
    const item = chosen.entries[i].uuid ? await fromUuid(chosen.entries[i].uuid) : null;
    if ( item ) documents.push(cleanDocument(item.toObject()));
  }
  const env = engine.environment();
  // Format 3: the custom conditions the exported rules cite come along, with those asked for by name (`conditions`).
  const world = readConditions().entries;
  const joined = [...new Set([...citedConditions(table, world), ...citedConditions(conditions, world)])].sort();
  const pack = buildPack({
    id: id || suggestIdentifier(title) || "homebrew-pack", title: title || id, version,
    authors: authors ?? [game.user.name], license, contentVersion: env.contentVersion,
    engineRange: `>=${env.engineVersion}`, rules: table, documents,
    conditions: Object.fromEntries(joined.map(c => [c, world[c]])),
    // The look of each exported creation (chosen, or inherited from its model), read by DAS · Animations on import.
    animations: Object.fromEntries(Object.entries(creationAnimations(chosen)).filter(([i]) => table[i]))
  });
  return { name: packFileName(pack), text: packToJson(pack), pack, skipped, conditions: joined };
}

/** Hands a file to the browser to be saved. */
export function download({ name, text }) {
  foundry.utils.saveDataToFile(text, "application/json", name);
}

/* -------------------------------------------------------------------------------------------------------------------------- */

/** What an exported item does not keep: its place in this world and what identifies its source. The ids (item, activities, effects) stay. */
function cleanDocument(data) {
  delete data.folder;
  delete data.sort;
  delete data.ownership;
  delete data._stats;
  if ( data.flags ) {
    delete data.flags.babele;
    delete data.flags[ENGINE_ID];
    delete data.flags.core?.sourceId;
    if ( data.flags[MODULE_ID] ) { delete data.flags[MODULE_ID].pack; delete data.flags[MODULE_ID].creation; }
  }
  return data;
}

/** The items of a pack in the Homebrew compendium. */
async function itemsOf(id) {
  const pack = homebrewPack();
  if ( !pack ) return [];
  const docs = await pack.getDocuments();
  return docs.filter(d => d.getFlag(MODULE_ID, "pack") === id).map(d => cleanDocument(d.toObject()));
}

/**
 * Replaces the items of a pack in the Homebrew compendium with `documents` (empty: removes them, and their folder). The ids are
 * kept when they are free (the pack's rules and sources may refer to them). @returns {Promise<number|null>} the number of
 * items created, or null without a compendium.
 */
async function replaceItems(id, title, documents) {
  const pack = homebrewPack();
  if ( !pack ) {
    if ( documents.length ) log.warn(`pack ${id}: ${documents.length} item(s) not created, Homebrew compendium missing`);
    return null;
  }
  const docs = await pack.getDocuments();
  const old = docs.filter(d => d.getFlag(MODULE_ID, "pack") === id).map(d => d.id);
  if ( old.length ) await Item.implementation.deleteDocuments(old, { pack: pack.collection });
  let folder = pack.folders.find(f => f.getFlag(MODULE_ID, "pack") === id) ?? null;
  if ( !documents.length ) {
    if ( folder ) await folder.delete();
    return 0;
  }
  folder ??= await Folder.implementation.create({ name: title ?? id, type: "Item", flags: { [MODULE_ID]: { pack: id } } }, { pack: pack.collection });
  const taken = new Set(pack.index.map(e => e._id));
  const data = documents.map(d => {
    const doc = cleanDocument(structuredClone(d));
    if ( doc._id && taken.has(doc._id) ) delete doc._id;
    doc.folder = folder?.id ?? null;
    foundry.utils.setProperty(doc, `flags.${MODULE_ID}.pack`, id);
    return doc;
  });
  const keep = data.filter(d => d._id);
  const fresh = data.filter(d => !d._id);
  const created = [
    ...(keep.length ? await Item.implementation.createDocuments(keep, { pack: pack.collection, keepId: true, keepEmbeddedIds: true }) : []),
    ...(fresh.length ? await Item.implementation.createDocuments(fresh, { pack: pack.collection, keepEmbeddedIds: true }) : [])
  ];
  return created.length;
}
