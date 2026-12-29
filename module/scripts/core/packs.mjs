/**
 * Imported automation packs, without Foundry (SPEC §5, §7, §8.5): reading and checking a pack file, storing it in the
 * world, state (active or not, and why), registration order with the engine, conflicts, export.
 *
 * A pack is a JSON file that carries only rules, indexed by dnd5e identifier:
 *   { format: "das-pack", formatVersion: 3, id, title, version, authors, license, contentVersion,
 *     requires: { "dnd5e-combat": ">=0.267.0", modules: [] }, sources: { documentId: identifier }, rules: { identifier: entry },
 *     aliases: { foreignIdentifier: engineIdentifier }, conditions?: { identifier: condition }, items?: { documents: [] } }
 *
 * Format 2 (Homebrew ++ lot 2): `aliases` — items that are the same spell or feature under another identifier are read under the
 * engine's — and, in `rules`, role selectors (`@save`, `@attack:2`, `@effect:1`) wherever an entry takes an activity or effect id:
 * plain schema entries, validated by the engine like the rest. A format 1 file is read as a format 2 file without aliases.
 *
 * Format 3: `conditions` — the custom conditions the pack's rules inflict or read (core/conditions.mjs), declared to DAS · Core
 * with the pack, under its source. A format 2 file is read as a format 3 file without conditions; a pack may hold conditions only.
 *
 * Store (world setting `packs`, apart from the creations):
 *   { v: 1, packs: { <id>: { pack, enabled, importedAt } } }
 *
 * Pure functions: the validation of an entry and of a source table is passed as an argument (the engine's), so that this module
 * does not know the schema. Problems are returned as `{ code, data }`, translated by the interface (`DHB.Paquet.Erreur.<code>`).
 */
import { readAnimations } from "./animations.mjs";
import { isIdentifier } from "./creations.mjs";
import { readConditions, conditionConflicts } from "./conditions.mjs";

export const PACK_FORMAT = "das-pack";
export const FORMAT_VERSION = 3;
export const PACKS_STORE_VERSION = 1;
/** The source under which an imported pack is registered with the engine (readable provenance: "pack:my-pack"). */
export const SOURCE_PREFIX = "pack:";
export const ENGINE_ID = "dnd5e-combat";

/**
 * Format migrations, from one version to the next: `{ 1: pack => pack in format 2 }`; a file of an older version
 * without a migration, or newer than the workshop's, is refused.
 * 1 → 2: the format gains `aliases`; a format 1 pack has none. (A key named `aliases` in a format 1 file was an unknown key,
 * ignored: it is dropped, not promoted.)
 * 2 → 3: the format gains `conditions`; a format 2 pack has none (the same rule: an unknown key then, dropped).
 */
export const FORMAT_MIGRATIONS = Object.freeze({
  1: pack => ({ ...pack, aliases: {} }),
  2: ({ conditions: _dropped, ...pack }) => pack
});

/** The problem codes (one translation key each, tests/lang.test.mjs). */
export const ISSUE_CODES = Object.freeze([
  "NotJson", "NotObject", "Format", "FormatVersion", "FormatNewer", "FormatNoMigration", "Id", "Title", "Version", "Authors",
  "License", "ContentVersion", "Requires", "EngineRange", "Modules", "Sources", "Aliases", "Rules", "RulesEmpty", "Items",
  "UnknownKey", "Animations", "Conditions"
]);

/** The reasons why a stored pack does not act (or acts only in part). */
export const STATUS_CODES = Object.freeze(["Disabled", "MissingModules", "ContentVersion", "EngineVersion", "SourcesUnsupported",
  "AliasesUnsupported", "ConditionsUnsupported", "CoreCovers", "DataFixes"]);

/**
 * Keys that repair an item's data and are no rule (the engine's `DATA_ONLY_KEYS`, issue dnd5e-combat#243): an engine entry that
 * only has these is not "done", and a pack may add rule keys under its identifier — but never these two, which would replace the
 * engine's own repairs whole.
 */
export const DATA_ONLY_KEYS = Object.freeze(["dataFixes", "spellFixes"]);

