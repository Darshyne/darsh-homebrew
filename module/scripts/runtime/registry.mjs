/**
 * Les tables de l'atelier, tenues à jour auprès du moteur sur chaque client (SPEC §7, §8.4, §8.5) :
 * - les packs importés, chacun sous sa source `pack:<id>`, avec ses sources (id de document → identifiant) and its aliases
 *   (foreign identifier → engine identifier) ;
 * - les créations, sous la source de l'atelier, enregistrées **après** les packs (le moteur fusionne dans l'ordre : elles l'emportent).
 *
 * Au démarrage, par le hook `dnd5e-combat.registerContent` (appelé une fois à `setup`, s'y inscrire pendant `init`) ; ensuite à chaque
 * écriture d'un des deux réglages (`onChange`, sur tous les clients). Le moteur garde la place d'une source déjà enregistrée : pour
 * qu'un pack importé plus tard passe avant les créations, tout est retiré puis enregistré de nouveau, dans l'ordre.
 */
import { MODULE_ID, log } from "../shared.mjs";
import { compileTable } from "../core/creations.mjs";
import { registrationPlan, packStatus } from "../core/packs.mjs";
import { readStore, readPacks, readConditions, registerSettings } from "../adapter/store.mjs";
import { definitionsOf } from "../core/conditions.mjs";
import * as engine from "../adapter/engine.mjs";
import * as anim from "../adapter/animations.mjs";
import { creationAnimations } from "../core/animations.mjs";

/** Les sources de packs enregistrées par ce client (pour les retirer au tour suivant). */
const packSources = new Set();

/** La table de toutes les créations ; une création fausse est écartée et dite dans la console. */
export function currentTable() {
  if ( !engine.recipes() ) return {};
  const { table, errors } = compileTable(readStore(), engine.build, engine.validate);
  if ( Object.keys(errors).length ) log.warn("creations rejected", errors);
  return table;
}

/** Le plan d'enregistrement des packs, vu ce monde. */
export function currentPlan() {
  return registrationPlan(readPacks(), engine.environment());
}

/**
 * Enregistre les packs actifs puis les créations. `register` : la fonction que passe le hook du moteur à `setup`, sinon son API.
 */
function registerAll(register=engine.register) {
  for ( const source of packSources ) engine.unregister(source);
  packSources.clear();
  engine.unregister(MODULE_ID);
  for ( const { source, table, sources, aliases } of currentPlan() ) {
    const options = { ...(Object.keys(sources).length ? { sources } : {}), ...(Object.keys(aliases).length ? { aliases } : {}) };
    const result = register(source, table, Object.keys(options).length ? options : undefined);
    packSources.add(source);
    if ( result ) log.info(`${source}: ${result.accepted.length} rule(s)${result.sources?.length ? `, ${result.sources.length} source(s)` : ""}${
      result.aliases?.length ? `, ${result.aliases.length} alias(es)` : ""}`);
    if ( result?.rejectedAliases?.length ) log.warn(`${source}: aliases rejected`, result.rejectedAliases);
  }
  registerAnimations();
  registerConditions();
  return register(MODULE_ID, currentTable());
}

/** The condition sources this client declared with DAS · Core (to withdraw them next time). */
const conditionSources = new Set();

/**
 * The custom conditions, declared with DAS · Core (`api.statuses`) on this client: those of the active packs, each under its
 * source, in the order of the plan, then the world's own — declared last, they win an identifier. Everything is withdrawn first,
 * for the same reason as the rules. Declaring again what has not changed costs nothing: DAS · Core only writes differences.
 * `register`: the function DAS · Core's hook passes at its `init`, otherwise its API.
 */
export function registerConditions(register=engine.registerStatuses) {
  if ( !engine.statusesSupported() ) return null;
  for ( const source of conditionSources ) engine.unregisterStatuses(source);
  conditionSources.clear();
  const say = result => {
    if ( result && Object.keys(result.rejected ?? {}).length ) log.warn(`${result.source}: conditions rejected by DAS · Core`, result.rejected);
    return result;
  };
  for ( const { source, conditions } of currentPlan() ) {
    if ( !Object.keys(conditions ?? {}).length ) continue;
    say(register(source, definitionsOf(conditions)));
    conditionSources.add(source);
  }
  return say(register(MODULE_ID, definitionsOf(readConditions().entries)));
}

/**
 * To call when the script loads, before any `init`: DAS · Core asks for the conditions at its own `init`, which may run before
 * this module's — dnd5e then builds them with its own. The settings are registered there if they are not yet.
 */
export function listenForStatuses() {
  Hooks.once("dnd5e-combat.registerStatuses", register => {
    registerSettings(() => refresh());
    registerConditions(register);
  });
}

/** The animation sources this client registered with DAS · Animations (to withdraw them next time). */
const animationSources = new Set();

/**
 * The looks of the active packs, then of the creations (registered last: they win), handed to DAS · Animations when it is active.
 * Without it nothing happens: the choices stay in the settings and are handed over on the next start.
 */
export function registerAnimations() {
  if ( !anim.supported() ) return;
  for ( const source of animationSources ) anim.unregister(source);
  animationSources.clear();
  for ( const { source, animations } of currentPlan() ) {
    if ( !Object.keys(animations ?? {}).length ) continue;
    anim.register(`${MODULE_ID}:${source}`, animations);
    animationSources.add(`${MODULE_ID}:${source}`);
  }
  anim.unregister(MODULE_ID);
  const own = creationAnimations(readStore());
  if ( Object.keys(own).length ) {
    const result = anim.register(MODULE_ID, own);
    if ( result?.errors?.length ) log.warn("animations rejected by DAS · Animations", result.errors);
  }
}

/** À appeler pendant `init`. */
export function registerRegistry() {
  Hooks.once("dnd5e-combat.registerContent", register => registerAll(register));
}

/** Après une écriture : tout est reconstruit et enregistré de nouveau. */
export function refresh() {
  const result = registerAll();
  if ( result ) log.info(`${result.accepted.length} automated creation(s)`);
}

/** Les packs rangés mais inactifs (ou affaiblis), pour prévenir le MJ : `[{ id, title, reasons, warnings }]`. */
export function packProblems() {
  const env = engine.environment();
  return Object.values(readPacks().packs).map(rec => ({ id: rec.pack.id, title: rec.pack.title, enabled: rec.enabled, ...packStatus(rec, env) }))
    .filter(p => p.enabled && (!p.active || p.warnings.length));
}
