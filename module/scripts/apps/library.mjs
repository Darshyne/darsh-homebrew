/**
 * The library: the workshop's home (GM only). Everything Homebrew holds or manages in this world — creations, items brought by
 * imported packs, actors of the world carrying them — as a grid of cards or a compact list, built to sit beside dnd5e's own
 * compendium browser (its sidebar, its `items-list` / `card` / `gold-icon` / `name-stacked` bricks, the system's variables).
 *
 * Searching and filtering never redraw: every row is drawn once, a typed word or a ticked box hides what does not answer
 * (`#applyFilters`). Sorting, grouping and the layout redraw from the rows already gathered. The rows are gathered again only
 * when something they show changes (a setting of the workshop, an item, an actor).
 *
 * All the logic is in core/library.mjs and runtime/library.mjs; here, only drawing and clicks.
 */
import { MODULE_ID, loc, escape, log } from "../shared.mjs";
import { searchWords } from "../core/creations.mjs";
import { LIBRARY_KINDS, LIBRARY_STATES, LIBRARY_SORTS, LIBRARY_GROUPS, normalizePrefs, sortRows, groupRows, rowMatches, countRows } from "../core/library.mjs";
import { collectLibrary, checkTexts, duplicateCreation, exportCreation, exportCondition, exportPack, kindLabel } from "../runtime/library.mjs";
import { removeCreation } from "../runtime/workshop.mjs";
import { download } from "../runtime/packs.mjs";
import { creationOf, LIBRARY_SETTING } from "../adapter/store.mjs";
import * as engine from "../adapter/engine.mjs";
import { Creator } from "./creator.mjs";
import { ConditionCreator, confirmRemoveCondition } from "./condition-creator.mjs";
import { CreatureReview } from "./creature-review.mjs";
import { PacksManager } from "./packs.mjs";
import { PasteWindow } from "./paste.mjs";
import { VerdictWindow } from "./verdict.mjs";

const { ApplicationV2, DialogV2 } = foundry.applications.api;

/** Icons of the kinds (Font Awesome, Foundry's own), and of the states. */
const KIND_ICONS = { spell: "fa-wand-sparkles", feature: "fa-star", weapon: "fa-khanda", equipment: "fa-shield-halved",
  consumable: "fa-flask-vial", otherItem: "fa-box", creature: "fa-dragon", actor: "fa-user", condition: "fa-heart-pulse" };
const STATE_ICONS = { error: "fa-circle-xmark", orphan: "fa-link-slash", textChanged: "fa-file-pen", unknown: "fa-circle-question",
  inactive: "fa-power-off", partial: "fa-circle-half-stroke", empty: "fa-circle-dashed", valid: "fa-circle-check" };

/** A short date, as the GM's language writes it. */
const dateOf = time => (time ? new Date(time).toLocaleDateString(game.i18n.lang, { year: "numeric", month: "short", day: "numeric" }) : "");

/**
 * Asks before removing a creation: its rules leave DAS · Core, and its item the compendium when the box stays ticked (the same
 * choice the creator offers). @returns {Promise<boolean>} removed
 */
export async function confirmRemoveCreation(identifier) {
  const creation = creationOf(identifier);
  if ( !creation ) return false;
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
  if ( !answer ) return false;
  await removeCreation(identifier, answer);
  ui.notifications.info(loc(answer.deleteItem ? "Supprimer.FaitObjet" : "Supprimer.Fait", { name: creation.name }));
  return true;
}

