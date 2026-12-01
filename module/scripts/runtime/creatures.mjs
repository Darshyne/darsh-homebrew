/**
 * Creatures from a pasted stat block, outside any window: read the text, say for each feature what DAS will do with it, create
 * the creature in its compendium with the automations the GM kept, and keep the records clean when the creature goes.
 * The review window (apps/creature-review.mjs) and the test functions (`api.mcp`) go through here.
 *
 * DAS · Core reads (`api.content.readStatBlock`, `readsText`, `readText`); the pure building is core/creature.mjs. Nothing of the
 * pasted text leaves the GM's world: it becomes the creature's biography and its features' descriptions, nothing else.
 */
import { MODULE_ID, loc, log } from "../shared.mjs";
import { creatureFieldsFrom, featureItemFrom, actorDataFrom, biographyOf, featureVerdict, plainActivities, plainEffects,
  markedStatBlock, spellKey } from "../core/creature.mjs";
import { withCreature, withoutCreature, featureUuid, creatureOfUuid, normalizeCreatures } from "../core/creatures.mjs";
import { draftFrom, recipesOf } from "../core/draft.mjs";
import { isIdentifier, withCreation } from "../core/creations.mjs";
import { readStore, readCreatures, saveCreatures, saveStore } from "../adapter/store.mjs";
import { creaturesPack, ensureCreaturesPack, createActor } from "../adapter/creatures-pack.mjs";
import * as engine from "../adapter/engine.mjs";
import { preview } from "./workshop.mjs";

/** A condition's name as dnd5e shows it, for the effect that applies it. */
function statusName(status) {
  const entry = CONFIG.DND5E?.conditionTypes?.[status] ?? CONFIG.statusEffects?.find(s => s.id === status);
  const label = entry?.name ?? entry?.label;
  return label ? game.i18n.localize(label) : status;
}

/** The icon of a condition, for its effect. */
const statusIcon = status => CONFIG.statusEffects?.find(s => s.id === status)?.img ?? "";

/**
 * Spells found BY NAME in the installed compendiums, through their indexes (no document loaded): official modules first (a
 * protected package: Foundry's premium content), then the dnd5e system (its 2024 spells before its 2014 ones), then the world's
 * compendiums, then the other modules. A translated compendium is matched on its original English name too (Babele keeps it in
 * the index as `originalName`).
 * @param {string[]} names
 * @returns {Record<string, string>}  spell key (core/creature.mjs `spellKey`) -> uuid
 */
export function findSpells(names) {
  const wanted = new Set(names.map(spellKey));
  if ( !wanted.size ) return {};
  const rank = pack => {
    const pkg = (pack.metadata.packageType === "module") ? game.modules.get(pack.metadata.packageName) : null;
    if ( pkg?.protected ) return 0;
    if ( pack.metadata.packageType === "system" ) return /24$/.test(pack.metadata.name) ? 1 : 2;
    if ( pack.metadata.packageType === "world" ) return 3;
    return 4;
  };
  const packs = game.packs.filter(p => p.documentName === "Item").sort((a, b) => rank(a) - rank(b));
  const found = {};
  for ( const pack of packs ) {
    for ( const entry of pack.index ) {
      if ( entry.type && (entry.type !== "spell") ) continue;
      for ( const name of [entry.name, entry.originalName, entry.flags?.babele?.originalName] ) {
        const key = spellKey(name);
        if ( key && wanted.has(key) && !found[key] ) found[key] = entry.uuid ?? `Compendium.${pack.collection}.Item.${entry._id}`;
      }
    }
  }
  return found;
}

/** The spell names a creature's features ask for. */
const spellNamesOf = features => features.flatMap(f => (f.spellcasting?.lists ?? []).flatMap(l => l.spells.map(x => x.name)));

/** A feature's item data, for a preview (ids are throwaway) or for creation. */
export function featureData(feature, { randomId=() => foundry.utils.randomID(), creature=null, spells={} }={}) {
  const data = featureItemFrom(feature, { randomId, statusName, spells, flags: creature ? { [MODULE_ID]: { feature: creature } } : {} });
  for ( const e of data.effects ) e.img ||= statusIcon(e.statuses[0]);
  data.img = Item.implementation.getDefaultArtwork?.({ type: data.type })?.img ?? "";
  if ( data.type === "weapon" ) data.img = "icons/skills/melee/strike-slashes-red.webp";
  return data;
}

