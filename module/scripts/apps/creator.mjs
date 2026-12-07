/**
 * Le créateur (SPEC §8.2) : une fenêtre, des étapes.
 *
 *   start      partir de rien, ou d'un objet existant (glissé dans la fenêtre)
 *   nature     sort, aptitude, objet… (à partir de rien seulement)
 *   identity   nom, image, identifiant ; « Créer » range l'item dans le compendium du monde
 *   native     la fiche dnd5e de l'item, pour ses activités et ses effets (l'atelier ne refait pas l'éditeur du système)
 *   automation les recettes du moteur, posées et réglées ; « Enregistrer » écrit la création
 *
 * Rouvrir une création existante (en-tête de sa fiche) mène directement à `automation`.
 */
import { MODULE_ID, loc, escape } from "../shared.mjs";
import { suggestIdentifier, isIdentifier, defaultValues, defaultArg, parseFieldValue } from "../core/creations.mjs";
import { creationOf } from "../adapter/store.mjs";
import { homebrewPack, createPack } from "../adapter/compendium.mjs";
import { NATURES, identityProblems, identityNotices, createCreation, preview, saveAutomation, removeCreation } from "../runtime/workshop.mjs";
import * as engine from "../adapter/engine.mjs";
import { recipeBlock, catalogue, filterCatalogue, describeIssue } from "./automation-form.mjs";
import { sourceOf } from "../core/draft.mjs";
import { proposalKey } from "../core/summary.mjs";
import { draftOfItem, sourceTextChanged } from "../runtime/reader.mjs";
import { draftPanel } from "./reading-panel.mjs";
import { lookUp, withVerdicts } from "../runtime/recognize.mjs";
import { existingBlock, bindExisting, confirmDespiteExisting } from "./existing.mjs";
import { proposeFor, factsOfItem } from "../runtime/icons.mjs";
import { iconRow, bindIconRow } from "./icon-row.mjs";
import { animationContext, animationSection, effectiveChoice, filterModels, onAnimationChange, pickModel, pickMedia, clearBearer }
  from "./animation-panel.mjs";
import * as anim from "../adapter/animations.mjs";
import { creaturesSoon, soonButton } from "./soon.mjs";
import { reminderFlagOf, reminderOnFor, setReminderOn, shrinkReminder } from "../runtime/reminder.mjs";
import { reminderOf } from "../core/reminder.mjs";
import { reminderHtml, reminderOffHint } from "./reminder-card.mjs";

const { ApplicationV2, DialogV2 } = foundry.applications.api;

const STEPS = ["start", "nature", "identity", "native", "automation"];
/** The nature that is no item: a custom condition. */
const CONDITION_NATURE = "condition";

