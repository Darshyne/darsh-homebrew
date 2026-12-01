/**
 * The world compendium of the workshop's creatures ("Homebrew (DAS) · Creatures", `world.darsh-homebrew-creatures`): an Actor
 * compendium created by the workshop when the GM makes a first creature — not at install: a GM who never makes one gets no
 * empty compendium —, and created again on demand when it was deleted. Same pattern as adapter/compendium.mjs.
 * `CompendiumCollection.createCompendium` (core V14, client/documents/collections/compendium-collection.mjs:758): GM only.
 */
import { MODULE_ID, loc, setting, log } from "../shared.mjs";
import { CREATURES_PACK_SETTING } from "./store.mjs";

export const CREATURES_PACK_NAME = "darsh-homebrew-creatures";

/** The creature compendium, if it still exists. */
export function creaturesPack() {
  const id = setting(CREATURES_PACK_SETTING);
  return (id && game.packs.get(id)) || game.packs.get(`world.${CREATURES_PACK_NAME}`) || null;
}

/** The creature compendium, created (or the one that already has its name taken back) when missing. GM only. */
export async function ensureCreaturesPack() {
  const current = creaturesPack();
  if ( current ) {
    if ( setting(CREATURES_PACK_SETTING) !== current.collection ) await game.settings.set(MODULE_ID, CREATURES_PACK_SETTING, current.collection);
    return current;
  }
  const pack = await foundry.documents.collections.CompendiumCollection.createCompendium({
    type: "Actor", name: CREATURES_PACK_NAME, label: loc("Creature.Pack.Label")
  });
  if ( !pack ) return null;
  await game.settings.set(MODULE_ID, CREATURES_PACK_SETTING, pack.collection);
  log.info(`compendium ${pack.collection} created`);
  ui.notifications.info(loc("Pack.Created", { label: pack.metadata.label }));
  return pack;
}

/** Creates the actor of a creature, with its items, in the compendium (embedded ids kept: the store records them). */
export async function createActor(pack, data) {
  const [actor] = await Actor.implementation.createDocuments([data], { pack: pack.collection, keepEmbeddedIds: true });
  return actor ?? null;
}
