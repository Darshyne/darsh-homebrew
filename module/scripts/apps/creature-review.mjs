/**
 * A creature from a pasted stat block, GM only: paste, check what was understood — the text marked on one side; on the other,
 * the creature as a GM thinks of it (identity and defences, then one card per feature with what DAS will do with it) —, then
 * create it in the workshop's creature compendium with the automations the GM kept.
 *
 * Nothing leaves the GM's world: DAS · Core reads the text with rules, in this browser. All the logic is in core/creature.mjs and
 * runtime/creatures.mjs; here, only the display and the clicks.
 */
import { MODULE_ID, loc, engineLoc, escape } from "../shared.mjs";
import { withCreatureIdentifier } from "../core/creature.mjs";
import { suggestIdentifier } from "../core/creations.mjs";
import { statBlockSupported } from "../adapter/engine.mjs";
import { readCreatureText, creatureProblems, createCreature, cardOf, listCreatures, ensureFeatureCreation, creatureText } from "../runtime/creatures.mjs";
import { Creator } from "./creator.mjs";
import { creaturesSoon, soonButton, warnCreaturesSoon } from "./soon.mjs";

const { ApplicationV2 } = foundry.applications.api;

const option = (value, label, selected) => `<option value="${escape(value)}" ${selected ? "selected" : ""}>${escape(label)}</option>`;
const labelOf = entry => game.i18n.localize((typeof entry === "string") ? entry : (entry?.label ?? entry?.name ?? ""));
const configOptions = (table, current, { blank=false }={}) => `${blank ? option("", "—", !current) : ""}${Object.entries(table ?? {}).map(([k, v]) => option(k, labelOf(v) || k, k === current)).join("")}`;
const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"];
const signed = n => (n >= 0 ? `+${n}` : `${n}`);
const mod = v => Math.floor((Number(v) - 10) / 2);

/** A mechanic's label: DAS · Core's words, then the workshop's, then its code. */
function mechanicLabel(code) {
  for ( const key of [`Lecture.Mecanique.${code}`, `Verdict.Gere.${code}`, `Recette.${code}.Nom`] ) {
    const full = `DND5ECOMBAT.${key}`;
    if ( game.i18n.has(full) ) return engineLoc(key);
  }
  // What DAS · Core handles in its code, with an engine older than its own labels for it.
  if ( game.i18n.has(`DHB.Creature.Gere.${code}`) ) return loc(`Creature.Gere.${code}`);
  return code;
}

