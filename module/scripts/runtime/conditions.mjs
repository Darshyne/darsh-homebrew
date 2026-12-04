/**
 * Custom conditions, outside any window: what the creator offers (existing conditions, icons), checking and saving a draft,
 * who carries a condition, removing it, and the numeric changes edited in dnd5e's own effect sheet. The condition window
 * (apps/condition-creator.mjs), the library and the test functions (`api.mcp`) go through here.
 *
 * A condition lives in the world setting `conditions`; DAS · Core declares it to dnd5e (runtime/registry.mjs `registerConditions`,
 * replayed on every client by the setting's `onChange`). This module never writes `CONFIG` itself.
 */
import { MODULE_ID, loc, log } from "../shared.mjs";
import { normalizeCondition, normalizeChange, definitionOf, conditionProblems, citedConditions, EFFECT_KEYS } from "../core/conditions.mjs";
import { readConditions, saveCondition, readStore, readPacks } from "../adapter/store.mjs";
import * as engine from "../adapter/engine.mjs";

/** dnd5e's own status icons (used by path, never copied), and Foundry's. */
const ICON_FOLDERS = Object.freeze([["data", "systems/dnd5e/icons/svg/statuses"], ["public", "icons/svg"]]);
const IMAGE = /\.(webp|png|jpe?g|svg|avif|gif)$/i;
let iconListing = null;