/**
 * What DAS will do with one feature: DAS · Core's text layer and code (`readsText`), then lot 4's reader with that layer as the
 * entry, so that what the layer plays is "read in play" and never proposed again.
 * @returns {{verdict: object, draft: object|null, reads: object|null}}
 */
export function cardOf(feature, spells={}) {
  const data = featureData(feature, { spells });
  const activities = plainActivities(data);
  const effects = plainEffects(data);
  const html = data.system.description.value;
  const reads = engine.readsText({ html, identifier: feature.identifier, name: feature.name, activities, effects });
  const reading = engine.readText({ html, activities, effects, entry: reads?.entry ?? null });
  const draft = reading ? draftFrom(reading, { catalogue: engine.recipes()?.list ?? {} }) : null;
  const verdict = featureVerdict(feature, reads, draft);
  // Spellcasting: the spells found and not found; a spell brings its own rules, DAS · Core plays what they say.
  if ( feature.kind === "spellcasting" ) {
    const names = spellNamesOf([feature]);
    verdict.spells = { found: names.filter(n => spells[spellKey(n)]), missing: names.filter(n => !spells[spellKey(n)]) };
    if ( verdict.spells.found.length && (verdict.status === "dnd5e") ) verdict.status = "engine";
  }
  return { verdict, draft, reads };
}

/**
 * A pasted stat block, read.
 * @returns {{reading: object, fields: object, marks: object, notes: string[], pieces: object[], cards: object[]}|null}
 *   null when DAS · Core cannot read stat blocks.
 */
export function readCreatureText(text, { language=null }={}) {
  if ( !engine.statBlockSupported() ) return null;
  const reading = engine.readStatBlock(String(text ?? ""), { language: language ?? game.i18n.lang });
  if ( !reading ) return null;
  const { fields, marks, notes } = creatureFieldsFrom(reading);
  const spells = findSpells(spellNamesOf(fields.features));
  return { reading, fields, marks, notes, spells, pieces: markedStatBlock(reading), cards: fields.features.map(f => cardOf(f, spells)) };
}

/** What stops a creature from being created under this identifier (empty: nothing). `DHB.<key>` keys and their data. */
export function creatureProblems(fields, { override=false }={}) {
  const out = [];
  if ( !String(fields?.name ?? "").trim() ) out.push(["Identite.NomRequis"]);
  if ( !isIdentifier(fields?.identifier) ) out.push(["Identite.IdentifiantFaux"]);
  else if ( readCreatures().entries[fields.identifier] && !override ) out.push(["Creature.DejaCreee", { id: fields.identifier }]);
  const ids = (fields?.features ?? []).filter(f => f.include).map(f => f.identifier);
  const bad = ids.filter(id => !isIdentifier(id));
  if ( bad.length ) out.push(["Creature.IdentifiantCapacite", { ids: bad.join(", ") }]);
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i);
  if ( twice.length ) out.push(["Creature.IdentifiantDouble", { ids: [...new Set(twice)].join(", ") }]);
  // Identifiers another module automates: forceable (the GM may want this creature's feature to take that content).
  const taken = ids.filter(id => isIdentifier(id) && engine.takenElsewhere(id, MODULE_ID));
  if ( taken.length && !override ) out.push(["Creature.DejaAutomatise", { ids: taken.join(", ") }]);
  return out;
}

/**
 * Creates the creature: its actor and items in the creature compendium, its record, and the automations the GM kept (one
 * creation per feature, under the feature's identifier).
 * @param {object} args
 * @param {object} args.reading            `readCreatureText(…).reading`
 * @param {object} args.fields             its fields, corrected by the GM
 * @param {Array<object|null>} [args.drafts]  per feature (same order as `fields.features`), the draft whose ticked proposals are kept
 * @param {boolean} [args.override]
 * @param {string} [args.img]
 * @returns {Promise<{actor: Actor, saved: string[], refused: Array<{identifier: string, problems: string[]}>}>}
 */
