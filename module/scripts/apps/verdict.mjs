/**
 * The verdict window, GM only: what DAS · Core reads for an item (who brings each rule), or the same for every item of an actor.
 * It says what is declared, never that it was played. All the logic is in core/verdict.mjs and the engine's `api.content.verdict`;
 * here, only the display and the clicks.
 */
import { MODULE_ID, loc, engineLoc, escape } from "../shared.mjs";
import { verdictOf, verdictSupported, readerSupported, recipes, WITHOUT_DAS_HOOK } from "../adapter/engine.mjs";
import * as withoutDas from "../runtime/without-das.mjs";
import { draftOfItem, creationIdOf, sourceTextChanged } from "../runtime/reader.mjs";
import { draftPanel } from "./reading-panel.mjs";
import { lookUp, withVerdicts } from "../runtime/recognize.mjs";
import { existingBlock, bindExisting } from "./existing.mjs";
import { Creator } from "./creator.mjs";
import { describeVerdict, summarizeActor, assessItem, ASSESSMENTS } from "../core/verdict.mjs";
import { listPacks } from "../runtime/packs.mjs";
import { requestBlock, REQUEST_ACTIONS } from "./request.mjs";

const { ApplicationV2 } = foundry.applications.api;
const CONTEXT = Object.freeze({ ownSource: MODULE_ID });

/** dnd5e's name for an activity type, or the type itself. */
function activityLabel(type) {
  const label = CONFIG.DND5E?.activityTypes?.[type]?.label;
  return label ? game.i18n.localize(label) : type;
}

/** The label of a mechanic the reader names (DAS · Core's `Lecture.Mecanique.*`), or its code with an older engine. */
function mechanicLabel(kind) {
  const label = engineLoc(`Lecture.Mecanique.${kind}`);
  return label.startsWith("DND5ECOMBAT.") ? kind : label;
}

/** What DAS · Core handles in its own code (`Verdict.Gere.*` of DAS · Core), or the code. */
function handledLabel(code) {
  const label = engineLoc(`Verdict.Gere.${code}`);
  return label.startsWith("DND5ECOMBAT.") ? code : label;
}

/** The automation (recipe) label that writes a rule key, or null: an "Advanced" key is named by what the creator calls it. */
function keyLabel(key) {
  const type = Object.entries(recipes()?.list ?? {}).find(([, recipe]) => (recipe.keys ?? []).includes(key))?.[0];
  if ( !type ) return null;
  const label = engineLoc(`Recette.${type}.Nom`);
  return label.startsWith("DND5ECOMBAT.") ? null : label;
}

/** The user flag that keeps the "Advanced" part of the verdict open or closed, per user. */
const ADVANCED_FLAG = "verdictAdvanced";

/** Items read per pause while the list of an actor is assessed: the window stays responsive and shows its progress. */
const BATCH = 4;

/** Who brings a layer, for the GM: a pack by its title, a module by its title. */
function originLabel({ kind, id }) {
  if ( kind === "pack" ) return loc("Verdict.Origine.pack", { name: listPacks().find(p => p.id === id)?.title ?? id });
  if ( kind === "module" ) return loc("Verdict.Origine.module", { name: game.modules.get(id)?.title ?? id ?? "?" });
  return loc(`Verdict.Origine.${kind}`);
}

export class VerdictWindow extends ApplicationV2 {
  /** @param {{document: Item|Actor}} options */
  constructor(options={}) {
    super(options);
    this.subject = options.document;
    /** An item of the actor opened from the list, or null. */
    this.itemId = null;
    /**
     * The readings of item texts made in this window, by item uuid: when an item with no rule is shown (to tell whether
     * something is left to do), and again on "Read again". Never stored, never applied.
     */
    this.readings = new Map();
    /** The assessed list of an actor's items: null until every item was read (see `#assessActor`). */
    this.assessed = null;
    /** Progress of that reading: `{ done, total }`. */
    this.progress = null;
  }