export class Creator extends ApplicationV2 {
  /** @param {{identifier?: string}} options  une création existante à rouvrir */
  constructor({ identifier=null, ...options }={}) {
    super(options);
    this.draft = identifier ? Creator.#stateOf(identifier) : Creator.#blank();
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-creator-{id}`,
    classes: ["dhb-creator", "das-themed"],
    window: { icon: "fa-solid fa-flask", resizable: true },
    position: { width: 640, height: 720 },
    actions: {
      next: Creator.#onNext,
      prev: Creator.#onPrev,
      clearSource: Creator.#onClearSource,
      pickImage: Creator.#onPickImage,
      createItem: Creator.#onCreateItem,
      openSheet: Creator.#onOpenSheet,
      addRecipe: Creator.#onAddRecipe,
      removeRecipe: Creator.#onRemoveRecipe,
      addClause: Creator.#onAddClause,
      removeClause: Creator.#onRemoveClause,
      save: Creator.#onSave,
      deleteCreation: Creator.#onDeleteCreation,
      recreatePack: Creator.#onRecreatePack,
      readText: Creator.#onReadText,
      toggleProposal: Creator.#onToggleProposal,
      pasteText: Creator.#onPasteText,
      pasteCreature: Creator.#onPasteCreature,
      animPick: Creator.#onAnimPick,
      animMedia: Creator.#onAnimMedia,
      animPreview: Creator.#onAnimPreview,
      animBearerClear: Creator.#onAnimBearerClear
    }
  };

  /** Ouvre le créateur ; une création déjà ouverte est ramenée au premier plan. */
  static open(identifier=null, { read=false, choices=null }={}) {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    if ( identifier ) {
      const open = foundry.applications.instances.get(`${MODULE_ID}-creator-${identifier}`);
      if ( open ) {
        open.bringToFront();
        if ( read ) { open.pendingRead = true; open.pendingChoices = choices; open.render(); }
        return open;
      }
    }
    const app = new Creator({ identifier, id: `${MODULE_ID}-creator-${identifier ?? foundry.utils.randomID()}` });
    // Lot 4: read the item's text as soon as the item is there (a draft asked for from the verdict window, or after a paste).
    app.pendingRead = !!read && !!identifier;
    // The ticks the GM gave in the paste window: kept by the reading the creator makes of the created item.
    app.pendingChoices = choices;
    return app.render({ force: true });
  }

  /** Opens the creator with this item as the model (as if it had been dropped on it); `read`: draft its text once created. */
  static openFromItem(item, { read=false }={}) {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    const app = new Creator({ id: `${MODULE_ID}-creator-${foundry.utils.randomID()}` });
    app.#useSource(item);
    app.draft.readAfterCreate = !!read;
    app.draft.step = "identity";
    return app.render({ force: true });
  }

  static #blank() {
    return { step: "start", sourceUuid: null, sourceName: null, base: null, keepBase: true, nature: "spell", name: "", img: "",
      identifier: "", identifierTouched: false, override: false, itemUuid: null, recipes: [], editing: false,
      // `saved`: nothing in this window that closing it would lose (a blank creator has nothing yet); false asks before closing.
      saved: true,
      // Lot 4 — `reading`: the draft read from the item's text in this window, `{ draft, status, source, applied }`.
      reading: null, readAfterCreate: false,
      // The image the model had (first proposal), and whether the GM chose an image (proposals then never replace it).
      sourceImg: null, imgTouched: false,
      // Animation and sound (apps/animation-panel.mjs): the model's identifier, the GM's choice (null = automatic), the panel's mode.
      from: null, animation: null, animMode: null, animQuery: "", animMedia: {} };
  }

  static #stateOf(identifier) {
    const c = creationOf(identifier);
    if ( !c ) return Creator.#blank();
    return { ...Creator.#blank(), step: "automation", editing: true, identifier, name: c.name, itemUuid: c.uuid,
      base: c.base, keepBase: c.keepBase, recipes: structuredClone(c.recipes), saved: true,
      from: c.from ?? null, animation: c.animation ? structuredClone(c.animation) : null };
  }

  /** Whether a "close without saving?" question is on screen: a second close waits for it instead of asking again. */
  #asking = false;

  /**
   * Closing with unsaved changes asks first (user's decision, 2026-12-07). `discard: true` closes without asking (test tools,
   * code that closes every window).
   */
  async close(options={}) {
    if ( this.draft.saved || options.discard || !this.rendered ) return super.close(options);
    if ( this.#asking ) return this;
    this.#asking = true;
    let leave = false;
    try {
      leave = await DialogV2.confirm({
        classes: ["dnd5e2", "das-themed", "dhb-confirm"],
        window: { title: loc("Fermer.Titre"), icon: "fa-solid fa-floppy-disk" },
        content: `<p>${escape(this.draft.name ? loc("Fermer.Texte", { name: this.draft.name }) : loc("Fermer.TexteSansNom"))}</p>`,
        yes: { label: loc("Fermer.Oui"), icon: "fa-solid fa-xmark" },
        no: { label: loc("Fermer.Non"), icon: "fa-solid fa-arrow-left", default: true },
        rejectClose: false
      });
    } finally {
      this.#asking = false;
    }
    if ( !leave ) return this;
    return super.close(options);
  }

  get title() {
    return this.draft.name ? loc("Titre.Avec", { name: this.draft.name }) : loc("Titre.Nouveau");
  }

  /* ------------------------------------------------------------------ */
  /*  Rendu                                                              */
  /* ------------------------------------------------------------------ */

  async _prepareContext() {
    const item = this.draft.itemUuid ? await fromUuid(this.draft.itemUuid) : null;
    if ( this.pendingRead && item ) {
      this.pendingRead = false;
      this.#read(item, { choices: this.pendingChoices });
      this.pendingChoices = null;
    }
    // The text the saved draft was read from has changed: said, never re-read by itself.
    const textChanged = !!item && (this.draft.step === "automation") && !this.draft.reading && sourceTextChanged(this.draft.identifier, item);
    // Identity step: what already exists under the typed name (compendium indexes only), with DAS · Core's verdict read after.
    this.existing = this.#existing();
    if ( this.existing.length ) withVerdicts(this.existing).then(read => { if ( read && this.rendered ) this.render(); });
    const icons = await this.#icons();
    // Automation step: what DAS · Animations will play for this object, and the models it offers (once per window).
    const animation = (this.draft.step === "automation") ? await animationContext(this.draft, item, this.animCache) : null;
    return { item, pack: homebrewPack(), recipes: engine.recipes(), textChanged, existing: this.existing, icons, animation };
  }

  /**
   * Identity step: the icons proposed for what is known of the object (its model, or the nature chosen, and its name). While the
   * GM has not chosen an image, the default bag gives way to the best proposal.
   */
  async #icons() {
    const s = this.draft;
    if ( s.step !== "identity" ) return null;
    const model = s.sourceUuid ? await fromUuid(s.sourceUuid) : null;
    const n = NATURES[s.nature] ?? NATURES.spell;
    const facts = model ? factsOfItem(model, s.name) : { type: n.type, subtype: n.subtype ?? null, name: s.name };
    const proposal = await proposeFor(facts, { model: s.sourceImg });
    const fallback = Item.implementation.getDefaultArtwork?.({ type: facts.type })?.img ?? "";
    if ( !s.imgTouched && !s.sourceUuid && proposal.icons[0] && (!s.img || (s.img === fallback)) ) s.img = proposal.icons[0];
    return proposal;
  }

  /** What already exists under the name typed at the identity step: same document type, same item type (from scratch). */
  #existing() {
    const s = this.draft;
    if ( (s.step !== "identity") || !s.name.trim() ) return [];
    return lookUp({ name: s.name, documentName: "Item", types: s.sourceUuid ? null : [NATURES[s.nature]?.type].filter(Boolean),
      exclude: [s.sourceUuid].filter(Boolean) }).hits;
  }

  async _renderHTML(context) {
    const root = document.createElement("div");
    root.className = "dhb-body";
    if ( !context.recipes ) {
      root.innerHTML = `<p class="dhb-error">${escape(loc("Refus.Moteur"))}</p>`;
      return root;
    }
    const body = {
      start: () => this.#start(context),
      nature: () => this.#nature(),
      identity: () => this.#identity(context),
      native: () => this.#native(context),
      automation: () => this.#automation(context)
    }[this.draft.step]();
    root.innerHTML = `${this.#steps()}<div class="dhb-step">${body}</div>${this.#footer(context)}`;
    return root;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  _onFirstRender() {
    this.element.addEventListener("change", event => this.#onChange(event));
    // "This already exists": a match becomes the model of this creation.
    bindExisting(this.element, { onModel: doc => { this.#useSource(doc); this.draft.step = "identity"; this.render(); } });
    // The proposed icons: one click picks one.
    bindIconRow(this.element, { current: () => this.draft.img, onPick: path => { Object.assign(this.draft, { img: path, imgTouched: true }); this.render(); } });
    this.element.addEventListener("dragover", event => event.preventDefault());
    this.element.addEventListener("drop", event => this.#onDrop(event));
    // The catalogue search narrows the list as the GM types, without redrawing the window.
    this.element.addEventListener("input", event => {
      if ( !event.target.classList?.contains("dhb-catalogue-filter") ) return;
      this.catalogueQuery = event.target.value;
      filterCatalogue(this.element, this.catalogueQuery);
    });
    // The « same as » search of the animation panel, the same way.
    this.element.addEventListener("input", event => {
      if ( !event.target.classList?.contains("dhb-anim-search") ) return;
      this.draft.animQuery = event.target.value;
      filterModels(this.element, this.draft.animQuery);
    });
  }

  /** What was typed in the catalogue search: kept across redraws, applied again after each. */
  catalogueQuery = "";

  _onRender(context, options) {
    super._onRender?.(context, options);
    if ( this.catalogueQuery ) filterCatalogue(this.element, this.catalogueQuery);
    if ( this.draft.animQuery ) filterModels(this.element, this.draft.animQuery);
  }

  /** The animation panel's models, read once per window. */
  animCache = {};

  /** Les étapes, celle en cours en avant. */
  #steps() {
    const shown = STEPS.filter(s => !(this.draft.editing && ["start", "nature", "identity"].includes(s))
      && !((s === "nature") && this.draft.sourceUuid));
    return `<ol class="dhb-steps">${shown.map(s => `<li class="${s === this.draft.step ? "active" : ""}">${escape(loc(`Etape.${s}`))}</li>`).join("")}</ol>`;
  }

  #start() {
    const source = this.draft.sourceUuid
      ? `<div class="dhb-source"><i class="fa-solid fa-copy"></i> ${escape(loc("Depart.Source", { name: this.draft.sourceName }))}
          <button type="button" class="dhb-icon" data-action="clearSource" title="${escape(loc("Depart.Oublier"))}"><i class="fa-solid fa-xmark"></i></button></div>`
      : `<div class="dhb-drop"><i class="fa-solid fa-hand-pointer"></i> ${escape(loc("Depart.Deposer"))}</div>`;
    const reader = engine.readerSupported();
    const read = (reader && this.draft.sourceUuid) ? `<label class="dhb-check"><input type="checkbox" data-state="readAfterCreate" ${this.draft.readAfterCreate ? "checked" : ""}>
      ${escape(loc("Lecture.LireApres"))}</label>` : "";
    const paste = reader ? `<div class="dhb-paste-entry"><p>${escape(loc("Coller.Invite"))}</p>
      <button type="button" data-action="pasteText"><i class="fa-solid fa-paste"></i> ${escape(loc("Coller.Bouton"))}</button>
      ${creaturesSoon() ? soonButton("fa-solid fa-dragon", loc("Creature.Bouton"))
        : (engine.statBlockSupported() ? `<button type="button" data-action="pasteCreature"><i class="fa-solid fa-dragon"></i> ${escape(loc("Creature.Bouton"))}</button>` : "")}</div>` : "";
    return `<h3>${escape(loc("Depart.Titre"))}</h3>
      <p>${escape(loc("Depart.Explication"))}</p>
      ${source}
      ${read}
      <p class="dhb-hint">${escape(loc("Depart.Vierge"))}</p>
      ${paste}`;
  }

  #nature() {
    const choices = Object.keys(NATURES).map(n => `<label class="dhb-nature">
      <input type="radio" name="nature" data-state="nature" value="${n}" ${this.draft.nature === n ? "checked" : ""}>
      ${escape(loc(`Nature.${n}`))}</label>`).join("");
    // A custom condition is no item: it has its own window (apps/condition-creator.mjs), reached from here.
    const condition = engine.statusesSupported() ? `<label class="dhb-nature dhb-nature-condition">
      <input type="radio" name="nature" data-state="nature" value="${CONDITION_NATURE}" ${this.draft.nature === CONDITION_NATURE ? "checked" : ""}>
      <span>${escape(loc("EtatMaison.Nature"))}<br><span class="dhb-hint">${escape(loc("EtatMaison.NatureAide"))}</span></span></label>` : "";
    return `<h3>${escape(loc("Nature.Titre"))}</h3><div class="dhb-natures">${choices}${condition}</div>`;
  }

  #identity(context) {
    const s = this.draft;
    const problems = this.#identityProblems();
    const taken = isIdentifier(s.identifier) && engine.takenElsewhere(s.identifier, MODULE_ID);
    const override = taken ? `<label class="dhb-warn"><input type="checkbox" data-state="override" ${s.override ? "checked" : ""}>
      ${escape(loc("Identite.Remplacer", { id: s.identifier }))}</label>` : "";
    const pack = context.pack ? "" : `<p class="dhb-warn">${escape(loc("Pack.Absent"))}
      <button type="button" data-action="recreatePack">${escape(loc("Pack.Recreer"))}</button></p>`;
    return `<h3>${escape(loc("Identite.Titre"))}</h3>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("Identite.Nom"))} *</span>
        <input type="text" data-state="name" value="${escape(s.name)}"></div>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("Identite.Image"))}</span>
        <div class="dhb-img">${s.img ? `<img src="${escape(s.img)}" alt="">` : ""}
          <input type="text" data-state="img" value="${escape(s.img)}">
          <button type="button" class="dhb-icon" data-action="pickImage"><i class="fa-solid fa-file-image"></i></button></div>
        ${iconRow(context.icons, s.img)}</div>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("Identite.Identifiant"))} *</span>
        <input type="text" data-state="identifier" value="${escape(s.identifier)}">
        <p class="dhb-hint">${escape(loc("Identite.IdentifiantAide"))}</p></div>
      ${override}
      ${identityNotices(s).map(([key, data]) => `<p class="dhb-warn"><i class="fa-solid fa-recycle"></i> ${escape(loc(key, data))}</p>`).join("")}
      ${problems.map(p => `<p class="dhb-error">${escape(p)}</p>`).join("")}
      ${existingBlock(context.existing)}
      ${pack}`;
  }

  /** Ce qui empêche de créer l'item (vide : rien). */
  #identityProblems() {
    return identityProblems(this.draft).map(([key, data]) => loc(key, data));
  }

  #native(context) {
    const item = context.item;
    if ( !item ) return `<p class="dhb-error">${escape(loc("Natif.Introuvable"))}</p>`;
    return `<h3>${escape(loc("Natif.Titre"))}</h3>
      <p>${escape(loc("Natif.Explication"))}</p>
      <ul class="dhb-list">
        <li>${escape(loc("Natif.Activites", { n: item.system.activities?.size ?? 0 }))}</li>
        <li>${escape(loc("Natif.Effets", { n: item.effects.size }))}</li>
      </ul>
      <button type="button" data-action="openSheet"><i class="fa-solid fa-pen-to-square"></i> ${escape(loc("Natif.Ouvrir"))}</button>
      <p class="dhb-hint">${escape(loc("Natif.Revenir"))}</p>`;
  }

  #automation(context) {
    const { item, recipes } = context;
    const s = this.draft;
    const blocks = s.recipes.map((r, i) => {
      const recipe = recipes.list[r.type];
      return recipe ? recipeBlock(recipe, r.type, r.values ?? {}, i, { item, recipes })
        : `<p class="dhb-error">${escape(loc("Automatisation.Inconnue", { type: r.type }))}</p>`;
    }).join("");
    const base = s.base ? `<section class="dhb-base">
        <label><input type="checkbox" data-state="keepBase" ${s.keepBase ? "checked" : ""}> ${escape(loc("Automatisation.Base", { keys: Object.keys(s.base).join(", ") }))}</label>
        <details><summary>${escape(loc("Automatisation.Voir"))}</summary><pre>${escape(JSON.stringify(s.base, null, 2))}</pre></details>
      </section>` : "";
    const { entry, issues, invalid } = preview(s.identifier, s);
    const problems = [...issues.map(describeIssue), ...invalid];
    const verdict = problems.length
      ? `<div class="dhb-error"><strong>${escape(loc("Automatisation.Erreurs"))}</strong><ul>${problems.map(p => `<li>${escape(p)}</li>`).join("")}</ul></div>`
      : `<p class="dhb-ok"><i class="fa-solid fa-check"></i> ${escape(loc(Object.keys(entry).length ? "Automatisation.Valide" : "Automatisation.Vide"))}</p>`;
    return `<h3>${escape(loc("Automatisation.Titre", { name: s.name }))}</h3>
      ${engine.contentApplies() ? "" : `<p class="dhb-warn">${escape(loc("Automatisation.NiveauInsuffisant"))}</p>`}
      ${(item && engine.isWithoutDas(item)) ? `<p class="dhb-warn">${escape(loc("Automatisation.SansDas"))}</p>` : ""}
      ${item ? "" : `<p class="dhb-warn">${escape(loc("Natif.Introuvable"))}</p>`}
      ${base}
      ${this.#reminderSection(item)}
      ${this.#readingSection(context)}
      ${blocks || `<p class="dhb-hint">${escape(loc("Automatisation.Aucune"))}</p>`}
      <details class="dhb-add" ${s.recipes.length ? "" : "open"}><summary><i class="fa-solid fa-plus"></i> ${escape(loc("Automatisation.Ajouter"))}</summary>
        ${catalogue(recipes, s.recipes.map(r => r.type), this.catalogueQuery)}</details>
      ${animationSection(s, context.animation)}
      ${verdict}
      <details><summary>${escape(loc("Automatisation.Json"))}</summary><pre>${escape(JSON.stringify(entry, null, 2))}</pre></details>`;
  }

