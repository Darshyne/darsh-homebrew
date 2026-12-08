/**
 * The module's lifecycle and document hooks: settings at `init`, the settings window tab at `setup`, the usage cards, deletions,
 * and the start-up clean-up and API at `ready`. The sheet header buttons and the Items directory button: header-controls.mjs.
 */
import { MODULE_ID } from "./shared.mjs";
import { registerSettings, registerReminderSetting } from "./adapter/store.mjs";
import { install } from "./adapter/compendium.mjs";
import { registerRegistry, refresh, packProblems } from "./runtime/registry.mjs";
import * as recognize from "./runtime/recognize.mjs";
import * as creatures from "./runtime/creatures.mjs";
import * as workshop from "./runtime/workshop.mjs";
import * as conditions from "./runtime/conditions.mjs";
import { Creator } from "./apps/creator.mjs";
import { warnPackProblems } from "./apps/packs.mjs";
import { PasteWindow } from "./apps/paste.mjs";
import { decorateUsageCard, redrawUsageCards } from "./apps/reminder-card.mjs";
import { registerSettingsWindow } from "./settings-window.mjs";
import { moduleApi } from "./api.mjs";

/** Registers the hooks; called once, when the entry point loads. */
export function registerHooks() {
  Hooks.once("init", () => {
    registerSettings(() => refresh());
    // The world option "Reminder cards": switched, the cards on screen and the open paste / creator windows are drawn again.
    registerReminderSetting(() => {
      redrawUsageCards();
      for ( const app of foundry.applications.instances.values() ) {
        if ( (app instanceof PasteWindow) || (app instanceof Creator) ) app.render();
      }
    });
    registerRegistry();
    recognize.registerRecognition();
  });

  Hooks.once("setup", registerSettingsWindow);

  // An item created from a pasted text, used: what is left to handle by hand, attached to its usage card (apps/reminder-card.mjs).
  // dnd5e's own hook, fired on every client once the system has drawn the card (ChatMessage5e#renderHTML).
  Hooks.on("dnd5e.renderChatMessage", (message, html) => decorateUsageCard(message, html));

  // An item of the Homebrew compendium deleted takes its creation with it (issue #4): the active GM removes its rules.
  Hooks.on("deleteItem", item => workshop.onItemDeleted(item));
  // A workshop creature deleted from its compendium takes its record and its features' automations with it.
  Hooks.on("deleteActor", (actor, options) => creatures.onActorDeleted(actor, options).catch(err => console.error(err)));

  Hooks.once("ready", () => {
    // Creations whose item is gone (deleted before this version, or while no GM was there): removed, and the GM is told.
    install().then(() => workshop.cleanOrphans()).then(() => creatures.cleanCreatureOrphans()).then(() => conditions.cleanChangeDrafts())
      .catch(err => console.error(err));
    warnPackProblems(packProblems());
    game.modules.get(MODULE_ID).api = moduleApi();
  });
}