export class CreatureReview extends ApplicationV2 {
  constructor({ text="" }={}, options={}) {
    super(options);
    this.creature = { step: "paste", text, language: "auto", result: null, fields: null, checks: [], override: false, identifierTouched: false };
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-creature`,
    classes: ["dhb-creator", "dhb-paste", "dhb-creature", "das-themed"],
    window: { icon: "fa-solid fa-dragon", resizable: true, title: "DHB.Creature.Titre" },
    position: { width: 1040, height: 780 },
    actions: { read: CreatureReview.#onRead, back: CreatureReview.#onBack, create: CreatureReview.#onCreate, force: CreatureReview.#onForce,
      automate: CreatureReview.#onAutomate, reread: CreatureReview.#onReread, sheet: CreatureReview.#onSheet }
  };

  /** Opens the window (one at a time); with a text, reads it at once. */
  static open({ text=null }={}) {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    if ( !statBlockSupported() ) return ui.notifications.warn(loc("Creature.MoteurAncien"));
    // Creature creation is switched off for now (core/features.mjs): said, the review never opens.
    if ( creaturesSoon() ) { warnCreaturesSoon(); return null; }
    let app = foundry.applications.instances.get(`${MODULE_ID}-creature`);
    if ( !app ) app = new CreatureReview({ text: text ?? "" });
    if ( text ) { app.creature.text = text; app.read(); }
    else app.render({ force: true });
    if ( app.rendered ) app.bringToFront();
    return app;
  }

  async _renderHTML() {
    const root = document.createElement("div");
    root.className = "dhb-body";
    root.innerHTML = (this.creature.step === "paste") ? this.#paste() : ((this.creature.step === "manage") ? this.#manage() : this.#review());
    return root;
  }

  _replaceHTML(result, content) {
    const scroll = content.querySelector(".dhb-step")?.scrollTop ?? 0;
    content.replaceChildren(result);
    const step = content.querySelector(".dhb-step");
    if ( step ) step.scrollTop = scroll;
  }

  _onFirstRender() {
    this.element.addEventListener("change", event => this.#onChange(event));
  }

  /** Opens the window on a workshop creature: its features, their automations, reading its stat block again. */
  static manage(identifier) {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    let app = foundry.applications.instances.get(`${MODULE_ID}-creature`);
    if ( !app ) app = new CreatureReview();
    Object.assign(app.creature, { step: "manage", managed: identifier });
    app.render({ force: true });
    return app;
  }

  /* ------------------------------------------------------------------ */
  /*  Screens                                                            */
  /* ------------------------------------------------------------------ */

  #paste() {
    const s = this.creature;
    return `<div class="dhb-step">
        <h3>${escape(loc("Creature.Invite"))}</h3>
        <p class="dhb-hint">${escape(loc("Creature.Aide"))}</p>
        <textarea class="dhb-paste-text" data-state="text" rows="18" placeholder="${escape(loc("Creature.Exemple"))}">${escape(s.text)}</textarea>
        <div class="dhb-paste-options">
          <label>${escape(loc("Coller.Langue"))} <select data-state="language">${option("auto", loc("Coller.Auto"), s.language === "auto")}
            ${["en", "fr"].map(l => option(l, loc(`Lecture.Langue.${l}`), s.language === l)).join("")}</select></label>
        </div>
        <p class="dhb-hint"><i class="fa-solid fa-lock"></i> ${escape(loc("Coller.Prive"))}</p>
      </div>
      <footer class="dhb-footer"><button type="button" data-action="read"><i class="fa-solid fa-book-open-reader"></i> ${escape(loc("Coller.Lire"))}</button></footer>`;
  }

  /** A workshop creature: each feature, automated or not, and what to do with it. */
  #manage() {
    const c = listCreatures().find(x => x.identifier === this.creature.managed);
    if ( !c ) return `<div class="dhb-step"><p class="dhb-warn">${escape(loc("Creature.Inconnue"))}</p></div>`;
    const rows = c.features.map(f => `<li class="dhb-manage-row"><span class="dhb-name">${escape(f.name)}</span>
        <span class="dhb-hint">${escape(f.automated ? loc("Creature.Gestion.Automatisee") : loc("Creature.Gestion.Texte"))}</span>
        <button type="button" data-action="automate" data-feature="${escape(f.identifier)}"><i class="fa-solid fa-flask"></i> ${escape(loc("Creature.Gestion.Automatiser"))}</button></li>`).join("");
    return `<div class="dhb-step">
        <h3>${escape(c.name)}</h3>
        <p class="dhb-hint">${escape(loc("Creature.Gestion.Aide"))}</p>
        <ul class="dhb-manage">${rows}</ul>
      </div>
      <footer class="dhb-footer">
        <button type="button" data-action="sheet"><i class="fa-solid fa-id-card"></i> ${escape(loc("Creature.Gestion.Fiche"))}</button>
        ${creaturesSoon() ? soonButton("fa-solid fa-book-open-reader", loc("Creature.Gestion.Relire"))
          : `<button type="button" data-action="reread"><i class="fa-solid fa-book-open-reader"></i> ${escape(loc("Creature.Gestion.Relire"))}</button>`}
      </footer>`;
  }

  /** A field of the identity block: label, mark (read, guessed, not in the text) and control. */
  #field(key, control, { mark=null, wide=false }={}) {
    const m = mark ?? this.creature.result.marks[key] ?? "default";
    return `<div class="dhb-field dhb-review-field ${wide ? "dhb-wide" : ""}"><span class="dhb-label">${escape(loc(`Creature.Champ.${key}`))}
        <span class="dhb-mark dhb-mark-${m}">${escape(loc(`Coller.Marque.${m}`))}</span></span>${control}</div>`;
  }

  #review() {
    const s = this.creature;
    const { reading, notes, pieces } = s.result;
    const f = s.fields;
    const text = pieces.map(p => p.mark ? `<mark class="dhb-mark-${p.mark}">${escape(p.text)}</mark>` : escape(p.text)).join("").replaceAll("\n", "<br>");
    const input = (path, value, type="text", extra="") => `<input type="${type}" data-field="${path}" value="${escape(value ?? "")}" ${extra}>`;
    const select = (path, options) => `<select data-field="${path}">${options}</select>`;

    // Identity and defences.
    const identity = [
      this.#field("name", input("name", f.name)),
      this.#field("identifier", input("identifier", f.identifier), { mark: "default" }),
      this.#field("size", select("size", configOptions(CONFIG.DND5E.actorSizes, f.size))),
      this.#field("type", `<div class="dhb-inline">${select("type.value", configOptions(CONFIG.DND5E.creatureTypes, f.type.value, { blank: true }))}
        ${input("type.subtype", f.type.subtype, "text", `placeholder="${escape(loc("Creature.SousType"))}"`)}</div>`),
      this.#field("alignment", input("alignment", f.alignment)),
      this.#field("ac", `<div class="dhb-inline">${input("ac.value", f.ac.value, "number", "min=\"0\"")}${f.ac.note ? `<span class="dhb-hint">${escape(f.ac.note)}</span>` : ""}</div>`),
      this.#field("hp", `<div class="dhb-inline">${input("hp.value", f.hp.value, "number", "min=\"1\"")}${input("hp.formula", f.hp.formula)}</div>`),
      this.#field("speed", `<span class="dhb-value">${escape(Object.entries(f.speed).map(([k, v]) => (k === "walk") ? `${v} ft` : `${labelOf(CONFIG.DND5E.movementTypes?.[k]) || k} ${v} ft`).join(", "))}${f.hover ? ` (${escape(loc("Creature.Vol"))})` : ""}</span>`),
      this.#field("cr", `<div class="dhb-inline">${input("cr", f.cr, "number", "min=\"0\" step=\"0.125\"")}<span class="dhb-hint">${escape(loc("Creature.Maitrise", { pb: signed(f.pb) }))}</span></div>`)
    ];
    const abilities = `<div class="dhb-abilities">${ABILITIES.map(k => `<label class="dhb-ability"><span>${escape(labelOf(CONFIG.DND5E.abilities?.[k]?.abbreviation) || k.toUpperCase())}</span>
        ${input(`abilities.${k}`, f.abilities[k], "number", "min=\"1\" max=\"30\"")}<span class="dhb-hint">${signed(mod(f.abilities[k]))}${f.saves.includes(k) ? ` · ${escape(loc("Creature.Sauvegarde"))}` : ""}</span></label>`).join("")}</div>`;
    const list = (keys, table) => keys.map(k => labelOf(table?.[k]) || k).join(", ");
    const defences = [
      ["resistances", list(f.resistances.value, CONFIG.DND5E.damageTypes), f.resistances.custom],
      ["immunities", list(f.immunities.value, CONFIG.DND5E.damageTypes), f.immunities.custom],
      ["vulnerabilities", list(f.vulnerabilities.value, CONFIG.DND5E.damageTypes), f.vulnerabilities.custom],
      ["conditionImmunities", list(f.conditionImmunities.value, CONFIG.DND5E.conditionTypes), f.conditionImmunities.custom],
      ["skills", Object.entries(f.skills).map(([k, v]) => `${labelOf(CONFIG.DND5E.skills?.[k]) || k}${v.value === 2 ? ` (${loc("Creature.Expertise")})` : ""}`).join(", "), ""],
      ["senses", Object.entries(f.senses).filter(([, v]) => v).map(([k, v]) => `${labelOf(CONFIG.DND5E.senses?.[k]) || k} ${v} ft`).join(", "), f.sensesSpecial],
      ["languages", list(f.languages.value, Object.fromEntries(Object.entries(CONFIG.DND5E.languages ?? {}).flatMap(([gk, g]) => [[gk, g], ...Object.entries(g?.children ?? {})]))),
        [f.languages.custom, f.languages.telepathy ? `${loc("Creature.Telepathie")} ${f.languages.telepathy} ft` : ""].filter(Boolean).join("; ")],
      ["legendary", [f.legendaryActions ? loc("Creature.ActionsLegendaires", { n: f.legendaryActions }) : "", f.legendaryResistances ? loc("Creature.ResistancesLegendaires", { n: f.legendaryResistances }) : ""].filter(Boolean).join(", "), ""]
    ].filter(([, a, b]) => a || b).map(([key, a, b]) => `<div class="dhb-defence"><span class="dhb-label">${escape(loc(`Creature.Champ.${key}`))}</span>
        <span>${escape([a, b].filter(Boolean).join(" · "))}</span></div>`).join("");

    const warnings = (reading.warnings ?? []).filter(w => !["repaired"].includes(w.code)).map(w => `<p class="dhb-warn"><i class="fa-solid fa-triangle-exclamation"></i>
      ${escape(loc(`Creature.Avertissement.${w.code}`, { entry: w.entry ?? "", read: w.read ?? "", expected: w.expected ?? "", field: w.field ?? "", fragment: w.fragment ?? "", name: w.name ?? "", ability: w.ability ?? "", skill: w.skill ?? "", formula: w.formula ?? "" }))}</p>`).join("");
    const facts = loc("Creature.Lu", { language: loc(`Lecture.Langue.${reading.language.language === "fr" ? "fr" : (reading.language.language === "en" ? "en" : "unknown")}`),
      layout: loc(`Creature.Format.${reading.layout}`) }) + (reading.oneValuePerLine ? ` ${loc("Creature.UneValeurParLigne")}` : "");
    const cards = f.features.map((feature, i) => this.#card(feature, i)).join("");
    const problems = creatureProblems(f, { override: s.override }).map(([key, data]) => loc(key, data));
    const forceable = problems.length && !creatureProblems(f, { override: true }).length;
    const counts = this.#counts();
    return `<div class="dhb-step dhb-review">
        <div class="dhb-review-top">
          <p class="dhb-hint"><i class="fa-solid fa-language"></i> ${escape(facts)}</p>
          ${warnings}
          ${notes.map(code => `<p class="dhb-hint"><i class="fa-solid fa-circle-info"></i> ${escape(loc(`Creature.Note.${code}`))}</p>`).join("")}
          <p class="dhb-summary">${escape(loc("Creature.Bilan", counts))}</p>
        </div>
        <div class="dhb-review-columns">
          <section class="dhb-review-text">
            <h4>${escape(loc("Coller.Texte"))}</h4>
            <p class="dhb-hint"><mark class="dhb-mark-read">${escape(loc("Coller.Marque.read"))}</mark> <mark class="dhb-mark-guess">${escape(loc("Coller.Marque.guess"))}</mark>
              ${escape(loc("Creature.Legende"))}</p>
            <div class="dhb-pasted">${text}</div>
          </section>
          <section class="dhb-review-fields">
            <h4>${escape(loc("Creature.Identite"))}</h4>
            <div class="dhb-identity">${identity.join("")}</div>
            ${abilities}
            <div class="dhb-defences">${defences}</div>
            <h4>${escape(loc("Creature.Capacites"))}</h4>
            ${cards || `<p class="dhb-hint">${escape(loc("Creature.AucuneCapacite"))}</p>`}
            ${problems.map(p => `<p class="dhb-error">${escape(p)}</p>`).join("")}
          </section>
        </div>
      </div>
      <footer class="dhb-footer">
        <button type="button" data-action="back"><i class="fa-solid fa-arrow-left"></i> ${escape(loc("Bouton.Precedent"))}</button>
        ${forceable ? `<button type="button" data-action="force"><i class="fa-solid fa-triangle-exclamation"></i> ${escape(loc("Creature.Forcer"))}</button>` : ""}
        <button type="button" data-action="create" ${problems.length ? "disabled" : ""}><i class="fa-solid fa-dragon"></i> ${escape(loc("Creature.Creer"))}</button>
      </footer>`;
  }

  /** Counts for the summary line: features by what DAS will do with them. */
  #counts() {
    const c = { total: 0, engine: 0, dnd5e: 0, proposed: 0, nothing: 0, notRead: 0 };
    this.creature.fields.features.forEach((f, i) => {
      if ( !f.include ) return;
      c.total++;
      c[this.creature.result.cards[i].verdict.status]++;
    });
    return c;
  }

  /** One sentence of what dnd5e's data gets: the attack, the save, the usage. */
  #dataLine(feature) {
    const parts = [];
    const dmg = (feature.damage ?? []).map(d => `${d.formula} ${labelOf(CONFIG.DND5E.damageTypes?.[d.type]) || d.type}`).join(" + ");
    if ( feature.kind === "weapon" ) parts.push(loc(`Creature.Donnee.attaque${feature.attack.kind === "melee" ? "Melee" : "Distance"}`,
      { bonus: signed(feature.attack.bonus), reach: feature.attack.reach ?? feature.attack.range ?? "", damage: dmg }));
    if ( feature.kind === "spellAttack" ) parts.push(loc("Creature.Donnee.attaqueSort", { bonus: signed(feature.attack.bonus), damage: dmg }));
    if ( feature.save ) parts.push(loc("Creature.Donnee.sauvegarde", { ability: labelOf(CONFIG.DND5E.abilities?.[feature.save.ability]) || feature.save.ability,
      dc: feature.save.dc ?? "?", damage: (feature.kind === "save") ? dmg : "" }).trim());
    if ( feature.area ) parts.push(loc("Creature.Donnee.zone", { shape: labelOf(CONFIG.DND5E.areaTargetTypes?.[feature.area.shape]) || feature.area.shape, size: feature.area.size }));
    if ( feature.status?.apply ) parts.push(loc("Creature.Donnee.etat", { status: labelOf(CONFIG.DND5E.conditionTypes?.[feature.status.status]) || feature.status.status }));
    const u = feature.usage ?? {};
    if ( u.recharge ) parts.push(loc("Creature.Donnee.recharge", { n: u.recharge }));
    if ( u.perDay ) parts.push(loc("Creature.Donnee.parJour", { n: u.perDay }));
    if ( u.rest ) parts.push(loc(`Creature.Donnee.repos.${u.rest}`));
    if ( feature.activation.type === "legendary" ) parts.push(loc("Creature.Donnee.legendaire", { n: feature.activation.value ?? 1 }));
    return parts.join(" · ");
  }

  #card(feature, i) {
    const s = this.creature;
    const { verdict } = s.result.cards[i];
    const status = verdict.status;
    const notes = feature.notes.filter(n => n !== "notEnglish").map(n => `<li>${escape(loc(`Creature.NoteCapacite.${n}`, {
      gap: signed(feature.attack?.toHitGap ?? feature.damageGap ?? 0), bonus: signed(feature.attack?.bonus ?? 0) }))}</li>`).join("");
    const engineList = verdict.engine.length ? `<p class="dhb-engine"><i class="fa-solid fa-gears"></i> ${escape(loc("Creature.LuEnJeu"))} ${escape(verdict.engine.map(mechanicLabel).join(", "))}</p>`
      : (verdict.layer ? `<p class="dhb-engine"><i class="fa-solid fa-gears"></i> ${escape(loc("Creature.LuEnJeuSeul"))}</p>` : "");
    const proposals = verdict.proposals.map((p, j) => `<label class="dhb-proposal"><input type="checkbox" data-proposal="${i}:${j}" ${s.checks[i]?.[j] ? "checked" : ""}>
        <span>${escape(engineLoc(`Recette.${p.type}.Nom`) !== `DND5ECOMBAT.Recette.${p.type}.Nom` ? engineLoc(`Recette.${p.type}.Nom`) : mechanicLabel(p.type))}</span>
        <span class="dhb-mark dhb-mark-${p.state === "read" ? "read" : "guess"}">${escape(loc(p.state === "read" ? "Creature.MotPourMot" : "Creature.AVerifier"))}</span>
        ${p.fragments?.[0] ? `<span class="dhb-fragment">« ${escape(p.fragments[0])} »</span>` : ""}</label>`).join("");
    const gaps = verdict.gaps.map(g => `<li>${escape(mechanicLabel(g.kind ?? g.key ?? ""))}</li>`).join("");
    const advanced = `<details class="dhb-advanced"><summary>${escape(loc("Creature.AvanceTitre"))}</summary>
        <div class="dhb-field"><span class="dhb-label">${escape(loc("Creature.Champ.identifier"))}</span>
          <input type="text" data-feature="${i}" data-ffield="identifier" value="${escape(feature.identifier)}"></div>
        <p class="dhb-hint">${escape(loc("Creature.AvanceNature", { kind: loc(`Creature.Nature.${feature.kind}`), activation: labelOf(CONFIG.DND5E.activityActivationTypes?.[feature.activation.type]) || feature.activation.type }))}</p>
        ${verdict.layer && s.result.cards[i].reads?.keys?.length ? `<p class="dhb-hint">${escape(loc("Creature.AvanceCles", { keys: s.result.cards[i].reads.keys.join(", ") }))}</p>` : ""}
      </details>`;
    return `<article class="dhb-feature dhb-status-${status} ${feature.include ? "" : "dhb-excluded"}">
        <header>
          <label class="dhb-check"><input type="checkbox" data-feature="${i}" data-ffield="include" ${feature.include ? "checked" : ""}>
            <strong>${escape(feature.name)}</strong></label>
          <span class="dhb-section">${escape(loc(`Creature.Section.${feature.section}`))}</span>
          <span class="dhb-status">${escape(loc(`Creature.Etat.${status}`))}</span>
        </header>
        ${this.#dataLine(feature) ? `<p class="dhb-data">${escape(this.#dataLine(feature))}</p>` : ""}
        ${feature.status && !feature.status.apply ? `<label class="dhb-check dhb-hint"><input type="checkbox" data-feature="${i}" data-ffield="status.apply">
          ${escape(loc("Creature.EtatPropose", { status: labelOf(CONFIG.DND5E.conditionTypes?.[feature.status.status]) || feature.status.status }))}</label>` : ""}
        ${feature.status?.apply ? `<label class="dhb-check dhb-hint"><input type="checkbox" data-feature="${i}" data-ffield="status.apply" checked>
          ${escape(loc("Creature.EtatApplique", { status: labelOf(CONFIG.DND5E.conditionTypes?.[feature.status.status]) || feature.status.status }))}</label>` : ""}
        ${verdict.spells?.found.length ? `<p class="dhb-engine"><i class="fa-solid fa-book"></i> ${escape(loc("Creature.SortsTrouves", { spells: verdict.spells.found.join(", ") }))}</p>` : ""}
        ${verdict.spells?.missing.length ? `<p class="dhb-warn">${escape(loc("Creature.SortsAbsents", { spells: verdict.spells.missing.join(", ") }))}</p>` : ""}
        ${engineList}
        ${proposals ? `<div class="dhb-proposals"><p class="dhb-hint">${escape(loc("Creature.Propositions"))}</p>${proposals}</div>` : ""}
        ${gaps ? `<p class="dhb-hint">${escape(loc("Creature.RienNeFait"))}</p><ul class="dhb-gaps">${gaps}</ul>` : ""}
        ${notes ? `<ul class="dhb-notes">${notes}</ul>` : ""}
        ${status === "notRead" ? `<p class="dhb-warn">${escape(loc("Creature.PasAnglais"))}</p>` : ""}
        ${advanced}
      </article>`;
  }

  /* ------------------------------------------------------------------ */
  /*  Input                                                              */
  /* ------------------------------------------------------------------ */

  #onChange(event) {
    const el = event.target;
    const s = this.creature;
    if ( el.dataset.state ) { s[el.dataset.state] = el.value; return; }
    if ( !s.fields ) return;
    const value = (el.type === "checkbox") ? el.checked : ((el.type === "number") ? ((el.value === "") ? null : Number(el.value)) : el.value);
    if ( el.dataset.proposal ) {
      const [i, j] = el.dataset.proposal.split(":").map(Number);
      (s.checks[i] ??= [])[j] = el.checked;
      return;
    }
    if ( el.dataset.feature !== undefined ) {
      const i = Number(el.dataset.feature);
      const feature = s.fields.features[i];
      foundry.utils.setProperty(feature, el.dataset.ffield, (el.dataset.ffield === "identifier") ? String(value).trim() : value);
      // A change that changes the item: the card is asked again.
      if ( ["status.apply"].includes(el.dataset.ffield) ) s.result.cards[i] = cardOf(feature, s.result.spells);
      return this.render();
    }
    const path = el.dataset.field;
    if ( !path ) return;
    if ( path === "identifier" ) { s.identifierTouched = true; s.fields = withCreatureIdentifier(s.fields, String(value).trim()); s.override = false; }
    else foundry.utils.setProperty(s.fields, path, value);
    if ( (path === "name") && !s.identifierTouched ) s.fields = withCreatureIdentifier(s.fields, suggestIdentifier(String(value)));
    if ( ["name", "identifier"].includes(path) ) s.result.cards = s.fields.features.map(f => cardOf(f, s.result.spells));
    this.render();
  }

  /** Reads the text (again): the GM's corrections of a previous reading are dropped. */
  read() {
    const s = this.creature;
    const result = readCreatureText(s.text, { language: (s.language === "auto") ? null : s.language });
    if ( !result ) return ui.notifications.warn(loc("Creature.MoteurAncien"));
    // Proposals read word for word start ticked, guesses unticked: the GM confirms.
    const checks = result.cards.map(c => c.verdict.proposals.map(p => p.state === "read"));
    Object.assign(s, { result, fields: result.fields, checks, step: "review", override: false, identifierTouched: false });
    return this.render({ force: true });
  }

  /** The drafts to save, with the GM's ticks: one per feature, same order. */
  drafts() {
    const s = this.creature;
    return s.result.cards.map((c, i) => c.draft ? { ...c.draft, proposals: c.verdict.proposals.map((p, j) => ({ ...p, checked: !!s.checks[i]?.[j] })) } : null);
  }

  static #onRead() {
    const area = this.element.querySelector(".dhb-paste-text");
    if ( area ) this.creature.text = area.value;
    if ( !this.creature.text.trim() ) return ui.notifications.warn(loc("Coller.Vide"));
    this.read();
  }

  static #onBack() {
    this.creature.step = "paste";
    this.render();
  }

  /** Opens the automation of one feature in the creator (its creation is made, empty, the first time). */
  static async #onAutomate(event, target) {
    const feature = target.dataset.feature;
    const created = await ensureFeatureCreation(this.creature.managed, feature);
    return Creator.open(feature, { read: created });
  }

  /** Reads the creature's stat block again (from its biography): creating it again replaces it. */
  static async #onReread() {
    if ( creaturesSoon() ) return warnCreaturesSoon();
    const text = await creatureText(this.creature.managed);
    Object.assign(this.creature, { text, step: "paste" });
    if ( text.trim() ) return this.read();
    return this.render();
  }

  static async #onSheet() {
    const c = listCreatures().find(x => x.identifier === this.creature.managed);
    (await fromUuid(c?.uuid ?? ""))?.sheet?.render(true);
  }

  /** Forceable refusal: the identifier is taken; the GM confirms and is told. */
  static async #onForce() {
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: loc("Creature.Forcer") },
      content: `<p>${escape(creatureProblems(this.creature.fields).map(([k, d]) => loc(k, d)).join(" "))}</p><p>${escape(loc("Creature.ForcerAide"))}</p>` });
    if ( !ok ) return;
    this.creature.override = true;
    this.render();
  }

  /** Creates the creature, then opens its sheet. */
  static async #onCreate(event, target) {
    const s = this.creature;
    target.disabled = true;
    let out;
    try {
      out = await createCreature({ reading: s.result.reading, fields: s.fields, drafts: this.drafts(), override: s.override, spells: s.result.spells });
    } catch(err) {
      target.disabled = false;
      return ui.notifications.error(err.message);
    }
    if ( s.override ) ui.notifications.warn(loc("Creature.Force", { name: out.actor.name }));
    ui.notifications.info(loc("Creature.Cree", { name: out.actor.name, n: out.saved.length }));
    if ( out.refused.length ) ui.notifications.warn(loc("Creature.Refusees", { ids: out.refused.map(r => r.identifier).join(", ") }));
    await this.close();
    out.actor.sheet?.render(true);
    return out;
  }
}