/** The icons proposed for a condition: dnd5e's status icons first, then Foundry's small icons. `{ icons, folder }`. */
export function conditionIcons({ limit=14 }={}) {
  iconListing ??= Promise.all(ICON_FOLDERS.map(([source, folder]) => {
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    return Promise.resolve().then(() => FilePicker.browse(source, folder))
      .then(result => (result?.files ?? []).filter(f => IMAGE.test(f)).map(f => decodeURIComponent(f.replace(/^\//, ""))))
      .catch(err => { log.info(`icons: ${folder} cannot be listed (${err?.message ?? err})`); return []; });
  })).then(lists => lists.flat());
  return iconListing.then(all => ({ icons: all.slice(0, limit), folder: ICON_FOLDERS[0][1] }));
}

/** The visible name of a status, or its identifier. */
export function statusName(id) {
  const status = CONFIG.statusEffects.find(s => s.id === id);
  return status?.name ? game.i18n.localize(status.name) : id;
}

/**
 * The statuses a condition may count as or apply beside, `[{ id, name, img, group }]` sorted by name inside each group:
 * "conditions" (dnd5e's rule conditions), "custom" (this world's own and its packs'), "others" (dnd5e's secondary ones).
 * Technical markers that are no game state (covers, Concentrating, the engine's turn statuses) are left out.
 * @param {{exclude?: string|null}} [options]
 */
export function statusChoices({ exclude=null }={}) {
  const custom = new Set(engine.listStatuses().filter(s => s.inForce).map(s => s.id));
  const known = new Map(CONFIG.statusEffects.filter(s => s.id).map(s => [s.id, s]));
  const out = [];
  for ( const [id, c] of Object.entries(CONFIG.DND5E.conditionTypes ?? {}) ) {
    if ( (id === exclude) || !known.has(id) ) continue;
    out.push({ id, name: statusName(id), img: known.get(id).img ?? c.img ?? "", group: custom.has(id) ? "custom" : (c.pseudo ? "others" : "conditions") });
  }
  for ( const id of custom ) if ( (id !== exclude) && known.has(id) && !out.some(o => o.id === id) ) {
    out.push({ id, name: statusName(id), img: known.get(id).img ?? "", group: "custom" });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The keys of "what dnd5e does by itself" the creator draws in this world. */
export function effectKeys() {
  const offered = new Set(engine.statusEffectKeys());
  return EFFECT_KEYS.filter(k => offered.has(k));
}

/**
 * What stops this draft from being saved, `[code, data]` (see core/conditions.mjs `conditionProblems`), DAS · Core's own verdict
 * on the definition included.
 */
export function problemsOf({ identifier, condition }, { editing=false }={}) {
  const store = readConditions();
  // Judged beside the world's other conditions: it may count as one of them (they are declared in the same call).
  const beside = Object.keys(store.entries).filter(id => id !== identifier);
  const engineErrors = engine.statusesSupported() ? engine.validateStatus(definitionOf(identifier, condition), { source: MODULE_ID, beside }) : [];
  return conditionProblems({ identifier, condition }, { exists: id => !!store.entries[id], editing, engineErrors });
}

/**
 * Saves a condition (created or edited). Refused while it has a problem. @returns {Promise<{saved: boolean, problems: Array}>}
 */
export async function saveConditionDraft(identifier, condition, { editing=false }={}) {
  if ( !game.user.isGM ) return { saved: false, problems: [["MJSeul", {}]] };
  if ( !engine.statusesSupported() ) return { saved: false, problems: [["CoreAncien", {}]] };
  const problems = problemsOf({ identifier, condition }, { editing });
  if ( problems.length ) return { saved: false, problems };
  await saveCondition(identifier, normalizeCondition(condition));
  return { saved: true, problems: [] };
}

/** The effects of an actor that are this condition: its static effect, or any effect carrying its identifier. */
function effectsOn(actor, identifier, effectId) {
  return Array.from(actor.effects).filter(e => (e.id === effectId) || e.statuses?.has(identifier));
}

/**
 * Who carries this condition: the world's actors, and the unlinked tokens of every scene. `[{ actor, name, effects: [ids] }]`.
 */
export function bearersOf(identifier) {
  const effectId = engine.statusEffectId(identifier);
  const out = [];
  const seen = new Set();
  const add = (actor, name) => {
    if ( !actor || seen.has(actor.uuid) ) return;
    seen.add(actor.uuid);
    const effects = effectsOn(actor, identifier, effectId);
    if ( effects.length ) out.push({ actor, name, effects: effects.map(e => e.id) });
  };
  for ( const actor of game.actors ) add(actor, actor.name);
  for ( const scene of game.scenes ) for ( const token of scene.tokens ) {
    if ( !token.actorLink ) add(token.actor, `${token.name} (${scene.name})`);
  }
  return out;
}

/** The creations whose automations cite this condition: `[{ identifier, name }]`. */
export function usedBy(identifier) {
  const one = { [identifier]: {} };
  return Object.entries(readStore().entries)
    .filter(([, c]) => citedConditions([c.recipes ?? [], c.keepBase ? (c.base ?? {}) : {}], one).length)
    .map(([id, c]) => ({ identifier: id, name: c.name }));
}

/**
 * Removes a condition of this world. Its effects stay on the creatures that carry it, unless `removeFromBearers`: never by
 * itself. @returns {Promise<{removed: boolean, bearers: number, cleaned: number}>}
 */
export async function removeCondition(identifier, { removeFromBearers=false }={}) {
  if ( !readConditions().entries[identifier] ) return { removed: false, bearers: 0, cleaned: 0 };
  const bearers = bearersOf(identifier);
  let cleaned = 0;
  if ( removeFromBearers ) for ( const { actor, effects } of bearers ) {
    await actor.deleteEmbeddedDocuments("ActiveEffect", effects.filter(id => actor.effects.has(id)));
    cleaned++;
  }
  await saveCondition(identifier, null);
  return { removed: true, bearers: bearers.length, cleaned };
}

/**
 * Every custom condition this world knows: its own, then those of the imported packs. `[{ identifier, condition, origin,
 * originId, originTitle, enabled, inForce, bearers, usedBy }]`, serializable apart from nothing.
 */
export function listConditions() {
  const declared = engine.listStatuses();
  const inForce = (id, source) => declared.some(s => (s.id === id) && (s.source === source) && s.inForce);
  const out = [];
  for ( const [identifier, condition] of Object.entries(readConditions().entries) ) {
    out.push({ identifier, condition, origin: "creation", originId: null, originTitle: null, enabled: true,
      inForce: inForce(identifier, MODULE_ID), bearers: bearersOf(identifier).length, usedBy: usedBy(identifier).map(u => u.name) });
  }
  for ( const rec of Object.values(readPacks().packs) ) {
    for ( const [identifier, condition] of Object.entries(rec.pack.conditions ?? {}) ) {
      out.push({ identifier, condition, origin: "pack", originId: rec.pack.id, originTitle: rec.pack.title, enabled: rec.enabled,
        inForce: inForce(identifier, `pack:${rec.pack.id}`), bearers: bearersOf(identifier).length, usedBy: [] });
    }
  }
  return out.sort((a, b) => a.condition.name.localeCompare(b.condition.name));
}

/** What the conditions of a pack leave on creatures: `[{ identifier, name, bearers }]`, only those someone carries. */
export function packConditionBearers(packId) {
  const pack = readPacks().packs[packId]?.pack;
  return Object.entries(pack?.conditions ?? {})
    .map(([identifier, c]) => ({ identifier, name: c.name, bearers: bearersOf(identifier).length }))
    .filter(c => c.bearers > 0);
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Numeric changes, edited in dnd5e's effect sheet                                                                           */
/* -------------------------------------------------------------------------------------------------------------------------- */

const DRAFT_FLAG = "conditionDraft";

/** The changes of an effect, as a condition stores them. */
export function changesOfEffect(effect) {
  const data = effect.toObject();
  const changes = data.system?.changes ?? data.changes ?? [];
  return changes.map(normalizeChange).filter(c => c.key);
}

/**
 * Opens dnd5e's effect sheet on a scratch effect that holds the condition's numeric changes: the workshop does not redo the
 * system's editor. The effect sits on a scratch world item (a condition is no document), deleted by `closeChangesEditor`.
 * @returns {Promise<{item: Item, effect: ActiveEffect}>}
 */
export async function openChangesEditor({ name, img, changes }) {
  const label = loc("EtatMaison.Changements.Brouillon", { name: name || loc("EtatMaison.SansNom") });
  const item = await Item.implementation.create({ name: label, type: "feat", img: img || undefined,
    flags: { [MODULE_ID]: { [DRAFT_FLAG]: true } } }, { renderSheet: false });
  const [effect] = await item.createEmbeddedDocuments("ActiveEffect", [{ name: name || label, img: img || "icons/svg/aura.svg",
    transfer: false, disabled: true, changes: changes.map(c => ({ ...c })) }]);
  effect.sheet.render({ force: true });
  return { item, effect };
}

/** Closes the editor and deletes its scratch item. */
export async function closeChangesEditor(session) {
  if ( !session?.item ) return;
  try { await session.effect?.sheet?.close(); } catch(_err) { /* already closed */ }
  if ( game.items.has(session.item.id) ) await session.item.delete();
}

/** At `ready`, active GM: the scratch items a closed browser left behind. */
export async function cleanChangeDrafts() {
  if ( !game.users.activeGM?.isSelf ) return 0;
  const left = game.items.filter(i => i.getFlag(MODULE_ID, DRAFT_FLAG)).map(i => i.id);
  if ( left.length ) await Item.implementation.deleteDocuments(left);
  return left.length;
}
