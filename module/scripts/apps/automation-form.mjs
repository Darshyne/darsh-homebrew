/**
 * The recipe forms, built from the engine's catalogue (`api.content.recipes`): one field per `kind`, one row per condition
 * clause. Nothing here knows the meaning of a recipe; the choices that depend on dnd5e (damage types, conditions, sizes…) come
 * from CONFIG, those that depend on the object (activities, effects) from the item passed in.
 *
 * Each input carries `data-*` attributes that say where to store its value; `readInput` reads them back (creator.mjs).
 */
import { loc, engineLoc, escape, option, labelOf } from "../shared.mjs";
import * as engine from "../adapter/engine.mjs";
import { fieldVisible, searchKey, searchWords, matchesSearch } from "../core/creations.mjs";

const valueLabel = v => engineLoc(`Recette.Valeur.${v}`);

/** The choices of a kind that comes from dnd5e or the core: `[[value, label]]`. */
function configChoices(kind, { factOptions }={}) {
  switch ( kind ) {
    case "damageType":
    case "damageTypes":
      return Object.entries(CONFIG.DND5E.damageTypes).map(([k, v]) => [k, labelOf(v)]);
    case "creatureType":
      return Object.entries(CONFIG.DND5E.creatureTypes).map(([k, v]) => [k, labelOf(v)]);
    case "size":
      return (factOptions?.size ?? Object.keys(CONFIG.DND5E.actorSizes)).map(k => [k, labelOf(CONFIG.DND5E.actorSizes[k]) || k]);
    case "activityType":
      return (factOptions?.activityType ?? []).map(k => {
        const title = CONFIG.DND5E.activityTypes?.[k]?.documentClass?.metadata?.title;
        return [k, title ? game.i18n.localize(title) : k];
      });
    case "units":
      return ["ft", "m"].map(u => [u, valueLabel(u)]);
    default:
      return [];
  }
}

/** The item's activities (filtered by type), `[[id, label]]`. */
function activityChoices(item, types) {
  const list = item?.system?.activities ? Array.from(item.system.activities) : [];
  return list.filter(a => !types?.length || types.includes(a.type)).map(a => [a.id, `${a.name} (${a.type})`]);
}

/** The item's effects, `[[id, label]]`. */
function effectChoices(item) {
  return Array.from(item?.effects ?? []).map(e => [e.id, e.name]);
}

/**
 * The conditions offered: gameplay ones only, from dnd5e 6's `CONFIG.DND5E.conditionTypes` (config.mjs:3640) — the rules'
 * conditions first, then the secondary ones dnd5e marks `pseudo` (Bleeding, Cursed, Silenced…). The technical markers of
 * `CONFIG.statusEffects` that are not in it (cover, Concentrating, Dash, Disengaged, Reaction used…) are left out.
 * Returns `{ conditions, others }`, each a sorted `[[id, label]]`, limited to the conditions the core knows.
 */
function statusGroups() {
  const known = new Map(CONFIG.statusEffects.filter(s => s.id).map(s => [s.id, s]));
  const sorted = list => list.sort((a, b) => a[1].localeCompare(b[1]));
  // The custom conditions (this world's, its packs'), simple HUD markers included: a group of their own.
  const declared = new Set(engine.listStatuses().filter(s => s.inForce && known.has(s.id)).map(s => s.id));
  const custom = [...declared].map(id => [id, labelOf(known.get(id)) || id]);
  const conditions = [];
  const others = [];
  for ( const [id, c] of Object.entries(CONFIG.DND5E.conditionTypes ?? {}) ) {
    if ( !known.has(id) || declared.has(id) ) continue;
    (c.pseudo ? others : conditions).push([id, labelOf(c)]);
  }
  return { conditions: sorted(conditions), custom: sorted(custom), others: sorted(others) };
}