  /**
   * The "left to handle by hand" reminder of an item created from a pasted text (core/reminder.mjs): the GM's switch, written at
   * once (record and compendium item, runtime/reminder.mjs), and the list as the chat card shows it. Nothing when the item has none.
   */
  #reminderSection(item) {
    const reminder = reminderOf(reminderFlagOf(item));
    if ( !item || !reminder.lines.length ) return "";
    const on = reminderOnFor(this.draft.identifier, item);
    return `<section class="dhb-reminder-switch">
        <label class="dhb-check"><input type="checkbox" data-reminder ${on ? "checked" : ""}> ${escape(loc("Rappel.Option"))}</label>
        <p class="dhb-hint">${escape(loc("Rappel.CreateurAide", { n: reminder.lines.length }))}</p>
        ${reminderOffHint()}
        ${reminderHtml(reminder, { open: false })}
      </section>`;
  }

  /** Lot 4: the "read the text" button, the flag of a changed text, and the draft once read. */
  #readingSection({ item, textChanged }) {
    if ( !item || !engine.readerSupported() ) return "";
    const s = this.draft;
    const changed = textChanged ? `<p class="dhb-warn"><i class="fa-solid fa-file-pen"></i> ${escape(loc("Lecture.TexteChange"))}</p>` : "";
    const button = `<button type="button" data-action="readText"><i class="fa-solid fa-book-open-reader"></i> ${escape(loc(s.reading ? "Lecture.Relire" : "Lecture.Lire"))}</button>`;
    const panel = s.reading ? draftPanel(s.reading.draft, { status: s.reading.status, source: s.reading.source, interactive: true }) : `<p class="dhb-hint">${escape(loc("Lecture.LireAide"))}</p>`;
    return `<section class="dhb-reading-entry">${changed}${button}${panel}</section>`;
  }

  /** Reads the item's text and opens its draft: the proposals read word for word are set as recipes. Nothing is saved. */
  #read(item, { choices=null }={}) {
    const result = draftOfItem(item);
    if ( !result ) return ui.notifications.warn(loc("Lecture.MoteurAncien"));
    const s = this.draft;
    for ( const recipe of Object.values(s.reading?.applied ?? {}) ) {
      const at = s.recipes.indexOf(recipe);
      if ( at >= 0 ) s.recipes.splice(at, 1);
    }
    s.reading = { ...result, applied: {} };
    // `choices` (a paste window's ticks): what the GM unticked there stays unticked, what the GM ticked is set.
    const ticked = new Set(choices?.ticked ?? []);
    const unticked = new Set(choices?.unticked ?? []);
    for ( const p of result.draft.proposals ) {
      const key = proposalKey(p);
      if ( unticked.has(key) ) p.checked = false;
      else if ( ticked.has(key) ) p.checked = true;
      if ( p.checked ) p.checked = this.#applyProposal(p);
    }
    s.saved = false;
  }

  /** Sets a proposal as a recipe of the creation; false when it cannot be (a recipe that goes only once is already set). */
  #applyProposal(p) {
    const s = this.draft;
    const same = s.recipes.find(r => (r.type === p.type) && (JSON.stringify(r.values ?? {}) === JSON.stringify(p.values)));
    if ( same ) { s.reading.applied[p.id] = same; return true; }
    if ( engine.recipes()?.list?.[p.type]?.unique && s.recipes.some(r => r.type === p.type) ) return false;
    const recipe = { type: p.type, values: structuredClone(p.values) };
    s.recipes.push(recipe);
    s.reading.applied[p.id] = recipe;
    return true;
  }

  #footer() {
    const s = this.draft;
    const buttons = [];
    const back = { nature: "start", identity: s.sourceUuid ? "start" : "nature", automation: "native" }[s.step];
    if ( back && !(s.editing && (s.step !== "automation")) ) buttons.push(`<button type="button" data-action="prev"><i class="fa-solid fa-arrow-left"></i> ${escape(loc("Bouton.Precedent"))}</button>`);
    if ( ["start", "nature", "native"].includes(s.step) ) buttons.push(`<button type="button" data-action="next">${escape(loc("Bouton.Suivant"))} <i class="fa-solid fa-arrow-right"></i></button>`);
    if ( s.step === "identity" ) {
      const disabled = this.#identityProblems().length || !homebrewPack() ? "disabled" : "";
      buttons.push(`<button type="button" data-action="createItem" ${disabled}><i class="fa-solid fa-wand-magic-sparkles"></i> ${escape(loc("Bouton.Creer"))}</button>`);
    }
    // Une création rangée (rouverte, ou créée dans cette fenêtre) peut être supprimée (issue #4) ; le bouton se tient à gauche.
    if ( (s.step === "automation") && creationOf(s.identifier) ) buttons.unshift(`<button type="button" class="dhb-danger" data-action="deleteCreation"><i class="fa-solid fa-trash"></i> ${escape(loc("Supprimer.Bouton"))}</button>`);
    if ( s.step === "automation" ) buttons.push(`<button type="button" data-action="save"><i class="fa-solid fa-floppy-disk"></i> ${escape(loc("Bouton.Enregistrer"))}</button>`);
    return `<footer class="dhb-footer">${buttons.join("")}</footer>`;
  }

  /* ------------------------------------------------------------------ */
  /*  Saisie                                                             */
  /* ------------------------------------------------------------------ */

  /** Une saisie change : la valeur va dans l'état, la fenêtre se redessine (champs conditionnels, argument d'un fait). */
  #onChange(event) {
    const el = event.target;
    const s = this.draft;
    const d = el.dataset;
    // The reminder's switch is the item's, not the draft's: written at once, whatever is saved after.
    if ( d.reminder !== undefined ) {
      setReminderOn(s.identifier, el.checked).then(() => this.render()).catch(err => ui.notifications.error(err.message));
      return;
    }
    if ( d.state ) {
      const value = el.type === "checkbox" ? el.checked : el.value;
      s[d.state] = value;
      if ( d.state === "name" && !s.identifierTouched ) s.identifier = suggestIdentifier(value);
      if ( d.state === "img" ) s.imgTouched = true;
      if ( d.state === "identifier" ) { s.identifierTouched = true; s.identifier = String(value).trim(); s.override = false; }
    }
    else if ( d.anim || d.animMedia ) {
      if ( !onAnimationChange(s, el) ) return;
    }
    else if ( d.recipe !== undefined ) {
      const recipe = s.recipes[Number(d.recipe)];
      if ( !recipe ) return;
      recipe.values ??= {};
      if ( d.clause !== undefined ) this.#setClause(recipe, d, el);
      else if ( d.kind === "multi" ) {
        const boxes = this.element.querySelectorAll(`[data-recipe="${d.recipe}"][data-field="${d.field}"][data-option]`);
        recipe.values[d.field] = parseFieldValue("multi", Array.from(boxes).filter(b => b.checked).map(b => b.dataset.option));
      }
      else recipe.values[d.field] = parseFieldValue(d.kind, el.type === "checkbox" ? el.checked : el.value);
    }
    else return;
    s.saved = false;
    this.render();
  }

  /** Une partie d'une clause de condition. Changer le fait remet son argument à zéro. */
  #setClause(recipe, d, el) {
    const clauses = recipe.values[d.field] ??= [];
    const clause = clauses[Number(d.clause)];
    if ( !clause ) return;
    const facts = engine.recipes().facts;
    switch ( d.part ) {
      case "fact":
        clause.fact = el.value;
        clause.arg = defaultArg(facts[el.value]?.arg, { identifier: this.draft.identifier });
        break;
      case "not": clause.not = el.checked; break;
      case "arg":
        clause.arg = el.multiple ? Array.from(el.selectedOptions).map(o => o.value)
          : (facts[clause.fact]?.arg === "number" ? Number(el.value) : el.value);
        break;
      case "distance": clause.arg = { ...clause.arg, distance: Number(el.value) }; break;
      case "units": clause.arg = { ...clause.arg, units: el.value }; break;
      case "class": clause.arg = { ...clause.arg, class: el.value.trim() }; break;
      case "level": clause.arg = { ...clause.arg, level: Number(el.value) }; break;
    }
  }

  /** Un item glissé dans la fenêtre, à l'étape de départ : il devient le modèle. */
  async #onDrop(event) {
    if ( this.draft.step !== "start" ) return;
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if ( data?.type !== "Item" ) return ui.notifications.warn(loc("Depart.PasUnObjet"));
    const item = await fromUuid(data.uuid);
    if ( !item ) return;
    this.#useSource(item);
    this.draft.readAfterCreate = engine.readerSupported();
    this.draft.saved = false;
    this.render();
  }

  /** This item becomes the model. */
  #useSource(item) {
    Object.assign(this.draft, {
      sourceUuid: item.uuid, sourceName: item.name, base: engine.entryOf(item), keepBase: true,
      name: loc("Depart.NomCopie", { name: item.name }), img: item.img, identifierTouched: false, sourceImg: item.img, imgTouched: false,
      // The variant plays as its model (DAS · Animations) until the GM chooses otherwise.
      from: item.system?.identifier || null, animation: null, animMode: null
    });
    this.draft.identifier = suggestIdentifier(this.draft.name);
  }

  /* ------------------------------------------------------------------ */
  /*  Actions                                                            */
  /* ------------------------------------------------------------------ */

  static #onNext() {
    const s = this.draft;
    // The nature "condition": the condition window takes over, this one closes.
    if ( (s.step === "nature") && (s.nature === CONDITION_NATURE) ) {
      game.modules.get(MODULE_ID)?.api?.condition?.();
      s.saved = true;
      return this.close();
    }
    s.step = { start: s.sourceUuid ? "identity" : "nature", nature: "identity", native: "automation" }[s.step] ?? s.step;
    if ( (s.step === "identity") && !s.sourceUuid && !s.img ) s.img = Item.implementation.getDefaultArtwork?.({ type: NATURES[s.nature].type })?.img ?? "";
    this.render();
  }

  static #onPrev() {
    const s = this.draft;
    s.step = { nature: "start", identity: s.sourceUuid ? "start" : "nature", automation: "native" }[s.step] ?? s.step;
    this.render();
  }

  static #onClearSource() {
    Object.assign(this.draft, { sourceUuid: null, sourceName: null, base: null, name: "", img: "", identifier: "", sourceImg: null, imgTouched: false });
    this.draft.saved = false;
    this.render();
  }

  static #onPickImage() {
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    new FilePicker({ type: "image", current: this.draft.img, callback: path => { Object.assign(this.draft, { img: path, imgTouched: true, saved: false }); this.render(); } }).render({ force: true });
  }

  static async #onRecreatePack() {
    await createPack();
    this.render();
  }

  /** L'item est créé dans le compendium, la création rangée (sans recette) : on peut passer aux activités. */
  static async #onCreateItem(event, target) {
    const s = this.draft;
    if ( this.#identityProblems().length ) return;
    if ( !homebrewPack() ) return ui.notifications.error(loc("Pack.Absent"));
    // Forceable: the name already exists somewhere; the GM confirms creating it anyway.
    if ( !(await confirmDespiteExisting(s.name, this.existing)) ) return;
    target.disabled = true;
    try {
      const item = await createCreation(s);
      s.itemUuid = item.uuid;
    } catch(err) {
      target.disabled = false;
      return ui.notifications.error(err.message);
    }
    s.step = "native";
    s.saved = true;
    if ( s.readAfterCreate ) this.pendingRead = true;
    this.render();
  }

  static async #onReadText() {
    const item = this.draft.itemUuid ? await fromUuid(this.draft.itemUuid) : null;
    if ( !item ) return;
    this.#read(item);
    this.render();
  }

  /** A proposal ticked or unticked: its recipe joins or leaves the creation's recipes. */
  static #onToggleProposal(event, target) {
    const s = this.draft;
    const p = s.reading?.draft.proposals.find(x => x.id === Number(target.dataset.proposal));
    if ( !p ) return;
    if ( target.checked ) {
      p.checked = this.#applyProposal(p);
      if ( !p.checked ) ui.notifications.warn(loc("Lecture.DejaPosee"));
    } else {
      const at = s.recipes.indexOf(s.reading.applied[p.id]);
      if ( at >= 0 ) s.recipes.splice(at, 1);
      delete s.reading.applied[p.id];
      p.checked = false;
    }
    s.saved = false;
    this.render();
  }

  static #onPasteText() {
    game.modules.get(MODULE_ID)?.api?.paste?.();
  }

  /** A creature stat block: its own review (apps/creature-review.mjs), reached through the API to keep the windows apart. */
  static #onPasteCreature() {
    game.modules.get(MODULE_ID)?.api?.creature?.();
  }

  static async #onOpenSheet() {
    const item = this.draft.itemUuid ? await fromUuid(this.draft.itemUuid) : null;
    item?.sheet.render({ force: true });
  }

  static #onAddRecipe(event, target) {
    const type = target.dataset.type;
    const recipe = engine.recipes().list[type];
    if ( !recipe ) return;
    this.draft.recipes.push({ type, values: defaultValues(recipe) });
    this.draft.saved = false;
    this.render();
  }

  static #onRemoveRecipe(event, target) {
    this.draft.recipes.splice(Number(target.dataset.recipe), 1);
    this.draft.saved = false;
    this.render();
  }

  static #onAddClause(event, target) {
    const recipe = this.draft.recipes[Number(target.dataset.recipe)];
    if ( !recipe ) return;
    const facts = engine.recipes().facts;
    const fact = Object.keys(facts)[0];
    ((recipe.values ??= {})[target.dataset.field] ??= []).push({ fact, arg: defaultArg(facts[fact].arg) });
    this.draft.saved = false;
    this.render();
  }

  static #onRemoveClause(event, target) {
    const recipe = this.draft.recipes[Number(target.dataset.recipe)];
    recipe?.values?.[target.dataset.field]?.splice(Number(target.dataset.clause), 1);
    this.draft.saved = false;
    this.render();
  }

  /**
   * Supprime la création, après confirmation (issue #4) : ses règles quittent le moteur, et son item le compendium si la case
   * reste cochée. Les copies posées sur des fiches restent, sans automatisation.
   */
  static async #onDeleteCreation() {
    const s = this.draft;
    const creation = creationOf(s.identifier);
    if ( !creation ) return;
    const item = creation.uuid ? await fromUuid(creation.uuid) : null;
    const box = item ? `<label class="dhb-check"><input type="checkbox" name="deleteItem" checked> ${escape(loc("Supprimer.Objet"))}</label>` : "";
    const answer = await DialogV2.confirm({
      classes: ["das-themed"],
      window: { title: loc("Supprimer.Titre", { name: creation.name }), icon: "fa-solid fa-trash" },
      content: `<p>${escape(loc("Supprimer.Confirmer", { name: creation.name }))}</p>
        <p class="dhb-hint">${escape(loc("Supprimer.Copies"))}</p>${box}`,
      yes: { label: loc("Supprimer.Bouton"), icon: "fa-solid fa-trash", callback: (ev, button) => ({ deleteItem: !!button.form?.elements.deleteItem?.checked }) },
      no: { label: loc("Supprimer.Annuler") }
    });
    if ( !answer ) return;
    await removeCreation(s.identifier, answer);
    if ( answer.deleteItem ) ui.notifications.info(loc("Supprimer.FaitObjet", { name: creation.name }));
    else ui.notifications.info(loc("Supprimer.Fait", { name: creation.name }));
    this.draft.saved = true;
    return this.close();
  }

  /** Enregistre la création ; refusé tant qu'elle a des erreurs (le moteur l'écarterait). */
  static async #onSave() {
    const s = this.draft;
    // A draft read in this window: the creation keeps the fingerprint of the text it came from.
    const source = s.reading ? (sourceOf(s.reading.draft) ?? undefined) : undefined;
    const { saved } = await saveAutomation(s.identifier, { recipes: s.recipes, keepBase: s.keepBase, name: s.name, source,
      animation: s.animation ?? null });
    if ( !saved ) return ui.notifications.error(loc("Automatisation.PasEnregistre"));
    // A proposal left unticked at creation and set now is no longer left to handle by hand.
    await shrinkReminder(s.identifier, s.recipes).catch(err => console.error(err));
    s.saved = true;
    ui.notifications.info(loc("Automatisation.Enregistre", { name: s.name }));
    this.render();
  }

  /* ------------------------------------------------------------------ */
  /*  Animation and sound                                                */
  /* ------------------------------------------------------------------ */

  static #onAnimPick(event, target) {
    pickModel(this.draft, target.dataset.key);
    this.draft.saved = false;
    this.render();
  }

  static #onAnimMedia(event, target) {
    pickMedia(this.draft, target.dataset.field, target.dataset.name);
    this.draft.saved = false;
    this.render();
  }

  static #onAnimBearerClear() {
    clearBearer(this.draft);
    this.draft.saved = false;
    this.render();
  }

  /** Plays the current choice on the canvas, on this client only: from the controlled token to this user's target (or the closest). */
  static async #onAnimPreview(event, target) {
    const item = this.draft.itemUuid ? await fromUuid(this.draft.itemUuid) : null;
    if ( !item ) return ui.notifications.warn(loc("Natif.Introuvable"));
    const result = await anim.preview(item, effectiveChoice(this.draft), target.dataset.part ?? "use");
    if ( !result ) return ui.notifications.warn(loc("Animation.Absent"));
    if ( result.skipped || result.error ) ui.notifications.info(loc("Animation.ApercuRien", { why: result.skipped ?? result.error }));
  }
}
