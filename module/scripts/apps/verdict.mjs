/**
 * The verdict window, GM only: what DAS · Core reads for an item (who brings each rule), or the same for every item of an actor.
 * It says what is declared, never that it was played. All the logic is in core/verdict.mjs and the engine's `api.content.verdict`;
 * here, only the display and the clicks.
 */
import { MODULE_ID, loc, escape } from "../shared.mjs";
import { verdictOf, verdictSupported, readerSupported } from "../adapter/engine.mjs";
import { draftOfItem, creationIdOf, sourceTextChanged } from "../runtime/reader.mjs";
import { draftPanel } from "./reading-panel.mjs";
import { lookUp, withVerdicts } from "../runtime/recognize.mjs";
import { existingBlock, bindExisting } from "./existing.mjs";
import { Creator } from "./creator.mjs";
import { describeVerdict, summarizeActor } from "../core/verdict.mjs";
import { listPacks } from "../runtime/packs.mjs";
import { requestBlock, REQUEST_ACTIONS } from "./request.mjs";

const { ApplicationV2 } = foundry.applications.api;
const CONTEXT = Object.freeze({ ownSource: MODULE_ID });

/** dnd5e's name for an activity type, or the type itself. */
function activityLabel(type) {
  const label = CONFIG.DND5E?.activityTypes?.[type]?.label;
  return label ? game.i18n.localize(label) : type;
}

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
    /** Lot 4 — the readings asked for in this window, by item uuid. Read on demand, never by opening the window. */
    this.readings = new Map();
  }

  static DEFAULT_OPTIONS = {
    classes: ["dhb-creator", "dhb-verdict", "das-themed"],
    window: { icon: "fa-solid fa-magnifying-glass", resizable: true, title: "DHB.Verdict.Titre" },
    position: { width: 560, height: 560 },
    actions: { item: VerdictWindow.#onItem, back: VerdictWindow.#onBack, sheet: VerdictWindow.#onSheet, read: VerdictWindow.#onRead, draft: VerdictWindow.#onDraft, ...REQUEST_ACTIONS }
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
    root.innerHTML = `<div class="dhb-step">${item ? this.#itemView(item) : this.#actorView()}
      <p class="dhb-hint dhb-verdict-caveat"><i class="fa-solid fa-circle-info"></i> ${escape(loc("Verdict.Reserve"))}</p></div>`;
    return root;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  _onFirstRender() {
    // "This already exists" under the reading: a match becomes the model of a creation.
    bindExisting(this.element, { onModel: doc => Creator.openFromItem(doc) });
  }

  #status(view) {
    return `<p class="dhb-verdict-status dhb-verdict-${view.status}">${escape(loc(`Verdict.Statut.${view.status}`))}</p>`;
  }

  #itemView(item) {
    const view = describeVerdict(verdictOf(item), CONTEXT);
    if ( !view ) return `<p class="dhb-warn">${escape(loc("Verdict.MoteurAncien"))}</p>`;
    const back = (this.subject.documentName === "Actor")
      ? `<button type="button" class="dhb-icon" data-action="back" title="${escape(loc("Verdict.Retour"))}"><i class="fa-solid fa-arrow-left"></i></button>` : "";
    const identifier = view.identifier
      ? `<code>${escape(view.identifier)}</code>${view.identifierFrom
        ? ` <span class="dhb-hint">${escape(loc(`Verdict.De.${view.identifierFrom}`, { alias: view.alias ?? "" }))}</span>` : ""}`
      : escape(loc("Verdict.SansIdentifiant"));
    // Rules written for an activity or an effect this item lacks: named, with who wrote them.
    const unresolved = view.unresolved.map(u => `<li>${escape(loc("Verdict.NonResolu", { key: u.key, selector: u.selector, origin: originLabel(u) }))}</li>`).join("");
    const notes = view.notes.map(code => `<p class="dhb-warn">${escape(loc(`Verdict.Note.${code}`))}</p>`).join("");
    const origins = view.origins.map(origin => `<div class="dhb-recipe">
        <h4>${escape(originLabel(origin))}</h4>
        <p class="dhb-ids">${origin.keys.map(k => `<code class="${k.redundant ? "dhb-verdict-redundant" : ""}"${k.redundant
          ? ` title="${escape(loc("Verdict.Redondant"))}"` : ""}>${escape(k.key)}</code>`).join("")}</p>
      </div>`).join("");
    const activities = view.activities.length
      ? view.activities.map(a => `${escape(activityLabel(a.type))} × ${a.count}`).join(", ") : escape(loc("Verdict.AucuneActivite"));
    return `<header class="dhb-verdict-head">${back}<h3>${escape(item.name)}</h3>
        <button type="button" class="dhb-icon" data-action="sheet" title="${escape(loc("Verdict.OuvrirFiche"))}"><i class="fa-solid fa-up-right-from-square"></i></button></header>
      <p>${escape(loc("Verdict.Identifiant"))} ${identifier}</p>
      ${this.#status(view)}
      ${notes}
      ${unresolved ? `<ul class="dhb-reasons">${unresolved}</ul>` : ""}
      ${origins ? `<h4>${escape(loc("Verdict.Regles"))}</h4>${origins}` : ""}
      <h4>${escape(loc("Verdict.Donnees"))}</h4>
      <p>${activities}${view.effects ? ` · ${escape(loc("Verdict.Effets", { count: view.effects }))}` : ""}</p>
      ${this.#readingView(item)}
      ${requestBlock(this, item)}`;
  }

  /** Lot 4: what the item's text asks for, once the GM asked to read it; and the flag of a text changed since its draft. */
  #readingView(item) {
    if ( !readerSupported() ) return "";
    const read = this.readings.get(item.uuid);
    const creation = creationIdOf(item);
    const changed = (creation && sourceTextChanged(creation, item)) ? `<p class="dhb-warn"><i class="fa-solid fa-file-pen"></i> ${escape(loc("Lecture.TexteChange"))}</p>` : "";
    const buttons = `<div class="dhb-reading-buttons">
        <button type="button" data-action="read"><i class="fa-solid fa-book-open-reader"></i> ${escape(loc(read ? "Lecture.Relire" : "Lecture.Lire"))}</button>
        ${read ? `<button type="button" data-action="draft"><i class="fa-solid fa-flask"></i> ${escape(loc("Lecture.Brouillon"))}</button>` : ""}
      </div>`;
    // Once read: the same name elsewhere (an official module's version may already be automated), this item left out.
    let existing = "";
    if ( read ) {
      const { hits } = lookUp({ name: item.name, documentName: "Item", types: [item.type], exclude: [item.uuid] });
      if ( hits.length ) withVerdicts(hits).then(done => { if ( done && this.rendered ) this.render(); });
      existing = existingBlock(hits, { creating: false });
    }
    return `<section class="dhb-reading-entry">${changed}${buttons}${existing}
      ${read ? draftPanel(read.draft, { status: read.status, source: read.source }) : `<p class="dhb-hint">${escape(loc("Lecture.LireAide"))}</p>`}</section>`;
  }

  #actorView() {
    const items = Array.from(this.subject?.items ?? []);
    const { counts, rows } = summarizeActor(items.map(item => ({ id: item.id, name: item.name, verdict: verdictOf(item) })), CONTEXT);
    const lines = rows.map(({ id, name, view }) => `<tr class="dhb-verdict-row" data-action="item" data-item="${escape(id)}">
        <td>${escape(name)}</td>
        <td class="dhb-verdict-${view.status}">${escape(loc(`Verdict.Court.${view.status}`))}</td>
        <td class="dhb-hint">${escape(view.origins.map(originLabel).join(", "))}</td>
      </tr>`).join("");
    return `<h3>${escape(this.subject?.name ?? "")}</h3>
      <p>${escape(loc("Verdict.Compte", { rules: counts.rules, data: counts.data, none: counts.none }))}</p>
      ${lines ? `<table class="dhb-summary dhb-verdict-table"><thead><tr><th>${escape(loc("Verdict.Colonne.Objet"))}</th>
        <th>${escape(loc("Verdict.Colonne.Statut"))}</th><th>${escape(loc("Verdict.Colonne.Origine"))}</th></tr></thead><tbody>${lines}</tbody></table>`
        : `<p>${escape(loc("Verdict.RienAListe"))}</p>`}`;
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
    this.render();
  }

  /** Opens the draft in the creator: the creation this item carries, or a new one with this item as its model. */
  static #onDraft() {
    const item = this.#item;
    if ( !item ) return;
    const creation = creationIdOf(item);
    return creation ? Creator.open(creation, { read: true }) : Creator.openFromItem(item, { read: true });
  }

  static #onSheet() {
    this.#item?.sheet?.render({ force: true });
  }
}
