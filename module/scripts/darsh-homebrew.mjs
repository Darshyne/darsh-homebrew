/**
 * DAS · Homebrew (darsh-homebrew) — point d'entrée. Voir SPEC.md.
 *
 * Requiert le moteur `dnd5e-combat` et ne passe que par son API publique (adapter/engine.mjs) ; le moteur ne connaît pas ce
 * module et tourne sans lui.
 */
import { MODULE_ID, loc, DAS_ENTRY, DAS_ENTRY_DONE, dasEntriesLast } from "./shared.mjs";
import { entryDone, actorEntryDone } from "./core/verdict.mjs";
import { registerSettings, readStore, creationOf, readConditions, registerReminderSetting, remindersOn, setRemindersOn } from "./adapter/store.mjs";
import * as anim from "./adapter/animations.mjs";
import { choiceOf } from "./core/animations.mjs";
import { install, homebrewPack } from "./adapter/compendium.mjs";
import { registerRegistry, listenForStatuses, refresh, currentTable, packProblems } from "./runtime/registry.mjs";
import { Creator } from "./apps/creator.mjs";
import { PacksManager, warnPackProblems } from "./apps/packs.mjs";
import { VerdictWindow } from "./apps/verdict.mjs";
import { WithoutDasWindow } from "./apps/without-das.mjs";
import * as withoutDas from "./runtime/without-das.mjs";
import { REQUEST_ACTIONS } from "./apps/request.mjs";
import { requestFor } from "./runtime/request.mjs";
import { setSearch } from "./adapter/github.mjs";
import { PasteWindow } from "./apps/paste.mjs";
import { LibraryWindow } from "./apps/library.mjs";
import * as library from "./runtime/library.mjs";
import * as recognize from "./runtime/recognize.mjs";
import * as icons from "./runtime/icons.mjs";
import { CreatureReview } from "./apps/creature-review.mjs";
import * as creatures from "./runtime/creatures.mjs";
import { readCreatures } from "./adapter/store.mjs";
import { creaturesPack } from "./adapter/creatures-pack.mjs";
import * as reader from "./runtime/reader.mjs";
import * as packs from "./runtime/packs.mjs";
import * as engine from "./adapter/engine.mjs";
import * as workshop from "./runtime/workshop.mjs";
import { creaturesEnabled } from "./core/features.mjs";
import { creaturesSoon, warnCreaturesSoon } from "./apps/soon.mjs";
import { decorateUsageCard, redrawUsageCards, REMINDER_AUDIENCE } from "./apps/reminder-card.mjs";
import * as reminders from "./runtime/reminder.mjs";
import * as conditions from "./runtime/conditions.mjs";
import { ConditionCreator } from "./apps/condition-creator.mjs";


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