  static DEFAULT_OPTIONS = {
    classes: ["dhb-creator", "dhb-verdict", "das-themed"],
    window: { icon: "fa-solid fa-flask", resizable: true, title: "DHB.Verdict.Titre" },
    position: { width: 560, height: 560 },
    actions: { item: VerdictWindow.#onItem, back: VerdictWindow.#onBack, sheet: VerdictWindow.#onSheet, edit: VerdictWindow.#onEdit, read: VerdictWindow.#onRead, draft: VerdictWindow.#onDraft, withoutDas: VerdictWindow.#onWithoutDas, ...REQUEST_ACTIONS }
  };

  /** Opens the verdict of an item or of an actor's items (one window per document). */
  static open(document) {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    if ( !verdictSupported() ) return ui.notifications.warn(loc("Verdict.MoteurAncien"));
    const id = `${MODULE_ID}-verdict-${document.uuid.replaceAll(".", "-")}`;
    const open = foundry.applications.instances.get(id);
    if ( open ) { open.bringToFront(); return open; }
    return new VerdictWindow({ id, document }).render({ force: true });
  }

  get title() {
    return `${loc("Verdict.Titre")} — ${this.subject?.name ?? ""}`;
  }

  /** The item shown, for the request block (apps/request.mjs). */
  requestItem() {
    return this.#item;
  }

  /** The item shown: the subject itself, or the actor's item picked in the list. */
  get #item() {
    if ( this.subject?.documentName === "Item" ) return this.subject;
    return this.itemId ? this.subject?.items?.get(this.itemId) ?? null : null;
  }

  async _renderHTML() {
    const root = document.createElement("div");
    root.className = "dhb-body";
    const item = this.#item;
    if ( item ) this.#readIfNeeded(item);
    root.innerHTML = `<div class="dhb-step">${item ? this.#itemView(item) : this.#actorView()}
      <p class="dhb-hint dhb-verdict-caveat"><i class="fa-solid fa-circle-info"></i> ${escape(loc("Verdict.Reserve"))}</p></div>`;
    return root;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  /** An item with no rule is read once when it is shown: its text tells whether something is left to do. */
  #readIfNeeded(item) {
    if ( this.readings.has(item.uuid) || !readerSupported() ) return;
    const view = describeVerdict(verdictOf(item), CONTEXT);
    // An item DAS leaves alone has nothing left to do: its text is not read.
    if ( !view || view.withoutDas || ["rules", "engine"].includes(view.status) ) return;
    const read = draftOfItem(item);
    if ( read ) this.readings.set(item.uuid, read);
  }

  _onFirstRender() {
    // "This already exists" under the reading: a match becomes the model of a creation.
    bindExisting(this.element, { onModel: doc => Creator.openFromItem(doc) });
    // The list of items DAS leaves alone changed (here, in its own window, on another GM's client): what is shown is read again.
    this.withoutDasHook = Hooks.on(WITHOUT_DAS_HOOK, () => { this.assessed = null; if ( this.rendered ) this.render(); });
  }

  _onClose(options) {
    super._onClose?.(options);
    if ( this.withoutDasHook !== undefined ) Hooks.off(WITHOUT_DAS_HOOK, this.withoutDasHook);
  }

