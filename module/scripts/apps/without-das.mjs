/**
 * "Items without DAS", GM only: the world's list of spells, features and items DAS leaves alone (DAS · Core's `api.vanilla`
 * list) — see it, search it, add to it (a search over the world and its compendiums, or an item dropped), take off it.
 * All the logic is in runtime/without-das.mjs; here, only the display and the clicks.
 */
import { MODULE_ID, loc, escape } from "../shared.mjs";
import { WITHOUT_DAS_HOOK } from "../adapter/engine.mjs";
import * as withoutDas from "../runtime/without-das.mjs";

const { ApplicationV2 } = foundry.applications.api;
const ID = `${MODULE_ID}-without-das`;

export class WithoutDasWindow extends ApplicationV2 {
  constructor(options={}) {
    super(options);
    this.query = "";
    this.hook = null;
  }

  static DEFAULT_OPTIONS = {
    id: ID,
    classes: ["dhb-creator", "dhb-without-das", "das-themed"],
    window: { icon: "fa-solid fa-ban", resizable: true, title: "DHB.SansDas.Titre" },
    position: { width: 560, height: 620 },
    actions: { add: WithoutDasWindow.#onAdd, remove: WithoutDasWindow.#onRemove, sheet: WithoutDasWindow.#onSheet }
  };

  static open() {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    if ( !withoutDas.supported() ) return ui.notifications.warn(loc("SansDas.MoteurAncien"));
    const open = foundry.applications.instances.get(ID);
    if ( open ) { open.bringToFront(); return open; }
    return new WithoutDasWindow().render({ force: true });
  }

  async _renderHTML() {
    const root = document.createElement("div");
    root.className = "dhb-body";
    root.innerHTML = `<div class="dhb-step">
        <p>${escape(loc("SansDas.Intro"))}</p>
        <p class="dhb-hint">${escape(loc("SansDas.Difference"))}</p>
        <input type="search" class="dhb-without-das-search" name="query" value="${escape(this.query)}" autocomplete="off"
          placeholder="${escape(loc("SansDas.Chercher"))}" aria-label="${escape(loc("SansDas.Chercher"))}">
        <div class="dhb-without-das-lists" data-lists>${this.#lists()}</div>
        <p class="dhb-drop dhb-without-das-drop"><i class="fa-solid fa-hand-pointer"></i> ${escape(loc("SansDas.Depot"))}</p>
      </div>`;
    return root;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  /** A row: picture, name, where it comes from or its identifier, its one button. */
  #row({ img, name, sub, uuid, action, target, label, icon }) {
    const open = uuid ? `<button type="button" class="dhb-link" data-action="sheet" data-uuid="${escape(uuid)}" data-tooltip="${escape(loc("Verdict.OuvrirFiche"))}">${escape(name)}</button>`
      : `<span>${escape(name)}</span>`;
    return `<li class="dhb-without-das-row">
        ${img ? `<img src="${escape(img)}" alt="" loading="lazy">` : `<i class="fa-solid fa-circle-question dhb-without-das-noimg"></i>`}
        <div class="dhb-without-das-name">${open}<span class="dhb-hint">${sub}</span></div>
        <button type="button" data-action="${action}" ${target}><i class="${icon}"></i> ${escape(label)}</button>
      </li>`;
  }

  /** The two lists: what is on the list (kept by the search), and what the search found to add. */
  #lists() {
    const { total, rows, candidates } = withoutDas.search(this.query);
    const listed = rows.map(row => this.#row({
      img: row.img, name: row.name ?? row.identifier, uuid: row.uuid,
      sub: `<code>${escape(row.identifier)}</code> · ${escape(loc(row.name ? (row.rule ? "SansDas.AvecRegle" : "SansDas.SansRegle") : "SansDas.Inconnu"))}`,
      action: "remove", target: `data-identifier="${escape(row.identifier)}"`, label: loc("SansDas.Retirer"), icon: "fa-solid fa-wand-magic-sparkles"
    })).join("");
    const empty = total ? loc("SansDas.AucunDansListe") : loc("SansDas.Vide");
    const found = candidates.map(hit => this.#row({
      img: hit.img, name: hit.name, uuid: hit.uuid,
      sub: escape([hit.packLabel, hit.packageTitle].filter(Boolean).join(" · ")),
      action: "add", target: `data-uuid="${escape(hit.uuid)}"`, label: loc("SansDas.Ajouter"), icon: "fa-solid fa-ban"
    })).join("");
    const searching = this.query.trim().length >= 2;
    return `<h3>${escape(loc("SansDas.Liste", { count: total }))}</h3>
      ${listed ? `<ul class="dhb-without-das-list" data-listed>${listed}</ul>` : `<p class="dhb-hint">${escape(empty)}</p>`}
      ${searching ? `<h3>${escape(loc("SansDas.Trouves"))}</h3>
        ${found ? `<ul class="dhb-without-das-list" data-candidates>${found}</ul>` : `<p class="dhb-hint">${escape(loc("SansDas.AucunTrouve"))}</p>`}` : ""}`;
  }

  /** Draws the two lists again, the search field left as it is (its focus and caret stay). */
  refresh() {
    const lists = this.element?.querySelector("[data-lists]");
    if ( lists ) lists.innerHTML = this.#lists();
  }

  /** Types a search (also for the test API). */
  setQuery(query) {
    this.query = String(query ?? "");
    const input = this.element?.querySelector('input[name="query"]');
    if ( input && (input.value !== this.query) ) input.value = this.query;
    this.refresh();
  }

  _onFirstRender() {
    const search = foundry.utils.debounce(value => { this.query = value; this.refresh(); }, 150);
    this.element.addEventListener("input", event => { if ( event.target?.name === "query" ) search(event.target.value); });
    this.element.addEventListener("dragover", event => event.preventDefault());
    this.element.addEventListener("drop", event => this.#onDrop(event));
    // The list changed (here, from an item's window, on another GM's client): drawn again.
    this.hook = Hooks.on(WITHOUT_DAS_HOOK, () => this.refresh());
  }

  _onClose(options) {
    super._onClose?.(options);
    if ( this.hook !== null ) Hooks.off(WITHOUT_DAS_HOOK, this.hook);
    this.hook = null;
  }

  async #onDrop(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if ( (data?.type !== "Item") || !data.uuid ) return;
    await withoutDas.add(data.uuid);
    this.refresh();
  }

  static async #onAdd(event, target) {
    await withoutDas.add(target.dataset.uuid);
    this.refresh();
  }

  static async #onRemove(event, target) {
    await withoutDas.remove(target.dataset.identifier, { identifier: true });
    this.refresh();
  }

  static async #onSheet(event, target) {
    const doc = await fromUuid(target.dataset.uuid);
    doc?.sheet?.render({ force: true });
  }
}
