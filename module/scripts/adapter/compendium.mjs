/**
 * The world's "Homebrew" compendium (SPEC §8.1): created by the workshop on first launch, not shipped with the module, so it is
 * editable and belongs to the world. `CompendiumCollection.createCompendium` (V14 core,
 * client/documents/collections/compendium-collection.mjs:758): GM only.
 */
import { MODULE_ID, loc, setting, log } from "../shared.mjs";
import { PACK_SETTING, INSTALLED_SETTING } from "./store.mjs";

const PACK_NAME = "darsh-homebrew";

/** The workshop's compendium, if it still exists. */
export function homebrewPack() {
  const id = setting(PACK_SETTING);
  return (id && game.packs.get(id)) || null;
}

/** Creates the world compendium (or reuses the one already bearing its name) and remembers it. */
export async function createPack() {
  const existing = game.packs.get(`world.${PACK_NAME}`);
  const pack = existing ?? await foundry.documents.collections.CompendiumCollection.createCompendium({
    type: "Item", name: PACK_NAME, label: loc("Pack.Label")
  });
  if ( !pack ) return null;
  await game.settings.set(MODULE_ID, PACK_SETTING, pack.collection);
  log.info(`compendium ${pack.collection} ${existing ? "reused" : "created"}`);
  return pack;
}

/** First launch (active GM): creates the compendium once. If it has been deleted since, the creator will offer to make it. */
export async function install() {
  if ( !game.user.isActiveGM || setting(INSTALLED_SETTING) ) return;
  const pack = await createPack();
  if ( !pack ) return;
  await game.settings.set(MODULE_ID, INSTALLED_SETTING, true);
  ui.notifications.info(loc("Pack.Created", { label: pack.metadata.label }));
}

/**
 * Creates a creation's item in the compendium. The ids of the activities and effects are kept (`keepId` and the embedded
 * ids): the automation taken over refers to them.
 */
export async function createItem(pack, data) {
  const [item] = await Item.implementation.createDocuments([data], { pack: pack.collection, keepId: false, keepEmbeddedIds: true });
  return item ?? null;
}

/**
 * Does the item with this uuid exist? Without loading any document: the compendium index (loaded at startup) is enough.
 * `null` when the compendium does not exist (deleted, or module disabled): nothing can be said about it.
 * `parseUuid` of the V14 core (common/utils/helpers.mjs:1305).
 * @returns {boolean|null}
 */
export function itemExists(uuid) {
  const parsed = foundry.utils.parseUuid(uuid);
  if ( !parsed?.id ) return false;
  const { collection } = parsed;
  if ( !collection ) return uuid.startsWith("Compendium.") ? null : false;
  if ( collection instanceof foundry.documents.collections.CompendiumCollection ) {
    // An item embedded in an actor of a compendium (a creature's feature): the actor's index entry is all that can be known
    // without loading it (`parseUuid` gives the actor as `documentId`, core V14 common/utils/helpers.mjs:1369-1371).
    return parsed.embedded?.length ? collection.index.has(parsed.documentId) : collection.index.has(parsed.id);
  }
  return !!fromUuidSync(uuid);
}
