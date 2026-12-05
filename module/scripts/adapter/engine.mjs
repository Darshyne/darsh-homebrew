/**
 * Le seul passage vers le moteur (`dnd5e-combat`) : son API publique, rien d'autre. Le moteur ne connaît pas ce module.
 */
const ENGINE_ID = "dnd5e-combat";

/** L'API de contenu du moteur, ou null s'il n'est pas actif (il est requis : ne devrait pas arriver). */
export function content() {
  return game.modules.get(ENGINE_ID)?.api?.content ?? null;
}

/** The field kinds the automation forms draw (apps/automation-form.mjs): a recipe with any other kind is not offered. */
export const DRAWN_KINDS = Object.freeze(["formula", "number", "boolean", "choice", "multi", "damageType", "status", "units", "activity", "effect",
  "condition", "statuses", "damageTypes", "creatureTypes", "text"]);

let catalogue = null;

/**
 * The engine's recipe catalogue (core/recipes.mjs of dnd5e-combat), its `list` being the recipes these forms can draw.
 * DAS · Core 0.298.0 and later: `listFor(kinds)` over the whole catalogue (`all`), since its `list` keeps only what a workshop
 * written before the new field kinds can draw. Before: its `list`, whole.
 */
export function recipes() {
  const source = content()?.recipes ?? null;
  if ( !source ) return null;
  if ( catalogue?.source !== source ) {
    const list = (typeof source.listFor === "function") ? source.listFor(DRAWN_KINDS) : source.list;
    catalogue = { source, view: Object.freeze({ ...source, list }) };
  }
  return catalogue.view;
}

/** L'entrée tirée d'une liste de recettes : `{ entry, errors }`. */
export function build(list, ctx) {
  return recipes().build(list, ctx);
}

/** Les erreurs d'une entrée du schéma (vide = valide). */
export function validate(entry) {
  return content()?.validate(entry) ?? ["moteur absent"];
}

/** L'automatisation en vigueur sur un item (toutes couches), pour une reprise « à partir de… ». */
export function entryOf(item) {
  return content()?.of(item)?.entry ?? null;
}

/** Does the engine give a verdict on an item (`api.content.verdict`, a more recent engine)? */
export function verdictSupported() {
  return typeof content()?.verdict === "function";
}

/** What the engine reads for an item, layer by layer; null when it cannot tell. */
export function verdictOf(item) {
  return content()?.verdict?.(item) ?? null;
}

/**
 * Une automatisation existe-t-elle déjà sous cet identifiant, venue d'ailleurs que de cet atelier (contenu livré par le moteur,
 * ou un autre module) ? `shipped` est le contenu en vigueur, tables enregistrées comprises — la nôtre aussi : on l'écarte.
 */
export function takenElsewhere(identifier, source) {
  const api = content();
  if ( !api?.shipped?.[identifier] ) return false;
  return Object.entries(api.registered?.() ?? {}).some(([s, ids]) => (s !== source) && ids.includes(identifier))
    || !(api.registered?.()[source] ?? []).includes(identifier);
}

/** Enregistre (ou remplace) une table auprès du moteur, sur ce client ; `options.sources` : moteur ≥ §277 ; `options.aliases`: an engine with aliases. */
export function register(source, table, options) {
  return content()?.register(source, table, options) ?? null;
}

/** Retire une table (et ses sources) du moteur, sur ce client. */
export function unregister(source) {
  return content()?.unregister?.(source) ?? false;
}

/** Les sources enregistrées auprès du moteur, par table. */
export function registered() {
  return content()?.registered?.() ?? {};
}

/**
 * De quoi lire un pack : la validation d'une entrée, celle d'une table de sources quand le moteur l'a (§277), and that of an
 * alias table when the engine has aliases.
 */
export function validators() {
  const api = content();
  return { validate, ...(typeof api?.validateSources === "function" ? { validateSources: api.validateSources } : {}),
    ...(typeof api?.validateAliases === "function" ? { validateAliases: api.validateAliases } : {}) };
}