const KNOWN_KEYS = ["format", "formatVersion", "id", "title", "version", "authors", "license", "contentVersion", "requires", "sources", "aliases", "rules", "items", "animations", "conditions"];
const isObject = v => (typeof v === "object") && (v !== null) && !Array.isArray(v);
const issue = (code, data={}) => ({ code, data });
const isDocId = v => (typeof v === "string") && /^[A-Za-z0-9]{16}$/.test(v);

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Versions                                                                                                                  */
/* -------------------------------------------------------------------------------------------------------------------------- */

/** « 1.2.0 » → [1, 2, 0]; an incomplete version is padded (« 1.2 » → [1, 2, 0]); a « -beta » suffix is ignored. */
export function parseVersion(v) {
  const m = String(v ?? "").trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/);
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}

/** -1, 0, 1; an unreadable version counts as the smallest. */
export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a) ?? [-1, -1, -1], parseVersion(b) ?? [-1, -1, -1]];
  for ( let i = 0; i < 3; i++ ) if ( x[i] !== y[i] ) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** A readable constraint: empty, « * », or terms `>=x.y.z`, `>`, `<=`, `<`, `=` (or a version alone) separated by spaces. */
export function isRange(range) {
  if ( (typeof range !== "string") ) return false;
  const terms = range.trim().split(/\s+/).filter(Boolean);
  return terms.every(t => (t === "*") || !!t.match(/^(>=|<=|>|<|=)?\s*(.+)$/) && !!parseVersion(t.replace(/^(>=|<=|>|<|=)/, "")));
}