export class LibraryWindow extends ApplicationV2 {
  constructor(options={}) {
    super(options);
    /** Gathered rows (null: to gather), the imported packs, the creations found with a changed text. */
    this.data = null;
    this.textChanged = {};
    this.query = "";
    this.prefs = normalizePrefs(game.settings.get(MODULE_ID, LIBRARY_SETTING));
    this.hooks = [];
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-library`,
    classes: ["dhb-library", "das-themed"],
    window: { icon: "fa-solid fa-book-open", resizable: true, minimizable: true, title: "DHB.Bibliotheque.Titre" },
    position: { width: 960, height: 720 },
    actions: {
      openRow: LibraryWindow.#onOpenRow,
      automation: LibraryWindow.#onAutomation,
      sheet: LibraryWindow.#onSheet,
      verdict: LibraryWindow.#onVerdict,
      duplicate: LibraryWindow.#onDuplicate,
      exportRow: LibraryWindow.#onExport,
      remove: LibraryWindow.#onRemove,
      packs: () => PacksManager.open(),
      create: () => Creator.open(),
      createCondition: () => ConditionCreator.open(),
      paste: () => PasteWindow.open(),
      layout: LibraryWindow.#onLayout,
      direction: LibraryWindow.#onDirection,
      clearSearch: LibraryWindow.#onClearSearch,
      clearFilters: LibraryWindow.#onClearFilters
    }
  };

  /** Opens the library (brought to the front when already open). */
  static open() {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    const open = foundry.applications.instances.get(`${MODULE_ID}-library`);
    if ( open ) { open.bringToFront(); return open; }
    return new LibraryWindow().render({ force: true });
  }

  /** Gathers the rows again at the next drawing (something they show changed). */
  invalidate() {
    this.data = null;
    clearTimeout(this._redraw);
    this._redraw = setTimeout(() => { if ( this.rendered ) this.render(); }, 150);
  }

  /* ------------------------------------------------------------------ */

  async _prepareContext() {
    if ( !this.data ) {
      this.data = await collectLibrary({ textChanged: this.textChanged });
      log.info(`library: ${this.data.rows.length} row(s), index ${this.data.timing.index} ms, rows ${this.data.timing.rows} ms`);
    }
    return this.data;
  }

  async _renderHTML(context) {
    const t = performance.now();
    const root = document.createElement("div");
    root.className = "dhb-library-body";
    root.innerHTML = `${this.#sidebar(context)}<section class="dhb-lib-results">${this.#results(context)}</section>${this.#footer()}`;
    this.drawMs = Math.round(performance.now() - t);
    return root;
  }

  _replaceHTML(result, content) {
    // Drawn again (a change elsewhere, a new order): the results keep where the GM had scrolled.
    this.scrollTop = content.querySelector(".dhb-lib-results")?.scrollTop ?? 0;
    content.replaceChildren(result);
  }

  _onFirstRender() {
    this.element.addEventListener("input", event => {
      if ( !event.target.classList.contains("dhb-lib-search") ) return;
      this.query = event.target.value;
      this.#applyFilters();
    });
    this.element.addEventListener("change", event => this.#onChange(event));
    this.element.addEventListener("dragstart", event => this.#onDragStart(event));
    // What the rows show: the workshop's settings, items (its compendium, the world, the actors) and actors.
    const watch = (hook, fn) => this.hooks.push([hook, Hooks.on(hook, fn)]);
    watch("updateSetting", setting => { if ( setting.key?.startsWith(`${MODULE_ID}.`) && !setting.key.endsWith(LIBRARY_SETTING) ) this.invalidate(); });
    // Only what a row shows: an item or actor added or removed, renamed, a new image or identifier, an item of the workshop's compendium.
    for ( const hook of ["createItem", "deleteItem", "createActor", "deleteActor"] ) watch(hook, () => this.invalidate());
    const shown = changes => !!changes && (("name" in changes) || ("img" in changes) || (changes.system?.identifier !== undefined)
      || (changes.flags?.[MODULE_ID] !== undefined));
    watch("updateItem", (item, changes) => { if ( item.pack || shown(changes) ) this.invalidate(); });
    watch("updateActor", (actor, changes) => { if ( shown(changes) ) this.invalidate(); });
    setTimeout(() => this.element?.querySelector(".dhb-lib-search")?.focus({ preventScroll: true }), 50);
    // The one check that needs documents, after the rows are on screen: only creations whose text was read.
    checkTexts().then(found => {
      if ( !Object.keys(found).length ) return;
      this.textChanged = found;
      this.invalidate();
    }).catch(err => log.error(err));
  }

  _onRender() {
    this.#applyFilters();
    const results = this.element.querySelector(".dhb-lib-results");
    if ( results && this.scrollTop ) results.scrollTop = this.scrollTop;
  }

  _onClose(options) {
    for ( const [hook, id] of this.hooks ) Hooks.off(hook, id);
    this.hooks = [];
    clearTimeout(this._redraw);
    super._onClose(options);
  }

  /* ------------------------------------------------------------------ */

  #sidebar({ rows }) {
    const counts = countRows(rows);
    const p = this.prefs;
    const box = (filter, value, label, icon, n) => `<label class="dhb-lib-filter" ${n ? "" : "hidden"}>
      <input type="checkbox" data-filter="${filter}" value="${value}" ${p[filter].includes(value) ? "checked" : ""}>
      <i class="fa-solid ${icon}" inert></i><span>${escape(label)}</span><span class="dhb-lib-n">${n ?? 0}</span></label>`;
    const kinds = LIBRARY_KINDS.map(k => box("kinds", k, kindLabel(k), KIND_ICONS[k], counts.kinds[k])).join("");
    const states = LIBRARY_STATES.map(s => box("states", s, loc(`Bibliotheque.Etat.${s}`), STATE_ICONS[s], counts.states[s])).join("");
    const select = (pref, values, prefix) => `<select data-pref="${pref}">${values.map(v =>
      `<option value="${v}" ${p[pref] === v ? "selected" : ""}>${escape(loc(`${prefix}.${v}`))}</option>`).join("")}</select>`;
    const layout = v => `<button type="button" class="dhb-lib-layout ${p.layout === v ? "active" : ""}" data-action="layout" data-layout="${v}"
      aria-pressed="${p.layout === v}" data-tooltip="${escape(loc(`Bibliotheque.Vue.${v}`))}" aria-label="${escape(loc(`Bibliotheque.Vue.${v}`))}">
      <i class="fa-solid ${v === "grid" ? "fa-grip" : "fa-list"}" inert></i></button>`;
    return `<aside class="dhb-lib-sidebar">
      <search class="dhb-lib-searchbox">
        <i class="fa-solid fa-magnifying-glass" inert></i>
        <input type="search" class="dhb-lib-search" value="${escape(this.query)}" placeholder="${escape(loc("Bibliotheque.Chercher"))}"
          aria-label="${escape(loc("Bibliotheque.Chercher"))}">
        <button type="button" class="dhb-lib-clear" data-action="clearSearch" aria-label="${escape(loc("Bibliotheque.Effacer"))}"><i class="fa-solid fa-xmark" inert></i></button>
      </search>
      <div class="dhb-lib-view">
        <div class="dhb-lib-layouts">${layout("grid")}${layout("list")}</div>
      </div>
      <div class="dhb-lib-order">
        <label><span>${escape(loc("Bibliotheque.Trier"))}</span>${select("sort", LIBRARY_SORTS, "Bibliotheque.Tri")}
          <button type="button" class="dhb-lib-dir" data-action="direction" data-tooltip="${escape(loc(`Bibliotheque.Sens.${p.dir}`))}"
            aria-label="${escape(loc(`Bibliotheque.Sens.${p.dir}`))}"><i class="fa-solid ${p.dir === "asc" ? "fa-arrow-down-short-wide" : "fa-arrow-down-wide-short"}" inert></i></button></label>
        <label><span>${escape(loc("Bibliotheque.Grouper"))}</span>${select("group", LIBRARY_GROUPS, "Bibliotheque.Groupe")}</label>
      </div>
      <fieldset class="dhb-lib-filters"><legend>${escape(loc("Bibliotheque.Genres"))}</legend>${kinds}</fieldset>
      <fieldset class="dhb-lib-filters"><legend>${escape(loc("Bibliotheque.Etats"))}</legend>${states}</fieldset>
      <button type="button" class="dhb-lib-reset" data-action="clearFilters"><i class="fa-solid fa-filter-circle-xmark" inert></i> ${escape(loc("Bibliotheque.ToutVoir"))}</button>
    </aside>`;
  }

  #results({ rows, packs }) {
    if ( !rows.length && !packs.length ) {
      return `<div class="dhb-lib-empty"><i class="fa-solid fa-book-open" inert></i><h3>${escape(loc("Bibliotheque.Vide"))}</h3>
        <p>${escape(loc("Bibliotheque.VideAide"))}</p>
        <div class="dhb-lib-empty-actions">
          <button type="button" data-action="create"><i class="fa-solid fa-flask" inert></i> ${escape(loc("Bibliotheque.Creer"))}</button>
          <button type="button" data-action="paste"><i class="fa-solid fa-paste" inert></i> ${escape(loc("Bibliotheque.Coller"))}</button>
          <button type="button" data-action="packs"><i class="fa-solid fa-box-open" inert></i> ${escape(loc("Bibliotheque.Paquets"))}</button></div></div>`;
    }
    const p = this.prefs;
    const sorted = sortRows(rows, p.sort, p.dir);
    // Grouped by origin, a pack without items still shows (its rules automate items from elsewhere).
    const extra = (p.group === "origin") ? packs.map(pk => `pack:${pk.id}`) : [];
    const groups = groupRows(sorted, p.group, { extra });
    const byKey = new Map(packs.map(pk => [`pack:${pk.id}`, pk]));
    return groups.map(g => this.#group(g, byKey.get(g.key))).join("")
      + `<p class="dhb-lib-none" hidden><i class="fa-solid fa-filter" inert></i> ${escape(loc("Bibliotheque.Rien"))}</p>`;
  }

  /** A group: dnd5e's `items-section card`, its header, then cards (grid) or rows (list). */
  #group({ key, rows }, pack) {
    const title = this.#groupTitle(key, pack);
    const packLine = pack ? `<span class="dhb-lib-packline">${escape(loc("Bibliotheque.PaquetLigne", { version: pack.version, rules: pack.ruleCount, items: pack.itemCount }))}
      · <span class="dhb-lib-state dhb-state-${pack.enabled && pack.active ? (pack.warnings.length ? "partial" : "valid") : "inactive"}">${escape(loc(
        `Paquet.Statut.${!pack.enabled ? "off" : (pack.active ? "on" : "blocked")}`))}</span></span>` : "";
    const empty = (pack && !rows.length) ? `<p class="dhb-lib-packnote">${escape(loc("Bibliotheque.PaquetSansObjet"))}
      <button type="button" class="dhb-lib-link" data-action="packs">${escape(loc("Bibliotheque.Paquets"))}</button></p>` : "";
    if ( this.prefs.layout === "list" ) {
      return `<section class="items-list dhb-lib-group" data-group="${escape(key)}" ${pack && !rows.length ? "data-keep" : ""}><div class="items-section card">
        <div class="items-header header">
          <h3 class="item-name">${title} <span class="dhb-lib-gcount"></span>${packLine}</h3>
          <div class="item-header dhb-col-origin">${escape(loc("Bibliotheque.Colonne.Origine"))}</div>
          <div class="item-header dhb-col-state">${escape(loc("Bibliotheque.Colonne.Etat"))}</div>
          <div class="item-header dhb-col-auto">${escape(loc("Bibliotheque.Colonne.Automatisations"))}</div>
          <div class="item-header dhb-col-date">${escape(loc("Bibliotheque.Colonne.Date"))}</div>
          <div class="item-header dhb-col-controls"></div>
        </div>
        ${empty}<ol class="item-list unlist">${rows.map(r => this.#listRow(r)).join("")}</ol></div></section>`;
    }
    return `<section class="dhb-lib-group card" data-group="${escape(key)}" ${pack && !rows.length ? "data-keep" : ""}>
      <header class="header"><h3>${title} <span class="dhb-lib-gcount"></span></h3>${packLine}</header>
      ${empty}<div class="dhb-lib-grid">${rows.map(r => this.#card(r)).join("")}</div></section>`;
  }

  #groupTitle(key, pack) {
    if ( key === "all" ) return escape(loc("Bibliotheque.Tout"));
    if ( this.prefs.group === "kind" ) return `<i class="fa-solid ${KIND_ICONS[key]}" inert></i> ${escape(kindLabel(key))}`;
    if ( key.startsWith("pack:") ) return `<i class="fa-solid fa-box-open" inert></i> ${escape(pack?.title ?? key.slice(5))}`;
    return `<i class="fa-solid ${key === "creation" ? "fa-flask" : "fa-earth-europe"}" inert></i> ${escape(loc(`Bibliotheque.Origine.${key}`))}`;
  }

