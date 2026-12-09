import { describe, it, expect } from "vitest";
import {
  parseVersion, compareVersions, isRange, satisfies, parseJson, migratePack, readPack, normalizePacksStore, withPack, withoutPack,
  withEnabled, importDecision, packStatus, registrationPlan, conflicts, summarizeImport, buildPack, packToJson, packFileName, sourceOf,
  aliasConflicts, coverage, FORMAT_VERSION, FORMAT_MIGRATIONS, STATUS_CODES, DATA_ONLY_KEYS
} from "../module/scripts/core/packs.mjs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";

// Le validateur du moteur (voir tests/creations.test.mjs). `validateSources` n'existe que depuis le §277 du moteur : à défaut, le
// contrôle local de l'atelier.
const { validateEntry, validateSources, validateAliases } = await import(pathToFileURL(resolve(CORE, "module/scripts/core/content/content.mjs")).href);
const facts = new Proxy({}, { has: () => true, get: () => true });
// `validateAliases`: an engine with aliases only (Homebrew ++ lot 2); the engine's API also refuses an alias of an identifier it
// ships content for — here "fire-bolt" plays that part.
const engine = { validate: entry => validateEntry(entry, { facts }), ...(validateSources ? { validateSources } : {}),
  ...(validateAliases ? { validateAliases: aliases => validateAliases(aliases, { reserved: id => id === "fire-bolt" }) } : {}) };
/** Whether the engine under test knows aliases and role selectors (a Core before lot 2 does not: those tests are skipped). */
const LOT2 = typeof validateAliases === "function";

/** Un pack synthétique : des règles sur des identifiants inventés ou SRD, aucun contenu. */
const pack = (over={}) => ({
  format: "das-pack", formatVersion: 1, id: "pack-essai", title: "Pack d'essai", version: "1.0.0", authors: ["Essai"],
  license: "MIT", contentVersion: 1,
  requires: { "dnd5e-combat": ">=0.200.0", modules: [] },
  sources: { essaiDocument001: "poing-d-essai" },
  rules: {
    "poing-d-essai": { teleport: { distance: 30, units: "ft" } },
    "fire-bolt": { triggers: [{ on: "preDamageRoll", do: [{ type: "damage", formula: "1d4", damageType: "cold" }] }] }
  },
  ...over
});
const env = (over={}) => ({ engineVersion: "0.267.0", contentVersion: 1, isModuleActive: () => true, sourcesSupported: true, aliasesSupported: true,
  builtinKeys: () => null, ...over });

