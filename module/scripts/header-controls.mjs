/**
 * Homebrew's buttons in the interface, GM only: the header menu of item and actor sheets (the Homebrew window of the item or of
 * the actor's items), the DAS entries kept at the bottom of every header menu, and the library button of the Items directory.
 */
import { loc, DAS_ENTRY, DAS_ENTRY_DONE, dasEntriesLast } from "./shared.mjs";
import { entryDone, actorEntryDone } from "./core/verdict.mjs";
import * as engine from "./adapter/engine.mjs";
import * as reader from "./runtime/reader.mjs";
import * as creatures from "./runtime/creatures.mjs";
import { Creator } from "./apps/creator.mjs";
import { VerdictWindow } from "./apps/verdict.mjs";
import { LibraryWindow } from "./apps/library.mjs";
import { CreatureReview } from "./apps/creature-review.mjs";

/** Registers the header and directory hooks; called once, when the entry point loads. */
export function registerHeaderControls() {
  // Header of an item sheet: the Homebrew window of the item — what DAS does with it; for a creation of the workshop, its first
  // action edits the automation (one entry, not two).
  // V14 core hook `getHeaderControls<Class>` (client/applications/api/application.mjs:762), dnd5e 6 item sheet:
  // `ItemSheet5e` (module/applications/item/item-sheet.mjs:21).
  Hooks.on("getHeaderControlsItemSheet5e", (app, controls) => {
    if ( !game.user.isGM ) return;
    if ( engine.verdictSupported() ) {
      // Greyed when DAS already automates the item; the core rebuilds the entries at each opening of the menu, so this follows
      // every change (a pack, a creation saved, a world override) without reopening the sheet.
      const done = entryDone(engine.verdictOf(app.document), { creation: !!reader.creationIdOf(app.document) });
      controls.push({ icon: `fa-solid fa-flask ${DAS_ENTRY}${done ? ` ${DAS_ENTRY_DONE}` : ""}`, label: loc(done ? "Verdict.BoutonFait" : "Verdict.Bouton"),
        action: "dhbVerdict", onClick: () => VerdictWindow.open(app.document) });
      return;
    }
    // An older DAS · Core without the item view: a creation still reopens its automation.
    const identifier = reader.creationIdOf(app.document);
    if ( identifier ) controls.push({ icon: `fa-solid fa-flask ${DAS_ENTRY}`, label: loc("Fiche.Automatisation"), action: "dhbAutomation",
      onClick: () => Creator.open(identifier) });
  });

  // Header of an actor sheet: the Homebrew window of its items. dnd5e 6 `BaseActorSheet`
  // (module/applications/actor/api/base-actor-sheet.mjs:55), parent of the character, NPC and vehicle sheets — the core calls the
  // hook for every class of the chain (client/applications/api/application.mjs, `#callHooks`).
  Hooks.on("getHeaderControlsBaseActorSheet", (app, controls) => {
    if ( !game.user.isGM ) return;
    // A workshop creature (in its compendium, copied into the world, or a token's): its features and their automations.
    if ( creatures.creatureIdOf(app.document) ) controls.push({ icon: `fa-solid fa-flask ${DAS_ENTRY}`, label: loc("Creature.Fiche"), action: "dhbCreature",
      onClick: () => CreatureReview.manage(creatures.creatureIdOf(app.document)) });
    if ( !engine.verdictSupported() ) return;
    const done = actorEntryDone(Array.from(app.document.items ?? []).map(item => ({ verdict: engine.verdictOf(item), creation: !!reader.creationIdOf(item) })));
    controls.push({ icon: `fa-solid fa-flask ${DAS_ENTRY}${done ? ` ${DAS_ENTRY_DONE}` : ""}`, label: loc(done ? "Verdict.BoutonActeurFait" : "Verdict.BoutonActeur"),
      action: "dhbVerdict",
      onClick: () => VerdictWindow.open(app.document) });
  });

  // The DAS entries at the bottom of every header menu. The core calls `getHeaderControls<Class>` from the sheet's own class up to
  // `ApplicationV2`, the last of the chain (`#callHooks`), so this runs after the hooks of the sheet classes; registered at `ready`,
  // it also runs after the `ApplicationV2` hooks other modules register while loading (DAS · Loot adds its shop entries on
  // `ActorSheetV2`, after ours on `BaseActorSheet`).
  Hooks.once("ready", () => Hooks.on("getHeaderControlsApplicationV2", (app, controls) => dasEntriesLast(controls)));

  // One button in the Items directory (`.header-actions`, templates/sidebar/directory/header.hbs:4): the library, from which
  // "Create", "Paste a text" and "Packs" are one click away.
  Hooks.on("renderItemDirectory", (app, html) => {
    if ( !game.user.isGM ) return;
    const actions = html.querySelector(".header-actions");
    if ( !actions || actions.querySelector(".dhb-library-open") ) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dhb-library-open";
    button.innerHTML = `<i class="fa-solid fa-book-open"></i> ${loc("Repertoire.Bibliotheque")}`;
    button.addEventListener("click", () => LibraryWindow.open());
    actions.append(button);
  });
}
