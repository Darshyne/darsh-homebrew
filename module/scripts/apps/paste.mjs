/**
 * Creation from a pasted text (Homebrew ++ lot 4), GM only: paste the text of a spell, a feature or a magic item you own, check
 * what was read on a review screen, then create the item and open its draft in the creator. The review screen keeps the "new /
 * already exists" banner and the count line on top and the buttons below, and puts the rest in three tabs (Foundry's tab groups):
 * Summary (the four groups, the default), Text (the pasted text painted by group), Fields (the recognized fields, editable).
 *
 * The text stays in the GM's world: it becomes the description of an item of the world compendium, and nothing else keeps it.
 * Nothing is sent anywhere: the reading is the engine's rule-based reader, in this browser.
 * All the logic is in core/import.mjs, core/draft.mjs and runtime/reader.mjs; here, only the display and the clicks.
 */
import { MODULE_ID, loc, escape, option, labelOf } from "../shared.mjs";
import { suggestIdentifier } from "../core/creations.mjs";
import { PASTE_NATURES, PASTE_NATURE_KEYS, ACTIVITY_KINDS, scalingLine } from "../core/import.mjs";
import { homebrewPack } from "../adapter/compendium.mjs";
import { readerSupported, statBlockSupported, rulesFor } from "../adapter/engine.mjs";
import { knownState, ruleNeeds, missingForRule } from "../core/known.mjs";
import { identityProblems } from "../runtime/workshop.mjs";
import { readPasted, createFromText, summaryOfPasted } from "../runtime/reader.mjs";
import { readingFacts, readingWarnings } from "./reading-panel.mjs";
import { blockersOf, choicesOf } from "../core/summary.mjs";
import { summaryBlock, paintedBlock, countLine } from "./paste-summary.mjs";
import { WARNING_CODES } from "../core/draft.mjs";
import { Creator } from "./creator.mjs";
import { lookUp, lookUpIdentifier, withVerdicts } from "../runtime/recognize.mjs";
import { existingBlock, bindExisting, confirmDespiteExisting } from "./existing.mjs";
import { proposeFor } from "../runtime/icons.mjs";
import { iconRow, bindIconRow } from "./icon-row.mjs";
import { creaturesSoon, soonBadge, warnCreaturesSoon } from "./soon.mjs";
import { reminderFrom } from "../core/reminder.mjs";
import { reminderForPasted } from "../runtime/reminder.mjs";
import { reminderOffHint } from "./reminder-card.mjs";

const { ApplicationV2 } = foundry.applications.api;

const configOptions = (table, current, { blank=false }={}) => `${blank ? option("", "—", !current) : ""}${Object.entries(table ?? {}).map(([k, v]) => option(k, labelOf(v) || k, k === current)).join("")}`;

/** One built effect, in the GM's words: "Resistance to Fire", "+2 to AC", "Fly Speed 60 ft"… */
function buffLabel({ what, values: v={} }) {
  const config = (table, key) => labelOf(CONFIG.DND5E[table]?.[key]) || key;
  const data = {
    types: (v.types ?? []).map(t => config("damageTypes", t)).join(", "),
    bonus: (n => ((n > 0) ? `+${n}` : String(n ?? "")))((what === "speed") ? v.value : v.bonus), value: v.value,
    movement: config("movementTypes", v.movement ?? "walk"), formula: v.formula ?? "",
    abilities: (v.abilities ?? []).map(a => config("abilities", a)).join(", ")
  };
  const key = (what === "speed") ? `speed.${v.op ?? "add"}` : (what === "saveMode") ? `saveMode.${(v.mode ?? 1) > 0 ? "advantage" : "disadvantage"}` : what;
  return loc(`Coller.Effet.${key}`, data);
}

/** The name of the highlight that shows a quoted sentence in the pasted text (`::highlight(dhb-focus)` in the stylesheet). */
const FOCUS = "dhb-focus";

/** A DOM range over the characters `start`–`end` of an element's text (its text nodes, in order). */
function rangeAt(root, start, end) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let at = 0;
  let begun = false;
  for ( let node = walker.nextNode(); node; node = walker.nextNode() ) {
    const length = node.nodeValue.length;
    if ( !begun && (start < at + length) ) { range.setStart(node, start - at); begun = true; }
    if ( begun && (end <= at + length) ) { range.setEnd(node, end - at); return range; }
    at += length;
  }
  return null;
}