/** The `<select>` of a condition, by groups; an already chosen value outside the list (old creation, taken-over base) is kept. */
function statusSelect(attrs, value, blank=null) {
  const { conditions, custom, others } = statusGroups();
  const listed = new Set([...conditions, ...custom, ...others].map(([id]) => id));
  const group = (label, list) => list.length
    ? `<optgroup label="${escape(label)}">${list.map(([v, l]) => option(v, l, v === value)).join("")}</optgroup>` : "";
  const extra = (value && !listed.has(value))
    ? option(value, labelOf(CONFIG.statusEffects.find(s => s.id === value)) || value, true) : "";
  const first = blank !== null ? option("", blank, !value) : "";
  return `<select ${attrs}>${first}${extra}${group(loc("Etat.Conditions"), conditions)}${group(loc("Etat.Maison"), custom)}${group(loc("Etat.Autres"), others)}</select>`;
}

/** A `<select>`; `blank`: label of an empty first option. */
function select(attrs, choices, value, blank=null) {
  const opts = (blank !== null ? [option("", blank, !value)] : []).concat(choices.map(([v, l]) => option(v, l, v === value)));
  return `<select ${attrs}>${opts.join("")}</select>`;
}

/**
 * A list field drawn as tick boxes (kinds `statuses`, `damageTypes`, `creatureTypes`): read back like a `multi` field, one
 * `data-option` per box. A value already chosen that the world no longer lists (older creation, taken-over base) keeps its box.
 */
function checkList(at, choices, value) {
  const list = [value ?? []].flat();
  const known = new Set(choices.map(([v]) => v));
  const all = choices.concat(list.filter(v => !known.has(v)).map(v => [v, v]));
  return `<div class="dhb-multi dhb-checklist">${all.map(([v, l]) => `<label><input type="checkbox" ${at} data-kind="multi" data-option="${escape(v)}"
    ${list.includes(v) ? "checked" : ""}> ${escape(l)}</label>`).join("")}</div>`;
}

/** The field of a recipe. `at`: the data attributes that designate the value. */
function fieldInput(field, value, { item, at }) {
  const attrs = `${at} data-kind="${field.kind}"`;
  switch ( field.kind ) {
    case "statuses": {
      const { conditions, custom, others } = statusGroups();
      return checkList(at, [...conditions, ...custom, ...others], value);
    }
    case "damageTypes":
      return checkList(at, configChoices("damageTypes"), value);
    case "creatureTypes":
      return checkList(at, configChoices("creatureType"), value);
    case "text":
      return `<input type="text" ${attrs} value="${escape(value ?? "")}" maxlength="300">`;
    case "formula":
      return `<input type="text" ${attrs} value="${escape(value ?? "")}" placeholder="1d6">`;
    case "number":
      return `<input type="number" ${attrs} value="${escape(value ?? "")}" min="0" step="any">`;
    case "boolean":
      return `<input type="checkbox" ${attrs} ${value ? "checked" : ""}>`;
    case "choice":
      return select(attrs, field.options.map(o => [o, o ? valueLabel(o) : loc("Champ.Aucun")]), value ?? field.default ?? "");
    case "multi": {
      const list = [value ?? []].flat();
      return `<div class="dhb-multi">${field.options.map(o => `<label><input type="checkbox" ${attrs} data-option="${escape(o)}"
        ${list.includes(o) ? "checked" : ""}> ${escape(valueLabel(o))}</label>`).join("")}</div>`;
    }
    case "status":
      return statusSelect(attrs, value ?? "", field.required ? loc("Champ.Choisir") : "—");
    case "damageType":
    case "units":
      return select(attrs, configChoices(field.kind), value ?? field.default ?? "", field.required ? null : "—");
    case "activity":
      return select(attrs, activityChoices(item, field.activityTypes), value ?? "", field.required ? loc("Champ.Choisir") : loc("Champ.ActiviteParDefaut"));
    case "effect":
      return select(attrs, effectChoices(item), value ?? "", loc(field.required ? "Champ.Choisir" : "Champ.TousLesEffets"));
    default:
      return `<input type="text" ${attrs} value="${escape(value ?? "")}">`;
  }
}

