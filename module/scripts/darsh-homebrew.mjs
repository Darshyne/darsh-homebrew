/**
 * DAS · Homebrew (darsh-homebrew) — point d'entrée. Voir SPEC.md.
 *
 * Requiert le moteur `dnd5e-combat` et ne passe que par son API publique (adapter/engine.mjs) ; le moteur ne connaît pas ce
 * module et tourne sans lui.
 */
import { MODULE_ID, loc, DAS_ENTRY, DAS_ENTRY_DONE, dasEntriesLast } from "./shared.mjs";
import { entryDone, actorEntryDone } from "./core/verdict.mjs";
import { registerSettings, readStore, readConditions, registerReminderSetting } from "./adapter/store.mjs";
import { install, homebrewPack } from "./adapter/compendium.mjs";
import { registerRegistry, listenForStatuses, refresh, currentTable, packProblems } from "./runtime/registry.mjs";
import { Creator } from "./apps/creator.mjs";
import { PacksManager, warnPackProblems } from "./apps/packs.mjs";
import { VerdictWindow } from "./apps/verdict.mjs";
import { WithoutDasWindow } from "./apps/without-das.mjs";
import { PasteWindow } from "./apps/paste.mjs";
import { LibraryWindow } from "./apps/library.mjs";
import * as recognize from "./runtime/recognize.mjs";
import { CreatureReview } from "./apps/creature-review.mjs";
import * as creatures from "./runtime/creatures.mjs";
import { readCreatures } from "./adapter/store.mjs";
import * as reader from "./runtime/reader.mjs";
import * as engine from "./adapter/engine.mjs";
import * as workshop from "./runtime/workshop.mjs";
import { creaturesEnabled } from "./core/features.mjs";
import { warnCreaturesSoon } from "./apps/soon.mjs";
import { decorateUsageCard, redrawUsageCards } from "./apps/reminder-card.mjs";
import * as conditions from "./runtime/conditions.mjs";
import { ConditionCreator } from "./apps/condition-creator.mjs";
import { lazyTestApi } from "./test-loader.mjs";


// Custom conditions: DAS · Core asks for them at its own `init`, which may run before this module's.
listenForStatuses();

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

// La fenêtre de réglages DAS (moteur ≥ 0.241.0, `api.settings.registerWindow`) : un onglet d'outils pour le MJ — les packs
// d'automatisation et le créateur. Avec un moteur plus ancien, le bouton du répertoire des items reste le seul accès.
Hooks.once("setup", () => {
  const register = engine.settingsWindow();
  if ( !register ) return;
  try {
    register({
      namespace: MODULE_ID, title: "DHB.Reglages.Titre",
      // Moteur ≥ §291 : l'atelier ferme la rangée des modules, à droite, ses outils en grandes cartes (ignoré par un moteur plus ancien).
      tab: { end: true, kind: "workshop", icon: "fa-solid fa-flask" },
      menu: { name: "DHB.Reglages.Menu.Nom", label: "DHB.Reglages.Menu.Bouton", hint: "DHB.Reglages.Menu.Aide", icon: "fa-solid fa-flask" },
      tabs: [{ id: "workshop", icon: "fa-solid fa-flask", label: "DHB.Reglages.Onglet", keys: ["reminderCards"], tools: [
        // The workshop's home first: everything Homebrew holds, from which creating, pasting and the packs are one click away.
        { id: "library", icon: "fa-solid fa-book-open", name: "DHB.Reglages.Bibliotheque.Nom", hint: "DHB.Reglages.Bibliotheque.Aide",
          button: "DHB.Reglages.Bibliotheque.Bouton", open: () => LibraryWindow.open() },
        { id: "packs", icon: "fa-solid fa-box-open", name: "DHB.Reglages.Paquets.Nom", hint: "DHB.Reglages.Paquets.Aide",
          button: "DHB.Reglages.Paquets.Bouton", open: () => PacksManager.open() },
        { id: "creator", icon: "fa-solid fa-flask", name: "DHB.Reglages.Createur.Nom", hint: "DHB.Reglages.Createur.Aide",
          button: "DHB.Reglages.Createur.Bouton", open: () => Creator.open() },
        // Custom conditions: the window itself says so when the engine is too old to declare them.
        { id: "condition", icon: "fa-solid fa-heart-pulse", name: "DHB.Reglages.Etat.Nom", hint: "DHB.Reglages.Etat.Aide",
          button: "DHB.Reglages.Etat.Bouton", open: () => ConditionCreator.open() },
        { id: "paste", icon: "fa-solid fa-paste", name: "DHB.Reglages.Coller.Nom", hint: "DHB.Reglages.Coller.Aide",
          button: "DHB.Reglages.Coller.Bouton", open: () => PasteWindow.open() },
        // The items DAS leaves alone (DAS · Core's list): the window itself says so when DAS · Core is too old to keep one.
        { id: "withoutDas", icon: "fa-solid fa-ban", name: "DHB.Reglages.SansDas.Nom", hint: "DHB.Reglages.SansDas.Aide",
          button: "DHB.Reglages.SansDas.Bouton", open: () => WithoutDasWindow.open() },
        // Creature creation switched off for now (core/features.mjs): the card stays, greyed with "Soon" (styles), and says so.
        !creaturesEnabled()
          ? { id: "dhb-creature-soon", icon: "fa-solid fa-dragon", name: "DHB.Reglages.Creature.NomBientot", hint: "DHB.Bientot.Creatures",
            button: "DHB.Bientot.Badge", open: () => warnCreaturesSoon() }
          : { id: "creature", icon: "fa-solid fa-dragon", name: "DHB.Reglages.Creature.Nom", hint: "DHB.Reglages.Creature.Aide",
            button: "DHB.Reglages.Creature.Bouton", open: () => CreatureReview.open() }
      ] }]
    });
  }
  catch(err) { console.error(err); }
});

