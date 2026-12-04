/**
 * The condition window: a custom condition (or a simple HUD marker) made step by step, without code.
 *
 *   start     from scratch, or like an existing condition ("like Restrained, but…")
 *   identity  name, icon, identifier, description, and what it is: a real condition or a marker
 *   effects   what it does: counts as…, movement, rolls, and under "Advanced" the technical options
 *   summary   what was built, in a GM's words; "Save" writes it to the world
 *
 * Reopening a condition (library) leads to `effects`. All the logic is in core/conditions.mjs and runtime/conditions.mjs; DAS · Core
 * declares the condition to dnd5e (runtime/registry.mjs), on every client, as soon as it is saved.
 */
import { MODULE_ID, loc, escape, option } from "../shared.mjs";
import { CONDITION_STEPS, CONDITION_KINDS, CHOICE_GROUPS, EFFECT_GROUPS, blankCondition, normalizeCondition, suggestConditionId,
  summaryOf } from "../core/conditions.mjs";
import { readConditions } from "../adapter/store.mjs";
import { conditionIcons, statusChoices, statusName, effectKeys, problemsOf, saveConditionDraft, bearersOf, usedBy, removeCondition,
  openChangesEditor, closeChangesEditor, changesOfEffect } from "../runtime/conditions.mjs";
import * as engine from "../adapter/engine.mjs";
import { iconRow, bindIconRow } from "./icon-row.mjs";

const { ApplicationV2, DialogV2 } = foundry.applications.api;

/**
 * Asks before removing a condition of this world: who carries it is said, and taking it off them is offered, never done by
 * itself. @returns {Promise<boolean>} removed
 */
export async function confirmRemoveCondition(identifier) {
  const condition = readConditions().entries[identifier];
  if ( !condition ) return false;
  const bearers = bearersOf(identifier);
  const users = usedBy(identifier);
  const names = bearers.slice(0, 8).map(b => b.name).join(", ") + (bearers.length > 8 ? "…" : "");
  const carried = bearers.length ? `<p class="dhb-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${escape(loc("EtatMaison.Supprimer.Porte", { n: bearers.length, names }))}</p>
      <label class="dhb-check"><input type="checkbox" name="removeFromBearers"> ${escape(loc("EtatMaison.Supprimer.Retirer"))}</label>
      <p class="dhb-hint">${escape(loc("EtatMaison.Supprimer.Reste"))}</p>` : "";
  const cited = users.length ? `<p class="dhb-warn"><i class="fa-solid fa-link"></i> ${escape(loc("EtatMaison.Supprimer.Cite", { names: users.map(u => u.name).join(", ") }))}</p>` : "";
  const answer = await DialogV2.confirm({
    classes: ["das-themed"],
    window: { title: loc("EtatMaison.Supprimer.Titre", { name: condition.name }), icon: "fa-solid fa-trash" },
    content: `<p>${escape(loc("EtatMaison.Supprimer.Confirmer", { name: condition.name }))}</p>${carried}${cited}`,
    yes: { label: loc("Supprimer.Bouton"), icon: "fa-solid fa-trash",
      callback: (ev, button) => ({ removeFromBearers: !!button.form?.elements.removeFromBearers?.checked }) },
    no: { label: loc("Supprimer.Annuler") }
  });
  if ( !answer ) return false;
  const done = await removeCondition(identifier, answer);
  ui.notifications.info(loc(done.cleaned ? "EtatMaison.Supprimer.FaitRetire" : "EtatMaison.Supprimer.Fait", { name: condition.name, n: done.cleaned }));
  return done.removed;
}