/** Where a window sits on the page, for a screenshot of it alone (test API). */
function rectOf(element) {
  const r = element.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
}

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
     * Pour les vérifications par le connecteur (`call-module-api`, verrou « Outils de test » du monde) : piloter l'atelier
     * sans fenêtre, et lire ce que le moteur en reçoit. Valeurs de retour sérialisables.
     */
    mcp: Object.freeze({
      etat: () => ({
        pack: homebrewPack()?.collection ?? null,
        creations: readStore().entries,
        enregistre: engine.content()?.registered?.()[MODULE_ID] ?? [],
        recettes: Object.keys(engine.recipes()?.list ?? {})
      }),
      creer: async args => (await workshop.createCreation(args)).uuid,
      automatiser: ({ identifier, recipes }) => workshop.saveAutomation(identifier, { recipes }),
      apercu: ({ identifier, recipes }) => workshop.preview(identifier, { recipes }),
      // Animation and sound (apps/animation-panel.mjs): the choice in force and what DAS · Animations says it plays; set or clear it
      // (`choice` null = automatic: inherited from the model, or DAS · Animations' default); open the creator on its panel.
      animation: async ({ identifier, choice }={}) => {
        const c = creationOf(identifier);
        if ( !c ) return { error: `no creation "${identifier}"` };
        const effective = (choice !== undefined) ? choice : (choiceOf(identifier, c) ?? { as: identifier });
        return { stored: c.animation ?? null, from: c.from ?? null, inForm: choiceOf(identifier, c), supported: anim.supported(),
          registered: anim.api()?.itemChoices?.()?.[identifier] ?? null, described: await anim.describe(c.uuid, effective) };
      },
      animationChoisir: async ({ identifier, choice=null }) => {
        const c = creationOf(identifier);
        if ( !c ) return { error: `no creation "${identifier}"` };
        return workshop.saveAutomation(identifier, { recipes: c.recipes, animation: choice });
      },
      animationApercu: async ({ identifier, choice, part="use" }) => {
        const c = creationOf(identifier);
        if ( !c ) return { error: `no creation "${identifier}"` };
        return anim.preview(c.uuid, choice ?? choiceOf(identifier, c) ?? { as: identifier }, part);
      },
      retirer: ({ identifier, deleteItem=false }) => workshop.removeCreation(identifier, { deleteItem }),
      /** Retire les créations orphelines (comme au chargement) : `{ removed, unknown }`. */
      nettoyer: ({ notify=true }={}) => workshop.cleanOrphans({ notify }),
      /** Supprime un document (uuid) comme le ferait le MJ dans le compendium : le hook `deleteItem` fait le reste. */
      supprimerDocument: async ({ uuid }) => {
        const doc = await fromUuid(uuid);
        if ( !doc ) return false;
        await doc.delete();
        return true;
      },
      /** Ce document (uuid) existe-t-il ? */
      existe: async ({ uuid }) => !!(await fromUuid(uuid)),
      /** Les problèmes et avis de l'étape Identité pour cet identifiant (clés de traduction). */
      identite: ({ name, identifier }) => ({ problems: workshop.identityProblems({ name, identifier }), notices: workshop.identityNotices({ identifier }) }),
      /** Ce que le moteur applique à un item (uuid), couches comprises. */
      moteur: async ({ uuid }) => {
        const item = await fromUuid(uuid);
        const of = item ? engine.content()?.of(item) : null;
        return of ? { identifier: of.identifier, layers: of.layers, entry: of.entry } : null;
      },
      /** The engine's verdict on a document (uuid): an item, or each item of an actor — as the window shows it. */
      verdict: async ({ uuid }) => {
        const doc = await fromUuid(uuid);
        const items = (doc?.documentName === "Actor") ? Array.from(doc.items) : (doc ? [doc] : []);
        return { supported: engine.verdictSupported(), items: items.map(item => ({ id: item.id, name: item.name, verdict: engine.verdictOf(item) })) };
      },
      /** Opens the verdict window on a document (uuid), optionally on one item of the actor, and returns its text. */
      /**
       * Opens the verdict window on a document (uuid), optionally on one item of the actor, and returns its text — for an actor's
       * list, once every item was read (at most 6 s).
       */
      verdictFenetre: async ({ uuid, itemId=null, avance, ficheDe=null }) => {
        // `avance`: open or close the "Advanced" part for this user first (it is remembered per user).
        if ( typeof avance === "boolean" ) await game.user.setFlag(MODULE_ID, "verdictAdvanced", avance);
        const app = await VerdictWindow.open(await fromUuid(uuid));
        if ( itemId && app ) { app.itemId = itemId; await app.render(); }
        for ( let i = 0; app && !itemId && (app.subject?.documentName === "Actor") && !app.assessed && (i < 120); i++ ) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        await new Promise(resolve => setTimeout(resolve, 50));
        // `ficheDe`: click the "open the sheet" button of that item's row, and tell whether its sheet opened.
        let fiche = null;
        if ( ficheDe && app ) {
          const item = app.subject?.items?.get(ficheDe);
          app.element?.querySelector(`[data-action="sheet"][data-item="${ficheDe}"]`)?.click();
          for ( let i = 0; (i < 40) && !item?.sheet?.rendered; i++ ) await new Promise(resolve => setTimeout(resolve, 50));
          fiche = !!item?.sheet?.rendered;
          await item?.sheet?.close();
        }
        // `texte`: what the GM reads (a closed "Advanced" part is not in it); `contenu`: everything, folded parts included.
        return { id: app?.id ?? null, titre: app?.title ?? null, modifier: !!app?.element?.querySelector('[data-action="edit"]'),
          texte: app?.element?.innerText ?? null, contenu: app?.element?.textContent ?? null,
          assessed: app?.assessed ?? null, boutonsFiche: app?.element?.querySelectorAll("[data-action=\"sheet\"][data-item]").length ?? 0, fiche };
      },
      /** The items DAS leaves alone: whether DAS · Core keeps the list, the listed identifiers, the rows the window would show. */
      sansDas: ({ chercher="" }={}) => {
        const found = withoutDas.supported() ? withoutDas.search(chercher) : { total: 0, rows: [], candidates: [] };
        return { supported: withoutDas.supported(), liste: engine.withoutDasList(), lignes: found.rows,
          candidats: found.candidates.map(c => ({ uuid: c.uuid, name: c.name, identifier: c.identifier, packLabel: c.packLabel })) };
      },
      /**
       * Opens the "Items without DAS" window, optionally types a search, then clicks "Stop automating" on a found item (`ajouter`:
       * its uuid) or "Automate again" on a listed one (`retirer`: its identifier). Returns what the window shows.
       */
      sansDasFenetre: async ({ chercher=null, ajouter=null, retirer=null, fermer=false }={}) => {
        const app = await WithoutDasWindow.open();
        if ( !app?.element ) return { ouverte: false };
        await new Promise(resolve => setTimeout(resolve, 100));
        if ( chercher !== null ) app.setQuery(chercher);
        const click = async selector => {
          const button = app.element.querySelector(selector);
          button?.click();
          await new Promise(resolve => setTimeout(resolve, 600));
          return !!button;
        };
        const clique = ajouter ? await click(`[data-action="add"][data-uuid="${ajouter}"]`)
          : (retirer ? await click(`[data-action="remove"][data-identifier="${retirer}"]`) : null);
        const state = { ouverte: true, id: app.id, titre: app.title, classes: [...app.element.classList], clique, rect: rectOf(app.element),
          texte: app.element.innerText ?? app.element.textContent,
          lignes: Array.from(app.element.querySelectorAll("[data-listed] [data-identifier]"), b => b.dataset.identifier),
          candidats: Array.from(app.element.querySelectorAll("[data-candidates] [data-uuid][data-action='add']"), b => b.dataset.uuid),
          liste: engine.withoutDasList() };
        if ( fermer ) await app.close();
        return state;
      },
      /**
       * Opens the DAS settings window on the workshop tab and looks for the "Items without DAS" card; `cliquer`: clicks it and
       * tells whether its window opened. `fermer`: closes the settings window afterwards.
       */
      sansDasCarte: async ({ cliquer=false, fermer=false }={}) => {
        await engine.openSettings(MODULE_ID);
        await new Promise(resolve => setTimeout(resolve, 500));
        const card = document.querySelector('.das-settings__card[data-tool="withoutDas"]');
        const settings = card?.closest(".application") ?? null;
        card?.scrollIntoView({ block: "center" });
        await new Promise(resolve => setTimeout(resolve, 100));
        const state = { carte: !!card, texte: card?.innerText ?? null, rect: settings ? rectOf(settings) : null, language: game.i18n.lang };
        if ( cliquer ) {
          card?.click();
          await new Promise(resolve => setTimeout(resolve, 500));
          state.fenetre = !!foundry.applications.instances.get(`${MODULE_ID}-without-das`)?.rendered;
        }
        if ( fermer && settings ) await foundry.applications.instances.get(settings.id)?.close();
        return state;
      },
      /**
       * Opens an item's Homebrew window (uuid) and, with `basculer`, clicks its "Stop automating this item" / "Automate again with
       * DAS" button. Returns the button's label before the click, the window's text after it and whether the item is listed.
       */
      sansDasObjet: async ({ uuid, basculer=false }) => {
        const item = await fromUuid(uuid);
        const app = await VerdictWindow.open(item);
        if ( !app?.element ) return { ouverte: false };
        await new Promise(resolve => setTimeout(resolve, 150));
        const button = () => app.element.querySelector('[data-action="withoutDas"]');
        const avant = button()?.innerText?.trim() ?? null;
        if ( basculer ) { button()?.click(); await new Promise(resolve => setTimeout(resolve, 900)); }
        return { ouverte: true, bouton: avant, apres: button()?.innerText?.trim() ?? null, texte: app.element.innerText ?? null, rect: rectOf(app.element),
          listed: withoutDas.isListed(item), verdict: engine.verdictOf(item)?.withoutDas ?? null };
      },
      /** The first actor of the world with an item of this verdict status (`engine`…): `{ uuid, name, item: { id, name, handled } }`, or null. */
      verdictCherche: ({ status="engine", type="npc" }={}) => {
        for ( const actor of game.actors ) {
          if ( type && (actor.type !== type) ) continue;
          for ( const item of actor.items ) {
            const verdict = engine.verdictOf(item);
            if ( verdict?.status === status ) return { uuid: actor.uuid, name: actor.name, item: { id: item.id, name: item.name, handled: verdict.handled ?? [] } };
          }
        }
        return null;
      },
      // --- Reading texts (Homebrew ++ lot 4) ---------------------------------------------------------------------------------------
      /** The draft of an item's text (uuid), read now: `{ draft, status, source }`, or null with an engine that cannot read. */
      lire: async ({ uuid }) => {
        const read = reader.draftOfItem(await fromUuid(uuid));
        return read ? { draft: read.draft, status: read.status, source: read.source } : null;
      },
      /** Reads an item's text and saves its ticked proposals as the automation of its creation, with the text's fingerprint. */
      brouillonEnregistrer: async ({ identifier }) => {
        const creation = readStore().entries[identifier];
        const read = creation?.uuid ? reader.draftOfItem(await fromUuid(creation.uuid)) : null;
        if ( !read ) return { saved: false, problems: ["no reading"] };
        return { ...(await reader.saveDraft(identifier, read.draft)), draft: read.draft };
      },
      /** Has the text this creation's draft was read from changed? */
      texteChange: async ({ identifier }) => {
        const creation = readStore().entries[identifier];
        return reader.sourceTextChanged(identifier, creation?.uuid ? await fromUuid(creation.uuid) : null);
      },
      /** A pasted text, read: fields, marks, notes and draft (what the review screen shows). */
      collerLire: ({ text, language=null, nature=null }) => {
        const r = reader.readPasted(text, { language, nature });
        return r ? { fields: r.fields, marks: r.marks, notes: r.notes, draft: r.draft, nature: r.reading.nature, fingerprint: r.reading.fingerprint } : null;
      },
      /** Creates the item of a pasted text (fields as read, or corrected) and returns its uuid. */
      collerCreer: async ({ text, language=null, nature=null, identifier=null, fields=null, rappel=true }) => {
        const r = reader.readPasted(text, { language, nature });
        if ( !r ) return null;
        // `rappel`: the review window's "remind in chat" switch (the reminder is stored either way, switched as asked).
        const reminder = reminders.reminderForPasted(r, fields ?? r.fields, { on: rappel });
        const item = await reader.createFromText({ reading: r.reading, fields: fields ?? r.fields, identifier, reminder });
        return { uuid: item.uuid, identifier: item.system.identifier, reminder: item.getFlag(MODULE_ID, "reminder") ?? null };
      },
      // --- The "left to handle by hand" reminder in chat ----------------------------------------------------------------------------
      /** The reminder an item (uuid) carries, whether its card shows it now, and who sees it (`REMINDER_AUDIENCE`). */
      rappel: async ({ uuid }) => {
        const item = await fromUuid(uuid);
        return { flag: reminders.reminderFlagOf(item), shown: !!reminders.reminderShown(item), audience: REMINDER_AUDIENCE,
          stored: creationOf(reader.creationIdOf(item) ?? "")?.reminder ?? null };
      },
      /** A chat message drawn again as this client draws it: the reminder block attached to it, or `present: false`. */
      rappelCarte: async ({ messageId }) => {
        const message = game.messages.get(messageId);
        if ( !message ) return { found: false, present: false };
        const html = await message.renderHTML();
        const block = html.querySelector(".dhb-reminder");
        const inLog = !!document.querySelector(`#chat [data-message-id="${messageId}"] .dhb-reminder, .chat-log [data-message-id="${messageId}"] .dhb-reminder`);
        return { found: true, type: message.type, present: !!block, inLog, open: block?.open ?? null,
          title: block?.querySelector(".dhb-reminder-title")?.textContent ?? null,
          lines: [...(block?.querySelectorAll("li") ?? [])].map(li => li.textContent.replace(/\s+/g, " ").trim()) };
      },
      /**
       * The reminder block of a card as it stands in this client's chat log (GM or player): present, open or folded, what its look
       * measures (opacity, frame, capitals, height added to the card). `show`: the chat tab in front and the card scrolled into view
       * first (for a screenshot; `rect` is then the card's place on the page). `click`: the block's line is clicked first, as a user
       * would, to open or fold it. `redraw`: the card is drawn again first, as when DAS · Core updates it.
       */
      rappelVue: async ({ messageId, show=false, click=false, redraw=false }={}) => {
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        const find = () => document.querySelector(`#chat [data-message-id="${messageId}"], .chat-log [data-message-id="${messageId}"]`);
        if ( show ) {
          // Toasts would cover the card on the screenshot.
          try { ui.sidebar?.expand?.(); ui.sidebar?.changeTab?.("chat", "primary"); ui.notifications?.clear?.(); } catch ( err ) { console.warn(err); }
          await wait(400);
        }
        if ( redraw ) {
          const message = game.messages.get(messageId);
          if ( message ) await ui.chat?.updateMessage?.(message);
          await wait(300);
        }
        if ( click ) { find()?.querySelector(".dhb-reminder > summary")?.click(); await wait(300); }
        if ( show ) {
          // The sidebar may still be unfolding (collapsed, or on another tab, by whatever ran before): wait for the card to be laid out.
          for ( let i = 0; (i < 30) && !(find()?.getBoundingClientRect().width > 0); i++ ) await wait(100);
          find()?.scrollIntoView({ block: "end" });
          await wait(400);
        }
        // Read last, after every wait: DAS · Core draws the card again as the action resolves, and the old element leaves the page.
        const card = find();
        const block = card?.querySelector(".dhb-reminder") ?? null;
        if ( !block ) return { user: game.user.name, gm: game.user.isGM, card: !!card, present: false };
        const style = getComputedStyle(block);
        const line = getComputedStyle(block.querySelector("summary"));
        const box = (show ? card : block).getBoundingClientRect();
        return { user: game.user.name, gm: game.user.isGM, card: true, present: true, open: block.open,
          title: block.querySelector(".dhb-reminder-title")?.textContent ?? null,
          count: Number(block.querySelector(".dhb-reminder-count")?.textContent ?? NaN),
          lines: [...block.querySelectorAll("li")].map(li => li.textContent.replace(/\s+/g, " ").trim()),
          linesVisible: [...block.querySelectorAll("li")].some(li => li.checkVisibility()),
          look: { opacity: Number(style.opacity), borderLeft: parseFloat(style.borderLeftWidth) || 0, borderTop: parseFloat(style.borderTopWidth) || 0,
            background: style.backgroundImage === "none" && /rgba\(0, 0, 0, 0\)|transparent/.test(style.backgroundColor) ? "none" : "some",
            capitals: line.textTransform === "uppercase",
            chevron: (getComputedStyle(block.querySelector("summary"), "::after").content.codePointAt(1) ?? 0) === 0xf078, weight: Number(line.fontWeight) || line.fontWeight, fontSize: parseFloat(style.fontSize),
            height: Math.round(block.getBoundingClientRect().height + parseFloat(style.marginTop) + parseFloat(style.marginBottom)) },
          rect: { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) } };
      },
      /** Ticks or unticks the reminder's switch in the creator, as the GM would (`on`), and returns what the creation now says. */
      rappelBasculer: async ({ identifier, on }) => {
        const app = await Creator.open(identifier);
        for ( let i = 0; (i < 30) && !app?.element?.querySelector("[data-reminder]"); i++ ) await new Promise(resolve => setTimeout(resolve, 100));
        const box = app?.element?.querySelector("[data-reminder]");
        if ( !box ) return { found: false, texte: app?.element?.innerText ?? null };
        box.checked = !!on;
        box.dispatchEvent(new Event("change", { bubbles: true }));
        for ( let i = 0; (i < 30) && (creationOf(identifier)?.reminder !== !!on); i++ ) await new Promise(resolve => setTimeout(resolve, 100));
        await new Promise(resolve => setTimeout(resolve, 200));
        return { found: true, stored: creationOf(identifier)?.reminder ?? null, checked: !!app.element?.querySelector("[data-reminder]")?.checked,
          texte: app.element?.querySelector(".dhb-reminder-switch")?.innerText ?? null };
      },
      /**
       * The world option "Reminder cards" (`reminderCards`): with `on`, set it (GM) and wait for the cards on screen to be drawn
       * again; returns the option and, with `messageId`, whether that card in the chat log carries the block now.
       */
      rappelOption: async ({ on, messageId=null }={}) => {
        if ( typeof on === "boolean" ) {
          await setRemindersOn(on);
          await new Promise(resolve => setTimeout(resolve, 600));
        }
        const inLog = messageId ? !!document.querySelector(`#chat [data-message-id="${messageId}"] .dhb-reminder, .chat-log [data-message-id="${messageId}"] .dhb-reminder`) : null;
        return { on: remindersOn(), inLog };
      },
      /**
       * The DAS settings window opened on Homebrew's tab, as the GM finds it: whether the "Reminder cards" option shows there, and the
       * text around it. `close`: closed after reading (default).
       */
      rappelReglages: async ({ close=true }={}) => {
        // `close: "only"`: closes a window left open by an earlier call (a screenshot was taken meanwhile).
        if ( close === "only" ) { await foundry.applications.instances.get("das-settings")?.close(); return { closed: true }; }
        const app = await engine.openSettings(MODULE_ID);
        if ( !app ) return { found: false, reason: "no api.settings.open" };
        const sel = `[data-key="${MODULE_ID}.reminderCards"]`;
        for ( let i = 0; (i < 30) && !app.element?.querySelector(sel); i++ ) await new Promise(resolve => setTimeout(resolve, 100));
        const row = app.element?.querySelector(sel)?.closest(".das-settings__row") ?? app.element?.querySelector(sel) ?? null;
        const input = row?.querySelector("input[type=checkbox]") ?? null;
        const out = { found: !!row, texte: row?.innerText ?? null, checked: input ? input.checked : null,
          content: app.element?.querySelector(".das-settings__content")?.innerText?.slice(0, 1500) ?? null };
        if ( close ) await app.close();
        return out;
      },
      /** The creator of `identifier`, opened without touching anything: its reminder switch, its text and the "option off" hint. */
      rappelCreateur: async ({ identifier }) => {
        const app = await Creator.open(identifier);
        for ( let i = 0; (i < 30) && !app?.element?.querySelector("[data-reminder]"); i++ ) await new Promise(resolve => setTimeout(resolve, 100));
        const box = app?.element?.querySelector(".dhb-reminder-switch");
        return { found: !!box, checked: !!box?.querySelector("[data-reminder]")?.checked, texte: box?.innerText ?? null,
          offHint: !!box?.querySelector(".dhb-reminder-off") };
      },
      // --- Creatures "coming soon" (core/features.mjs) -------------------------------------------------------------------------------
      /**
       * Every entry point of creature creation as the GM meets it: the switch, the creator's button, the paste window's nature list
       * and what a pasted stat block (`text`) does there, what `api.creature` opens. Windows are closed after.
       */
      creatureBientot: async ({ text=null }={}) => {
        const out = { enabled: creaturesEnabled(), soon: creaturesSoon() };
        const creator = await Creator.open();
        await new Promise(resolve => setTimeout(resolve, 300));
        const wrap = creator?.element?.querySelector(".dhb-soon");
        out.creator = { soon: !!wrap, disabled: !!wrap?.querySelector("button")?.disabled, tooltip: wrap?.dataset.tooltip ?? null,
          badge: wrap?.querySelector(".dhb-soon-badge")?.textContent ?? null, active: !!creator?.element?.querySelector("[data-action=\"pasteCreature\"]") };
        await creator?.close({ discard: true });
        const paste = await PasteWindow.open();
        await paste.render();
        const opt = paste.element?.querySelector("select[data-state=\"nature\"] option[value=\"creature\"]");
        out.paste = { option: opt?.textContent ?? null, optionDisabled: !!opt?.disabled };
        if ( text ) {
          Object.assign(paste.paste, { text, language: "auto", nature: "auto" });
          await paste.render();
          paste.element.querySelector("[data-action=\"read\"]")?.click();
          for ( let i = 0; (i < 30) && !paste.element?.querySelector(".dhb-soon-note, .dhb-review"); i++ ) await new Promise(resolve => setTimeout(resolve, 100));
          out.paste.step = paste.paste.step;
          out.paste.note = paste.element?.querySelector(".dhb-soon-note")?.textContent?.replace(/\s+/g, " ").trim() ?? null;
        }
        out.review = !!foundry.applications.instances.get(`${MODULE_ID}-creature`)?.rendered;
        const api = game.modules.get(MODULE_ID).api.creature({ text });
        out.api = api ? "opened" : "refused";
        await new Promise(resolve => setTimeout(resolve, 200));
        out.reviewAfterApi = !!foundry.applications.instances.get(`${MODULE_ID}-creature`)?.rendered;
        return out;
      },
      /** Opens the paste window on a text, at its review screen, and returns its text. */
      collerFenetre: async ({ text, language="auto", nature="auto", citation=false }) => {
        const app = await PasteWindow.open();
        Object.assign(app.paste, { text, language, nature });
        await app.render();
        app.element.querySelector("[data-action=\"read\"]")?.click();
        // The review screen renders after the reading: wait for it (up to 3 s), not a fixed delay.
        for ( let i = 0; (i < 30) && !app.element?.querySelector(".dhb-review"); i++ ) await new Promise(resolve => setTimeout(resolve, 100));
        await new Promise(resolve => setTimeout(resolve, 100));
        // `groupes`: the lines of each group of the summary (automated, sheet, manual, unread); `peint`: the painted pieces per group.
        const groups = ["automated", "sheet", "manual", "unread"];
        const lines = g => [...(app.element?.querySelectorAll(`.dhb-sum-${g} li`) ?? [])].map(li => li.innerText);
        const painted = g => app.element?.querySelectorAll(`.dhb-pasted .dhb-paint-${g}`).length ?? 0;
        // `onglets`: the review tabs (label, badge, open or not); `citation`: a quoted sentence of the summary clicked, as the GM would —
        // which tab opens and whether the sentence is highlighted in the text. `texte`: every tab's text, open or not.
        const tabs = [...(app.element?.querySelectorAll("nav.tabs [data-tab]") ?? [])].map(a => ({ id: a.dataset.tab, label: a.querySelector("span")?.textContent ?? "",
          badge: a.querySelector(".dhb-tab-badge")?.textContent ?? null, active: a.classList.contains("active") }));
        let quoted = null;
        const q = app.element?.querySelector(".dhb-tab-summary .dhb-sum-quote");
        if ( citation && q ) {
          const tab = app.tabGroups.review;
          q.click();
          quoted = { fragment: q.textContent, before: tab, after: app.tabGroups.review, highlighted: !!globalThis.CSS?.highlights?.get("dhb-focus")?.size,
            shown: String(globalThis.CSS?.highlights?.get("dhb-focus")?.values().next().value ?? "") };
        }
        return { id: app.id, step: app.paste.step, texte: app.element?.textContent ?? null, onglets: tabs, citation: quoted,
          groupes: Object.fromEntries(groups.map(g => [g, lines(g)])), peint: Object.fromEntries(groups.map(g => [g, painted(g)])),
          bloque: app.element?.querySelector(".dhb-blocked-reason")?.innerText ?? null };
      },
      /** Opens the creator on a creation with its draft read, and returns its text. */
      brouillonFenetre: async ({ identifier }) => {
        const app = await Creator.open(identifier, { read: true });
        await new Promise(resolve => setTimeout(resolve, 300));
        return { id: app?.id ?? null, texte: app?.element?.innerText ?? null, recettes: app?.draft?.recipes ?? null };
      },
      /**
       * The paste window when a rule already exists for the identifier, as the GM meets it: opens it on `text` (with `identifier`
       * typed in the Fields tab when given), picks `choix` ("keep" / "replace") by clicking its radio, clicks the line that leads to a
       * field when `voirChamp`, clicks Create when `creer`. Returns what the always-visible head and the footer show, and the result.
       */
      collerRegle: async ({ text, identifier=null, choix=null, voirChamp=false, creer=false }) => {
        const wait = async (test, n=40) => { for ( let i = 0; (i < n) && !test(); i++ ) await new Promise(resolve => setTimeout(resolve, 100)); };
        const app = await PasteWindow.open();
        Object.assign(app.paste, { text, language: "auto", nature: "auto", identifierTouched: false, identifier: "" });
        await app.render();
        app.element.querySelector("[data-action=\"read\"]")?.click();
        await wait(() => app.element?.querySelector(".dhb-review"));
        const field = async (path, value) => {
          const el = app.element.querySelector(`[data-field="${path}"]`);
          if ( !el ) return;
          el.value = value;
          el.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise(resolve => setTimeout(resolve, 300));
        };
        if ( identifier ) await field("identifier", identifier);
        if ( choix ) {
          const radio = app.element.querySelector(`[data-rule-choice="${choix}"]`);
          if ( radio ) { radio.checked = true; radio.dispatchEvent(new Event("change", { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 300)); }
        }
        const el = app.element;
        const text1 = sel => el?.querySelector(sel)?.innerText?.replace(/\s+/g, " ").trim() ?? null;
        const state = {
          known: text1(".dhb-known"), knownState: [...(el?.querySelector(".dhb-known")?.classList ?? [])].find(c => c.startsWith("dhb-known-"))?.slice(10) ?? null,
          choice: !!el?.querySelector(".dhb-rule-choice"), choiceText: text1(".dhb-rule-choice"),
          options: [...(el?.querySelectorAll("[data-rule-choice]") ?? [])].map(r => ({ value: r.dataset.ruleChoice, checked: r.checked })),
          missing: text1(".dhb-rule-missing"), met: text1(".dhb-rule-met"), count: text1(".dhb-sum-head"),
          automatedGroup: text1(".dhb-sum-automated"), proposalsDisabled: [...(el?.querySelectorAll(".dhb-sum-automated input[data-proposal]") ?? [])].every(i => i.disabled),
          create: text1("[data-action=\"create\"]"), createDisabled: !!el?.querySelector("[data-action=\"create\"]")?.disabled,
          blocked: text1(".dhb-blocked-reason"), fieldsBadge: el?.querySelector("nav.tabs [data-tab=\"fields\"] .dhb-tab-badge")?.textContent ?? null,
          activity: app.paste.fields?.activity ?? null, identifier: app.paste.identifier, tab: app.tabGroups.review
        };
        if ( voirChamp ) {
          (el.querySelector(".dhb-rule-missing[data-action]") ?? el.querySelector(".dhb-blocked-reason[data-action]"))?.click();
          await new Promise(resolve => setTimeout(resolve, 200));
          state.afterClick = { tab: app.tabGroups.review, focused: document.activeElement?.dataset?.field ?? null };
        }
        if ( creer ) {
          const id = app.paste.identifier;
          el.querySelector("[data-action=\"create\"]")?.click();
          await wait(() => creationOf(id)?.uuid && !app.rendered, 80);
          await new Promise(resolve => setTimeout(resolve, 500));
          const creators = Array.from(foundry.applications.instances.values()).filter(a => (a instanceof Creator) && (a.draft?.identifier === id));
          state.created = { identifier: id, uuid: creationOf(id)?.uuid ?? null, recipes: creationOf(id)?.recipes?.length ?? null, creatorOpen: creators.length > 0,
            ownTable: (engine.registered()[MODULE_ID] ?? []).includes(id) };
        }
        return state;
      },
      /**
       * The "request this automation" issue for an item (uuid of an item, or of an actor with `itemId`), as the button builds
       * it: title, body, URLs, search. No network. `lire`: the GM had the text read first (lot 4), as with "Read the text".
       */
      demande: async ({ uuid, itemId=null, kind, lire=false }) => {
        const doc = await fromUuid(uuid);
        const item = itemId ? doc?.items?.get(itemId) : doc;
        return item ? requestFor(item, { kind, read: lire ? reader.draftOfItem(item) : null }) : null;
      },
      /**
       * Opens the verdict window on an item and clicks "Request…" (or "Report a problem"), with GitHub's search replaced by
       * `reponse` (the JSON GitHub would answer; `"error"`: the search fails) — never the network. Returns the window's text.
       */
      demandeFenetre: async ({ uuid, itemId=null, kind=null, reponse={ items: [] }, lire=false }) => {
        const app = await VerdictWindow.open(await fromUuid(uuid));
        if ( !app ) return null;
        if ( itemId ) app.itemId = itemId;
        app.dhbRequest = null;
        const shown = app.requestItem();
        if ( lire && shown ) app.readings.set(shown.uuid, reader.draftOfItem(shown));
        await app.render();
        const offer = app.element?.querySelector("[data-action=requestPreview]")?.dataset.kind ?? null;
        if ( !offer ) return { offer, texte: app.element?.innerText ?? null };
        setSearch(async () => { if ( reponse === "error" ) throw new Error("scenario: search failed"); return reponse; });
        try {
          await REQUEST_ACTIONS.requestPreview.call(app, null, { dataset: { kind: kind ?? offer } });
          await app.render();
        } finally {
          setSearch(null);
        }
        return { offer, texte: app.element?.innerText ?? null, apercu: app.element?.querySelector(".dhb-request-text")?.textContent ?? null,
          check: app.dhbRequest?.check ?? null };
      },
      /** Ouvre le créateur et rend son texte (et ses boutons) après rendu. */
      ouvrir: async ({ identifier=null }={}) => {
        const app = await Creator.open(identifier);
        return { id: app?.id, texte: app?.element?.innerText ?? null };
      },
      /** Types these words in the catalogue search of the open creator; returns the automations still offered (their types). */
      chercher: ({ query="" }={}) => {
        const app = Array.from(foundry.applications.instances.values()).find(a => a instanceof Creator);
        const input = app?.element?.querySelector(".dhb-catalogue-filter");
        if ( !input ) return null;
        input.value = query;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return Array.from(app.element.querySelectorAll(".dhb-add button[data-search]")).filter(b => !b.hidden).map(b => b.dataset.type);
      },
      /** The inputs the open creator draws for its automations: `{ recipe, field, kind, option, checked, value }` each. */
      saisies: () => {
        const app = Array.from(foundry.applications.instances.values()).find(a => a instanceof Creator);
        return Array.from(app?.element?.querySelectorAll("[data-recipe][data-field]:not(button)") ?? []).map(el => ({
          recipe: Number(el.dataset.recipe), field: el.dataset.field, kind: el.dataset.kind ?? null, option: el.dataset.option ?? null,
          checked: el.type === "checkbox" ? el.checked : null, value: el.type === "checkbox" ? null : el.value }));
      },
      /** Le texte de toutes les fenêtres du créateur ouvertes. */
      fenetres: () => Array.from(foundry.applications.instances.values()).filter(a => a instanceof Creator)
        .map(a => ({ id: a.id, step: a.draft?.step, texte: a.element?.innerText })),
      fermer: () => Promise.all(Array.from(foundry.applications.instances.values()).filter(a => (a instanceof Creator) || (a instanceof PacksManager)
        || (a instanceof VerdictWindow) || (a instanceof PasteWindow) || (a instanceof LibraryWindow)
        || (a instanceof CreatureReview) || (a instanceof ConditionCreator) || (a instanceof WithoutDasWindow)).map(a => a.close({ discard: true }))),
      // --- The library -------------------------------------------------------------------------------------------------------------
      /** The library's rows as gathered now (serialisable), and how long gathering took (ms). `textes`: run the text check too. */
      bibliotheque: async ({ textes=false }={}) => {
        const t = performance.now();
        const textChanged = textes ? await library.checkTexts() : {};
        const data = await library.collectLibrary({ textChanged });
        return { rows: data.rows, packs: data.packs, pack: data.pack, timing: { ...data.timing, total: Math.round(performance.now() - t) } };
      },
      /**
       * Opens the library, optionally sets its choices (`prefs`: layout, sort, dir, group, kinds, states) and types a search; returns
       * what it shows: the visible rows' keys, the count line, its text, and how long drawing took (ms).
       */
      bibliothequeFenetre: async ({ query=null, prefs=null }={}) => {
        const t = performance.now();
        let app = await LibraryWindow.open();
        app = foundry.applications.instances.get(`${MODULE_ID}-library`) ?? app;
        if ( !app.rendered ) await app.render({ force: true });
        if ( prefs ) { Object.assign(app.prefs, prefs); await app.render(); }
        if ( query !== null ) {
          const input = app.element.querySelector(".dhb-lib-search");
          input.value = query;
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        const visible = Array.from(app.element.querySelectorAll("[data-key]:not([hidden])")).map(el => el.dataset.key);
        return { id: app.id, visible, count: app.element.querySelector(".dhb-lib-count")?.textContent ?? null, drawMs: app.drawMs,
          openMs: Math.round(performance.now() - t), layout: app.prefs.layout, texte: app.element.innerText };
      },
      /** Clicks a row's action in the open library (`action`: automation, sheet, verdict, duplicate, exportRow, remove, openRow). */
      bibliothequeAction: async ({ key, action }) => {
        const app = foundry.applications.instances.get(`${MODULE_ID}-library`);
        const button = app?.element?.querySelector(`[data-key="${CSS.escape(key)}"] [data-action="${action}"]`);
        if ( !button ) return false;
        button.click();
        return true;
      },
      // --- Recognizing what already exists ----------------------------------------------------------------------------------------
      /**
       * What already exists under a name (compendium indexes and world documents), best first, and how long the lookup took (ms;
       * `built`: the name index was built for it, `indexMs`: building it). `verdicts`: read DAS · Core's verdict on the first hits.
       */
      reconnaitre: async ({ name, documentName="Item", types=null, exclude=[], verdicts=false, rebuild=false }) => {
        if ( rebuild ) recognize.invalidate();
        const t = performance.now();
        const built = recognize.nameIndex();
        const first = recognize.lookUp({ name, documentName, types, exclude });
        if ( verdicts ) await recognize.withVerdicts(first.hits);
        const { hits, ms } = recognize.lookUp({ name, documentName, types, exclude });
        return { hits, ms, indexMs: built.ms, built: built.built, entries: built.index.entries, totalMs: Math.round(performance.now() - t) };
      },
      /** Opens a new creator at its identity step with this name (and nature), and returns its text (the "already exists" block). */
      identiteFenetre: async ({ name, nature="spell" }) => {
        const app = await Creator.open();
        Object.assign(app.draft, { step: "identity", nature, name, identifier: "", identifierTouched: false });
        await app.render();
        await new Promise(resolve => setTimeout(resolve, 400));
        return { id: app.id, existing: (app.existing ?? []).map(h => ({ uuid: h.uuid, name: h.name, rank: h.rank, status: h.status ?? null })),
          texte: app.element?.innerText ?? null };
      },
      // --- Icons for created objects ----------------------------------------------------------------------------------------------
      /**
       * The icons proposed for an object (`type`, `subtype`, `baseItem`, `school`, `damageTypes`, `name`; `model`: a model's
       * image), the folder "More…" opens, and how long it took (ms). `uuid`: the facts of that item instead.
       */
      icones: async ({ uuid=null, model=null, ...facts }={}) => {
        const t = performance.now();
        const item = uuid ? await fromUuid(uuid) : null;
        const result = await icons.proposeFor(item ? icons.factsOfItem(item) : facts, { model: model ?? item?.img ?? null });
        return { ...result, ms: Math.round(performance.now() - t) };
      },
      /** Duplicates a creation as the library's button does: `{ identifier, uuid }` of the copy. */
      dupliquer: ({ identifier }) => library.duplicateCreation(identifier),
      // --- Packs (SPEC §8.5) : `json` est le texte du fichier (ou l'objet). -----------------------------------------------------
      /** Le résumé que le MJ verrait avant d'accepter. */
      paquetApercu: ({ json }) => packs.previewPack(json),
      /** Importe (ou met à jour) un pack : refusé s'il a une erreur. */
      paquetImporter: async ({ json }) => {
        const r = await packs.importPack(json);
        return { imported: r.imported, items: r.items, summary: r.summary };
      },
      /** Les packs importés et leur état ; `registered` : ce que le moteur a reçu sous leur source. */
      paquets: () => packs.listPacks(),
      paquetActiver: ({ id, enabled=true }) => packs.setPackEnabled(id, enabled),
      paquetRetirer: ({ id, deleteItems=false }) => packs.removePack(id, { deleteItems }),
      // --- Custom conditions ---------------------------------------------------------------------------------------------------
      /** The custom conditions this world knows (its own, its packs'), and what DAS · Core holds of them. */
      etats: () => ({ supported: engine.statusesSupported(), conditions: conditions.listConditions(),
        declared: engine.listStatuses().map(s => ({ id: s.id, source: s.source, placement: s.placement, inForce: s.inForce, effectId: s.effectId })) }),
      /** What stops a draft from being saved: `[[code, data]]`. */
      etatProblemes: ({ identifier, condition, editing=false }) => conditions.problemsOf({ identifier, condition }, { editing }),
      /** Saves a condition (created or edited): `{ saved, problems }`. */
      etatEnregistrer: ({ identifier, condition, editing=false }) => conditions.saveConditionDraft(identifier, condition, { editing }),
      /** Removes a condition of this world; `removeFromBearers`: also takes it off the creatures that carry it. */
      etatRetirer: ({ identifier, removeFromBearers=false }) => conditions.removeCondition(identifier, { removeFromBearers }),
      /** Who carries a condition: their names. */
      etatPorteurs: ({ identifier }) => conditions.bearersOf(identifier).map(b => b.name),
      /** Opens the condition window (a new one, or `identifier`), optionally at `step`; returns its text. */
      etatFenetre: async ({ identifier=null, step=null, draft=null }={}) => {
        const app = await ConditionCreator.open(identifier);
        if ( draft ) { if ( draft.identifier ) Object.assign(app.draft, { identifier: draft.identifier, identifierTouched: true }); Object.assign(app.draft.condition, draft.condition ?? {}); }
        if ( step ) app.draft.step = step;
        await app.render({ force: true });
        return { id: app.id, step: app.draft.step, texte: app.element.innerText,
          boutons: Array.from(app.element.querySelectorAll("[data-action]")).map(b => ({ action: b.dataset.action, disabled: !!b.disabled })) };
      },
      /** Clicks an action of an open condition window (`next`, `prev`, `save`…): its step and text after. */
      etatAction: async ({ id, action }) => {
        const app = foundry.applications.instances.get(id);
        const button = app?.element?.querySelector(`[data-action="${action}"]`);
        if ( !button || button.disabled ) return false;
        button.click();
        await new Promise(resolve => setTimeout(resolve, 400));
        const still = foundry.applications.instances.get(id);
        return { open: !!still?.rendered, step: still?.draft?.step ?? null, texte: still?.element?.innerText ?? null };
      },
      /** Le fichier d'un pack importé : `{ name, text }`. */
      paquetExporter: ({ id }) => packs.exportImportedPack(id),
      /** Un pack tiré de créations : `{ name, text, skipped }`. */
      exporterCreations: async args => {
        const { name, text, skipped, conditions: joined } = await packs.exportCreations(args ?? {});
        return { name, text, skipped, conditions: joined };
      },
      /** Les sources que le moteur a reçues, et l'identifiant sous lequel il reconnaît un item (uuid). */
      sources: async ({ uuid }={}) => ({
        registered: engine.content()?.sources?.() ?? null,
        identifier: uuid ? engine.content()?.identifierOf?.(await fromUuid(uuid)) ?? null : null
      }),
      /** Creatures: a stat block read as the review screen would show it (serialisable summary). */
      creatureLire: ({ text, language=null }) => {
        const r = creatures.readCreatureText(text, { language });
        if ( !r ) return null;
        return { language: r.reading.language.language, layout: r.reading.layout, warnings: r.reading.warnings, notes: r.notes,
          fields: { ...r.fields, features: undefined }, features: r.fields.features.map((f, i) => ({ name: f.name, identifier: f.identifier, kind: f.kind,
            section: f.section, notes: f.notes, status: r.cards[i].verdict.status, engine: r.cards[i].verdict.engine,
            proposals: r.cards[i].verdict.proposals.map(p => ({ type: p.type, state: p.state })), layer: r.cards[i].reads?.keys ?? [] })) };
      },
      /** Creates a creature from a stat block, keeping the proposals read word for word (or none, `proposals: false`). */
      creatureCreer: async ({ text, language=null, override=false, proposals=true }) => {
        const r = creatures.readCreatureText(text, { language });
        if ( !r ) return null;
        const drafts = r.cards.map(c => (c.draft && proposals) ? { ...c.draft, proposals: c.verdict.proposals.map(p => ({ ...p, checked: p.state === "read" })) } : null);
        const out = await creatures.createCreature({ reading: r.reading, fields: r.fields, drafts, override });
        return { uuid: out.actor.uuid, identifier: r.fields.identifier, saved: out.saved, refused: out.refused,
          items: out.actor.items.map(i => ({ id: i.id, name: i.name, type: i.type, identifier: i.system.identifier,
            activities: Array.from(i.system.activities ?? [], a => a.type), effects: i.effects.map(e => [...e.statuses]) })) };
      },
      creatures: () => creatures.listCreatures(),
      /**
       * The text "Read again" gives back from a creature's biography (`creatureText`). With `biography`: that HTML is written
       * into the biography first. `probe`: what `globalThis.__dhbInertProbe` holds `waitMs` after the reading — an
       * `<img onerror>` in the biography that sets it shows the HTML was put into the page instead of an inert document.
       */
      creatureTexte: async ({ identifier, biography=null, waitMs=500 }) => {
        if ( biography !== null ) {
          const actor = await fromUuid(readCreatures().entries[identifier]?.uuid ?? "");
          if ( !actor ) throw new Error(`no creature "${identifier}"`);
          await actor.update({ "system.details.biography.value": biography });
        }
        delete globalThis.__dhbInertProbe;
        const text = await creatures.creatureText(identifier);
        await new Promise(resolve => setTimeout(resolve, waitMs));
        return { text, probe: globalThis.__dhbInertProbe ?? null };
      },
      creatureRetirer: ({ identifier, deleteActor=false }) => creatures.removeCreature(identifier, { deleteActor }),
      creatureAutomatiser: ({ creature, feature, recipes=[] }) => creatures.saveFeatureAutomation(creature, feature, { recipes }),
      creaturePack: () => creaturesPack()?.collection ?? null,
      /** Opens the creature window (with a text: its review; with an identifier: the creature's features) and returns its text. */
      creatureFenetre: async ({ text=null, identifier=null }={}) => {
        const app = identifier ? CreatureReview.manage(identifier) : CreatureReview.open({ text });
        await new Promise(resolve => setTimeout(resolve, 300));
        // `soon`: creature creation is switched off (core/features.mjs); a text then opens nothing.
        return { texte: app?.element?.innerText ?? null, soon: creaturesSoon(), opened: !!app };
      },
      /** Ouvre la fenêtre des packs (avec un fichier : son résumé) et rend son texte. */
      paquetFenetre: async ({ json=null }={}) => {
        const app = await PacksManager.open();
        const win = foundry.applications.instances.get(`${MODULE_ID}-packs`) ?? app;
        if ( json ) await win.preview(json);
        return { texte: win?.element?.innerText ?? null };
      }
    })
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
