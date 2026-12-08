/**
 * The module's public API (`game.modules.get("darsh-homebrew").api`), set at `ready` (hooks.mjs).
 */
import { readStore, readConditions, readCreatures } from "./adapter/store.mjs";
import { homebrewPack } from "./adapter/compendium.mjs";
import { currentTable } from "./runtime/registry.mjs";
import { Creator } from "./apps/creator.mjs";
import { PacksManager } from "./apps/packs.mjs";
import { PasteWindow } from "./apps/paste.mjs";
import { LibraryWindow } from "./apps/library.mjs";
import { CreatureReview } from "./apps/creature-review.mjs";
import { ConditionCreator } from "./apps/condition-creator.mjs";
import { lazyTestApi } from "./test-loader.mjs";

/** The frozen API object. */
export function moduleApi() {
  return Object.freeze({
    /** Opens the creator; with an identifier, reopens that creation. */
    open: identifier => Creator.open(identifier ?? null),
    /** Opens the library: everything Homebrew holds or manages in this world. */
    library: () => LibraryWindow.open(),
    /** Opens the automation packs window. */
    packs: () => PacksManager.open(),
    /** Opens the "paste a text" window (creation from a pasted text). */
    paste: () => PasteWindow.open(),
    /** Opens the creature window: paste a stat block (with `text`, read at once). Refused, with a "soon" notice, while creatures are off. */
    creature: ({ text=null }={}) => CreatureReview.open({ text }),
    /** Opens the condition window; with an identifier, reopens that custom condition. */
    condition: identifier => ConditionCreator.open(identifier ?? null),
    /** The custom conditions of this world (raw store). */
    conditions: () => readConditions().entries,
    /** The workshop's creatures (raw store). */
    creatures: () => readCreatures().entries,
    /** The creations of this world (raw store). */
    creations: () => readStore().entries,
    /** The table registered with the engine. */
    table: currentTable,
    pack: homebrewPack,
    /**
     * For the connector's checks (`call-module-api`, the world's "Test tools" lock): drive the workshop without a window, and
     * read what the engine receives. Serializable return values. Stand-ins that load testing.mjs on the first call
     * (test-loader.mjs): the test code is not shipped to every client at world start.
     */
    mcp: lazyTestApi
  });
}