export class ConditionCreator extends ApplicationV2 {
  /** @param {{identifier?: string}} options  an existing condition to reopen */
  constructor({ identifier=null, ...options }={}) {
    super(options);
    const stored = identifier ? readConditions().entries[identifier] : null;
    this.draft = stored
      ? { step: "effects", editing: true, identifier, identifierTouched: true, condition: normalizeCondition(structuredClone(stored)), from: "blank", model: "", imgTouched: true }
      : { step: "start", editing: false, identifier: "", identifierTouched: false, condition: blankCondition(), from: "blank", model: "", imgTouched: false };
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-condition-{id}`,
    classes: ["dhb-creator", "dhb-condition", "das-themed"],
    window: { icon: "fa-solid fa-heart-pulse", resizable: true },
    position: { width: 640, height: 720 },
    actions: {
      next: ConditionCreator.#onNext,
      prev: ConditionCreator.#onPrev,
      pickImage: ConditionCreator.#onPickImage,
      editChanges: ConditionCreator.#onEditChanges,
      clearChanges: ConditionCreator.#onClearChanges,
      save: ConditionCreator.#onSave,
      deleteCondition: ConditionCreator.#onDelete
    }
  };

  /** Opens the window; a condition already open comes back to the front. */
  static open(identifier=null) {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    if ( !engine.statusesSupported() ) return ui.notifications.warn(loc("EtatMaison.Probleme.CoreAncien"));
    if ( identifier ) {
      const open = foundry.applications.instances.get(`${MODULE_ID}-condition-${identifier}`);
      if ( open ) { open.bringToFront(); return open; }
    }
    return new ConditionCreator({ identifier, id: `${MODULE_ID}-condition-${identifier ?? foundry.utils.randomID()}` }).render({ force: true });
  }

  get title() {
    const name = this.draft.condition.name;
    return name ? loc("EtatMaison.Titre.Avec", { name }) : loc("EtatMaison.Titre.Nouveau");
  }

  /* ------------------------------------------------------------------ */
  /*  Drawing                                                            */
  /* ------------------------------------------------------------------ */

  async _prepareContext() {
    const icons = (this.draft.step === "identity") ? await conditionIcons() : null;
    const choices = statusChoices({ exclude: this.draft.editing ? this.draft.identifier : null });
    return { icons, choices };
  }

  async _renderHTML(context) {
    const root = document.createElement("div");
    root.className = "dhb-body";
    const body = {
      start: () => this.#start(context),
      identity: () => this.#identity(context),
      effects: () => this.#effects(context),
      summary: () => this.#summary()
    }[this.draft.step]();
    root.innerHTML = `${this.#steps()}<div class="dhb-step">${body}</div>${this.#footer()}`;
    return root;
  }

  _replaceHTML(result, content) {
    const scroll = content.querySelector(".dhb-step")?.scrollTop ?? 0;
    content.replaceChildren(result);
    const step = content.querySelector(".dhb-step");
    if ( step && scroll ) step.scrollTop = scroll;
  }

  _onFirstRender() {
    this.element.addEventListener("change", event => this.#onChange(event));
    bindIconRow(this.element, { current: () => this.draft.condition.img,
      onPick: path => { this.draft.condition.img = path; this.draft.imgTouched = true; this.render(); } });
    // The numeric changes edited in dnd5e's effect sheet come back as they are saved there.
    this.hook = Hooks.on("updateActiveEffect", effect => {
      if ( effect !== this.changes?.effect ) return;
      this.draft.condition.changes = changesOfEffect(effect);
      if ( this.rendered ) this.render();
    });
  }

  _onClose(options) {
    if ( this.hook !== undefined ) Hooks.off("updateActiveEffect", this.hook);
    const session = this.changes;
    this.changes = null;
    closeChangesEditor(session).catch(err => console.error(err));
    super._onClose(options);
  }

  #steps() {
    const shown = CONDITION_STEPS.filter(s => !(this.draft.editing && (s === "start")));
    return `<ol class="dhb-steps">${shown.map(s => `<li class="${s === this.draft.step ? "active" : ""}">${escape(loc(`EtatMaison.Etape.${s}`))}</li>`).join("")}</ol>`;
  }

  /** The existing statuses as the options of a select, by group. */
  #modelOptions(choices) {
    return CHOICE_GROUPS.map(group => {
      const list = choices.filter(c => c.group === group);
      return list.length ? `<optgroup label="${escape(loc(`EtatMaison.Choix.${group}`))}">${list.map(c => option(c.id, c.name, c.id === this.draft.model)).join("")}</optgroup>` : "";
    }).join("");
  }

  #start({ choices }) {
    const s = this.draft;
    return `<h3>${escape(loc("EtatMaison.Depart.Titre"))}</h3>
      <p>${escape(loc("EtatMaison.Depart.Explication"))}</p>
      <div class="dhb-natures">
        <label class="dhb-nature"><input type="radio" name="from" data-from="blank" ${s.from === "blank" ? "checked" : ""}> ${escape(loc("EtatMaison.Depart.Vierge"))}</label>
        <label class="dhb-nature"><input type="radio" name="from" data-from="model" ${s.from === "model" ? "checked" : ""}> ${escape(loc("EtatMaison.Depart.Modele"))}</label>
      </div>
      ${s.from === "model" ? `<div class="dhb-field"><span class="dhb-label">${escape(loc("EtatMaison.Depart.Lequel"))}</span>
        <select data-model><option value=""></option>${this.#modelOptions(choices)}</select>
        <p class="dhb-hint">${escape(loc("EtatMaison.Depart.ModeleAide"))}</p></div>` : ""}`;
  }