/**
 * Ce qui décide si un pack agit dans ce monde : version du moteur et de son schéma, modules actifs, sources enregistrables.
 * `aliasesSupported`: the engine registers aliases (`api.content.aliases`). `builtinKeys(id)`: the entry the engine itself ships
 * under an identifier, tables apart (`api.content.builtin`), or null.
 * `statusesSupported`: the engine declares custom conditions (`api.statuses`).
 * @returns {{engineVersion: string, contentVersion: number, isModuleActive: (id: string) => boolean, sourcesSupported: boolean,
 *   aliasesSupported: boolean, statusesSupported: boolean, builtinKeys: (id: string) => (object|null)}}
 */
export function environment() {
  const api = content();
  return {
    engineVersion: game.modules.get(ENGINE_ID)?.version ?? "0.0.0",
    contentVersion: api?.version ?? 0,
    isModuleActive: id => !!game.modules.get(id)?.active,
    sourcesSupported: typeof api?.sources === "function",
    aliasesSupported: typeof api?.aliases === "function",
    statusesSupported: statusesSupported(),
    builtinKeys: id => api?.builtin?.[id] ?? null
  };
}

/**
 * Le moteur livre-t-il lui-même une règle pour cet identifiant (hors tables enregistrées) ? `api.content.builtin` (§277) ; un moteur
 * plus ancien : le contenu en vigueur que nulle table n'a apporté.
 */
export function builtinIds() {
  const api = content();
  if ( api?.builtin ) return id => !!api.builtin[id];
  const fromTables = new Set(Object.values(api?.registered?.() ?? {}).flat());
  return id => !!api?.shipped?.[id] && !fromTables.has(id);
}

/**
 * Le niveau d'automatisation du moteur applique-t-il le contenu (niveau Intégral, §117 du moteur) ? Au-dessous, les créations
 * sont enregistrées mais sans effet. Un moteur sans niveaux (avant 0.202.0) : oui.
 */
export function contentApplies() {
  const api = game.modules.get(ENGINE_ID)?.api;
  return typeof api?.levelAtLeast === "function" ? api.levelAtLeast("full") : true;
}

/** `api.settings.registerWindow` du moteur (≥ 0.241.0), ou null. */
export function settingsWindow() {
  const fn = game.modules.get(ENGINE_ID)?.api?.settings?.registerWindow;
  return typeof fn === "function" ? fn : null;
}

/** Opens the DAS settings window on this module's tab (`api.settings.open`), or null with an engine that lacks it. */
export function openSettings(namespace) {
  const fn = game.modules.get(ENGINE_ID)?.api?.settings?.open;
  return (typeof fn === "function") ? fn(namespace) : null;
}

/** Does the engine read texts on demand (`api.content.readText` and `reading`, a more recent engine)? */
export function readerSupported() {
  const api = content();
  return (typeof api?.readText === "function") && (typeof api?.reading === "function");
}

/** What a text asks for, read by the engine's reader; null when the engine cannot read. Nothing is applied. */
export function readText(input) {
  return content()?.readText?.(input) ?? null;
}

/** The reading of a living item beside its verdict: `{ reading, verdict, view, source }`, or null. */
export function readingOf(item, options) {
  return content()?.reading?.(item, options) ?? null;
}

/** The fingerprint of the text a reading of this item would be made from ("" when the engine cannot tell). */
export function textFingerprintOf(item) {
  return content()?.textFingerprint?.(item) ?? "";
}

/** Does DAS · Core read stat blocks (`api.content.readStatBlock`) and tell what its NPC text layer reads (`readsText`)? */
export function statBlockSupported() {
  const c = content();
  return (typeof c?.readStatBlock === "function") && (typeof c?.readsText === "function");
}

/** A pasted stat block, read by DAS · Core. */
export function readStatBlock(text, options) {
  return content()?.readStatBlock?.(text, options) ?? null;
}

/** What DAS · Core reads in play from an NPC feature's text (its text layer, and what its code handles). */
export function readsText(input) {
  return content()?.readsText?.(input) ?? null;
}