// An item created from a pasted text, used: what is left to handle by hand, attached to its usage card (apps/reminder-card.mjs).
// dnd5e's own hook, fired on every client once the system has drawn the card (ChatMessage5e#renderHTML).
Hooks.on("dnd5e.renderChatMessage", (message, html) => decorateUsageCard(message, html));

// Un item du compendium Homebrew supprimé emporte sa création (issue #4) : le MJ actif retire ses règles.
Hooks.on("deleteItem", item => workshop.onItemDeleted(item));
// A workshop creature deleted from its compendium takes its record and its features' automations with it.
Hooks.on("deleteActor", (actor, options) => creatures.onActorDeleted(actor, options).catch(err => console.error(err)));

Hooks.once("ready", () => {
  // Les créations dont l'item a disparu (supprimé avant cette version, ou pendant qu'aucun MJ n'était là) : retirées, et dit au MJ.
  install().then(() => workshop.cleanOrphans()).then(() => creatures.cleanCreatureOrphans()).then(() => conditions.cleanChangeDrafts())
    .catch(err => console.error(err));
  warnPackProblems(packProblems());
  game.modules.get(MODULE_ID).api = Object.freeze({
    /** Ouvre le créateur ; avec un identifiant, rouvre cette création. */
    open: identifier => Creator.open(identifier ?? null),
    /** Opens the library: everything Homebrew holds or manages in this world. */
    library: () => LibraryWindow.open(),
    /** Ouvre la fenêtre des packs d'automatisation. */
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
    /** Les créations de ce monde (rangement brut). */
    creations: () => readStore().entries,
    /** La table enregistrée auprès du moteur. */
    table: currentTable,
    pack: homebrewPack,
    /**
     * For the connector's checks (`call-module-api`, the world's "Test tools" lock): drive the workshop without a window, and
     * read what the engine receives. Serializable return values. Stand-ins that load testing.mjs on the first call
     * (test-loader.mjs): the test code is not shipped to every client at world start.
     */
    mcp: lazyTestApi
  });
});

// Header of an item sheet: the Homebrew window of the item — what DAS does with it; for a creation of the workshop, its first
// action edits the automation (one entry, not two).
// Hook du cœur V14 `getHeaderControls<Classe>` (client/applications/api/application.mjs:762), fiche d'item de dnd5e 6 :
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