  #identity({ icons }) {
    const s = this.draft;
    const c = s.condition;
    const kinds = CONDITION_KINDS.map(kind => `<label class="dhb-nature"><input type="radio" name="kind" data-cond="kind" value="${kind}" ${c.kind === kind ? "checked" : ""}>
      <span><strong>${escape(loc(`EtatMaison.Genre.${kind}`))}</strong><br><span class="dhb-hint">${escape(loc(`EtatMaison.GenreAide.${kind}`))}</span></span></label>`).join("");
    return `<h3>${escape(loc("EtatMaison.Identite.Titre"))}</h3>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("Identite.Nom"))} *</span>
        <input type="text" data-cond="name" value="${escape(c.name)}">
        <p class="dhb-hint">${escape(loc("EtatMaison.Identite.NomAide"))}</p></div>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("EtatMaison.Identite.Icone"))}</span>
        <div class="dhb-img">${c.img ? `<img src="${escape(c.img)}" alt="">` : ""}
          <input type="text" data-cond="img" value="${escape(c.img)}">
          <button type="button" class="dhb-icon" data-action="pickImage"><i class="fa-solid fa-file-image"></i></button></div>
        ${iconRow(icons, c.img)}</div>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("Identite.Identifiant"))} *</span>
        <input type="text" data-identifier value="${escape(s.identifier)}" ${s.editing ? "disabled" : ""}>
        <p class="dhb-hint">${escape(loc(s.editing ? "EtatMaison.Identite.IdentifiantFige" : "EtatMaison.Identite.IdentifiantAide"))}</p></div>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("EtatMaison.Identite.Description"))}</span>
        <textarea data-cond="description" rows="3">${escape(c.description)}</textarea>
        <p class="dhb-hint">${escape(loc("EtatMaison.Identite.DescriptionAide"))}</p></div>
      <div class="dhb-field"><span class="dhb-label">${escape(loc("EtatMaison.Genre.Titre"))}</span>
        <div class="dhb-natures dhb-condition-kinds">${kinds}</div></div>
      ${this.#problems().map(p => `<p class="dhb-error">${escape(p)}</p>`).join("")}`;
  }

  /** A grid of ticked boxes over the existing statuses, by group: `list` is "statuses" (counts as) or "riders" (applies beside). */
  #statusBoxes(choices, list) {
    const chosen = new Set(this.draft.condition[list]);
    // A status the condition cites that is not offered (its module is off, a pack was removed) stays shown, to be unticked.
    const lost = [...chosen].filter(id => !choices.some(c => c.id === id)).map(id => ({ id, name: id, img: "", group: "others" }));
    return CHOICE_GROUPS.map(group => {
      const rows = [...choices, ...lost].filter(c => c.group === group);
      if ( !rows.length ) return "";
      return `<div class="dhb-condition-group"><span class="dhb-hint">${escape(loc(`EtatMaison.Choix.${group}`))}</span>
        <div class="dhb-condition-boxes">${rows.map(c => `<label class="dhb-check"><input type="checkbox" data-list="${list}" data-value="${escape(c.id)}" ${chosen.has(c.id) ? "checked" : ""}>
          ${c.img ? `<img src="${escape(c.img)}" alt="">` : ""}${escape(c.name)}</label>`).join("")}</div></div>`;
    }).join("");
  }

  #effects({ choices }) {
    const c = this.draft.condition;
    const offered = new Set(effectKeys());
    const chosen = new Set(c.effects);
    const group = name => {
      const keys = EFFECT_GROUPS[name].filter(k => offered.has(k) || chosen.has(k));
      if ( !keys.length ) return "";
      return `<section class="dhb-condition-section"><h4>${escape(loc(`EtatMaison.Groupe.${name}`))}</h4>
        ${keys.map(k => `<label class="dhb-check"><input type="checkbox" data-list="effects" data-value="${k}" ${chosen.has(k) ? "checked" : ""}> ${escape(loc(`EtatMaison.Effet.${k}`))}</label>`).join("")}</section>`;
    };
    const changes = c.changes.length
      ? `<ul class="dhb-list">${c.changes.map(ch => `<li><code>${escape(ch.key)}</code> ${escape(ch.type)} <strong>${escape(ch.value)}</strong></li>`).join("")}</ul>`
      : `<p class="dhb-hint">${escape(loc("EtatMaison.Changements.Aucun"))}</p>`;
    const advancedOpen = !c.hud || c.riders.length || c.changes.length || c.exclusiveGroup || ((c.kind === "marker") && c.immunity) || this.changes;
    return `<h3>${escape(loc("EtatMaison.Effets.Titre", { name: c.name || loc("EtatMaison.SansNom") }))}</h3>
      <p>${escape(loc("EtatMaison.Effets.Explication"))}</p>
      <section class="dhb-condition-section"><h4>${escape(loc("EtatMaison.Effets.CompteComme"))}</h4>
        <p class="dhb-hint">${escape(loc("EtatMaison.Effets.CompteCommeAide"))}</p>
        ${this.#statusBoxes(choices, "statuses")}</section>
      ${group("movement")}${group("rolls")}${group("other")}
      <details class="dhb-condition-advanced" ${advancedOpen ? "open" : ""}><summary>${escape(loc("EtatMaison.Avance.Titre"))}</summary>
        <label class="dhb-check"><input type="checkbox" data-cond="hud" ${c.hud ? "checked" : ""}> ${escape(loc("EtatMaison.Avance.Hud"))}</label>
        ${c.kind === "marker" ? `<label class="dhb-check"><input type="checkbox" data-cond="immunity" ${c.immunity ? "checked" : ""}> ${escape(loc("EtatMaison.Avance.Immunite"))}</label>` : ""}
        <section class="dhb-condition-section"><h4>${escape(loc("EtatMaison.Avance.PoseAussi"))}</h4>
          <p class="dhb-hint">${escape(loc("EtatMaison.Avance.PoseAussiAide"))}</p>
          ${this.#statusBoxes(choices, "riders")}</section>
        <section class="dhb-condition-section"><h4>${escape(loc("EtatMaison.Changements.Titre"))}</h4>
          <p class="dhb-hint">${escape(loc("EtatMaison.Changements.Aide"))}</p>
          ${changes}
          <button type="button" data-action="editChanges"><i class="fa-solid fa-pen-to-square"></i> ${escape(loc("EtatMaison.Changements.Ouvrir"))}</button>
          ${c.changes.length ? `<button type="button" data-action="clearChanges"><i class="fa-solid fa-eraser"></i> ${escape(loc("EtatMaison.Changements.Vider"))}</button>` : ""}
          ${this.changes ? `<p class="dhb-hint"><i class="fa-solid fa-circle-info"></i> ${escape(loc("EtatMaison.Changements.EnCours"))}</p>` : ""}</section>
        <div class="dhb-field"><span class="dhb-label">${escape(loc("EtatMaison.Avance.Groupe"))}</span>
          <input type="text" data-cond="exclusiveGroup" value="${escape(c.exclusiveGroup ?? "")}">
          <p class="dhb-hint">${escape(loc("EtatMaison.Avance.GroupeAide"))}</p></div>
      </details>`;
  }

  #summary() {
    const s = this.draft;
    const c = s.condition;
    const lines = summaryOf(c, { nameOf: statusName });
    const problems = this.#problems();
    const bearers = s.editing ? bearersOf(s.identifier).length : 0;
    return `<h3>${escape(loc("EtatMaison.Resume.Titre"))}</h3>
      <div class="dhb-condition-card">${c.img ? `<img src="${escape(c.img)}" alt="">` : ""}
        <div><strong>${escape(c.name || loc("EtatMaison.SansNom"))}</strong><br><code>${escape(s.identifier)}</code></div></div>
      ${c.description ? `<p>${escape(c.description)}</p>` : ""}
      <ul class="dhb-list">${lines.map(([code, data]) => `<li>${escape(loc(code.startsWith("Effet.") ? `EtatMaison.${code}` : `EtatMaison.Resume.${code}`, data))}</li>`).join("")}</ul>
      <p class="dhb-hint">${escape(loc("EtatMaison.Resume.Ensuite"))}</p>
      ${bearers ? `<p class="dhb-hint"><i class="fa-solid fa-users"></i> ${escape(loc("EtatMaison.Resume.Porteurs", { n: bearers }))}</p>` : ""}
      ${problems.length ? `<div class="dhb-error"><strong>${escape(loc("Automatisation.Erreurs"))}</strong><ul>${problems.map(p => `<li>${escape(p)}</li>`).join("")}</ul></div>`
        : `<p class="dhb-ok"><i class="fa-solid fa-check"></i> ${escape(loc("EtatMaison.Resume.Pret"))}</p>`}`;
  }

  /** What stops this draft from being saved, in the GM's words. */
  #problems() {
    const s = this.draft;
    return problemsOf({ identifier: s.identifier, condition: s.condition }, { editing: s.editing })
      .map(([code, data]) => loc(`EtatMaison.Probleme.${code}`, data));
  }

  #footer() {
    const s = this.draft;
    const buttons = [];
    const at = CONDITION_STEPS.indexOf(s.step);
    const first = s.editing ? 1 : 0;
    if ( s.editing ) buttons.push(`<button type="button" class="dhb-danger" data-action="deleteCondition"><i class="fa-solid fa-trash"></i> ${escape(loc("Supprimer.Bouton"))}</button>`);
    if ( at > first ) buttons.push(`<button type="button" data-action="prev"><i class="fa-solid fa-arrow-left"></i> ${escape(loc("Bouton.Precedent"))}</button>`);
    if ( s.step !== "summary" ) {
      const stuck = (s.step === "identity") && this.#problems().length;
      buttons.push(`<button type="button" data-action="next" ${stuck ? "disabled" : ""}>${escape(loc("Bouton.Suivant"))} <i class="fa-solid fa-arrow-right"></i></button>`);
    }
    else buttons.push(`<button type="button" data-action="save" ${this.#problems().length ? "disabled" : ""}><i class="fa-solid fa-floppy-disk"></i> ${escape(loc("Bouton.Enregistrer"))}</button>`);
    return `<footer class="dhb-footer">${buttons.join("")}</footer>`;
  }

  /* ------------------------------------------------------------------ */
  /*  Input                                                              */
  /* ------------------------------------------------------------------ */

  #onChange(event) {
    const el = event.target;
    const s = this.draft;
    const c = s.condition;
    const d = el.dataset;
    if ( d.from ) {
      s.from = d.from;
      if ( s.from === "blank" ) this.#useModel("");
    }
    else if ( "model" in d ) this.#useModel(el.value);
    else if ( "identifier" in d ) { s.identifier = String(el.value).trim(); s.identifierTouched = true; }
    else if ( d.cond ) {
      const value = (el.type === "checkbox") ? el.checked : el.value;
      if ( d.cond === "exclusiveGroup" ) { if ( String(value).trim() ) c.exclusiveGroup = String(value).trim(); else delete c.exclusiveGroup; }
      else c[d.cond] = value;
      if ( (d.cond === "name") && !s.identifierTouched ) s.identifier = suggestConditionId(value);
      if ( d.cond === "img" ) s.imgTouched = true;
      if ( d.cond === "kind" ) c.immunity = (value === "condition");
    }
    else if ( d.list ) {
      const set = new Set(c[d.list]);
      if ( el.checked ) set.add(d.value); else set.delete(d.value);
      c[d.list] = [...set];
    }
    else return;
    this.render();
  }

  /** "Like this condition, but…": the draft counts as it and takes its icon. */
  #useModel(id) {
    const s = this.draft;
    const before = s.model;
    s.model = id;
    const c = s.condition;
    c.statuses = c.statuses.filter(x => x !== before);
    if ( !id ) return;
    c.statuses = [...new Set([...c.statuses, id])];
    if ( !s.imgTouched ) c.img = CONFIG.statusEffects.find(x => x.id === id)?.img ?? c.img;
  }

  static #onNext() {
    const s = this.draft;
    const at = CONDITION_STEPS.indexOf(s.step);
    s.step = CONDITION_STEPS[Math.min(at + 1, CONDITION_STEPS.length - 1)];
    this.render();
  }

  static #onPrev() {
    const s = this.draft;
    const at = CONDITION_STEPS.indexOf(s.step);
    s.step = CONDITION_STEPS[Math.max(at - 1, s.editing ? 1 : 0)];
    this.render();
  }

  static #onPickImage() {
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    new FilePicker({ type: "image", current: this.draft.condition.img,
      callback: path => { this.draft.condition.img = path; this.draft.imgTouched = true; this.render(); } }).render({ force: true });
  }

  /** The numeric changes, in dnd5e's own effect sheet (a scratch effect; what is saved there comes back here). */
  static async #onEditChanges(event, target) {
    if ( this.changes ) return this.changes.effect.sheet.render({ force: true });
    target.disabled = true;
    const c = this.draft.condition;
    this.changes = await openChangesEditor({ name: c.name, img: c.img, changes: c.changes });
    this.render();
  }

  static #onClearChanges() {
    this.draft.condition.changes = [];
    this.render();
  }

  static async #onSave(event, target) {
    const s = this.draft;
    target.disabled = true;
    const { saved, problems } = await saveConditionDraft(s.identifier, s.condition, { editing: s.editing });
    if ( !saved ) {
      target.disabled = false;
      return ui.notifications.error(problems.map(([code, data]) => loc(`EtatMaison.Probleme.${code}`, data)).join(" "));
    }
    ui.notifications.info(loc("EtatMaison.Enregistre", { name: s.condition.name }));
    return this.close();
  }

  static async #onDelete() {
    if ( await confirmRemoveCondition(this.draft.identifier) ) return this.close();
  }
}