/** The argument of a condition clause, according to the fact's kind of argument. */
function clauseArg(kind, arg, at, recipes) {
  const part = p => `${at} data-part="${p}"`;
  switch ( kind ) {
    case "true": return "";
    case "number":
      return `<input type="number" ${part("arg")} value="${escape(arg ?? "")}" step="any">`;
    case "identifier":
      return `<input type="text" ${part("arg")} value="${escape(arg ?? "")}" placeholder="${escape(loc("Champ.Identifiant"))}">`;
    case "range":
      return `<input type="number" ${part("distance")} value="${escape(arg?.distance ?? 5)}" min="0" step="any">
        ${select(part("units"), configChoices("units"), arg?.units ?? "ft")}`;
    case "classLevel":
      return `<input type="text" ${part("class")} value="${escape(arg?.class ?? "")}" placeholder="cleric">
        <input type="number" ${part("level")} value="${escape(arg?.level ?? 1)}" min="1" step="1">`;
    case "status":
      return statusSelect(part("arg"), arg ?? "", "—");
    case "damageTypes": {
      const list = [arg ?? []].flat();
      const opts = configChoices("damageTypes").map(([v, l]) => option(v, l, list.includes(v))).join("");
      return `<select multiple ${part("arg")}>${opts}</select>`;
    }
    default:
      return select(part("arg"), configChoices(kind, { factOptions: recipes.factOptions }), arg ?? "", "—");
  }
}

/** The condition editor: one row per clause, all required. */
function conditionInput(field, clauses, { recipeIndex, recipes }) {
  const facts = recipes.facts;
  const factChoices = Object.keys(facts).map(k => [k, engineLoc(`Recette.Fait.${k.replace(".", "_")}`)]);
  const rows = (clauses ?? []).map((c, j) => {
    const at = `data-recipe="${recipeIndex}" data-field="${field.key}" data-clause="${j}"`;
    const kind = facts[c.fact]?.arg ?? "true";
    return `<div class="dhb-clause">
      <label class="dhb-not" title="${escape(loc("Condition.NonAide"))}"><input type="checkbox" ${at} data-part="not" ${c.not ? "checked" : ""}> ${escape(loc("Condition.Non"))}</label>
      ${select(`${at} data-part="fact"`, factChoices, c.fact)}
      ${clauseArg(kind, c.arg, at, recipes)}
      <button type="button" class="dhb-icon" data-action="removeClause" data-recipe="${recipeIndex}" data-field="${field.key}" data-clause="${j}"
        title="${escape(loc("Condition.Retirer"))}"><i class="fa-solid fa-xmark"></i></button>
    </div>`;
  }).join("");
  const empty = (clauses ?? []).length ? "" : `<p class="dhb-hint">${escape(loc("Condition.Aucune"))}</p>`;
  return `<div class="dhb-condition">${empty}${rows}
    <button type="button" data-action="addClause" data-recipe="${recipeIndex}" data-field="${field.key}"><i class="fa-solid fa-plus"></i> ${escape(loc("Condition.Ajouter"))}</button>
  </div>`;
}

/** The block of a recipe placed on the object. */
export function recipeBlock(recipe, type, values, index, { item, recipes }) {
  const fields = recipe.fields.filter(f => fieldVisible(recipe, f, values)).map(f => {
    const label = `<span class="dhb-label">${escape(engineLoc(`Recette.Champ.${f.key}`))}${f.required ? " *" : ""}</span>`;
    const input = f.kind === "condition"
      ? conditionInput(f, values[f.key], { recipeIndex: index, recipes })
      : fieldInput(f, values[f.key], { item, at: `data-recipe="${index}" data-field="${f.key}"` });
    return `<div class="dhb-field dhb-kind-${f.kind}">${label}${input}</div>`;
  }).join("");
  return `<section class="dhb-recipe">
    <header>
      <h4>${escape(engineLoc(`Recette.${type}.Nom`))}</h4>
      <button type="button" class="dhb-icon" data-action="removeRecipe" data-recipe="${index}" title="${escape(loc("Automatisation.Retirer"))}">
        <i class="fa-solid fa-trash"></i></button>
    </header>
    <p class="dhb-hint">${escape(engineLoc(`Recette.${type}.Aide`))}</p>
    ${fields || `<p class="dhb-hint">${escape(loc("Automatisation.RienARegler"))}</p>`}
  </section>`;
}

