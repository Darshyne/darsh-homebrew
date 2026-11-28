/**
 * The homebrew conditions editor (GM only). Two views:
 *
 *   list  the states in force (the world's, editable; those of other modules, read-only), import and export of the world's
 *   edit  one world state: identifier, name, icon, description and rules
 *
 * Rules and storage live in core/states.mjs, adapter/store.mjs and runtime/states.mjs; here only display and clicks.
 */
import { MODULE_ID, loc, escape } from "../shared.mjs";
import { readStates, saveState, saveStates } from "../adapter/store.mjs";
import { currentStates, reservedIds } from "../runtime/states.mjs";
import { ABILITIES, MODES, normalizeState, normalizeTable } from "../core/states.mjs";

const { ApplicationV2, DialogV2 } = foundry.applications.api;

const blank = () => ({ id: "", isNew: true, name: "", img: "icons/svg/aura.svg", description: "", rules: {} });

export class StatesManager extends ApplicationV2 {
  constructor(options={}) {
    super(options);
    this.view = "list";
    this.draft = null;
    this.errors = [];
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-states`,
    classes: ["dhb-creator", "dhb-states"],
    window: { icon: "fa-solid fa-person-burst", resizable: true, title: "DHB.Etat.Titre" },
    position: { width: 600, height: 680 },
    actions: {
      add: StatesManager.#onAdd,
      edit: StatesManager.#onEdit,
      remove: StatesManager.#onRemove,
      back: StatesManager.#onBack,
      save: StatesManager.#onSave,
      browse: StatesManager.#onBrowse,
      exportStates: StatesManager.#onExport,
      importStates: StatesManager.#onImport
    }
  };

  static open() {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    const open = foundry.applications.instances.get(`${MODULE_ID}-states`);
    if ( open ) return open.bringToFront();
    return new StatesManager().render({ force: true });
  }

  async _renderHTML() {
    const root = document.createElement("div");
    root.className = "dhb-body";
    root.innerHTML = `<div class="dhb-step">${(this.view === "edit") ? this.#edit() : this.#list()}</div>${this.#footer()}
      <input type="file" class="dhb-file" accept=".json,application/json" hidden>`;
    return root;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
  }

  _onFirstRender() {
    this.element.addEventListener("change", event => this.#onChange(event));
  }

  #rulesText(rules) {
    const parts = [];
    if ( rules.noReactions ) parts.push(loc("Etat.Regle.noReactions"));
    if ( rules.criticalOnHit ) parts.push(loc("Etat.Regle.criticalOnHit"));
    if ( rules.acBonus ) parts.push(`${loc("Etat.Regle.acBonus")} ${rules.acBonus > 0 ? "+" : ""}${rules.acBonus}`);
    if ( rules.attackedWith ) parts.push(`${loc("Etat.Regle.attackedWith")} : ${loc(`Etat.Mode.${rules.attackedWith}`)}`);
    if ( rules.attacksWith ) parts.push(`${loc("Etat.Regle.attacksWith")} : ${loc(`Etat.Mode.${rules.attacksWith}`)}`);
    if ( rules.saveAutoFail?.length ) parts.push(`${loc("Etat.Regle.saveAutoFail")} : ${rules.saveAutoFail.map(a => CONFIG.DND5E.abilities[a]?.abbreviation ?? a).join(", ")}`);
    if ( rules.inheritImmunity?.length ) parts.push(`${loc("Etat.Regle.inheritImmunity")} : ${rules.inheritImmunity.map(c => CONFIG.DND5E.conditionTypes[c]?.name ?? c).join(", ")}`);
    return parts.length ? parts.join(" · ") : loc("Etat.SansRegle");
  }

  #list() {
    const world = readStates().entries;
    const rows = Object.entries(currentStates()).map(([id, s]) => {
      const own = (s.source === "world") && world[id];
      const controls = own ? `<button type="button" class="dhb-icon" data-action="edit" title="${escape(loc("Etat.Modifier"))}"><i class="fa-solid fa-pen"></i></button>
          <button type="button" class="dhb-icon" data-action="remove" title="${escape(loc("Etat.Retirer"))}"><i class="fa-solid fa-trash"></i></button>`
        : `<span class="dhb-hint">${escape(loc("Etat.Source", { source: s.source }))}</span>`;
      return `<div class="dhb-recipe dhb-state" data-state="${escape(id)}">
        <header><img src="${escape(s.img)}" alt="" width="28" height="28">
          <h4>${escape(s.name)} <span class="dhb-hint">${escape(id)}</span></h4>${controls}</header>
        ${s.description ? `<p class="dhb-hint">${escape(s.description)}</p>` : ""}
        <p>${escape(this.#rulesText(s.rules))}</p>
      </div>`;
    }).join("");
    return `<h3>${escape(loc("Etat.Liste"))}</h3>
      <p class="dhb-hint">${escape(loc("Etat.Explication"))}</p>
      ${rows || `<p>${escape(loc("Etat.Aucun"))}</p>`}`;
  }

  #edit() {
    const d = this.draft;
    const r = d.rules;
    const field = (label, input, hint="") => `<label class="dhb-field"><span class="dhb-label">${escape(loc(label))}</span>${input}${hint ? `<p class="dhb-hint">${escape(loc(hint))}</p>` : ""}</label>`;
    const check = (key, checked) => `<label class="dhb-check"><input type="checkbox" name="${key}" ${checked ? "checked" : ""}> ${escape(loc(`Etat.Regle.${key}`))}</label>`;
    const mode = key => `<select name="${key}"><option value="">—</option>${MODES.map(m => `<option value="${m}" ${r[key] === m ? "selected" : ""}>${escape(loc(`Etat.Mode.${m}`))}</option>`).join("")}</select>`;
    const abilities = ABILITIES.map(a => `<label><input type="checkbox" name="saveAutoFail" value="${a}" ${r.saveAutoFail?.includes(a) ? "checked" : ""}> ${escape(CONFIG.DND5E.abilities[a]?.label ?? a)}</label>`).join("");
    const conditions = Object.entries(CONFIG.DND5E.conditionTypes).filter(([id]) => reservedIds().includes(id) && !CONFIG.DND5E.conditionTypes[id].pseudo)
      .map(([id, c]) => `<label><input type="checkbox" name="inheritImmunity" value="${escape(id)}" ${r.inheritImmunity?.includes(id) ? "checked" : ""}> ${escape(c.name ?? id)}</label>`).join("");
    const errors = this.errors.length ? `<ul class="dhb-reasons">${this.errors.map(e => `<li>${escape(loc(`Etat.Erreur.${e.code}`, Object.fromEntries(Object.entries(e.data ?? {}).map(([k, v]) => [k, String(v)]))))}</li>`).join("")}</ul>` : "";
    return `<h3>${escape(loc(d.isNew ? "Etat.Nouveau" : "Etat.Modifier"))}</h3>${errors}
      <form class="dhb-state-form">
        ${field("Etat.Champ.Id", `<input type="text" name="id" value="${escape(d.id)}" ${d.isNew ? "" : "disabled"} pattern="[a-z][a-z0-9-]{1,39}">`, "Etat.Champ.IdAide")}
        ${field("Etat.Champ.Nom", `<input type="text" name="name" value="${escape(d.name)}">`)}
        ${field("Etat.Champ.Image", `<span class="dhb-img"><img src="${escape(d.img)}" alt=""><input type="text" name="img" value="${escape(d.img)}">
          <button type="button" class="dhb-icon" data-action="browse"><i class="fa-solid fa-file-image"></i></button></span>`)}
        ${field("Etat.Champ.Description", `<textarea name="description" rows="3">${escape(d.description)}</textarea>`)}
        <h4>${escape(loc("Etat.Regles"))}</h4>
        ${check("noReactions", r.noReactions)}
        ${check("criticalOnHit", r.criticalOnHit)}
        ${field("Etat.Regle.acBonus", `<input type="number" name="acBonus" step="1" min="-20" max="20" value="${r.acBonus ?? 0}">`)}
        ${field("Etat.Regle.attackedWith", mode("attackedWith"))}
        ${field("Etat.Regle.attacksWith", mode("attacksWith"))}
        <div class="dhb-field"><span class="dhb-label">${escape(loc("Etat.Regle.saveAutoFail"))}</span><div class="dhb-multi">${abilities}</div></div>
        <div class="dhb-field"><span class="dhb-label">${escape(loc("Etat.Regle.inheritImmunity"))}</span><div class="dhb-multi">${conditions}</div></div>
      </form>`;
  }

  #footer() {
    const btn = (action, icon, key) => `<button type="button" data-action="${action}"><i class="${icon}"></i> ${escape(loc(key))}</button>`;
    if ( this.view === "edit" ) return `<footer class="dhb-footer">${btn("back", "fa-solid fa-arrow-left", "Bouton.Precedent")}${btn("save", "fa-solid fa-check", "Etat.Enregistrer")}</footer>`;
    return `<footer class="dhb-footer">${btn("exportStates", "fa-solid fa-file-export", "Etat.Exporter")}${btn("importStates", "fa-solid fa-file-import", "Etat.Importer")}${btn("add", "fa-solid fa-plus", "Etat.Ajouter")}</footer>`;
  }

  /** The edit form, read back into the draft. */
  #readForm() {
    const form = this.element.querySelector(".dhb-state-form");
    if ( !form ) return;
    const data = new FormData(form);
    const d = this.draft;
    if ( d.isNew ) d.id = String(data.get("id") ?? "").trim();
    d.name = String(data.get("name") ?? "");
    d.img = String(data.get("img") ?? "");
    d.description = String(data.get("description") ?? "");
    d.rules = {
      noReactions: data.has("noReactions"), criticalOnHit: data.has("criticalOnHit"), acBonus: Number(data.get("acBonus")) || 0,
      attackedWith: data.get("attackedWith") || null, attacksWith: data.get("attacksWith") || null,
      saveAutoFail: data.getAll("saveAutoFail"), inheritImmunity: data.getAll("inheritImmunity")
    };
  }

  async #onChange(event) {
    const el = event.target;
    if ( el.classList.contains("dhb-file") ) {
      const file = el.files?.[0];
      el.value = "";
      if ( file ) await this.#import(await file.text());
      return;
    }
    if ( el.name === "img" ) el.closest(".dhb-img")?.querySelector("img")?.setAttribute("src", el.value);
  }

  async #import(text) {
    let raw;
    try { raw = JSON.parse(text); }
    catch { return ui.notifications.error(loc("Etat.Illisible")); }
    const { table, errors } = normalizeTable(raw?.entries ?? raw, { reserved: reservedIds() });
    if ( errors.length ) ui.notifications.warn(loc("Etat.ImportAvis", { n: errors.length }));
    const ids = Object.keys(table);
    if ( !ids.length ) return ui.notifications.error(loc("Etat.Illisible"));
    await saveStates({ ...readStates().entries, ...table });
    ui.notifications.info(loc("Etat.Importes", { n: ids.length }));
    return this.render();
  }

  static #onAdd() {
    this.draft = blank();
    this.errors = [];
    this.view = "edit";
    this.render();
  }

  static #onEdit(event, target) {
    const id = target.closest("[data-state]")?.dataset.state;
    const state = readStates().entries[id];
    if ( !state ) return;
    this.draft = { id, isNew: false, ...foundry.utils.deepClone(state) };
    this.errors = [];
    this.view = "edit";
    this.render();
  }

  static async #onRemove(event, target) {
    const id = target.closest("[data-state]")?.dataset.state;
    const state = readStates().entries[id];
    if ( !state ) return;
    const yes = await DialogV2.confirm({ window: { title: loc("Etat.Retirer") }, content: `<p>${escape(loc("Etat.RetirerConfirmer", { name: state.name }))}</p>` });
    if ( !yes ) return;
    await saveState(id, null);
    this.render();
  }

  static #onBack() {
    this.view = "list";
    this.draft = null;
    this.render();
  }

  static async #onSave() {
    this.#readForm();
    const d = this.draft;
    const { state, errors } = normalizeState(d.id, d, { reserved: reservedIds() });
    if ( state && d.isNew && readStates().entries[d.id] ) errors.unshift({ code: "Taken", data: { id: d.id } });
    const others = currentStates()[d.id];
    if ( state && d.isNew && others && (others.source !== "world") ) errors.unshift({ code: "Taken", data: { id: d.id } });
    this.errors = errors;
    if ( !state || errors.length ) return this.render();
    await saveState(d.id, state);
    this.view = "list";
    this.draft = null;
    this.render();
  }

  static #onBrowse() {
    this.#readForm();
    const picker = new foundry.applications.apps.FilePicker.implementation({ type: "image", current: this.draft.img,
      callback: path => { this.draft.img = path; this.render(); } });
    return picker.browse();
  }

  static #onExport() {
    const text = JSON.stringify({ v: 1, entries: readStates().entries }, null, 2);
    foundry.utils.saveDataToFile(text, "application/json", `${game.world.id}-states.json`);
  }

  static #onImport() {
    this.element.querySelector(".dhb-file")?.click();
  }
}
