/**
 * The workshop's creatures, without Foundry: how a creature made from a pasted stat block is recorded, so that it can be listed,
 * reopened, updated and removed like a creation.
 *
 * World setting `creatures`:
 *   { v: 1, entries: { <creature identifier>: { uuid, name, features: { <feature identifier>: { id, name } }, source } } }
 *
 * `uuid`: the actor in the workshop's creature compendium; `features`: its embedded items, by the identifier they carry
 * (`<creature>-<feature>`) and their 16-character id; `source`: `{ fingerprint, language, layout }` of the text it was read from.
 *
 * The automations of its features are NOT here: they are ordinary creations of the `creations` setting, one per automated
 * feature, keyed by the feature's identifier and marked `creature: <creature identifier>` (core/creations.mjs) — registered
 * with DAS · Core, shown in the verdict, exported in packs like any other.
 *
 * Pure.
 */

import { isIdentifier, normalizeStore, withCreation } from "./creations.mjs";

export const CREATURES_VERSION = 1;

const isObject = v => (typeof v === "object") && (v !== null) && !Array.isArray(v);
const ID16 = /^[A-Za-z0-9]{16}$/;

/** The store, always well formed (an empty or foreign value gives an empty store). */
export function normalizeCreatures(raw) {
  if ( !isObject(raw) || (raw.v !== CREATURES_VERSION) || !isObject(raw.entries) ) return { v: CREATURES_VERSION, entries: {} };
  const entries = {};
  for ( const [id, c] of Object.entries(raw.entries) ) {
    if ( !isIdentifier(id) || !isObject(c) ) continue;
    const features = {};
    for ( const [fid, f] of Object.entries(isObject(c.features) ? c.features : {}) ) {
      if ( isIdentifier(fid) && isObject(f) && ID16.test(f.id ?? "") ) features[fid] = { id: f.id, name: typeof f.name === "string" ? f.name : fid };
    }
    entries[id] = { uuid: typeof c.uuid === "string" ? c.uuid : null, name: typeof c.name === "string" ? c.name : id, features };
    if ( isObject(c.source) && (typeof c.source.fingerprint === "string") ) {
      entries[id].source = { fingerprint: c.source.fingerprint, language: (typeof c.source.language === "string") ? c.source.language : null,
        layout: (typeof c.source.layout === "string") ? c.source.layout : null };
    }
  }
  return { v: CREATURES_VERSION, entries };
}

/** The store with a creature added or replaced (`null` removes it). Does not change the original. */
export function withCreature(store, identifier, creature) {
  const next = normalizeCreatures(store);
  if ( creature === null ) delete next.entries[identifier];
  else next.entries[identifier] = normalizeCreatures({ v: CREATURES_VERSION, entries: { [identifier]: creature } }).entries[identifier];
  return next;
}

/** The creature a feature identifier belongs to, or null. */
export function creatureOfFeature(store, featureIdentifier) {
  for ( const [id, c] of Object.entries(normalizeCreatures(store).entries) ) if ( featureIdentifier in c.features ) return id;
  return null;
}

/** The creature whose actor has this uuid, or null. */
export function creatureOfUuid(store, uuid) {
  return Object.entries(normalizeCreatures(store).entries).find(([, c]) => c.uuid === uuid)?.[0] ?? null;
}

/**
 * What removing a creature removes: its record, and the creations of its features (those marked with it, and those whose
 * identifier the record lists).
 * @returns {{creatures: object, creations: object, removed: string[]}}  the two stores after removal, the creation ids removed
 */
export function withoutCreature(creaturesStore, creationsStore, identifier) {
  const creatures = normalizeCreatures(creaturesStore);
  const record = creatures.entries[identifier];
  let creations = normalizeStore(creationsStore);
  const removed = Object.entries(creations.entries).filter(([cid, c]) => (c.creature === identifier) || (record && (cid in record.features)))
    .map(([cid]) => cid);
  for ( const cid of removed ) creations = withCreation(creations, cid, null);
  return { creatures: withCreature(creatures, identifier, null), creations, removed };
}

/**
 * The uuid of a feature's item: the embedded item of the creature's actor.
 * `Compendium.<pack>.Actor.<actor id>.Item.<item id>` (Foundry V14 uuid of an embedded document in a compendium).
 */
export function featureUuid(actorUuid, itemId) {
  return (actorUuid && ID16.test(itemId ?? "")) ? `${actorUuid}.Item.${itemId}` : null;
}