export class PasteWindow extends ApplicationV2 {
  constructor(options={}) {
    super(options);
    this.paste = { step: "paste", text: "", language: "auto", nature: "auto", result: null, fields: null, identifier: "", identifierTouched: false, override: false,
      img: "", imgTouched: false,
      // The GM's "remind in chat what is left to handle by hand" switch (core/reminder.mjs); `creatureSoon`: a stat block was pasted.
      remind: true, creatureSoon: false };
  }

  static DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-paste`,
    classes: ["dhb-creator", "dhb-paste", "das-themed"],
    window: { icon: "fa-solid fa-paste", resizable: true, title: "DHB.Coller.Titre" },
    position: { width: 920, height: 760 },
    actions: { read: PasteWindow.#onRead, back: PasteWindow.#onBack, create: PasteWindow.#onCreate, showFields: PasteWindow.#onShowFields }
  };

  /** The review screen's tabs (Foundry's tab groups: `tabGroups.review` is the open one, `changeTab` switches without a render). */
  static TABS = {
    review: {
      initial: "summary",
      tabs: [
        { id: "summary", icon: "fa-solid fa-list-check", label: "DHB.Coller.Onglet.summary" },
        { id: "text", icon: "fa-solid fa-align-left", label: "DHB.Coller.Onglet.text" },
        { id: "fields", icon: "fa-solid fa-pen-to-square", label: "DHB.Coller.Onglet.fields" }
      ]
    }
  };

  /** Opens the window (one at a time). */
  static open() {
    if ( !game.user.isGM ) return ui.notifications.warn(loc("Refus.MJSeul"));
    if ( !readerSupported() ) return ui.notifications.warn(loc("Lecture.MoteurAncien"));
    const open = foundry.applications.instances.get(`${MODULE_ID}-paste`);
    if ( open ) { open.bringToFront(); return open; }
    return new PasteWindow().render({ force: true });
  }

  async _renderHTML() {
    const root = document.createElement("div");
    root.className = "dhb-body";
    if ( this.paste.step === "review" ) this.icons = await this.#icons();
    root.innerHTML = (this.paste.step === "paste") ? this.#paste() : this.#review();
    return root;
  }

  /** The icons proposed for what was read (nature, school, damage types, name); the best one is taken until the GM chooses. */
  async #icons() {
    const s = this.paste;
    const f = s.fields;
    if ( !f ) return null;
    const n = PASTE_NATURES[f.nature] ?? {};
    const damageTypes = [...(f.activity?.damage ?? []).map(d => d.type), ...((f.activity?.kind === "heal") ? ["healing"] : [])];
    const proposal = await proposeFor({ type: n.type, subtype: n.subtype ?? null, school: f.school, damageTypes, name: f.name });
    if ( !s.imgTouched ) s.img = proposal.icons[0] ?? "";
    return proposal;
  }

  _replaceHTML(result, content) {
    // A field changed re-renders the window: the open tab keeps its scroll, and a sentence shown in the text is no longer shown.
    const scrolled = content.querySelector(".dhb-tab-body.active")?.scrollTop ?? 0;
    globalThis.CSS?.highlights?.delete(FOCUS);
    content.replaceChildren(result);
    const body = content.querySelector(".dhb-tab-body.active");
    if ( body ) body.scrollTop = scrolled;
  }

  _onFirstRender() {
    this.element.addEventListener("change", event => this.#onChange(event));
    // "This already exists": a match becomes the model of a creation in the creator.
    bindExisting(this.element, { onModel: doc => Creator.openFromItem(doc) });
    bindIconRow(this.element, { current: () => this.paste.img, onPick: path => { Object.assign(this.paste, { img: path, imgTouched: true }); this.render(); } });
    // A sentence quoted in the summary: shown in the pasted text.
    this.element.addEventListener("click", event => {
      const q = event.target.closest?.(".dhb-tab-summary .dhb-sum-quote");
      if ( q ) this.focusQuote(q.textContent);
    });
  }

  _onClose(options) {
    globalThis.CSS?.highlights?.delete(FOCUS);
    return super._onClose(options);
  }

  /**
   * Opens the Text tab on a sentence: the sentence is highlighted (CSS custom highlight, no re-render) and scrolled into view.
   * Found again in the painted copy by its words, whatever the spaces between them.
   * @param {string} fragment
   * @returns {boolean} whether the sentence was found
   */
  focusQuote(fragment) {
    this.changeTab("text", "review", { force: true });
    globalThis.CSS?.highlights?.delete(FOCUS);
    const box = this.element.querySelector(".dhb-pasted");
    const words = String(fragment ?? "").trim().split(/\s+/).filter(Boolean);
    if ( !box || !words.length ) return false;
    const found = new RegExp(words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")).exec(box.textContent);
    if ( !found ) return false;
    const range = rangeAt(box, found.index, found.index + found[0].length);
    if ( !range ) return false;
    if ( globalThis.Highlight && globalThis.CSS?.highlights ) CSS.highlights.set(FOCUS, new Highlight(range));
    range.startContainer.parentElement?.scrollIntoView({ block: "center" });
    return true;
  }

  /** What already exists under the name read (compendium indexes only), same item type; DAS · Core's verdict read after. */
  #existing() {
    const f = this.paste.fields;
    if ( !f?.name?.trim() ) return [];
    const type = PASTE_NATURES[f.nature]?.type;
    const hits = lookUp({ name: f.name, documentName: "Item", types: type ? [type] : null }).hits;
    if ( hits.length ) withVerdicts(hits).then(read => { if ( read && this.rendered ) this.render(); });
    return hits;
  }

  /**
   * The first line of the review: already here and automated, automated by DAS but not here (only the item is missing), already
   * here but not automated, or new — one sentence, always shown. The rules DAS · Core reads under the identifier count even when no
   * compendium holds the item; an item under that identifier (any name) counts as having it.
   */
  #knownLine() {
    const s = this.paste;
    const f = s.fields;
    if ( !f?.name?.trim() ) return "";
    const identifier = s.identifier || suggestIdentifier(f.name);
    const type = PASTE_NATURES[f.nature]?.type;
    const byIdentifier = lookUpIdentifier({ identifier, types: type ? [type] : null });
    const { state, automated, where } = knownState({ hits: this.existing ?? [], byIdentifier, coreRules: rulesFor(identifier) });
    const icon = { automated: "fa-circle-check", ruleOnly: "fa-wand-magic-sparkles", checking: "fa-spinner fa-spin", exists: "fa-circle-half-stroke", new: "fa-circle-plus" }[state];
    const names = automated.length ? automated.join(", ") : f.name;
    const place = where ? (where.packageTitle && (where.packageTitle !== where.packLabel) ? `${where.packLabel} · ${where.packageTitle}` : (where.packLabel || where.packageTitle || "")) : "";
    return `<p class="dhb-known dhb-known-${state}"><i class="fa-solid ${icon}" inert></i> ${escape(loc(`Existant.Etat.${state}`, { name: names, identifier: rulesFor(identifier)?.identifier ?? identifier, where: place }))}</p>`;
  }

  /**
   * DAS · Core (or another module) already has a rule for the identifier: two choices, in the always-visible head of the review —
   * create the item and let that rule automate it (default), or replace the rule with the workshop's own in this world.
   * For the first, what the rule works on (an attack, a save…) is checked on the item the fields describe.
   */
  #ruleChoice() {
    // `paste.ruleChoice`: "keep" (the default, set at each reading) creates the item and lets the existing rule automate it;
    // "replace" creates it with the workshop's own automation in place of the rule (the creator's override box).
    if ( !this.ruleTaken ) return "";
    const s = this.paste;
    const f = s.fields;
    const id = this.rule?.identifier ?? s.identifier;
    const kinds = [f.activity?.kind, f.summon?.apply ? "summon" : null].filter(k => k && (k !== "none"));
    const needs = ruleNeeds(this.rule?.entry);
    const missing = missingForRule(needs, { kinds, melee: f.activity?.range === "melee" });
    const needText = list => list.map(n => loc(`Regle.Besoin.${n}`)).join(", ");
    const check = (s.ruleChoice === "keep") && needs.length ? (missing.length
      ? `<p class="dhb-warn dhb-rule-missing" data-action="showFields" data-show-field="activity" data-tooltip="${escape(loc("Coller.VoirChamp"))}"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(loc("Regle.Manque", { needs: needText(missing) }))}</p>`
      : `<p class="dhb-hint dhb-rule-met"><i class="fa-solid fa-check" inert></i> ${escape(loc("Regle.Present", { needs: needText(needs) }))}</p>`) : "";
    const option = (value, icon, title, hint, cls) => `<label class="dhb-rule-option${(s.ruleChoice === value) ? " active" : ""}">
        <input type="radio" name="dhb-rule-choice" data-rule-choice="${value}" ${(s.ruleChoice === value) ? "checked" : ""}>
        <span><strong><i class="fa-solid ${icon}" inert></i> ${escape(title)}</strong> <span class="${cls}">${escape(hint)}</span></span></label>`;
    return `<fieldset class="dhb-rule-choice" data-rule="${escape(id)}">
        <legend>${escape(loc("Regle.Titre", { id }))}</legend>
        ${option("keep", "fa-wand-magic-sparkles", loc("Regle.Garder"), loc("Regle.GarderAide", { id }), "dhb-hint")}
        ${check}
        ${option("replace", "fa-right-left", loc("Regle.Remplacer"), loc("Regle.RemplacerAide", { id }), "dhb-warn")}
      </fieldset>`;
  }

  /**
   * The pasted text read again with the existing rule's entry, so that what the rule already covers leaves "to handle by hand"
   * (DAS · Core's reader, `entry`). Kept until the text, the nature or the rule changes; the fields stay the first reading's.
   */
  #ruleReading() {
    const s = this.paste;
    const key = `${this.rule?.identifier}|${s.fields?.nature}|${s.text}`;
    if ( this.ruleRead?.key !== key ) {
      const read = this.rule?.entry ? readPasted(s.text, { language: (s.language === "auto") ? null : s.language, nature: s.fields?.nature, entry: this.rule.entry }) : null;
      this.ruleRead = { key, result: read ?? s.result };
    }
    return this.ruleRead.result;
  }

  /* ------------------------------------------------------------------ */
  /*  The two screens                                                    */
  /* ------------------------------------------------------------------ */

  #paste() {
    const s = this.paste;
    return `<div class="dhb-step">
        <h3>${escape(loc("Coller.Invite"))}</h3>
        <p class="dhb-hint">${escape(loc("Coller.Aide"))}</p>
        <textarea class="dhb-paste-text" data-state="text" rows="16" placeholder="${escape(loc("Coller.Exemple"))}">${escape(s.text)}</textarea>
        <div class="dhb-paste-options">
          <label>${escape(loc("Coller.Champ.nature"))} <select data-state="nature">${option("auto", loc("Coller.Auto"), s.nature === "auto")}
            ${PASTE_NATURE_KEYS.map(n => option(n, loc(`Coller.Nature.${n}`), s.nature === n)).join("")}
            ${creaturesSoon() ? `<option value="creature" disabled title="${escape(loc("Bientot.Creatures"))}">${escape(`${loc("Coller.Nature.creature")} · ${loc("Bientot.Badge")}`)}</option>`
              : (statBlockSupported() ? option("creature", loc("Coller.Nature.creature"), s.nature === "creature") : "")}</select></label>
          <label>${escape(loc("Coller.Langue"))} <select data-state="language">${option("auto", loc("Coller.Auto"), s.language === "auto")}
            ${["en", "fr"].map(l => option(l, loc(`Lecture.Langue.${l}`), s.language === l)).join("")}</select></label>
        </div>
        <p class="dhb-hint"><i class="fa-solid fa-lock"></i> ${escape(loc("Coller.Prive"))}</p>
        ${s.creatureSoon ? `<p class="dhb-warn dhb-soon-note"><i class="fa-solid fa-dragon" inert></i> ${soonBadge()} ${escape(loc("Bientot.Colle"))}</p>` : ""}
      </div>
      <footer class="dhb-footer"><button type="button" data-action="read"><i class="fa-solid fa-book-open-reader"></i> ${escape(loc("Coller.Lire"))}</button></footer>`;
  }

  /** A field of the review screen: its label, its mark (read, guessed, default) and its control; marked when it blocks creating. */
  #field(key, control, { mark=null }={}) {
    const m = mark ?? this.paste.result.marks[key] ?? "default";
    if ( m === "guess" ) this.guessed.push(key);
    const faulty = (this.blockers ?? []).some(b => b.field === key);
    return `<div class="dhb-field dhb-review-field${faulty ? " dhb-field-faulty" : ""}" data-review-field="${key}"><span class="dhb-label">${escape(loc(`Coller.Champ.${key}`))}
        <span class="dhb-mark dhb-mark-${m}">${escape(loc(`Coller.Marque.${m}`))}</span></span>${control}</div>`;
  }

  #review() {
    const s = this.paste;
    const { reading, notes, draft } = s.result;
    const f = s.fields;
    // What blocks the Create button, worked out first: the faulty fields are marked as they are drawn.
    const all = identityProblems({ name: f.name, identifier: s.identifier, override: s.override });
    // "Already automated elsewhere" is not a block here: the GM picks one of the two choices of `#ruleChoice`.
    this.ruleTaken = all.some(([key]) => key === "Identite.DejaAutomatise");
    this.rule = this.ruleTaken ? (rulesFor(s.identifier) ?? { identifier: s.identifier, keys: [], entry: null }) : null;
    const keepRule = this.ruleTaken && (s.ruleChoice !== "replace");
    const problems = all.filter(([key]) => key !== "Identite.DejaAutomatise");
    this.blockers = blockersOf(problems, { pack: !!homebrewPack(), creature: reading.nature === "creature" });
    this.guessed = [];
    const summary = summaryOfPasted(keepRule ? this.#ruleReading() : s.result, f);
    // The rule that automates the item instead of the proposals (apps/paste-summary.mjs reads it from the summary).
    summary.rule = keepRule ? this.rule.identifier : null;
    const input = (path, value, type="text", extra="") => `<input type="${type}" data-field="${path}" value="${escape(value ?? "")}" ${extra}>`;
    const check = (path, value) => `<input type="checkbox" data-field="${path}" ${value ? "checked" : ""}>`;
    const select = (path, options) => `<select data-field="${path}">${options}</select>`;

    const rows = [];
    rows.push(this.#field("nature", select("nature", PASTE_NATURE_KEYS.map(n => option(n, loc(`Coller.Nature.${n}`), f.nature === n)).join(""))));
    rows.push(this.#field("name", input("name", f.name)));
    rows.push(this.#field("identifier", input("identifier", s.identifier), { mark: "default" }));
    rows.push(`<div class="dhb-field dhb-review-field"><span class="dhb-label">${escape(loc("Identite.Image"))}</span>
      <div class="dhb-img">${s.img ? `<img src="${escape(s.img)}" alt="">` : ""}<input type="text" data-state-img value="${escape(s.img)}"></div>
      ${iconRow(this.icons, s.img)}</div>`);
    if ( f.nature === "spell" ) {
      rows.push(this.#field("level", input("level", f.level, "number", "min=\"0\" max=\"9\" step=\"1\"")));
      rows.push(this.#field("school", select("school", configOptions(CONFIG.DND5E.spellSchools, f.school, { blank: true }))));
      rows.push(this.#field("activation", `${select("activation.type", ["action", "bonus", "reaction", "minute", "hour"].map(t => option(t, labelOf(CONFIG.DND5E.activityActivationTypes?.[t]) || t, f.activation.type === t)).join(""))}
        ${f.activation.condition ? `<p class="dhb-hint">${escape(f.activation.condition)}</p>` : ""}`));
      rows.push(this.#field("range", `${select("range.units", ["self", "touch", "ft", "mi", "spec", "any"].map(u => option(u, loc(`Coller.Portee.${u}`), f.range.units === u)).join(""))}
        ${["ft", "mi"].includes(f.range.units) ? input("range.value", f.range.value, "number", "min=\"0\"") : ""}`));
      rows.push(this.#field("components", `<label>${check("components.vocal", f.components.vocal)} V</label> <label>${check("components.somatic", f.components.somatic)} S</label>
        <label>${check("components.material", f.components.material)} M</label> ${f.components.material ? input("components.materials", f.components.materials) : ""}`));
      rows.push(this.#field("duration", `${select("duration.units", ["inst", "round", "minute", "hour", "day", "year", "perm", "disp", "spec"].map(u => option(u, loc(`Coller.Duree.${u}`), f.duration.units === u)).join(""))}
        ${["round", "minute", "hour", "day", "year"].includes(f.duration.units) ? input("duration.value", f.duration.value, "number", "min=\"0\"") : ""}`));
      rows.push(this.#field("concentration", check("concentration", f.concentration)));
      rows.push(this.#field("ritual", check("ritual", f.ritual)));
    }
    if ( ["equipment", "weapon", "consumable"].includes(f.nature) ) {
      rows.push(this.#field("rarity", select("rarity", configOptions(CONFIG.DND5E.itemRarity, f.rarity, { blank: true }))));
      rows.push(this.#field("attunement", check("attunement", f.attunement)));
      rows.push(this.#field("charges", `${input("charges", f.charges, "number", "min=\"0\"")}
        ${f.recharge ? `<span class="dhb-hint">${escape(loc("Coller.Recharge", { formula: f.recharge.formula || loc("Coller.Toutes"), period: loc(`Coller.Periode.${f.recharge.period === "dusk" ? "dusk" : "dawn"}`) }))}</span>` : ""}`));
    }
    const a = f.activity;
    rows.push(this.#field("activity", select("activity.kind", ACTIVITY_KINDS.map(k => option(k, loc(`Coller.Activite.${k}`), a.kind === k)).join(""))));
    if ( a.kind === "save" ) {
      rows.push(this.#field("ability", select("activity.ability", configOptions(CONFIG.DND5E.abilities, a.ability, { blank: true })), { mark: s.result.marks.activity }));
      rows.push(this.#field("onSave", select("activity.onSave", ["half", "none"].map(v => option(v, loc(`Coller.Reussite.${v}`), a.onSave === v)).join("")), { mark: s.result.marks.activity }));
    }
    if ( a.kind === "attack" ) rows.push(this.#field("attack", select("activity.range", ["melee", "ranged"].map(v => option(v, loc(`Coller.Attaque.${v}`), a.range === v)).join("")), { mark: s.result.marks.activity }));
    if ( a.kind === "heal" ) rows.push(this.#field("healing", input("activity.healing", a.healing), { mark: s.result.marks.activity }));
    if ( ["save", "attack"].includes(a.kind) ) {
      const parts = (a.damage ?? []).map((d, i) => `<div class="dhb-damage-row">${input(`activity.damage.${i}.formula`, d.formula)}
        ${select(`activity.damage.${i}.type`, configOptions(CONFIG.DND5E.damageTypes, d.type, { blank: true }))}</div>`).join("");
      rows.push(this.#field("damage", parts || `<span class="dhb-hint">${escape(loc("Coller.Aucun"))}</span>`));
    }
    rows.push(this.#field("area", `${select("area.shape", `${option("", loc("Coller.Aucun"), !f.area)}${["sphere", "radius", "cone", "cube", "cylinder", "line", "square", "circle"].map(k => option(k, labelOf(CONFIG.DND5E.areaTargetTypes?.[k]) || k, f.area?.shape === k)).join("")}`)}
      ${f.area ? `${input("area.size", f.area.size, "number", "min=\"0\"")} <span class="dhb-hint">${escape(CONFIG.DND5E.movementUnits?.ft?.abbreviation ?? "ft")}</span>` : ""}`));
    if ( f.scaling.mode !== "none" ) {
      const [key, data] = scalingLine(f.scaling);
      const units = (f.scaling.what === "duration") ? { units: labelOf(CONFIG.DND5E.timePeriods?.[data.units]) || data.units } : {};
      rows.push(this.#field("scaling", `<label>${check("scalingKept", true)} ${escape(loc(`Coller.Montee.${key}`, { ...data, ...units }))}</label>`, { mark: s.result.marks.scaling }));
    }
    // Effects built from the text (Resistance, AC, Speed…), each ticked or not.
    if ( f.buffs?.length ) rows.push(this.#field("buffs", f.buffs.map((b, i) => `<label class="dhb-buff">${check(`buffs.${i}.apply`, b.apply)} ${escape(buffLabel(b))}</label>`).join("<br>")));
    // A creature embedded in a summon spell: created from its stat block and summoned by the item's summon activity.
    if ( f.summon ) rows.push(this.#field("summon", `<label>${check("summon.apply", f.summon.apply)} ${escape(f.summon.name)}</label>`, { mark: s.result.marks.summon }));
    if ( f.status ) rows.push(this.#field("status", `<label>${check("status.apply", f.status.apply)} ${escape(loc("Coller.Etat", { status: labelOf(CONFIG.DND5E.conditionTypes?.[f.status.status]) || f.status.status }))}</label>`));

    const blocked = this.blockers.length > 0;
    const reasons = this.blockers.map(b => loc(b.key, b.data));
    const faultyField = this.blockers.some(b => b.field);
    this.existing = this.#existing();
    const warnings = draft.warnings.filter(w => WARNING_CODES.includes(w.code)).length;
    const leftToGm = summary.counts.manual + summary.counts.unread;
    // A small badge on a tab label: what is left to the GM, the warnings about the text, a field that blocks or was guessed.
    const badges = {
      summary: leftToGm ? { n: leftToGm, level: "warn", tip: loc("Coller.OngletAide.summary", { n: leftToGm }) } : null,
      text: warnings ? { n: warnings, level: "warn", tip: loc("Coller.OngletAide.text", { n: warnings }) } : null,
      fields: faultyField ? { n: "!", level: "error", tip: loc("Coller.OngletAide.blocked") }
        : (this.guessed.length ? { n: this.guessed.length, level: "warn", tip: loc("Coller.OngletAide.guess", { n: this.guessed.length }) } : null)
    };
    const tabs = Object.values(this._prepareTabs("review"));
    const nav = tabs.map(t => {
      const b = badges[t.id];
      return `<a data-action="tab" data-group="review" data-tab="${t.id}" class="${t.active ? "active" : ""}" ${b ? `data-tooltip="${escape(b.tip)}"` : ""}>
        <i class="${t.icon}" inert></i> <span>${escape(game.i18n.localize(t.label))}</span>${b ? ` <span class="dhb-tab-badge dhb-tab-badge-${b.level}">${escape(b.n)}</span>` : ""}</a>`;
    }).join("");
    const section = (id, html) => `<section class="tab dhb-tab-body dhb-tab-${id}${tabs.find(t => t.id === id)?.active ? " active" : ""}" data-group="review" data-tab="${id}">${html}</section>`;
    return `<div class="dhb-step dhb-review">
        <div class="dhb-review-head">
          ${this.#knownLine()}
          ${this.#ruleChoice()}
          ${existingBlock(this.existing)}
          ${countLine(summary)}
        </div>
        <nav class="sheet-tabs tabs" aria-roledescription="${escape(game.i18n.localize("SHEETS.FormNavLabel"))}">${nav}</nav>
        ${section("summary", `${summaryBlock(summary, { head: false })}
          ${this.#reminderOption(summary)}
          <p class="dhb-hint"><i class="fa-solid fa-hand-pointer" inert></i> ${escape(loc("Coller.CitationAide"))}</p>`)}
        ${section("text", `${readingFacts(draft, { markup: true })}
          ${readingWarnings(draft)}
          ${paintedBlock(reading, summary)}`)}
        ${section("fields", `${notes.map(code => `<p class="${["natureUnsure", "creature"].includes(code) ? "dhb-warn" : "dhb-hint"}"><i class="fa-solid fa-circle-info"></i> ${escape(loc(`Coller.Note.${code}`))}</p>`).join("")}
          <div class="dhb-review-grid">${rows.join("")}</div>`)}
      </div>
      <footer class="dhb-footer">
        <button type="button" data-action="back"><i class="fa-solid fa-arrow-left"></i> ${escape(loc("Bouton.Precedent"))}</button>
        ${blocked ? `<p class="dhb-error dhb-blocked-reason"${faultyField ? ` data-action="showFields" data-tooltip="${escape(loc("Coller.VoirChamp"))}"` : ""}><i class="fa-solid fa-ban" inert></i> ${escape(loc("Coller.Bloque", { reasons: reasons.join(" · ") }))}</p>` : ""}
        <button type="button" data-action="create" ${blocked ? `disabled title="${escape(reasons.join("\n"))}"` : ""}><i class="fa-solid fa-wand-magic-sparkles"></i> ${escape(loc(this.ruleTaken ? (keepRule ? "Regle.CreerGarder" : "Regle.CreerRemplacer") : "Coller.Creer"))}</button>
      </footer>`;
  }

  /**
   * Under the summary, when something is left to the GM (by hand, not understood, a proposal left unticked): the switch of the
   * reminder shown with the item's chat card. On by default; editable later in the creator.
   */
  #reminderOption(summary) {
    const n = reminderFrom(summary).lines.length;
    if ( !n ) return "";
    return `<div class="dhb-reminder-option">
        <label class="dhb-check"><input type="checkbox" data-state-remind ${this.paste.remind ? "checked" : ""}> <i class="fa-solid fa-hand" inert></i> ${escape(loc("Rappel.Option"))}</label>
        <p class="dhb-hint">${escape(loc("Rappel.OptionAide", { n }))}</p>
        ${reminderOffHint()}
      </div>`;
  }

  /* ------------------------------------------------------------------ */
  /*  Input                                                              */
  /* ------------------------------------------------------------------ */

  #onChange(event) {
    const el = event.target;
    const s = this.paste;
    if ( el.dataset.ruleChoice ) { s.ruleChoice = el.dataset.ruleChoice; return this.render(); }
    if ( el.dataset.state ) { s[el.dataset.state] = el.value; return; }
    if ( el.hasAttribute("data-state-img") ) { Object.assign(s, { img: el.value.trim(), imgTouched: true }); return this.render(); }
    if ( el.hasAttribute("data-state-remind") ) { s.remind = el.checked; return; }
    // A proposal ticked or unticked in the summary: what will be automated when the item is created.
    if ( el.dataset.proposal !== undefined ) {
      const p = s.result?.draft?.proposals.find(x => x.id === Number(el.dataset.proposal));
      if ( p ) p.checked = el.checked;
      return this.render();
    }
    const path = el.dataset.field;
    if ( !path || !s.fields ) return;
    const value = (el.type === "checkbox") ? el.checked : ((el.type === "number") ? ((el.value === "") ? null : Number(el.value)) : el.value);
    if ( path === "nature" ) return this.#reread({ nature: value });
    if ( path === "identifier" ) { s.identifier = String(value).trim(); s.identifierTouched = true; s.override = false; s.ruleChoice = "keep"; }
    else if ( path === "scalingKept" ) { if ( !value ) s.fields.scaling = { mode: "none" }; }
    else if ( path === "area.shape" ) s.fields.area = value ? { shape: value, size: s.fields.area?.size ?? 5, width: s.fields.area?.width ?? null, height: s.fields.area?.height ?? null } : null;
    else if ( path === "activity.kind" ) s.fields.activity = { kind: value, ...((value === "save") ? { ability: "", onSave: "half", damage: s.fields.activity.damage ?? [] } : {}),
      ...((value === "attack") ? { range: "ranged", spell: s.fields.nature === "spell", damage: s.fields.activity.damage ?? [] } : {}), ...((value === "heal") ? { healing: "", modifier: false } : {}) };
    else foundry.utils.setProperty(s.fields, path, value);
    if ( (path === "name") && !s.identifierTouched ) s.identifier = suggestIdentifier(String(value));
    this.render();
  }

  /** Reads the text (again): the fields are the reader's, the GM's corrections of a previous reading are dropped. */
  #reread({ nature=null }={}) {
    const s = this.paste;
    const chosen = nature ?? ((s.nature === "auto") ? null : s.nature);
    s.creatureSoon = false;
    // A creature stat block (chosen, or recognized by DAS · Core): its own review, with the same text.
    if ( statBlockSupported() && ((chosen === "creature") || (!chosen && (readPasted(s.text, { language: (s.language === "auto") ? null : s.language })?.reading?.nature === "creature"))) ) {
      // Creature creation is switched off for now (core/features.mjs): the window stays on the text and says so.
      if ( creaturesSoon() ) {
        Object.assign(s, { step: "paste", creatureSoon: true, nature: (s.nature === "creature") ? "auto" : s.nature });
        warnCreaturesSoon();
        return this.render();
      }
      this.close();
      return game.modules.get(MODULE_ID)?.api?.creature?.({ text: s.text });
    }
    const result = readPasted(s.text, { language: (s.language === "auto") ? null : s.language, nature: chosen });
    if ( !result ) return ui.notifications.warn(loc("Lecture.MoteurAncien"));
    Object.assign(s, { result, fields: result.fields, step: "review", override: false, ruleChoice: "keep" });
    this.tabGroups.review = "summary";
    if ( !s.identifierTouched ) s.identifier = suggestIdentifier(result.fields.name);
    this.render();
  }

  static #onRead() {
    const area = this.element.querySelector(".dhb-paste-text");
    if ( area ) this.paste.text = area.value;
    if ( !this.paste.text.trim() ) return ui.notifications.warn(loc("Coller.Vide"));
    this.#reread();
  }

  /** The reason Create waits names a field (or a line names one, `data-show-field`): open the Fields tab on it. */
  static #onShowFields(event, target) {
    this.changeTab("fields", "review", { force: true });
    const named = target?.dataset?.showField;
    const field = this.element.querySelector(named ? `.dhb-review-field[data-review-field="${named}"]` : ".dhb-field-faulty");
    field?.scrollIntoView({ block: "center" });
    field?.querySelector("input, select")?.focus();
  }

  static #onBack() {
    this.paste.step = "paste";
    this.render();
  }

  /** Creates the item in the workshop's compendium, then opens its draft in the creator. */
  static async #onCreate(event, target) {
    const s = this.paste;
    // Forceable: the name already exists somewhere; the GM confirms creating it anyway.
    if ( !(await confirmDespiteExisting(s.fields.name, this.existing)) ) return;
    // A rule exists elsewhere: either choice creates the item under its identifier (`#ruleChoice`).
    const keepRule = this.ruleTaken && (s.ruleChoice !== "replace");
    if ( this.ruleTaken ) s.override = true;
    target.disabled = true;
    let item;
    try {
      // What is left to handle by hand goes with the item, switched as the GM left it (kept off rather than dropped: the creator can turn it on).
      const reminder = reminderForPasted(s.result, s.fields, { on: s.remind });
      item = await createFromText({ reading: s.result.reading, fields: s.fields, identifier: s.identifier, override: s.override, img: s.img, reminder });
    } catch(err) {
      target.disabled = false;
      return ui.notifications.error(err.message);
    }
    // The existing rule automates it: no draft, no Homebrew rule; the item's sheet opens.
    if ( keepRule ) {
      ui.notifications.info(loc("Regle.Cree", { name: item.name, id: this.rule?.identifier ?? s.identifier }));
      await this.close();
      item.sheet?.render(true);
      return item;
    }
    ui.notifications.info(loc("Coller.Cree", { name: item.name }));
    await this.close();
    // The creator reads the created item's text again; the GM's ticks here go with it.
    return Creator.open(s.identifier, { read: true, choices: choicesOf(s.result.draft) });
  }
}