describe("versions", () => {
  it("lecture, comparaison, contraintes", () => {
    expect(parseVersion("1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("0.200")).toEqual([0, 200, 0]);
    expect(parseVersion("v1.0.0-beta")).toEqual([1, 0, 0]);
    expect(parseVersion("x")).toBe(null);
    expect(compareVersions("1.10.0", "1.9.9")).toBe(1);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(satisfies("0.267.0", ">=0.200.0")).toBe(true);
    expect(satisfies("0.199.0", ">=0.200.0")).toBe(false);
    expect(satisfies("0.267.0", ">=0.200.0 <0.300.0")).toBe(true);
    expect(satisfies("1.0.0", ">=0.200.0 <1.0.0")).toBe(false);
    expect(satisfies("1.0.0", "1.0.0")).toBe(true);
    expect(satisfies("1.0.0", "")).toBe(true);
    expect(isRange(">=0.200.0")).toBe(true);
    expect(isRange("n'importe quoi")).toBe(false);
  });
});

describe("lecture d'un pack", () => {
  it("un pack valide est rangé sous sa forme propre", () => {
    const { pack: p, errors, ruleErrors } = readPack(pack(), engine);
    expect(errors).toEqual([]);
    expect(ruleErrors).toEqual({});
    expect(p.id).toBe("pack-essai");
    expect(Object.keys(p.rules)).toEqual(["poing-d-essai", "fire-bolt"]);
    expect(p.requires).toEqual({ "dnd5e-combat": ">=0.200.0", modules: [] });
  });

  it("JSON illisible, autre format, format plus récent", () => {
    expect(parseJson("{ pas du json").errors[0].code).toBe("NotJson");
    expect(readPack([], engine).errors[0].code).toBe("NotObject");
    expect(readPack(pack({ format: "autre" }), engine).errors[0].code).toBe("Format");
    expect(readPack(pack({ formatVersion: FORMAT_VERSION + 1 }), engine).errors[0].code).toBe("FormatNewer");
    expect(readPack(pack({ formatVersion: "1" }), engine).errors[0].code).toBe("FormatVersion");
  });

  it("champs faux : chacun dit son problème", () => {
    const { errors } = readPack(pack({ id: "Pas Bon", title: "", version: "un", authors: [3], contentVersion: 0,
      requires: { "dnd5e-combat": "bientôt", modules: "dnd-players-handbook" }, sources: { court: "x" }, rules: {} }), engine);
    expect(errors.map(e => e.code)).toEqual(["Id", "Title", "Version", "Authors", "ContentVersion", "EngineRange", "Modules", "Sources", "RulesEmpty"]);
  });

  it("une règle fausse est dite par le moteur, sous son identifiant", () => {
    const { ruleErrors } = readPack(pack({ rules: { "ok-essai": { teleport: { distance: 30, units: "ft" } }, "faux-essai": { cleInconnue: true }, "Mauvais Id": {} } }), engine);
    expect(Object.keys(ruleErrors).sort()).toEqual(["Mauvais Id", "faux-essai"]);
    expect(ruleErrors["faux-essai"].join()).toMatch(/cleInconnue/);
  });

  it("une clé inconnue est un avertissement, pas une erreur ; les auteurs peuvent être une chaîne", () => {
    const { errors, warnings, pack: p } = readPack(pack({ extra: 1, authors: "Seul" }), engine);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([{ code: "UnknownKey", data: { key: "extra" } }]);
    expect(p.authors).toEqual(["Seul"]);
  });
});

describe("migration du format", () => {
  it("une version ancienne passe par les migrations, une sans migration est refusée", () => {
    const old = { ...pack(), formatVersion: 1, regles: pack().rules };
    delete old.rules;
    const migrations = { 1: p => { const { regles, ...rest } = p; return { ...rest, rules: regles }; } };
    const { pack: migrated, errors } = migratePack(old, migrations, 2);
    expect(errors).toEqual([]);
    expect(migrated.formatVersion).toBe(2);
    expect(Object.keys(migrated.rules)).toEqual(["poing-d-essai", "fire-bolt"]);
    expect(migratePack(old, {}, 2).errors[0].code).toBe("FormatNoMigration");
    // L'original n'est pas touché.
    expect(old.regles).toBeDefined();
  });

  it("au format courant, rien ne change", () => {
    const current = pack({ formatVersion: FORMAT_VERSION, aliases: { "poing-essai": "poing-d-essai" } });
    expect(migratePack(current).pack).toEqual(current);
  });

  it("format 1 → 3: a format 1 pack is read as a format 3 pack without aliases or conditions", () => {
    expect(FORMAT_VERSION).toBe(3);
    expect(Object.keys(FORMAT_MIGRATIONS)).toEqual(["1", "2"]);
    const { pack: migrated, errors } = migratePack(pack());
    expect(errors).toEqual([]);
    expect(migrated).toEqual({ ...pack(), formatVersion: 3, aliases: {} });
    // A key named `aliases` in a format 1 file meant nothing then (unknown key, ignored): it is not promoted.
    expect(migratePack(pack({ aliases: { "poing-essai": "fire-bolt" } })).pack.aliases).toEqual({});
    const read = readPack(pack(), engine);
    expect(read.errors).toEqual([]);
    expect(read.pack.formatVersion).toBe(3);
    expect(read.pack.aliases).toEqual({});
  });

  it("format 2 → 3: a key named `conditions` in a format 2 file meant nothing then, it is not promoted", () => {
    const { pack: migrated, errors } = migratePack(pack({ formatVersion: 2, aliases: {}, conditions: { glued: { name: "Glued" } } }));
    expect(errors).toEqual([]);
    expect(migrated.formatVersion).toBe(3);
    expect(migrated.conditions).toBeUndefined();
  });
});

describe("format 3: custom conditions", () => {
  const v3 = (over={}) => pack({ formatVersion: 3, aliases: {}, ...over });
  const glued = { name: "Glued", kind: "condition", statuses: ["restrained"], effects: ["noMovement"] };

  it("reads the conditions of a pack, normalized, and stores them with it", () => {
    const read = readPack(v3({ conditions: { glued } }), engine);
    expect(read.errors).toEqual([]);
    expect(read.pack.conditions.glued).toMatchObject({ name: "Glued", kind: "condition", hud: true, statuses: ["restrained"], immunity: true });
    // A pack may hold conditions only.
    expect(readPack(v3({ rules: {}, sources: {}, conditions: { glued } }), engine).errors).toEqual([]);
    expect(readPack(v3({ rules: {}, sources: {} }), engine).errors.map(e => e.code)).toContain("RulesEmpty");
  });

  it("refuses the import on a wrong condition: bad identifier, no name, or one DAS · Core refuses", () => {
    expect(readPack(v3({ conditions: { "bad-id": glued } }), engine).errors.map(e => e.code)).toContain("Conditions");
    expect(readPack(v3({ conditions: { glued: { kind: "marker" } } }), engine).errors.map(e => e.code)).toContain("Conditions");
    const refusing = { ...engine, validateCondition: (definition, p) => (definition.id === "glued" ? [`refused in ${p.id}`] : []) };
    const read = readPack(v3({ conditions: { glued, free: { name: "Free" } } }), refusing);
    expect(read.errors.find(e => e.code === "Conditions").data.errors).toContain("refused in pack-essai");
  });

  it("the import summary names the conditions and the identifiers another source declares too", () => {
    const store = withPack(normalizePacksStore(null), readPack(v3({ id: "autre-pack", conditions: { glued } }), engine).pack);
    const s = summarizeImport(v3({ conditions: { glued, marked: { name: "Marked", kind: "marker" } } }),
      { engine, store, env: env({ statusesSupported: true }), worldConditions: ["marked"] });
    expect(s.canImport).toBe(true);
    expect(s.conditionCount).toBe(2);
    expect(s.conditions).toEqual([{ identifier: "glued", name: "Glued" }, { identifier: "marked", name: "Marked" }]);
    expect(s.conditionConflicts).toEqual([
      { identifier: "glued", sources: ["pack:autre-pack", "pack:pack-essai"] },
      { identifier: "marked", sources: ["pack:pack-essai", "world"] }]);
  });

  it("a DAS · Core that declares no statuses weakens the pack, said by its state", () => {
    const rec = { pack: readPack(v3({ conditions: { glued } }), engine).pack, enabled: true };
    expect(packStatus(rec, env({ statusesSupported: false })).warnings.map(w => w.code)).toContain("ConditionsUnsupported");
    expect(packStatus(rec, env({ statusesSupported: true })).warnings.map(w => w.code)).not.toContain("ConditionsUnsupported");
    expect(STATUS_CODES).toContain("ConditionsUnsupported");
  });

  it("build and write: the conditions travel in the file, sorted, and come back the same", () => {
    const built = buildPack({ id: "p", title: "P", contentVersion: 1, rules: {}, conditions: { zed: { name: "Zed" }, glued } });
    const text = packToJson(built);
    expect(Object.keys(JSON.parse(text).conditions)).toEqual(["glued", "zed"]);
    const back = readPack(JSON.parse(text), engine);
    expect(back.errors).toEqual([]);
    expect(back.pack.conditions.glued.statuses).toEqual(["restrained"]);
    expect(registrationPlan(withPack(normalizePacksStore(null), back.pack), env({ statusesSupported: true }))[0].conditions).toHaveProperty("glued");
  });
});

describe("aliases and role selectors (pack format 2)", () => {
  const v2 = (over={}) => pack({ formatVersion: 2, ...over });

  it("aliases are read, kept and registered with the pack", () => {
    const { pack: p, errors } = readPack(v2({ aliases: { "poing-essai": "poing-d-essai", "essai-fist": "poing-d-essai" } }), engine);
    expect(errors).toEqual([]);
    expect(p.aliases).toEqual({ "poing-essai": "poing-d-essai", "essai-fist": "poing-d-essai" });
    const plan = registrationPlan(withPack({}, p), env());
    expect(plan[0].aliases).toEqual(p.aliases);
    expect(plan[0].sources).toEqual({ essaiDocument001: "poing-d-essai" });
  });

  it("wrong aliases refuse the import, in the engine's words", () => {
    const shape = readPack(v2({ aliases: { "Pas Bon": "poing-d-essai" } }), engine);
    expect(shape.errors.map(e => e.code)).toEqual(["Aliases"]);
    expect(shape.pack.aliases).toEqual({});
    expect(readPack(v2({ aliases: [] }), engine).errors[0].code).toBe("Aliases");
    // Without the engine's check (an engine before aliases): the shape is still checked here.
    const local = readPack(v2({ aliases: { ok: "Pas Bon", "Pas Bon": "ok" } }), { validate: engine.validate });
    expect(local.errors).toHaveLength(1);
    expect(local.errors[0].data.errors).toContain("aliases.ok: kebab-case identifier expected");
    expect(local.errors[0].data.errors).toContain("aliases.Pas Bon: kebab-case identifier expected as the key");
  });

  it.skipIf(!LOT2)("the engine's own refusals come through: a chain, an identifier the engine ships content for", () => {
    const chain = readPack(v2({ aliases: { a: "b", b: "c" } }), engine);
    expect(chain.errors[0].code).toBe("Aliases");
    expect(chain.errors[0].data.errors).toMatch(/is itself an alias/);
    const taken = summarizeImport(v2({ aliases: { "fire-bolt": "poing-d-essai" } }), { engine, store: {}, env: env() });
    expect(taken.canImport).toBe(false);
    expect(taken.errors[0].data.errors).toMatch(/already has content/);
  });

  it.skipIf(!LOT2)("rules may cite an activity or an effect by role; a malformed selector is a wrong rule", () => {
    const rules = { "poing-d-essai": { curesOn: "@save", usageLimits: { "@attack:2": { oncePerTurn: true } }, savedEffects: ["@effect:1"] } };
    const ok = readPack(v2({ rules }), engine);
    expect(ok.ruleErrors).toEqual({});
    expect(ok.pack.rules).toEqual(rules);
    const bad = summarizeImport(v2({ rules: { "poing-d-essai": { curesOn: "@save:0" } } }), { engine, store: {}, env: env() });
    expect(Object.keys(bad.ruleErrors)).toEqual(["poing-d-essai"]);
    expect(bad.canImport).toBe(false);
  });

  it("a pack with aliases on an engine without them is weakened, like one with sources on an engine without sources", () => {
    const p = readPack(v2({ aliases: { "poing-essai": "poing-d-essai" } }), engine).pack;
    expect(packStatus({ pack: p, enabled: true }, env({ aliasesSupported: false }))).toMatchObject({ active: true, warnings: [{ code: "AliasesUnsupported" }] });
    expect(packStatus({ pack: p, enabled: true }, env()).warnings).toEqual([]);
    expect(packStatus({ pack: { ...p, aliases: {} }, enabled: true }, env({ aliasesSupported: false })).warnings).toEqual([]);
    expect(STATUS_CODES).toContain("AliasesUnsupported");
  });

  it("alias conflicts: several targets for one identifier, and an alias some table also writes rules under", () => {
    const plan = [
      { source: "pack:a", table: { "frost-wave": {} }, aliases: { "wave-of-frost": "frost-wave", "icy-wave": "frost-wave" } },
      { source: "pack:b", table: { "icy-wave": {} }, aliases: { "wave-of-frost": "frost-burst", "old-name": "frost-wave" } },
      { source: "pack:c", table: {} }
    ];
    const out = aliasConflicts({ plan, creations: ["old-name"], builtin: () => false });
    expect(out.targets).toEqual([
      { alias: "wave-of-frost", claims: [{ source: "pack:a", target: "frost-wave" }, { source: "pack:b", target: "frost-burst" }] }
    ]);
    expect(out.shadows).toEqual([
      { alias: "icy-wave", target: "frost-wave", source: "pack:a", rules: ["pack:b"] },
      { alias: "old-name", target: "frost-wave", source: "pack:b", rules: ["creations"] }
    ]);
    expect(aliasConflicts({ plan: [{ source: "pack:a", table: {}, aliases: { x: "y" } }, { source: "pack:b", table: {}, aliases: { x: "y" } }] }))
      .toEqual({ targets: [], shadows: [] });
  });

  it("the import summary shows the aliases and what they meet, from this pack's side only", () => {
    const other = readPack(v2({ id: "autre-essai", rules: { "essai-fist": { recast: true } }, aliases: { "poing-essai": "autre-cible" }, sources: {} }), engine).pack;
    const store = withPack({}, other);
    const sum = summarizeImport(v2({ aliases: { "poing-essai": "poing-d-essai", "essai-fist": "poing-d-essai" } }), { engine, store, env: env() });
    expect(sum.canImport).toBe(true);
    expect(sum.aliasCount).toBe(2);
    expect(sum.aliases).toEqual([{ alias: "essai-fist", target: "poing-d-essai" }, { alias: "poing-essai", target: "poing-d-essai" }]);
    expect(sum.aliasConflicts).toEqual([
      { alias: "poing-essai", claims: [{ source: "pack:autre-essai", target: "autre-cible" }, { source: "pack:pack-essai", target: "poing-d-essai" }] }
    ]);
    expect(sum.aliasShadows).toEqual([{ alias: "essai-fist", target: "poing-d-essai", source: "pack:pack-essai", rules: ["pack:autre-essai"] }]);
    // A pack without aliases meets none.
    expect(summarizeImport(pack(), { engine, store, env: env() })).toMatchObject({ aliasCount: 0, aliases: [], aliasConflicts: [], aliasShadows: [] });
  });
});

describe("what the engine already ships (dnd5e-combat#243)", () => {
  const shipped = { "fire-bolt": { recast: true, dataFixes: [{ path: "system.x", value: 1 }] }, "repaired-only": { dataFixes: [{ path: "system.y", value: 2 }] } };
  const builtinKeys = id => shipped[id] ?? null;

  it("coverage: rule keys the engine ships under the pack's identifiers, the same rule repeated, data repairs carried", () => {
    expect(DATA_ONLY_KEYS).toEqual(["dataFixes", "spellFixes"]);
    const rules = {
      "fire-bolt": { recast: true, healMax: true },                              // the engine ships rule keys here; `recast` is repeated as is
      "repaired-only": { recast: true },                                         // only a data repair there: a pack may add rule keys
      "with-fixes": { dataFixes: [{ path: "system.z", value: 3 }], recast: true },   // …but never these two keys
      "plain-essai": { recast: true }
    };
    expect(coverage(rules, builtinKeys)).toEqual([
      { identifier: "fire-bolt", shipped: ["recast"], same: ["recast"], fixes: [] },
      { identifier: "with-fixes", shipped: [], same: [], fixes: ["dataFixes"] }
    ]);
    expect(coverage(rules, () => null)).toEqual([{ identifier: "with-fixes", shipped: [], same: [], fixes: ["dataFixes"] }]);
    expect(coverage(rules)).toHaveLength(1);
    // Same value written in another key order: still the same rule.
    expect(coverage({ "fire-bolt": { recast: true } }, () => ({ aura: { radius: 10, units: "ft" }, recast: true }))[0].same).toEqual(["recast"]);
  });

  it("a warning, never a refusal: in the import summary and in the pack's status", () => {
    const raw = pack({ rules: { "fire-bolt": { recast: true }, "with-fixes": { spellFixes: {}, recast: true }, "plain-essai": { recast: true } }, sources: {} });
    const sum = summarizeImport(raw, { engine: { validate: () => [] }, store: {}, env: env({ builtinKeys }), builtin: id => !!shipped[id] });
    expect(sum.canImport).toBe(true);
    expect(sum.coverage.map(c => c.identifier)).toEqual(["fire-bolt", "with-fixes"]);
    expect(sum.status.active).toBe(true);
    expect(sum.status.warnings).toEqual([]);
    expect(sum.status.notes).toEqual([
      { code: "CoreCovers", data: { count: 1, identifiers: "fire-bolt" } },
      { code: "DataFixes", data: { count: 1, identifiers: "with-fixes" } }
    ]);
    // Nothing to say: no note.
    expect(packStatus({ pack: readPack(pack(), engine).pack, enabled: true }, env({ builtinKeys })).notes
      .map(n => n.code)).toEqual(["CoreCovers"]);
    expect(packStatus({ pack: readPack(pack(), engine).pack, enabled: true }, env()).notes).toEqual([]);
  });
});

describe("rangement des packs", () => {
  const p = readPack(pack(), engine).pack;

  it("un réglage vide ou étranger donne un rangement vide ; un enregistrement mal formé est écarté", () => {
    expect(normalizePacksStore(undefined)).toEqual({ v: 1, packs: {} });
    expect(normalizePacksStore({ v: 2, packs: {} })).toEqual({ v: 1, packs: {} });
    expect(normalizePacksStore({ v: 1, packs: { a: { pack: { id: "b" } }, c: "x" } }).packs).toEqual({});
  });

  it("ajouter, mettre à jour (l'interrupteur reste), désactiver, retirer, sans toucher à l'original", () => {
    const a = normalizePacksStore({});
    const b = withPack(a, p, { importedAt: 1 });
    expect(a.packs).toEqual({});
    expect(b.packs["pack-essai"].enabled).toBe(true);
    const c = withEnabled(b, "pack-essai", false);
    expect(b.packs["pack-essai"].enabled).toBe(true);
    const d = withPack(c, { ...p, version: "1.1.0" }, { importedAt: 2 });
    expect(d.packs["pack-essai"]).toMatchObject({ enabled: false, importedAt: 2 });
    expect(d.packs["pack-essai"].pack.version).toBe("1.1.0");
    expect(withoutPack(d, "pack-essai").packs).toEqual({});
  });

  it("décision d'import : nouveau, mise à jour, identique, retour en arrière", () => {
    const s = withPack({}, p);
    expect(importDecision({}, p).decision).toBe("new");
    expect(importDecision(s, { ...p, version: "1.0.1" })).toEqual({ decision: "update", previous: "1.0.0" });
    expect(importDecision(s, p).decision).toBe("same");
    expect(importDecision(s, { ...p, version: "0.9.0" }).decision).toBe("downgrade");
  });
});

describe("état et enregistrement", () => {
  const p = readPack(pack(), engine).pack;

  it("actif, désactivé, module requis absent, autre version du schéma, moteur trop ancien", () => {
    expect(packStatus({ pack: p, enabled: true }, env())).toEqual({ active: true, reasons: [], warnings: [], notes: [] });
    expect(packStatus({ pack: p, enabled: false }, env()).reasons.map(r => r.code)).toEqual(["Disabled"]);
    const premium = { ...p, requires: { modules: ["module-absent", "module-present"] } };
    expect(packStatus({ pack: premium, enabled: true }, env({ isModuleActive: id => id === "module-present" })).reasons)
      .toEqual([{ code: "MissingModules", data: { modules: "module-absent" } }]);
    expect(packStatus({ pack: { ...p, contentVersion: 2 }, enabled: true }, env()).reasons[0].code).toBe("ContentVersion");
    expect(packStatus({ pack: p, enabled: true }, env({ engineVersion: "0.150.0" })).reasons[0].code).toBe("EngineVersion");
    expect(packStatus({ pack: p, enabled: true }, env({ sourcesSupported: false }))).toMatchObject({ active: true, warnings: [{ code: "SourcesUnsupported" }] });
  });

  it("le plan : packs actifs seulement, par ordre alphabétique, sous la source « pack:<id> »", () => {
    let s = withPack({}, { ...p, id: "zeta-essai" });
    s = withPack(s, { ...p, id: "alpha-essai" });
    s = withPack(s, { ...p, id: "inactif-essai", contentVersion: 9 });
    const plan = registrationPlan(s, env());
    expect(plan.map(x => x.source)).toEqual(["pack:alpha-essai", "pack:zeta-essai"]);
    expect(plan[0].sources).toEqual({ essaiDocument001: "poing-d-essai" });
    expect(sourceOf("x")).toBe("pack:x");
  });
});

describe("conflits (SPEC §7)", () => {
  it("contenu du moteur < packs (ordre du plan) < créations ; un identifiant d'une seule source n'est pas un conflit", () => {
    const plan = [
      { source: "pack:a", table: { "fire-bolt": {}, "seul-a": {} } },
      { source: "pack:b", table: { "fire-bolt": {}, "partage": {} } }
    ];
    const out = conflicts({ plan, creations: ["partage", "creation-seule"], builtin: id => id === "fire-bolt" });
    expect(out).toEqual([
      { identifier: "fire-bolt", sources: ["builtin", "pack:a", "pack:b"] },
      { identifier: "partage", sources: ["pack:b", "creations"] }
    ]);
  });
});

describe("résumé d'import", () => {
  it("dit tout ce que le MJ doit savoir avant d'accepter", () => {
    const raw = pack({ requires: { "dnd5e-combat": ">=0.300.0", modules: ["module-absent"] } });
    const sum = summarizeImport(raw, { engine, store: {}, env: env({ isModuleActive: () => false }), creations: ["poing-d-essai"], builtin: id => id === "fire-bolt" });
    expect(sum.canImport).toBe(true);
    expect(sum).toMatchObject({ ruleCount: 2, sourceCount: 1, itemCount: 0, decision: "new", previous: null,
      modules: [{ id: "module-absent", present: false }], engine: { range: ">=0.300.0", ok: false }, contentVersion: { ok: true } });
    expect(sum.identifiers).toEqual(["fire-bolt", "poing-d-essai"]);
    expect(sum.status.active).toBe(false);
    expect(sum.conflicts).toEqual([
      { identifier: "fire-bolt", sources: ["builtin", "pack:pack-essai"] },
      { identifier: "poing-d-essai", sources: ["pack:pack-essai", "creations"] }
    ]);
  });

  it("une règle fausse empêche l'import", () => {
    const sum = summarizeImport(pack({ rules: { "faux-essai": { cleInconnue: true } } }), { engine, store: {}, env: env() });
    expect(sum.canImport).toBe(false);
    expect(Object.keys(sum.ruleErrors)).toEqual(["faux-essai"]);
  });

  it("une règle rangée sous la clé « __proto__ » est refusée comme tout identifiant faux, pas écartée en silence", () => {
    // Seul `JSON.parse` fait de « __proto__ » une clé propre : c'est ainsi qu'arrive un fichier de pack.
    const rules = JSON.parse('{"poing-d-essai":{"teleport":{"distance":30,"units":"ft"}},"__proto__":{"cleInconnue":true}}');
    const raw = pack({ rules });
    const sum = summarizeImport(raw, { engine, store: {}, env: env() });
    expect(Object.keys(sum.ruleErrors)).toEqual(["__proto__"]);
    expect(sum.canImport).toBe(false);
    expect(Object.keys(sum.pack.rules)).toEqual(["poing-d-essai"]);
    expect(Object.getPrototypeOf(sum.ruleErrors)).toBe(Object.prototype);
  });

  it("une mise à jour se voit, et ne se dit pas en conflit avec sa propre version précédente", () => {
    const store = withPack({}, readPack(pack(), engine).pack);
    const sum = summarizeImport(pack({ version: "1.1.0" }), { engine, store, env: env() });
    expect(sum).toMatchObject({ decision: "update", previous: "1.0.0", conflicts: [] });
  });
});

describe("export", () => {
  it("un pack bâti depuis des règles se relit tel quel ; le fichier trie les règles", () => {
    const built = buildPack({ id: "mes-creations", title: "Mes créations", authors: ["MJ"], license: "MIT", contentVersion: 1,
      engineRange: ">=0.267.0", rules: { "zz-essai": { teleport: { distance: 10, units: "ft" } }, "aa-essai": { teleport: { distance: 5, units: "ft" } } },
      documents: [{ name: "Essai", type: "spell", system: { identifier: "aa-essai" } }] });
    const text = packToJson(built);
    const { pack: back, errors, ruleErrors } = readPack(JSON.parse(text), engine);
    expect(errors).toEqual([]);
    expect(ruleErrors).toEqual({});
    expect(Object.keys(JSON.parse(text).rules)).toEqual(["aa-essai", "zz-essai"]);
    // The file is always written in the current format, aliases included, items last.
    expect(JSON.parse(text).formatVersion).toBe(FORMAT_VERSION);
    expect(JSON.parse(text).aliases).toEqual({});
    expect(Object.keys(JSON.parse(text)).at(-1)).toBe("items");
    const withAliases = packToJson(buildPack({ id: "alias-essai", title: "Alias", contentVersion: 1, rules: { "aa-essai": { recast: true } },
      aliases: { "zz-autre": "aa-essai", "bb-autre": "aa-essai" } }));
    expect(Object.keys(JSON.parse(withAliases).aliases)).toEqual(["bb-autre", "zz-autre"]);
    // A pack stored before format 2 (no `aliases`) is exported in format 2.
    const { aliases: _none, ...stored } = { ...built, formatVersion: 1 };
    expect(JSON.parse(packToJson(stored))).toMatchObject({ formatVersion: 3, aliases: {} });
    expect(back.items.documents).toHaveLength(1);
    expect(back.requires).toEqual({ "dnd5e-combat": ">=0.267.0", modules: [] });
    expect(packFileName(back)).toBe("mes-creations-1.0.0.das-pack.json");
  });
});
