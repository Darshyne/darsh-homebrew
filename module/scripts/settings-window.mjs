/**
 * The workshop's tab in the DAS settings window (engine ≥ 0.241.0, `api.settings.registerWindow`): the GM's tools — the
 * library, the automation packs, the creator, custom conditions, pasting a text, the items DAS leaves alone, creatures. With an
 * older engine, the Items directory button stays the only way in.
 */
import { MODULE_ID } from "./shared.mjs";
import * as engine from "./adapter/engine.mjs";
import { creaturesEnabled } from "./core/features.mjs";
import { Creator } from "./apps/creator.mjs";
import { PacksManager } from "./apps/packs.mjs";
import { WithoutDasWindow } from "./apps/without-das.mjs";
import { PasteWindow } from "./apps/paste.mjs";
import { LibraryWindow } from "./apps/library.mjs";
import { CreatureReview } from "./apps/creature-review.mjs";
import { ConditionCreator } from "./apps/condition-creator.mjs";
import { warnCreaturesSoon } from "./apps/soon.mjs";

/** Declares the workshop's tab; called at `setup`. Does nothing when the engine has no settings window. */
export function registerSettingsWindow() {
  const register = engine.settingsWindow();
  if ( !register ) return;
  try {
    register({
      namespace: MODULE_ID, title: "DHB.Reglages.Titre",
      // Engine ≥ §291: the workshop closes the row of modules, on the right, its tools as large cards (ignored by an older engine).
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
}