  /** What a row says under its name: its kind, its identifier. */
  #subtitle(r) {
    return [kindLabel(r.kind), r.identifier].filter(Boolean).map(escape).join(" · ");
  }

  #origin(r) {
    if ( r.origin === "pack" ) return `<i class="fa-solid fa-box-open" inert></i> ${escape(r.originTitle ?? r.originId)}`;
    return `<i class="fa-solid ${r.origin === "creation" ? "fa-flask" : "fa-earth-europe"}" inert></i> ${escape(loc(`Bibliotheque.Origine.${r.origin}`))}`;
  }

  #state(r) {
    const hint = r.errors.length ? r.errors.join(" ; ") : loc(`Bibliotheque.EtatAide.${r.state}`);
    return `<span class="dhb-lib-state dhb-state-${r.state}" data-tooltip="${escape(hint)}"><i class="fa-solid ${STATE_ICONS[r.state]}" inert></i>
      ${escape(loc(`Bibliotheque.Etat.${r.state}`))}</span>`;
  }

  /** The numbers a row carries: automations, copies (or, for an actor, the managed items it carries). */
  #numbers(r) {
    const out = [];
    if ( r.condition ) {
      out.push(`<span data-tooltip="${escape(loc("Bibliotheque.PorteursAide"))}"><i class="fa-solid fa-users" inert></i> ${escape(loc("Bibliotheque.Porteurs", { n: r.count }))}</span>`);
      if ( r.automations ) out.push(`<span data-tooltip="${escape(r.recipes.join(", "))}"><i class="fa-solid fa-gears" inert></i> ${escape(loc("Bibliotheque.CiteePar", { n: r.automations }))}</span>`);
      return out.join("");
    }
    if ( r.document === "Actor" ) out.push(`<span data-tooltip="${escape(loc("Bibliotheque.PorteAide"))}"><i class="fa-solid fa-suitcase" inert></i> ${escape(loc("Bibliotheque.Porte", { n: r.count }))}</span>`);
    else out.push(`<span data-tooltip="${escape(r.recipes.join(", ") || loc("Bibliotheque.AutomatisationsAide"))}"><i class="fa-solid fa-gears" inert></i> ${escape(loc("Bibliotheque.Automatisations", { n: r.automations }))}</span>`);
    const copies = r.copies.items + r.copies.actors;
    if ( copies ) out.push(`<span data-tooltip="${escape(loc("Bibliotheque.CopiesAide", { items: r.copies.items, actors: r.copies.actors }))}"><i class="fa-solid fa-clone" inert></i> ${escape(loc("Bibliotheque.Copies", { n: copies }))}</span>`);
    return out.join("");
  }

  /** The actions a row offers, by origin. */
  #actions(r) {
    const btn = (action, icon, key) => `<button type="button" class="dhb-lib-act" data-action="${action}" data-tooltip="${escape(loc(key))}"
      aria-label="${escape(loc(key))}"><i class="fa-solid ${icon}" inert></i></button>`;
    const live = r.state !== "orphan";
    const out = [];
    // A creature: its features and their automations (the creature window), its sheet, the Homebrew view of its items.
    if ( r.creature ) {
      out.push(btn("automation", "fa-flask", "Bibliotheque.Action.Automatisation"));
      if ( live && r.uuid ) out.push(btn("sheet", "fa-file-lines", "Bibliotheque.Action.Fiche"));
      if ( live && r.uuid && engine.verdictSupported() ) out.push(btn("verdict", "fa-magnifying-glass", "Bibliotheque.Action.Verdict"));
      return out.join("");
    }
    // A custom condition: its window, its export, its removal (the world's own); a pack's is managed with its pack.
    if ( r.condition ) {
      if ( r.origin === "creation" ) out.push(btn("openRow", "fa-heart-pulse", "Bibliotheque.Action.Etat"), btn("exportRow", "fa-file-export", "Bibliotheque.Action.Exporter"),
        btn("remove", "fa-trash", "Bibliotheque.Action.Retirer"));
      else out.push(btn("exportRow", "fa-file-export", "Bibliotheque.Action.ExporterPaquet"), btn("packs", "fa-box-open", "Bibliotheque.Action.Paquets"));
      return out.join("");
    }
    if ( r.origin === "creation" ) out.push(btn("automation", "fa-flask", "Bibliotheque.Action.Automatisation"));
    if ( live && r.uuid ) out.push(btn("sheet", "fa-file-lines", "Bibliotheque.Action.Fiche"));
    if ( live && r.uuid && engine.verdictSupported() ) out.push(btn("verdict", "fa-magnifying-glass", "Bibliotheque.Action.Verdict"));
    if ( (r.origin === "creation") && live ) out.push(btn("duplicate", "fa-copy", "Bibliotheque.Action.Dupliquer"));
    if ( r.origin !== "world" ) out.push(btn("exportRow", "fa-file-export", r.origin === "pack" ? "Bibliotheque.Action.ExporterPaquet" : "Bibliotheque.Action.Exporter"));
    if ( r.origin === "pack" ) out.push(btn("packs", "fa-box-open", "Bibliotheque.Action.Paquets"));
    if ( r.origin === "creation" ) out.push(btn("remove", "fa-trash", "Bibliotheque.Action.Retirer"));
    return out.join("");
  }

  #img(r, cls) {
    const fallback = r.document === "Actor" ? "icons/svg/mystery-man.svg" : r.condition ? "icons/svg/aura.svg" : "icons/svg/item-bag.svg";
    return `<img class="${cls} gold-icon" loading="lazy" src="${escape(r.img || fallback)}" alt="" draggable="false">`;
  }

  #card(r) {
    return `<article class="dhb-lib-card dhb-state-${r.state}" data-key="${escape(r.key)}" ${r.uuid && r.state !== "orphan" ? `draggable="true"` : ""}>
      <div class="dhb-lib-card-head" role="button" data-action="openRow">
        ${this.#img(r, "dhb-lib-img")}
        <div class="name-stacked"><span class="title">${escape(r.name)}</span><span class="subtitle">${this.#subtitle(r)}</span></div>
      </div>
      <div class="dhb-lib-card-tags"><span class="dhb-lib-origin">${this.#origin(r)}</span>${this.#state(r)}</div>
      <div class="dhb-lib-card-foot"><span class="dhb-lib-numbers">${this.#numbers(r)}</span>
        <span class="dhb-lib-date">${escape(dateOf(r.updated))}</span></div>
      <div class="dhb-lib-actions">${this.#actions(r)}</div>
    </article>`;
  }

  #listRow(r) {
    return `<li class="item dhb-lib-row dhb-state-${r.state}" data-key="${escape(r.key)}" ${r.uuid && r.state !== "orphan" ? `draggable="true"` : ""}>
      <div class="item-row">
        <div class="item-name rollable" role="button" data-action="openRow">
          ${this.#img(r, "item-image")}
          <div class="name name-stacked"><span class="title">${escape(r.name)}</span><span class="subtitle">${this.#subtitle(r)}</span></div>
        </div>
        <div class="item-detail dhb-col-origin"><span class="condensed">${this.#origin(r)}</span></div>
        <div class="item-detail dhb-col-state">${this.#state(r)}</div>
        <div class="item-detail dhb-col-auto dhb-lib-numbers">${this.#numbers(r)}</div>
        <div class="item-detail dhb-col-date"><span class="condensed">${escape(dateOf(r.updated))}</span></div>
        <div class="item-detail dhb-col-controls dhb-lib-actions">${this.#actions(r)}</div>
      </div>
    </li>`;
  }

  #footer() {
    const btn = (action, icon, key) => `<button type="button" data-action="${action}"><i class="fa-solid ${icon}" inert></i> ${escape(loc(key))}</button>`;
    return `<footer class="dhb-lib-footer"><span class="dhb-lib-count"></span>
      <span class="dhb-lib-buttons">${btn("create", "fa-flask", "Bibliotheque.Creer")}${engine.statusesSupported() ? btn("createCondition", "fa-heart-pulse", "Bibliotheque.CreerEtat") : ""}${btn("paste", "fa-paste", "Bibliotheque.Coller")}${btn("packs", "fa-box-open", "Bibliotheque.Paquets")}</span></footer>`;
  }

  /** Hides what does not answer the search and the filters; counts what stays. No redrawing. */
  #applyFilters() {
    if ( !this.element || !this.data ) return;
    const rows = this.data.rows;
    const byKey = new Map(rows.map(r => [r.key, r]));
    const filters = { words: searchWords(this.query), kinds: this.prefs.kinds, states: this.prefs.states };
    let shown = 0;
    for ( const el of this.element.querySelectorAll("[data-key]") ) {
      const ok = rowMatches(byKey.get(el.dataset.key), filters);
      el.hidden = !ok;
      if ( ok ) shown++;
    }
    const filtering = !!(filters.words.length || filters.kinds.length || filters.states.length);
    for ( const group of this.element.querySelectorAll("[data-group]") ) {
      const n = group.querySelectorAll("[data-key]:not([hidden])").length;
      group.hidden = !n && (filtering || !group.hasAttribute("data-keep"));
      const count = group.querySelector(".dhb-lib-gcount");
      if ( count ) count.textContent = `(${n})`;
    }
    const none = this.element.querySelector(".dhb-lib-none");
    if ( none ) none.hidden = !!shown || !rows.length;
    const c = countRows(rows);
    const line = this.element.querySelector(".dhb-lib-count");
    if ( line ) line.innerHTML = escape(loc(filtering ? "Bibliotheque.CompteFiltre" : "Bibliotheque.Compte", { shown, total: c.total,
      creations: c.origins.creation ?? 0, packs: c.origins.pack ?? 0, actors: c.origins.world ?? 0 }));
    this.shown = shown;
  }

  async #savePrefs() {
    try { await game.settings.set(MODULE_ID, LIBRARY_SETTING, this.prefs); }
    catch(err) { log.warn("library preferences not saved", err); }
  }

  #onChange(event) {
    const el = event.target;
    if ( el.dataset.filter ) {
      const list = new Set(this.prefs[el.dataset.filter]);
      if ( el.checked ) list.add(el.value); else list.delete(el.value);
      this.prefs[el.dataset.filter] = [...list];
      this.#applyFilters();
      this.#savePrefs();
    }
    else if ( el.dataset.pref ) {
      this.prefs[el.dataset.pref] = el.value;
      this.#savePrefs();
      this.render();
    }
  }

  #onDragStart(event) {
    const el = event.target.closest?.("[data-key]");
    const row = el ? this.data?.rows.find(r => r.key === el.dataset.key) : null;
    if ( !row?.uuid ) return;
    event.dataTransfer.setData("text/plain", JSON.stringify({ type: row.document, uuid: row.uuid }));
  }

  /** The row of the element clicked. */
  rowOf(target) {
    const key = target.closest("[data-key]")?.dataset.key;
    return key ? this.data?.rows.find(r => r.key === key) ?? null : null;
  }

  /* ------------------------------------------------------------------ */

  static #onOpenRow(event, target) {
    const row = this.rowOf(target);
    if ( !row ) return;
    if ( row.creature ) return CreatureReview.manage(row.identifier);
    if ( row.condition ) return (row.origin === "creation") ? ConditionCreator.open(row.identifier) : PacksManager.open();
    if ( row.origin === "creation" ) return Creator.open(row.identifier);
    return LibraryWindow.#openSheet(row);
  }

  static #onAutomation(event, target) {
    const row = this.rowOf(target);
    if ( row?.creature ) return CreatureReview.manage(row.identifier);
    if ( row?.identifier ) Creator.open(row.identifier);
  }

  static async #openSheet(row) {
    const doc = row?.uuid ? await fromUuid(row.uuid) : null;
    if ( !doc ) return ui.notifications.warn(loc("Bibliotheque.Introuvable", { name: row?.name ?? "" }));
    return doc.sheet.render({ force: true });
  }

  static #onSheet(event, target) {
    return LibraryWindow.#openSheet(this.rowOf(target));
  }

  static async #onVerdict(event, target) {
    const row = this.rowOf(target);
    const doc = row?.uuid ? await fromUuid(row.uuid) : null;
    if ( doc ) VerdictWindow.open(doc);
  }

  static async #onDuplicate(event, target) {
    const row = this.rowOf(target);
    if ( row?.origin !== "creation" ) return;
    target.disabled = true;
    try {
      const { identifier } = await duplicateCreation(row.identifier);
      ui.notifications.info(loc("Bibliotheque.Duplique", { name: row.name, id: identifier }));
    } catch(err) {
      log.error(err);
      ui.notifications.error(err.message);
    } finally {
      target.disabled = false;
    }
  }

  static async #onExport(event, target) {
    const row = this.rowOf(target);
    if ( !row ) return;
    const file = (row.origin === "pack") ? await exportPack(row.originId)
      : row.condition ? await exportCondition(row.identifier) : await exportCreation(row.identifier);
    if ( !file ) return;
    if ( !row.condition && file.skipped && Object.keys(file.skipped).length ) return ui.notifications.warn(loc("Bibliotheque.ExportVide", { name: row.name }));
    download(file);
  }

  static async #onRemove(event, target) {
    const row = this.rowOf(target);
    if ( row?.condition ) { if ( row.origin === "creation" ) await confirmRemoveCondition(row.identifier); return; }
    if ( row?.origin === "creation" ) await confirmRemoveCreation(row.identifier);
  }

  static #onLayout(event, target) {
    this.prefs.layout = target.dataset.layout;
    this.#savePrefs();
    this.render();
  }

  static #onDirection() {
    this.prefs.dir = (this.prefs.dir === "asc") ? "desc" : "asc";
    this.#savePrefs();
    this.render();
  }

  static #onClearSearch() {
    this.query = "";
    const input = this.element.querySelector(".dhb-lib-search");
    if ( input ) { input.value = ""; input.focus(); }
    this.#applyFilters();
  }

  static #onClearFilters() {
    this.query = "";
    this.prefs.kinds = [];
    this.prefs.states = [];
    this.#savePrefs();
    this.render();
  }
}