export async function createCreature({ reading, fields, drafts=[], override=false, img="", spells=null }) {
  const problems = creatureProblems(fields, { override });
  if ( problems.length ) throw new Error(problems.map(([k]) => k).join(", "));
  const pack = await ensureCreaturesPack();
  if ( !pack ) throw new Error("creature compendium missing");
  const identifier = fields.identifier;
  const kept = fields.features.map((f, i) => ({ f, i })).filter(({ f }) => f.include);
  const found = spells ?? findSpells(spellNamesOf(fields.features));
  const items = kept.map(({ f }) => featureData(f, { creature: identifier, spells: found }));
  const data = actorDataFrom(fields, { biography: biographyOf(reading?.text ?? ""), img, flags: { [MODULE_ID]: { creature: identifier } } });
  data.items = items.map(item => ({ ...item, _id: foundry.utils.randomID() }));
  // Spells cast with slots (a 2014 caster): the spells themselves on the creature, prepared, and its slots.
  for ( const { f } of kept.filter(({ f }) => f.kind === "spellcasting") ) {
    for ( const list of f.spellcasting.lists.filter(l => l.kind === "slots") ) {
      if ( list.level && list.count ) foundry.utils.setProperty(data, `system.spells.spell${list.level}`, { value: list.count, override: list.count });
      for ( const spell of list.spells ) {
        const doc = found[spellKey(spell.name)] ? await fromUuid(found[spellKey(spell.name)]) : null;
        if ( !doc ) continue;
        const copy = doc.toObject();
        delete copy._id; delete copy.folder; delete copy._stats;
        foundry.utils.setProperty(copy, "system.method", "spell");
        foundry.utils.setProperty(copy, "system.prepared", 1);
        data.items.push({ ...copy, _id: foundry.utils.randomID() });
      }
    }
  }
  // A creature made again under the same identifier (forced): the old actor goes first, with its record and automations.
  if ( readCreatures().entries[identifier] ) await removeCreature(identifier, { deleteActor: true });
  const actor = await createActor(pack, data);
  if ( !actor ) throw new Error("actor creation refused");
  const features = {};
  kept.forEach(({ f }, j) => { features[f.identifier] = { id: data.items[j]._id, name: f.name }; });
  const fingerprint = engine.readText({ text: reading?.text ?? "" })?.fingerprint ?? "";
  await saveCreatures(withCreature(readCreatures(), identifier, { uuid: actor.uuid, name: actor.name, features,
    ...(fingerprint ? { source: { fingerprint, language: reading?.language?.language ?? null, layout: reading?.layout ?? null } } : {}) }));
  // The automations: one creation per feature whose ticked proposals give a valid entry; all in one write.
  let store = readStore();
  const saved = [], refused = [];
  kept.forEach(({ f, i }, j) => {
    const recipes = recipesOf(drafts[i]);
    if ( !recipes.length ) return;
    const creation = { uuid: featureUuid(actor.uuid, data.items[j]._id), name: f.name, recipes, base: null, keepBase: true,
      recipesVersion: engine.recipes()?.version ?? 1, creature: identifier };
    const check = preview(f.identifier, creation);
    if ( check.problems.length ) { refused.push({ identifier: f.identifier, problems: check.problems }); return; }
    store = withCreation(store, f.identifier, creation);
    saved.push(f.identifier);
  });
  if ( saved.length ) await saveStore(store);
  if ( refused.length ) log.warn("creature: automations refused by DAS · Core", refused);
  log.info(`creature ${identifier} created (${items.length} feature(s), ${saved.length} automation(s))`);
  return { actor, saved, refused };
}

/**
 * Saves (or replaces) the automation of one feature of a workshop creature, from the ticked proposals of its draft and any
 * recipe set by hand.
 * @returns {Promise<{saved: boolean, problems: string[]}>}
 */
export async function saveFeatureAutomation(creature, featureIdentifier, { recipes=[] }={}) {
  const record = readCreatures().entries[creature];
  const feature = record?.features?.[featureIdentifier];
  if ( !feature ) throw new Error(`no feature "${featureIdentifier}" on creature "${creature}"`);
  const store = readStore();
  if ( !recipes.length ) {
    if ( store.entries[featureIdentifier] ) await saveStore(withCreation(store, featureIdentifier, null));
    return { saved: true, problems: [] };
  }
  const creation = { ...(store.entries[featureIdentifier] ?? {}), uuid: featureUuid(record.uuid, feature.id), name: feature.name, recipes,
    base: null, keepBase: true, recipesVersion: engine.recipes()?.version ?? 1, creature };
  const { problems } = preview(featureIdentifier, creation);
  if ( problems.length ) return { saved: false, problems };
  await saveStore(withCreation(store, featureIdentifier, creation));
  return { saved: true, problems: [] };
}