/** Does the version satisfy the constraint? (« >=0.200.0 <1.0.0 ») */
export function satisfies(version, range) {
  if ( !parseVersion(version) ) return false;
  const terms = String(range ?? "").trim().split(/\s+/).filter(t => t && (t !== "*"));
  return terms.every(t => {
    const [, op="=", v] = t.match(/^(>=|<=|>|<|=)?(.+)$/);
    const c = compareVersions(version, v);
    return { ">=": c >= 0, "<=": c <= 0, ">": c > 0, "<": c < 0, "=": c === 0 }[op];
  });
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Reading a file                                                                                                            */
/* -------------------------------------------------------------------------------------------------------------------------- */

/** The text of a file as an object: `{ raw, errors }`. */
export function parseJson(text) {
  try { return { raw: JSON.parse(text), errors: [] }; }
  catch(err) { return { raw: null, errors: [issue("NotJson", { message: err.message })] }; }
}

/**
 * Brings a pack to the current format, through the migrations (`FORMAT_MIGRATIONS`). @returns {{pack: object|null, errors: object[]}}
 */
export function migratePack(raw, migrations=FORMAT_MIGRATIONS, current=FORMAT_VERSION) {
  if ( !isObject(raw) ) return { pack: null, errors: [issue("NotObject")] };
  if ( raw.format !== PACK_FORMAT ) return { pack: null, errors: [issue("Format", { format: String(raw.format ?? "") })] };
  let v = raw.formatVersion;
  if ( !Number.isInteger(v) || (v < 1) ) return { pack: null, errors: [issue("FormatVersion")] };
  if ( v > current ) return { pack: null, errors: [issue("FormatNewer", { version: v, current })] };
  let pack = structuredClone(raw);
  while ( v < current ) {
    const step = migrations[v];
    if ( typeof step !== "function" ) return { pack: null, errors: [issue("FormatNoMigration", { version: v })] };
    pack = { ...step(pack), formatVersion: v + 1 };
    v += 1;
  }
  return { pack, errors: [] };
}

/** A source table checked here when the engine has no check for it (before §277): same rules. */
function localSourceErrors(sources) {
  if ( !isObject(sources) ) return ["sources: an object { document id: identifier } expected"];
  return Object.entries(sources).flatMap(([k, v]) => [
    ...(isDocId(k) ? [] : [`sources.${k}: document id (16 characters) expected`]),
    ...(isIdentifier(v) ? [] : [`sources.${k}: kebab-case identifier expected`])
  ]);
}

/** An alias table checked here when the engine has no check of its own (an engine without aliases): shape only. */
function localAliasErrors(aliases) {
  if ( !isObject(aliases) ) return ["aliases: an object { foreign identifier: engine identifier } expected"];
  return Object.entries(aliases).flatMap(([k, v]) => [
    ...(isIdentifier(k) ? [] : [`aliases.${k}: kebab-case identifier expected as the key`]),
    ...(isIdentifier(v) ? [] : [`aliases.${k}: kebab-case identifier expected`])
  ]);
}

/**
 * Reads a pack (object already drawn from the JSON): format, fields, sources, aliases, and each rule validated by the engine.
 * @param {object} raw
 * @param {{validate: (entry: object) => string[], validateSources?: (sources: object) => string[],
 *   validateAliases?: (aliases: object) => string[], validateCondition?: (definition: object, pack: object) => string[]}} engine
 * @returns {{pack: object|null, errors: object[], ruleErrors: Record<string, string[]>, warnings: object[]}}
 *   `pack`: the stored shape (known fields only), even in the presence of errors if its structure is readable.
 */
export function readPack(raw, { validate, validateSources=localSourceErrors, validateAliases=localAliasErrors, checkAnimations=null, validateCondition=null }) {
  const migrated = migratePack(raw);
  if ( !migrated.pack ) return { pack: null, errors: migrated.errors, ruleErrors: {}, warnings: [] };
  const p = migrated.pack;
  const errors = [];
  const warnings = [];
  for ( const key of Object.keys(p) ) if ( !KNOWN_KEYS.includes(key) ) warnings.push(issue("UnknownKey", { key }));

  if ( !isIdentifier(p.id) ) errors.push(issue("Id", { id: String(p.id ?? "") }));
  if ( (typeof p.title !== "string") || !p.title.trim() ) errors.push(issue("Title"));
  if ( !parseVersion(p.version) ) errors.push(issue("Version", { version: String(p.version ?? "") }));
  const authors = (typeof p.authors === "string") ? [p.authors] : p.authors;
  if ( (authors !== undefined) && (!Array.isArray(authors) || authors.some(a => (typeof a !== "string") || !a.trim())) ) errors.push(issue("Authors"));
  if ( (p.license !== undefined) && (typeof p.license !== "string") ) errors.push(issue("License"));
  if ( !Number.isInteger(p.contentVersion) || (p.contentVersion < 1) ) errors.push(issue("ContentVersion"));

  const requires = p.requires ?? {};
  let engineRange = "";
  let modules = [];
  if ( !isObject(requires) ) errors.push(issue("Requires"));
  else {
    for ( const key of Object.keys(requires) ) if ( ![ENGINE_ID, "modules"].includes(key) ) warnings.push(issue("UnknownKey", { key: `requires.${key}` }));
    if ( requires[ENGINE_ID] !== undefined ) {
      if ( isRange(requires[ENGINE_ID]) ) engineRange = requires[ENGINE_ID].trim();
      else errors.push(issue("EngineRange", { range: String(requires[ENGINE_ID]) }));
    }
    if ( requires.modules !== undefined ) {
      if ( Array.isArray(requires.modules) && requires.modules.every(m => (typeof m === "string") && m.trim()) ) modules = [...new Set(requires.modules.map(m => m.trim()))];
      else errors.push(issue("Modules"));
    }
  }

  let sources = {};
  if ( p.sources !== undefined ) {
    const sErrors = validateSources(p.sources);
    if ( sErrors.length ) errors.push(issue("Sources", { errors: sErrors.join(" ; ") }));
    else sources = { ...p.sources };
  }

  let aliases = {};
  if ( p.aliases !== undefined ) {
    const aErrors = validateAliases(p.aliases);
    if ( aErrors.length ) errors.push(issue("Aliases", { errors: aErrors.join(" ; ") }));
    else aliases = { ...p.aliases };
  }

  // Format 3: the custom conditions, each checked by DAS · Core when it declares statuses. A wrong one refuses the import.
  const readC = readConditions(p.conditions, validateCondition ? definition => validateCondition(definition, p) : null);
  if ( readC.errors.length ) errors.push(issue("Conditions", { errors: readC.errors.join(" ; ") }));
  const conditions = readC.conditions;

  const rules = {};
  const ruleErrors = {};
  if ( !isObject(p.rules) ) errors.push(issue("Rules"));
  else {
    if ( !Object.keys(p.rules).length && !Object.keys(conditions).length && !readC.errors.length ) errors.push(issue("RulesEmpty"));
    for ( const [id, entry] of Object.entries(p.rules) ) {
      // No plain assignment: under the key « __proto__ » (an own key after JSON.parse), it would change the prototype of the
      // record instead of writing the error into it, and the rule would be left out without the import being refused.
      if ( !isIdentifier(id) ) {
        const value = [`"${id}": kebab-case identifier expected`];
        Object.defineProperty(ruleErrors, id, { value, enumerable: true, writable: true, configurable: true });
        continue;
      }
      const errs = isObject(entry) ? validate(entry) : ["the entry is an object"];
      if ( errs.length ) ruleErrors[id] = errs;
      rules[id] = entry;
    }
  }

  // Animations (format 2, read since the animations lot): the good choices kept, the bad ones a warning — never a refusal: a look
  // is not a rule. `checkAnimations`: DAS · Animations' own check when it is active.
  const read = readAnimations(p.animations, checkAnimations);
  if ( read.errors.length ) warnings.push(issue("Animations", { errors: read.errors.join(" ; ") }));
  const animations = read.animations;

  let items;
  if ( p.items !== undefined ) {
    if ( !isObject(p.items) || ((p.items.documents !== undefined) && (!Array.isArray(p.items.documents) || p.items.documents.some(d => !isObject(d)))) ) errors.push(issue("Items"));
    else if ( p.items.documents?.length ) items = { documents: structuredClone(p.items.documents) };
  }

  const pack = {
    format: PACK_FORMAT, formatVersion: FORMAT_VERSION,
    id: p.id, title: typeof p.title === "string" ? p.title.trim() : "", version: String(p.version ?? ""),
    authors: Array.isArray(authors) ? authors.map(String) : [], license: typeof p.license === "string" ? p.license : "",
    contentVersion: p.contentVersion,
    requires: { ...(engineRange ? { [ENGINE_ID]: engineRange } : {}), modules },
    sources, aliases, rules: structuredClone(rules),
    ...(Object.keys(animations).length ? { animations } : {}),
    ...(Object.keys(conditions).length ? { conditions } : {}),
    ...(items ? { items } : {})
  };
  return { pack, errors, ruleErrors, warnings };
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Rangement                                                                                                                 */
/* -------------------------------------------------------------------------------------------------------------------------- */

/** The store, always well formed (an empty setting or one of another version gives an empty store). */
export function normalizePacksStore(raw) {
  if ( !isObject(raw) || (raw.v !== PACKS_STORE_VERSION) || !isObject(raw.packs) ) return { v: PACKS_STORE_VERSION, packs: {} };
  const packs = {};
  for ( const [id, rec] of Object.entries(raw.packs) ) {
    if ( !isObject(rec) || !isObject(rec.pack) || (rec.pack.id !== id) ) continue;
    packs[id] = { pack: rec.pack, enabled: rec.enabled !== false, importedAt: Number.isFinite(rec.importedAt) ? rec.importedAt : 0 };
  }
  return { v: PACKS_STORE_VERSION, packs };
}

/** The store with this pack added or replaced (an update keeps the GM's switch). Does not modify the original. */
export function withPack(store, pack, { enabled, importedAt=0 }={}) {
  const next = normalizePacksStore(structuredClone(store));
  const previous = next.packs[pack.id];
  next.packs[pack.id] = { pack: structuredClone(pack), enabled: enabled ?? previous?.enabled ?? true, importedAt };
  return next;
}

export function withoutPack(store, id) {
  const next = normalizePacksStore(structuredClone(store));
  delete next.packs[id];
  return next;
}

export function withEnabled(store, id, enabled) {
  const next = normalizePacksStore(structuredClone(store));
  if ( next.packs[id] ) next.packs[id].enabled = !!enabled;
  return next;
}

/**
 * What importing this pack would do, given what is already stored: `new`, `update` (newer version), `same` (same version:
 * identical reimport), `downgrade` (older version: allowed, but said). @returns {{decision: string, previous: string|null}}
 */
export function importDecision(store, pack) {
  const previous = normalizePacksStore(store).packs[pack.id]?.pack.version ?? null;
  if ( previous === null ) return { decision: "new", previous };
  const c = compareVersions(pack.version, previous);
  return { decision: c > 0 ? "update" : (c === 0 ? "same" : "downgrade"), previous };
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  State and registration                                                                                                    */
/* -------------------------------------------------------------------------------------------------------------------------- */

/**
 * Does it act, and if not why? `env`: `{ engineVersion, contentVersion, isModuleActive(id), sourcesSupported, aliasesSupported,
 * builtinKeys?(id) }`.
 * @returns {{active: boolean, reasons: object[], warnings: object[], notes: object[]}}  `reasons`: what makes it inactive;
 *   `warnings`: what weakens it without stopping it (sources or aliases the engine cannot register); `notes`: what
 *   its author should look at and the GM may know, with nothing broken — rules the engine now covers itself (`CoreCovers`), data
 *   repairs a pack should not carry (`DataFixes`).
 */
export function packStatus(record, env) {
  const { pack } = record;
  const reasons = [];
  const warnings = [];
  if ( !record.enabled ) reasons.push(issue("Disabled"));
  const missing = (pack.requires?.modules ?? []).filter(id => !env.isModuleActive(id));
  if ( missing.length ) reasons.push(issue("MissingModules", { modules: missing.join(", ") }));
  if ( pack.contentVersion !== env.contentVersion ) reasons.push(issue("ContentVersion", { pack: pack.contentVersion, engine: env.contentVersion }));
  const range = pack.requires?.[ENGINE_ID];
  if ( range && !satisfies(env.engineVersion, range) ) reasons.push(issue("EngineVersion", { range, version: env.engineVersion }));
  if ( Object.keys(pack.sources ?? {}).length && !env.sourcesSupported ) warnings.push(issue("SourcesUnsupported"));
  if ( Object.keys(pack.aliases ?? {}).length && !env.aliasesSupported ) warnings.push(issue("AliasesUnsupported"));
  if ( Object.keys(pack.conditions ?? {}).length && !env.statusesSupported ) warnings.push(issue("ConditionsUnsupported"));
  const covered = coverage(pack.rules, env.builtinKeys);
  const notes = [];
  const over = covered.filter(c => c.shipped.length).map(c => c.identifier);
  const fixes = covered.filter(c => c.fixes.length).map(c => c.identifier);
  if ( over.length ) notes.push(issue("CoreCovers", { count: over.length, identifiers: over.join(", ") }));
  if ( fixes.length ) notes.push(issue("DataFixes", { count: fixes.length, identifiers: fixes.join(", ") }));
  return { active: !reasons.length, reasons, warnings, notes };
}

/** A stable text of a value, whatever the order its object keys were written in. */
function canonical(value) {
  if ( Array.isArray(value) ) return `[${value.map(canonical).join(",")}]`;
  if ( isObject(value) ) return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value) ?? "undefined";
}

/**
 * Where a pack steps on what the engine ships (dnd5e-combat#243): a pack registers nothing under an identifier the engine ships
 * rule keys for, and never carries `dataFixes` / `spellFixes`. A warning, never a refusal: the engine may have gained the rule
 * after the pack was written.
 * @param {Record<string, object>} rules                       The pack's rules.
 * @param {(id: string) => (object|null)} [builtinEntry]      The entry the engine ships under an identifier (tables apart), or null.
 * @returns {Array<{identifier: string, shipped: string[], same: string[], fixes: string[]}>}
 *   One row per identifier with something to say. `shipped`: the rule keys the engine ships there (data repairs apart).
 *   `same`: the pack's keys whose value is exactly the engine's — a rule the engine now covers by itself. `fixes`: the data
 *   repair keys the pack carries.
 */
export function coverage(rules, builtinEntry) {
  const out = [];
  for ( const identifier of Object.keys(rules ?? {}).sort() ) {
    const entry = rules[identifier];
    if ( !isObject(entry) ) continue;
    const engine = builtinEntry?.(identifier);
    const shipped = isObject(engine) ? Object.keys(engine).filter(k => !DATA_ONLY_KEYS.includes(k)) : [];
    const same = isObject(engine) ? Object.keys(entry).filter(k => (k in engine) && (canonical(entry[k]) === canonical(engine[k]))) : [];
    const fixes = Object.keys(entry).filter(k => DATA_ONLY_KEYS.includes(k));
    if ( shipped.length || fixes.length ) out.push({ identifier, shipped, same, fixes });
  }
  return out;
}

/** The source of a pack with the engine. */
export const sourceOf = id => `${SOURCE_PREFIX}${id}`;

/**
 * The packs to register with the engine, in order (SPEC §7): the active packs in alphabetical order of their id — stable from one
 * client to another —, before the workshop's creations, which the caller registers afterwards. The engine merges in the order of
 * registration: the last source wins, key by key.
 * @returns {Array<{source: string, id: string, table: object, sources: object, aliases: object}>}
 */
export function registrationPlan(store, env) {
  return Object.values(normalizePacksStore(store).packs)
    .filter(rec => packStatus(rec, env).active)
    .sort((a, b) => a.pack.id.localeCompare(b.pack.id))
    .map(({ pack }) => ({ source: sourceOf(pack.id), id: pack.id, table: pack.rules, sources: pack.sources ?? {}, aliases: pack.aliases ?? {},
      animations: pack.animations ?? {}, conditions: pack.conditions ?? {} }));
}

/**
 * The identifiers claimed by several sources, in merge order: engine content (`builtin`), packs (in the plan's
 * order), the workshop's creations. The last source of the list wins, key by key.
 * @param {{plan: Array<{source: string, table: object}>, creations?: string[], creationsSource?: string, builtin?: (id: string) => boolean}} args
 * @returns {Array<{identifier: string, sources: string[]}>}
 */
export function conflicts({ plan, creations=[], creationsSource="creations", builtin=() => false }) {
  const claims = new Map();
  const claim = (id, source) => { if ( !claims.has(id) ) claims.set(id, builtin(id) ? ["builtin"] : []); claims.get(id).push(source); };
  for ( const { source, table } of plan ) for ( const id of Object.keys(table) ) claim(id, source);
  for ( const id of creations ) claim(id, creationsSource);
  return Array.from(claims, ([identifier, sources]) => ({ identifier, sources })).filter(c => c.sources.length > 1)
    .sort((a, b) => a.identifier.localeCompare(b.identifier));
}

/**
 * Aliases that do not stand alone, in merge order (the packs of the plan; the workshop's creations register none):
 *  - `targets`: a foreign identifier given several targets — the last pack of the plan wins;
 *  - `shadows`: a foreign identifier some table also writes rules under — an item carrying it is read under the alias's target, so
 *    those rules are never read for it.
 * @param {{plan: Array<{source: string, table: object, aliases?: object}>, creations?: string[], creationsSource?: string,
 *   builtin?: (id: string) => boolean}} args
 * @returns {{targets: Array<{alias: string, claims: Array<{source: string, target: string}>}>,
 *   shadows: Array<{alias: string, target: string, source: string, rules: string[]}>}}
 */
export function aliasConflicts({ plan, creations=[], creationsSource="creations", builtin=() => false }) {
  const claims = new Map();
  for ( const { source, aliases={} } of plan ) {
    for ( const [alias, target] of Object.entries(aliases) ) {
      if ( !claims.has(alias) ) claims.set(alias, []);
      claims.get(alias).push({ source, target });
    }
  }
  const writers = alias => [
    ...(builtin(alias) ? ["builtin"] : []),
    ...plan.filter(p => Object.hasOwn(p.table ?? {}, alias)).map(p => p.source),
    ...(creations.includes(alias) ? [creationsSource] : [])
  ];
  const targets = [];
  const shadows = [];
  for ( const [alias, list] of [...claims].sort((a, b) => a[0].localeCompare(b[0])) ) {
    if ( new Set(list.map(c => c.target)).size > 1 ) targets.push({ alias, claims: list });
    const rules = writers(alias);
    if ( rules.length ) for ( const { source, target } of list ) shadows.push({ alias, target, source, rules });
  }
  return { targets, shadows };
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Import summary                                                                                                            */
/* -------------------------------------------------------------------------------------------------------------------------- */

/**
 * What the GM sees before accepting an import. `canImport`: no error (nothing invalid gets in, SPEC §9). A missing required
 * module or another schema version do not prevent the import: the pack is stored, inactive, and the GM knows it.
 */
export function summarizeImport(raw, { engine, store, env, creations=[], builtin=() => false, worldConditions=[] }) {
  const { pack, errors, ruleErrors, warnings } = readPack(raw, engine);
  if ( !pack ) return { pack: null, errors, ruleErrors, warnings, canImport: false };
  const identifiers = Object.keys(pack.rules).sort();
  const { decision, previous } = importDecision(store, pack);
  const status = packStatus({ pack, enabled: true }, env);
  // The plan as it would be after the import (this pack included, even if inactive, to tell its conflicts).
  const others = registrationPlan(withoutPack(store, pack.id), env);
  const plan = [...others, { source: sourceOf(pack.id), id: pack.id, table: pack.rules, aliases: pack.aliases, conditions: pack.conditions ?? {} }].sort((a, b) => a.id.localeCompare(b.id));
  const mine = sourceOf(pack.id);
  const aliased = aliasConflicts({ plan, creations, builtin });
  return {
    pack, errors, ruleErrors, warnings,
    canImport: !errors.length && !Object.keys(ruleErrors).length,
    identifiers,
    ruleCount: identifiers.length,
    sourceCount: Object.keys(pack.sources).length,
    aliasCount: Object.keys(pack.aliases).length,
    aliases: Object.keys(pack.aliases).sort().map(alias => ({ alias, target: pack.aliases[alias] })),
    itemCount: pack.items?.documents?.length ?? 0,
    // Format 3: the custom conditions the pack brings, and those another pack or the world declares under the same identifier
    // (merge order: packs by id, then the world's own — the last one wins).
    conditionCount: Object.keys(pack.conditions ?? {}).length,
    conditions: Object.keys(pack.conditions ?? {}).sort().map(identifier => ({ identifier, name: pack.conditions[identifier].name })),
    conditionConflicts: conditionConflicts({ plan, world: worldConditions }).filter(c => c.sources.includes(mine)),
    modules: pack.requires.modules.map(id => ({ id, present: env.isModuleActive(id) })),
    engine: { range: pack.requires[ENGINE_ID] ?? "", version: env.engineVersion, ok: !pack.requires[ENGINE_ID] || satisfies(env.engineVersion, pack.requires[ENGINE_ID]) },
    contentVersion: { pack: pack.contentVersion, engine: env.contentVersion, ok: pack.contentVersion === env.contentVersion },
    decision, previous, status,
    conflicts: conflicts({ plan, creations, builtin }).filter(c => c.sources.includes(mine)),
    // Aliases: the same checks as identifiers — what this pack's aliases meet, and what meets this pack's rules.
    aliasConflicts: aliased.targets.filter(t => t.claims.some(c => c.source === mine)),
    aliasShadows: aliased.shadows.filter(s => (s.source === mine) || s.rules.includes(mine)),
    // dnd5e-combat#243: what the engine already ships under the pack's identifiers, and data repairs a pack should not carry.
    coverage: coverage(pack.rules, env.builtinKeys)
  };
}

/* -------------------------------------------------------------------------------------------------------------------------- */
/*  Export                                                                                                                    */
/* -------------------------------------------------------------------------------------------------------------------------- */

/**
 * A pack drawn from a table of rules (the workshop's creations, already compiled and validated) and metadata.
 * @param {{id: string, title: string, version?: string, authors?: string[], license?: string, contentVersion: number,
 *   engineRange?: string, modules?: string[], sources?: object, aliases?: object, rules: object, documents?: object[], conditions?: object}} meta
 */
export function buildPack({ id, title, version="1.0.0", authors=[], license="", contentVersion, engineRange="", modules=[], sources={}, aliases={}, rules, documents=[], animations={}, conditions={} }) {
  return {
    format: PACK_FORMAT, formatVersion: FORMAT_VERSION, id, title, version, authors, license, contentVersion,
    requires: { ...(engineRange ? { [ENGINE_ID]: engineRange } : {}), modules },
    sources, aliases, rules,
    ...(Object.keys(animations).length ? { animations } : {}),
    ...(Object.keys(conditions).length ? { conditions } : {}),
    ...(documents.length ? { items: { documents } } : {})
  };
}

/** The text of the file: rule keys sorted, so that an export can be compared from one version to the next. */
export function packToJson(pack) {
  const sorted = obj => Object.fromEntries(Object.keys(obj ?? {}).sort().map(k => [k, obj[k]]));
  const { items, animations, conditions, ...rest } = pack;
  return JSON.stringify({ ...rest, formatVersion: FORMAT_VERSION, sources: sorted(pack.sources), aliases: sorted(pack.aliases), rules: sorted(pack.rules),
    ...(animations && Object.keys(animations).length ? { animations: sorted(animations) } : {}),
    ...(conditions && Object.keys(conditions).length ? { conditions: sorted(conditions) } : {}),
    ...(items ? { items } : {}) }, null, 2);
}

/** The name of the exported file: "<id>-<version>.das-pack.json". */
export const packFileName = pack => `${pack.id}-${pack.version}.das-pack.json`;