/** Keys that repair data or remind the GM: an entry made only of them is not an automated item. */
const NOT_RULES = ["dataFixes", "spellFixes", "gmAlert"];

/**
 * The rules DAS · Core reads under the identifier a name gives ("Booming Blade" → `booming-blade`), through an alias when a
 * module registered one: `{ identifier, keys, entry }` (`entry`: the merged entry DAS · Core reads), or null when there are none. Reads the engine's tables only: nothing is loaded.
 * @param {string} identifier
 */
export function rulesFor(identifier) {
  const api = content();
  if ( !identifier || !api?.shipped ) return null;
  // `aliases()`: `{ source: { foreign identifier: engine identifier } }`.
  const alias = Object.values(api.aliases?.() ?? {}).map(table => table?.[identifier]).find(Boolean);
  const target = alias ?? identifier;
  const keys = Object.keys(api.shipped[target] ?? {}).filter(k => !NOT_RULES.includes(k));
  return keys.length ? { identifier: target, keys, entry: api.shipped[target] } : null;
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Custom conditions — DAS · Core's `api.statuses`                                                                           */
/* -------------------------------------------------------------------------------------------------------------------------- */

/** DAS · Core's status API, or null (an older DAS · Core: no custom condition). */
export function statuses() {
  const api = game.modules.get(ENGINE_ID)?.api?.statuses;
  return (typeof api?.register === "function") ? api : null;
}

export const statusesSupported = () => !!statuses();

/** Declares (or replaces) the conditions of a source with DAS · Core, on this client. */
export function registerStatuses(source, definitions) {
  return statuses()?.register(source, definitions) ?? null;
}

/** Removes what a source declared. */
export function unregisterStatuses(source) {
  return statuses()?.unregister(source) ?? false;
}

/** Every declared condition, with its source and whether it is in force. */
export function listStatuses() {
  return statuses()?.list() ?? [];
}

/** What DAS · Core says of a definition (empty = valid); `beside`: the identifiers declared with it. */
export function validateStatus(definition, options) {
  return statuses()?.validate(definition, options) ?? [];
}

/** The things dnd5e does by itself that a condition may join ("noMovement"…), as DAS · Core lists them in this world. */
export function statusEffectKeys() {
  return statuses()?.effects() ?? [];
}

/** Is this identifier a condition of dnd5e, of Foundry or of DAS · Core itself? */
export function isReservedStatus(id) {
  return statuses()?.isReserved(id) ?? false;
}

/** The id of the effect a condition creates on a creature. */
export function statusEffectId(id) {
  return statuses()?.effectId(id) ?? null;
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Items DAS leaves alone — DAS · Core's `api.vanilla` list                                                                  */
/* -------------------------------------------------------------------------------------------------------------------------- */

/** DAS · Core's "without DAS" API, or null. */
export function vanilla() {
  return game.modules.get(ENGINE_ID)?.api?.vanilla ?? null;
}

/** Does DAS · Core keep a world list of items it leaves alone (`api.vanilla.list`, `add`, `remove`)? */
export function withoutDasSupported() {
  const api = vanilla();
  return (typeof api?.list === "function") && (typeof api?.add === "function") && (typeof api?.remove === "function");
}

/** The dnd5e identifiers on that list, sorted. */
export function withoutDasList() {
  return vanilla()?.list?.() ?? [];
}

/** Is this item (or this identifier) on the list? */
export function isWithoutDas(subject) {
  return !!vanilla()?.listed?.(subject);
}

/** Puts items (or identifiers) on the list: `{ list, added, refused }`, or null with an older DAS · Core. GM only. */
export async function addWithoutDas(subjects, options) {
  return (await vanilla()?.add?.(subjects, options)) ?? null;
}

/** Takes items (or identifiers) off the list: `{ list, removed }`, or null with an older DAS · Core. GM only. */
export async function removeWithoutDas(subjects, options) {
  return (await vanilla()?.remove?.(subjects, options)) ?? null;
}

/** The hook DAS · Core calls on every client when the list changes. */
export const WITHOUT_DAS_HOOK = `${ENGINE_ID}.withoutDasList`;