/**
 * The recipe catalogue, grouped by category, to add one. A search box narrows it (`filterCatalogue`): each
 * button carries the words it answers to — its name, its hint and its category — in `data-search`.
 */
export function catalogue(recipes, used, query="") {
  const groups = {};
  for ( const [type, r] of Object.entries(recipes.list) ) (groups[r.category] ??= []).push([type, r]);
  const body = Object.entries(groups).map(([category, list]) => {
    const title = engineLoc(`Recette.Categorie.${category}`);
    return `<div class="dhb-group">
    <h5>${escape(title)}</h5>
    ${list.map(([type, r]) => {
      const disabled = r.unique && used.includes(type);
      const name = engineLoc(`Recette.${type}.Nom`);
      const hint = engineLoc(`Recette.${type}.Aide`);
      return `<button type="button" data-action="addRecipe" data-type="${type}" ${disabled ? "disabled" : ""}
        data-search="${escape(searchKey(`${name} ${hint} ${title}`))}" title="${escape(hint)}">${escape(name)}</button>`;
    }).join("")}
  </div>`;
  }).join("");
  return `<input type="search" class="dhb-catalogue-filter" value="${escape(query)}" placeholder="${escape(loc("Automatisation.Chercher"))}"
      aria-label="${escape(loc("Automatisation.Chercher"))}">
    ${body}
    <p class="dhb-hint dhb-catalogue-empty" hidden>${escape(loc("Automatisation.RienTrouve"))}</p>`;
}

/**
 * Narrows the catalogue drawn in `root` to the recipes that hold every word typed; a category left empty is hidden, and a
 * line says so when nothing is left. Shows and hides only: nothing is redrawn, the caret stays in the box.
 */
export function filterCatalogue(root, query) {
  const words = searchWords(query);
  let shown = 0;
  for ( const group of root.querySelectorAll(".dhb-add .dhb-group") ) {
    let kept = 0;
    for ( const button of group.querySelectorAll("button[data-search]") ) {
      const keep = matchesSearch(button.dataset.search, words);
      button.hidden = !keep;
      if ( keep ) kept++;
    }
    group.hidden = !kept;
    shown += kept;
  }
  const empty = root.querySelector(".dhb-catalogue-empty");
  if ( empty ) empty.hidden = shown > 0;
}

/**
 * A build problem (`issues` of `api.content.recipes.build`) told in the client's language: "Recipe — Field:
 * message". The message comes from the engine's labels (`DND5ECOMBAT.Recette.Erreur.<code>`), the field from `Recette.Champ`.
 */
export function describeIssue(issue) {
  const recipe = issue.type ? engineLoc(`Recette.${issue.type}.Nom`) : null;
  const fieldKey = String(issue.at ?? "").split("[")[0];
  const field = (fieldKey && (fieldKey !== "type") && game.i18n.has(`DND5ECOMBAT.Recette.Champ.${fieldKey}`))
    ? engineLoc(`Recette.Champ.${fieldKey}`) : null;
  const key = `DND5ECOMBAT.Recette.Erreur.${issue.code}`;
  const message = game.i18n.has(key) ? game.i18n.format(key, issue.data ?? {}) : (issue.message ?? issue.code);
  const where = [recipe && (recipe !== `DND5ECOMBAT.Recette.${issue.type}.Nom`) ? recipe : null, field].filter(Boolean).join(" — ");
  return where ? loc("Automatisation.Probleme", { where, message }) : message;
}