  /**
   * The button that puts the item on the list of items DAS leaves alone, or takes it off. Not the same as editing its
   * automation (which replaces DAS · Core's rule with the GM's own): here, no rule at all — dnd5e alone.
   */
  #withoutDasToggle(view) {
    if ( !withoutDas.supported() || !view.identifier ) return "";
    const listed = view.withoutDas;
    return `<div class="dhb-without-das-toggle">
        <button type="button" data-action="withoutDas" data-tooltip="${escape(loc(listed ? "Verdict.SansDas.RemettreAide" : "Verdict.SansDas.ArreterAide"))}">
          <i class="fa-solid ${listed ? "fa-wand-magic-sparkles" : "fa-ban"}"></i> ${escape(loc(listed ? "Verdict.SansDas.Remettre" : "Verdict.SansDas.Arreter"))}</button>
      </div>`;
  }

  /** The answer to "is there something left to do?": its label, what it means, and the mechanics not automated. */
  #status(assessment) {
    const state = assessment?.state ?? "notRead";
    const missing = (assessment?.missing ?? []).map(kind => `<li>${escape(mechanicLabel(kind))}</li>`).join("");
    const unread = (assessment?.unread && (state !== "automated"))
      ? `<p class="dhb-hint">${escape(loc("Verdict.NonComprises", { count: assessment.unread }))}</p>` : "";
    return `<div class="dhb-verdict-status dhb-verdict-${state}">
        <p><strong>${escape(loc(`Verdict.Etat.${state}`))}</strong> — ${escape(loc(`Verdict.EtatAide.${state}`))}</p>
        ${missing ? `<ul class="dhb-reasons">${missing}</ul>` : ""}${unread}
      </div>`;
  }

  /**
   * The view of one item. What a GM needs first: the answer (is something left to do?), what DAS · Core does or misses in plain
   * words, and the actions (open the sheet, read the text, request). The technical part — identifier, rule keys by layer,
   * redundant keys, role selectors, activities by type — is folded under "Advanced", closed by default, remembered per user.
   */
  #itemView(item) {
    const view = describeVerdict(verdictOf(item), CONTEXT);
    if ( !view ) return `<p class="dhb-warn">${escape(loc("Verdict.MoteurAncien"))}</p>`;
    const assessment = assessItem(view, this.readings.get(item.uuid) ?? null);
    const back = (this.subject.documentName === "Actor")
      ? `<button type="button" class="dhb-icon" data-action="back" data-tooltip="${escape(loc("Verdict.Retour"))}" aria-label="${escape(loc("Verdict.Retour"))}"><i class="fa-solid fa-arrow-left"></i></button>` : "";
    // Who brings the automation, in plain words (a pack by its title, a module by its title), and what the code handles.
    const by = [...new Set(view.origins.map(originLabel))];
    const plain = [
      by.length ? `<p>${escape(loc("Verdict.ApportePar", { list: by.join(", ") }))}</p>` : "",
      view.handled.length ? `<p>${escape(loc("Verdict.GereParCore"))}</p><ul class="dhb-reasons">${view.handled.map(code => `<li>${escape(handledLabel(code))}</li>`).join("")}</ul>` : ""
    ].join("");
    const notApplied = (view.notes.includes("NotApplied") && !view.withoutDas) ? `<p class="dhb-warn">${escape(loc("Verdict.Note.NotApplied"))}</p>` : "";
    // A creation of the workshop: editing its automation comes first. Any other item: one line says it is not homebrew.
    const creation = creationIdOf(item);
    const edit = creation ? `<button type="button" data-action="edit"><i class="fa-solid fa-flask"></i> ${escape(loc("Verdict.Modifier"))}</button>` : "";
    const notOwn = creation ? "" : `<p class="dhb-hint">${escape(loc("Verdict.PasUneCreation"))}</p>`;
    return `<header class="dhb-verdict-head">${back}<h3>${escape(item.name)}</h3>
        ${edit}<button type="button" data-action="sheet"><i class="fa-solid fa-up-right-from-square"></i> ${escape(loc("Verdict.OuvrirFiche"))}</button></header>
      ${notOwn}
      ${this.#status(assessment)}
      ${notApplied}
      ${view.withoutDas ? "" : plain}
      ${this.#withoutDasToggle(view)}
      ${view.withoutDas ? "" : this.#readingView(item)}
      ${view.withoutDas ? "" : requestBlock(this, item)}
      ${this.#advanced(view)}`;
  }

  /** The technical part of an item's verdict, for a pack or content author: folded, its state remembered per user. */
  #advanced(view) {
    const open = !!game.user.getFlag(MODULE_ID, ADVANCED_FLAG);
    const identifier = view.identifier
      ? `<code>${escape(view.identifier)}</code>${view.identifierFrom
        ? ` <span class="dhb-hint">${escape(loc(`Verdict.De.${view.identifierFrom}`, { alias: view.alias ?? "" }))}</span>` : ""}`
      : escape(loc("Verdict.SansIdentifiant"));
    // Rules written for an activity or an effect this item lacks (or has several of): named, with who wrote them.
    const unresolved = view.unresolved.map(u => `<li>${escape(loc((u.reason === "several") ? "Verdict.NonResoluPlusieurs" : "Verdict.NonResolu",
      { key: u.key, selector: u.selector, origin: originLabel(u) }))}</li>`).join("");
    // What each role selector designates on this item.
    const selectors = view.selectors.map(s => `<li><code>${escape(s.selector)}</code> → <code>${escape(s.target)}</code> <span class="dhb-hint">${
      escape(loc("Verdict.SelecteurDe", { key: s.key, origin: originLabel(s) }))}</span></li>`).join("");
    const notes = view.notes.filter(code => code !== "NotApplied").map(code => `<p class="dhb-warn">${escape(loc(`Verdict.Note.${code}`))}</p>`).join("");
    const keyHtml = k => {
      const label = keyLabel(k.key);
      return `<span class="dhb-verdict-key${k.redundant ? " dhb-verdict-redundant" : ""}"${k.redundant ? ` data-tooltip="${escape(loc("Verdict.Redondant"))}"` : ""}>${
        label ? `${escape(label)} ` : ""}<code>${escape(k.key)}</code></span>`;
    };
    const origins = view.origins.map(origin => `<div class="dhb-recipe">
        <h5>${escape(originLabel(origin))}</h5>
        <p class="dhb-ids">${origin.keys.map(keyHtml).join("")}</p>
      </div>`).join("");
    const activities = view.activities.length
      ? view.activities.map(a => `${escape(activityLabel(a.type))} × ${a.count}`).join(", ") : escape(loc("Verdict.AucuneActivite"));
    return `<details class="dhb-advanced" data-advanced ${open ? "open" : ""}>
        <summary>${escape(loc("Verdict.Avance"))}</summary>
        <p class="dhb-hint">${escape(loc("Verdict.AvanceAide"))}</p>
        <p>${escape(loc("Verdict.Identifiant"))} ${identifier}</p>
        ${notes}
        ${unresolved ? `<ul class="dhb-reasons">${unresolved}</ul>` : ""}
        ${origins ? `<h5>${escape(loc("Verdict.Regles"))}</h5>${origins}` : ""}
        ${selectors ? `<h5>${escape(loc("Verdict.Selecteurs"))}</h5><ul class="dhb-reasons">${selectors}</ul>` : ""}
        ${view.handled.length ? `<p>${escape(loc("Verdict.CodesGeres"))} ${view.handled.map(c => `<code>${escape(c)}</code>`).join(" ")}</p>` : ""}
        <h5>${escape(loc("Verdict.Donnees"))}</h5>
        <p>${activities}${view.effects ? ` · ${escape(loc("Verdict.Effets", { count: view.effects }))}` : ""}</p>
      </details>`;
  }

  /** The item's text, read when it is shown (no rule) or on demand: the details folded; the flag of a text changed since its draft. */
  #readingView(item) {
    if ( !readerSupported() ) return "";
    const read = this.readings.get(item.uuid);
    const creation = creationIdOf(item);
    const changed = (creation && sourceTextChanged(creation, item)) ? `<p class="dhb-warn"><i class="fa-solid fa-file-pen"></i> ${escape(loc("Lecture.TexteChange"))}</p>` : "";
    const buttons = `<div class="dhb-reading-buttons">
        <button type="button" data-action="read"><i class="fa-solid fa-book-open-reader"></i> ${escape(loc(read ? "Lecture.Relire" : "Lecture.Lire"))}</button>
        ${read ? `<button type="button" data-action="draft"><i class="fa-solid fa-flask"></i> ${escape(loc("Lecture.Brouillon"))}</button>` : ""}
      </div>`;
    const details = read ? `<details class="dhb-reading-details"><summary>${escape(loc("Verdict.DetailLecture"))}</summary>
        ${draftPanel(read.draft, { source: read.source })}</details>` : `<p class="dhb-hint">${escape(loc("Lecture.LireAide"))}</p>`;
        // Once read: the same name elsewhere (an official module's version may already be automated), this item left out.
    let existing = "";
    if ( read ) {
      const { hits } = lookUp({ name: item.name, documentName: "Item", types: [item.type], exclude: [item.uuid] });
      if ( hits.length ) withVerdicts(hits).then(done => { if ( done && this.rendered ) this.render(); });
      existing = existingBlock(hits, { creating: false });
    }
    return `<section class="dhb-reading-entry">${changed}${buttons}${existing}${details}</section>`;
  }

  #actorView() {
    const items = Array.from(this.subject?.items ?? []);
    if ( !this.assessed ) {
      if ( !this.progress ) this.#assessActor(items);
      const { done=0, total=items.length } = this.progress ?? {};
      return `<h3>${escape(this.subject?.name ?? "")}</h3>
        <p class="dhb-verdict-progress"><i class="fa-solid fa-spinner fa-spin"></i> <span>${escape(loc("Verdict.Lecture", { done, total }))}</span></p>
        <progress max="${total}" value="${done}"></progress>`;
    }
    const { counts, hidden, rows } = this.assessed;
    const lines = rows.map(({ id, name, view, assessment }) => {
      const detail = this.#detail(view, assessment);
      return `<tr class="dhb-verdict-row" data-action="item" data-item="${escape(id)}">
        <td class="dhb-verdict-name"><button type="button" class="dhb-link" data-action="item" data-item="${escape(id)}" data-tooltip="${escape(loc("Verdict.VoirDetail"))}">${escape(name)} <i class="fa-solid fa-chevron-right"></i></button></td>
        <td class="dhb-verdict-state dhb-verdict-${assessment.state}" data-tooltip="${escape(loc(`Verdict.EtatAide.${assessment.state}`))}">${escape(loc(`Verdict.Etat.${assessment.state}`))}</td>
        <td class="dhb-hint dhb-verdict-detail"${detail.full ? ` data-tooltip="${escape(detail.full)}"` : ""}>${escape(detail.short)}</td>
        <td class="dhb-verdict-open"><button type="button" class="dhb-icon" data-action="sheet" data-item="${escape(id)}" data-tooltip="${escape(loc("Verdict.OuvrirFiche"))}" aria-label="${escape(loc("Verdict.OuvrirFiche"))}"><i class="fa-solid fa-up-right-from-square"></i></button></td>
      </tr>`;
    }).join("");
    const summary = ASSESSMENTS.filter(state => counts[state])
      .map(state => `<span class="dhb-verdict-count dhb-verdict-${state}">${escape(loc("Verdict.CompteEtat", { label: loc(`Verdict.Etat.${state}`), count: counts[state] }))}</span>`).join("");
    return `<h3>${escape(this.subject?.name ?? "")}</h3>
      <p class="dhb-verdict-counts">${summary}</p>
      ${hidden ? `<p class="dhb-hint">${escape(loc("Verdict.Caches", { count: hidden }))}</p>` : ""}
      ${lines ? `<table class="dhb-summary dhb-verdict-table"><colgroup><col class="dhb-col-name"><col class="dhb-col-state"><col class="dhb-col-detail"><col class="dhb-col-open"></colgroup>
        <thead><tr><th>${escape(loc("Verdict.Colonne.Objet"))}</th>
        <th>${escape(loc("Verdict.Colonne.Statut"))}</th><th>${escape(loc("Verdict.Colonne.Detail"))}</th><th></th></tr></thead><tbody>${lines}</tbody></table>`
        : `<p>${escape(loc("Verdict.RienAListe"))}</p>`}`;
  }

  /** The third column: who brings the rules, what DAS · Core handles, or what is not automated — short, the whole in a tooltip. */
  #detail(view, assessment) {
    let parts = [];
    if ( assessment.state === "withoutDas" ) return { short: "", full: "" };
    if ( assessment.state === "toAutomate" ) parts = assessment.missing.map(mechanicLabel);
    else if ( view.origins.length ) parts = view.origins.map(originLabel);
    else if ( view.handled.length ) parts = view.handled.map(handledLabel);
    if ( !parts.length ) return { short: "", full: "" };
    const cut = text => (text.length > 30) ? `${text.slice(0, 29)}…` : text;
    const short = (parts.length > 1) ? `${cut(parts[0])} +${parts.length - 1}` : cut(parts[0]);
    const full = parts.join(" · ");
    return { short, full: (full !== short) ? full : "" };
  }

  /** Reads the texts of an actor's items that have no rule, a few at a time, then shows the list. */
  async #assessActor(items) {
    this.progress = { done: 0, total: items.length };
    const rows = [];
    for ( const [index, item] of items.entries() ) {
      this.#readIfNeeded(item);
      rows.push({ id: item.id, name: item.name, verdict: verdictOf(item), read: this.readings.get(item.uuid) ?? null });
      this.progress.done = index + 1;
      if ( (index % BATCH) === (BATCH - 1) ) {
        const label = this.element?.querySelector(".dhb-verdict-progress span");
        if ( label ) label.textContent = loc("Verdict.Lecture", { done: this.progress.done, total: this.progress.total });
        this.element?.querySelector("progress")?.setAttribute("value", String(this.progress.done));
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    this.assessed = summarizeActor(rows, CONTEXT);
    this.progress = null;
    if ( this.rendered ) this.render();
  }

  static #onItem(event, target) {
    this.itemId = target.closest("[data-item]")?.dataset.item ?? null;
    this.render();
  }

  static #onBack() {
    this.itemId = null;
    this.render();
  }

  static #onRead() {
    const item = this.#item;
    if ( !item ) return;
    const read = draftOfItem(item);
    if ( !read ) return ui.notifications.warn(loc("Lecture.MoteurAncien"));
    this.readings.set(item.uuid, read);
    this.assessed = null;
    this.render();
  }

  /** Opens the draft in the creator: the creation this item carries, or a new one with this item as its model. */
  static #onDraft() {
    const item = this.#item;
    if ( !item ) return;
    const creation = creationIdOf(item);
    return creation ? Creator.open(creation, { read: true }) : Creator.openFromItem(item, { read: true });
  }

  /** Puts the item shown on the list of items DAS leaves alone, or takes it off; the list's hook draws the window again. */
  static async #onWithoutDas() {
    const item = this.#item;
    if ( !item ) return;
    await withoutDas.toggle(item);
    this.assessed = null;
    if ( this.rendered ) this.render();
  }

  /** Opens the creator on the automation of the creation shown. */
  static #onEdit() {
    const creation = this.#item ? creationIdOf(this.#item) : null;
    if ( creation ) Creator.open(creation);
  }

  /** Opens an item's sheet: the item of the row clicked in an actor's list, or the item shown. */
  static #onSheet(event, target) {
    const id = target?.closest?.("[data-item]")?.dataset.item;
    const item = (id && this.subject?.items?.get(id)) || this.#item;
    item?.sheet?.render({ force: true });
  }

  /** The "Advanced" part keeps its open or closed state for this user. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector("details[data-advanced]")?.addEventListener("toggle", event => {
      const open = event.currentTarget.open;
      if ( !!game.user.getFlag(MODULE_ID, ADVANCED_FLAG) !== open ) game.user.setFlag(MODULE_ID, ADVANCED_FLAG, open);
    });
  }
}
