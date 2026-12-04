/**
 * The summary a GM reads right after a pasted text is read (core/summary.mjs): what DAS will automate (ticked recipes, with their
 * values), what the item sheet holds, what is understood and left to the GM (with the reason), what was not understood — each line
 * with the sentence it comes from; and the pasted text painted with the same four colours. Display only.
 */
import { loc, engineLoc, escape, labelOf } from "../shared.mjs";
import { SUMMARY_GROUPS, paintedText } from "../core/summary.mjs";
import * as engine from "../adapter/engine.mjs";

const ICONS = { automated: "fa-wand-magic-sparkles", sheet: "fa-file-lines", manual: "fa-hand", unread: "fa-circle-question" };

/** DAS · Core's name for a mechanic, or its code when this DAS · Core has no label for it. */
export function mechanicLabel(kind) {
  const key = `DND5ECOMBAT.Lecture.Mecanique.${kind}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : kind;
}

const has = key => game.i18n.has(`DND5ECOMBAT.${key}`);
const config = (table, key) => labelOf(CONFIG.DND5E?.[table]?.[key]) || key;
/** §619 of DAS · Core: which option of a choice a line belongs to ("Option: Great Tree", "One of the options"). */
const optionTag = option => option ? `<span class="dhb-sum-option">${escape(option.label ? loc("Coller.Option", { label: option.label }) : loc("Coller.OptionSansNom"))}</span>` : "";
const quote = fragment => fragment ? `<q class="dhb-sum-quote">${escape(fragment)}</q>` : "";

/** One value of a recipe field, in words. */
function valueText(field, value) {
  if ( (value === undefined) || (value === null) || (value === "") ) return null;
  switch ( field.kind ) {
    case "boolean": return value ? loc("Coller.Oui") : loc("Coller.Non");
    case "damageType": return config("damageTypes", value);
    case "damageTypes": return [value].flat().map(v => config("damageTypes", v)).join(", ");
    case "status": return config("conditionTypes", value);
    case "statuses": return [value].flat().map(v => config("conditionTypes", v)).join(", ");
    case "creatureTypes": return [value].flat().map(v => config("creatureTypes", v)).join(", ");
    case "choice": case "multi": return [value].flat().map(v => (has(`Recette.Valeur.${v}`) ? engineLoc(`Recette.Valeur.${v}`) : v)).join(", ");
    case "condition": return [value].flat().map(c => {
      const fact = has(`Recette.Fait.${String(c.fact).replace(".", "_")}`) ? engineLoc(`Recette.Fait.${String(c.fact).replace(".", "_")}`) : c.fact;
      const arg = (c.arg && (typeof c.arg === "object") && ("distance" in c.arg)) ? ` ${c.arg.distance} ${c.arg.units ?? ""}`.trimEnd()
        : ((c.arg === true) || (c.arg === undefined) ? "" : ` ${c.arg}`);
      return `${c.not ? `${loc("Coller.Pas")} ` : ""}${fact}${arg}`;
    }).join(" ; ");
    default: return Array.isArray(value) ? value.join(", ") : String(value);
  }
}

/** A recipe's values in one short line: "Formula: 2d8 · Damage type: Piercing · Within 5 ft". */
export function valuesLine(type, values) {
  const recipe = engine.recipes()?.list?.[type];
  if ( !recipe ) return "";
  return (recipe.fields ?? []).map(f => {
    const text = valueText(f, values?.[f.key]);
    if ( (text === null) || ((f.kind === "condition") && !text) ) return null;
    return loc("Coller.Valeur", { label: has(`Recette.Champ.${f.key}`) ? engineLoc(`Recette.Champ.${f.key}`) : f.key, value: text });
  }).filter(Boolean).join(" · ");
}

/** A native statement's values in words, when it has any worth saying (damage, save, area, duration). */
function nativeLine(kind, v={}) {
  switch ( kind ) {
    case "damage": return `${v.formula ?? ""} ${config("damageTypes", v.type)}`.trim();
    case "save": return [config("abilities", v.ability), v.dc ? loc("Coller.DD", { dc: v.dc }) : ""].filter(Boolean).join(" ");
    case "area": return `${config("areaTargetTypes", v.shape)} ${[v.size, v.width, v.height].filter(Boolean).join(" × ")} ${v.units ?? ""}`.trim();
    case "duration": return v.value ? `${v.value} ${config("timePeriods", v.units)}` : config("timePeriods", v.units);
    case "healing": return v.formula ?? "";
    default: return "";
  }
}

/**
 * The four groups, with the count header on top (`head: false`: without it, when the window shows `countLine` elsewhere).
 * @param {ReturnType<import("../core/summary.mjs").summaryOf>} summary
 * @param {{head?: boolean, rule?: string|null}} [options]  `rule` (default: `summary.rule`): the identifier of a rule DAS already
 *   has, which automates the item instead of the proposals (shown, not applied)
 * @returns {string} HTML
 */
export function summaryBlock(summary, { head=true, rule=summary?.rule ?? null }={}) {
  const c = summary.counts;
  const lines = {
    automated: summary.automated.map(a => `<li class="dhb-sum-line dhb-proposal-${a.state}${rule ? " dhb-proposal-off" : ""}">
        <label><input type="checkbox" data-proposal="${a.proposal}" ${(a.checked && !rule) ? "checked" : ""} ${rule ? "disabled" : ""}>
          <strong>${escape(engineLoc(`Recette.${a.type}.Nom`))}</strong>${optionTag(a.option)}
          <span class="dhb-proposal-state">${escape(loc(`Lecture.Etat.${a.state}`))}${a.reason ? ` — ${escape(loc(`Lecture.Raison.${a.reason}`))}` : ""}</span></label>
        ${valuesLine(a.type, a.values) ? `<span class="dhb-sum-values">${escape(valuesLine(a.type, a.values))}</span>` : ""}
        ${a.fragments.map(quote).join("")}
      </li>`),
    sheet: summary.sheet.map(n => `<li class="dhb-sum-line"><strong>${escape(mechanicLabel(n.kind))}</strong>
        ${nativeLine(n.kind, n.values) ? `<span class="dhb-sum-values">${escape(nativeLine(n.kind, n.values))}</span>` : ""}${quote(n.fragment)}</li>`),
    manual: summary.manual.map(m => `<li class="dhb-sum-line"><strong>${escape(mechanicLabel(m.kind))}</strong>${optionTag(m.option)}
        <span class="dhb-sum-reason">${escape(loc(`Coller.Raison.${m.reason}`))}</span>${quote(m.fragment)}</li>`),
    unread: summary.unread.map(u => `<li class="dhb-sum-line">${quote(u.fragment)}</li>`)
  };
  const groups = SUMMARY_GROUPS.map(g => `<section class="dhb-sum-group dhb-sum-${g}">
      <h5><i class="fa-solid ${ICONS[g]}" inert></i> ${escape(loc(`Coller.Groupe.${g}`))} <span class="dhb-sum-count">${(g === "automated") ? (rule ? escape(loc("Coller.RegleCompte")) : `${c.automated}/${c.proposed}`) : c[g]}</span></h5>
      ${(g === "automated") && rule ? `<p class="dhb-rule-note"><i class="fa-solid fa-circle-check" inert></i> ${escape(loc("Coller.RegleExistante", { id: rule }))}</p>` : ""}
      ${lines[g].length ? `<ul>${lines[g].join("")}</ul>` : `<p class="dhb-hint">${escape(loc(`Coller.GroupeVide.${g}`))}</p>`}
      ${(g === "automated") && lines[g].length && !rule ? `<p class="dhb-hint">${escape(loc("Coller.CocherAide"))}</p>` : ""}
      ${(g === "automated") && summary.automated.some(a => a.option) ? `<p class="dhb-hint">${escape(loc("Coller.OptionsAide"))}</p>` : ""}
    </section>`).join("");
  return `<section class="dhb-summary">
      ${head ? countLine(summary) : ""}
      <div class="dhb-sum-groups">${groups}</div>
    </section>`;
}

/**
 * The pasted text painted by group, with its legend. Line breaks stay characters (shown by `white-space: pre-wrap`), so the box's
 * text is the reading's text, offset for offset: a quoted sentence can be found in it again.
 */
export function paintedBlock(reading, summary) {
  const pieces = paintedText(reading?.text ?? "", summary.spans);
  const text = pieces.map(p => p.group ? `<mark class="dhb-paint dhb-paint-${p.group}">${escape(p.text)}</mark>` : escape(p.text)).join("").replaceAll("\n", "<br>");
  const legend = SUMMARY_GROUPS.map(g => `<mark class="dhb-paint dhb-paint-${g}">${escape(loc(`Coller.Groupe.${g}`))}</mark>`).join(" ");
  return `<p class="dhb-hint dhb-legend">${legend} <span>${escape(loc("Coller.Legende"))}</span></p><div class="dhb-pasted">${text}</div>`;
}

/**
 * The count line of a summary: "After reading: 4 automated, 3 on the item sheet, 3 to handle by hand, 0 not understood" — or, when
 * a rule DAS already has automates the item (`rule`), that rule in place of the count of proposals.
 */
export function countLine(summary, { rule=summary?.rule ?? null }={}) {
  const c = summary.counts;
  const data = { automated: c.automated, sheet: c.sheet, manual: c.manual, unread: c.unread, id: rule ?? "" };
  return `<h4 class="dhb-sum-head">${escape(loc(rule ? "Coller.BilanRegle" : "Coller.Bilan", data))}</h4>`;
}