/**
 * Removes a creature: its record and its features' automations (one write each); its actor too with `deleteActor`.
 * @returns {Promise<string[]>}  the creations removed
 */
export async function removeCreature(identifier, { deleteActor=false }={}) {
  const creatures = readCreatures();
  const record = creatures.entries[identifier];
  const { creatures: next, creations, removed } = withoutCreature(creatures, readStore(), identifier);
  await saveCreatures(next);
  if ( removed.length ) await saveStore(creations);
  if ( deleteActor && record?.uuid ) await (await fromUuid(record.uuid))?.delete({ dhbCleaned: true });
  return removed;
}

/**
 * An actor was deleted (hook `deleteActor`, every client): when it was a workshop creature in its compendium, the active GM
 * removes its record and automations. Compared by exact uuid: a copy in the world or on a scene carries the same identifiers,
 * deleting it removes nothing.
 */
export async function onActorDeleted(actor, options={}) {
  if ( !game.user.isActiveGM || !actor?.pack || options.dhbCleaned ) return [];
  const identifier = creatureOfUuid(readCreatures(), actor.uuid);
  if ( !identifier ) return [];
  const name = readCreatures().entries[identifier]?.name ?? identifier;
  const removed = await removeCreature(identifier);
  ui.notifications.info(loc("Creature.Supprimee", { name }));
  return removed;
}

/** The workshop creature an actor is (the compendium actor or a copy: same identifier), or null. */
export function creatureIdOf(actor) {
  const id = actor?.flags?.[MODULE_ID]?.creature ?? actor?.system?.identifier;
  return (id && readCreatures().entries[id]) ? id : null;
}

/** The creatures of this world, with what each of its features has. Serialisable. */
export function listCreatures() {
  const store = readStore();
  return Object.entries(readCreatures().entries).map(([id, c]) => ({ identifier: id, name: c.name, uuid: c.uuid,
    exists: !!creaturesPack()?.index?.has(foundry.utils.parseUuid(c.uuid ?? "")?.id ?? ""),
    features: Object.entries(c.features).map(([fid, f]) => ({ identifier: fid, name: f.name, automated: !!store.entries[fid] })) }));
}

/** Records whose actor is gone (deleted while no GM was there): removed at load, like orphan creations. */
export async function cleanCreatureOrphans() {
  if ( !game.user.isActiveGM ) return [];
  const pack = creaturesPack();
  if ( !pack ) return [];
  const gone = Object.entries(normalizeCreatures(readCreatures()).entries).filter(([, c]) => !pack.index.has(foundry.utils.parseUuid(c.uuid ?? "")?.id ?? ""))
    .map(([id]) => id);
  for ( const id of gone ) await removeCreature(id);
  if ( gone.length ) log.info(`creature record(s) without actor removed: ${gone.join(", ")}`);
  return gone;
}


/**
 * Makes sure a feature of a workshop creature has its creation (empty at first), so that the creator can open its automation.
 * @returns {Promise<boolean>}  whether it was created now
 */
export async function ensureFeatureCreation(creature, featureIdentifier) {
  const record = readCreatures().entries[creature];
  const feature = record?.features?.[featureIdentifier];
  if ( !feature ) throw new Error(`no feature "${featureIdentifier}" on creature "${creature}"`);
  const store = readStore();
  if ( store.entries[featureIdentifier] ) return false;
  await saveStore(withCreation(store, featureIdentifier, { uuid: featureUuid(record.uuid, feature.id), name: feature.name, recipes: [], base: null,
    keepBase: true, recipesVersion: engine.recipes()?.version ?? 1, creature }));
  return true;
}

/** The pasted text a creature was made from, back from its biography (one paragraph per line). */
export async function creatureText(identifier) {
  const record = readCreatures().entries[identifier];
  const actor = record?.uuid ? await fromUuid(record.uuid) : null;
  const html = actor?.system?.details?.biography?.value ?? "";
  const div = document.createElement("div");
  div.innerHTML = html.replace(/<\/p>\s*<p>/g, "</p>\n<p>");
  return div.textContent ?? "";
}
