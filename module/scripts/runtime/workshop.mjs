/**
 * Ce que fait l'atelier, hors de toute fenêtre : créer l'item d'une création, enregistrer son automatisation, la retirer.
 * Le créateur (apps/creator.mjs) et les fonctions de test (`api.mcp`) passent par ici.
 */
import { MODULE_ID, loc, log } from "../shared.mjs";
import { isIdentifier, orphansOf, creationsOfItem, identifierStatus } from "../core/creations.mjs";
import { readStore, creationOf, saveCreation, removeCreations } from "../adapter/store.mjs";
import { homebrewPack, createItem, itemExists } from "../adapter/compendium.mjs";
import * as engine from "../adapter/engine.mjs";

/** Les natures proposées : type d'item dnd5e, et sous-type d'aptitude (`system.type.value`). */
export const NATURES = Object.freeze({
  spell: { type: "spell" },
  classFeature: { type: "feat", subtype: "class" },
  speciesTrait: { type: "feat", subtype: "race" },
  feat: { type: "feat", subtype: "feat" },
  monsterFeature: { type: "feat", subtype: "monster" },
  weapon: { type: "weapon" },
  equipment: { type: "equipment" },
  consumable: { type: "consumable" }
});

/**
 * Les données de l'item : la copie du modèle sans son identité (id, source, traduction, règles posées en flags), ou un item
 * vierge de la nature choisie.
 */
export async function itemData({ sourceUuid=null, nature="spell", name, img="", identifier, data: built=null }) {
  let data;
  // Item data built elsewhere (a pasted text read by the engine, runtime/reader.mjs): taken as is.
  if ( built ) data = structuredClone(built);
  else if ( sourceUuid ) {
    const source = await fromUuid(sourceUuid);
    if ( !source ) throw new Error(`template not found: ${sourceUuid}`);
    data = source.toObject();
    delete data._id;
    delete data.folder;
    delete data.ownership;
    delete data._stats;
    if ( data.flags ) { delete data.flags.babele; delete data.flags["dnd5e-combat"]; delete data.flags.core?.sourceId; }
    // A model's "left to handle by hand" reminder speaks of the model's pasted text, not of this new creation.
    delete data.flags?.[MODULE_ID]?.reminder;
  }
  else {
    const n = NATURES[nature] ?? NATURES.spell;
    data = { type: n.type, system: n.subtype ? { type: { value: n.subtype } } : {} };
  }
  data.name = String(name).trim();
  if ( img ) data.img = img;
  foundry.utils.setProperty(data, "system.identifier", identifier);
  foundry.utils.setProperty(data, `flags.${MODULE_ID}.creation`, true);
  return data;
}

/** Ce qui empêche de créer sous cet identifiant (vide : rien). Clés de traduction `DHB.<clé>` et leurs données. */
export function identityProblems({ name, identifier, override=false }) {
  const out = [];
  if ( !String(name ?? "").trim() ) out.push(["Identite.NomRequis"]);
  if ( !isIdentifier(identifier) ) out.push(["Identite.IdentifiantFaux"]);
  else if ( identifierStatus(readStore(), identifier, itemExists) === "live" ) out.push(["Identite.DejaCree", { id: identifier }]);
  else if ( engine.takenElsewhere(identifier, MODULE_ID) && !override ) out.push(["Identite.DejaAutomatise", { id: identifier }]);
  return out;
}

/**
 * Ce qu'il faut savoir sans que cela bloque : l'identifiant est pris par une création dont l'item n'existe plus, qui sera
 * remplacée (issue #4). Mêmes formes que `identityProblems`.
 */
export function identityNotices({ identifier }) {
  if ( !isIdentifier(identifier) || (identifierStatus(readStore(), identifier, itemExists) !== "orphan") ) return [];
  return [["Identite.Orphelin", { id: identifier, name: creationOf(identifier)?.name ?? identifier }]];
}

/**
 * Crée l'item dans le compendium et range la création, sans recette. `base` : l'automatisation reprise du modèle.
 * @returns {Promise<Item>}
 */
export async function createCreation({ sourceUuid=null, nature="spell", name, img="", identifier, override=false, base, keepBase=true, data=null }) {
  const problems = identityProblems({ name, identifier, override });
  if ( problems.length ) throw new Error(problems.map(([k]) => k).join(", "));
  const pack = homebrewPack();
  if ( !pack ) throw new Error("Homebrew compendium missing");
  // Sans base fournie, celle du modèle : son automatisation en vigueur (toutes couches).
  const model = (sourceUuid && !data) ? await fromUuid(sourceUuid) : null;
  if ( base === undefined ) base = model ? engine.entryOf(model) : null;
  // The model's identifier: the creation plays as its model (DAS · Animations) until the GM chooses otherwise (core/animations.mjs).
  const from = model ? (engine.identifierOf?.(model) ?? model.system?.identifier ?? null) : null;
  const item = await createItem(pack, await itemData({ sourceUuid, nature, name, img, identifier, data }));
  if ( !item ) throw new Error("item creation refused");
  await saveCreation(identifier, { uuid: item.uuid, name: item.name, recipes: [], base, keepBase, recipesVersion: engine.recipes().version,
    ...((from && (from !== identifier)) ? { from } : {}) });
  return item;
}

/**
 * L'entrée que donneraient ces recettes, et ses problèmes : `issues`, ceux de la construction (traduisibles, voir
 * `api.content.recipes.build`) ; `invalid`, ceux de la validation du schéma par le moteur (en anglais, rares par des recettes) ;
 * `problems`, tous en une liste de phrases anglaises.
 */
export function preview(identifier, { recipes=[], base=null, keepBase=true }) {
  const { entry, errors, issues=[] } = engine.build(recipes, { identifier, base: keepBase ? base : null });
  const invalid = (!errors.length && Object.keys(entry).length) ? engine.validate(entry) : [];
  return { entry, issues, invalid, problems: [...errors, ...invalid] };
}

/**
 * Enregistre l'automatisation d'une création existante ; refusé si elle a des erreurs.
 * `source` (Homebrew ++ lot 4) : the text a draft was read from, `{ fingerprint, language }` — kept with the creation when given,
 * removed with `null`, left as it is when omitted.
 */
export async function saveAutomation(identifier, { recipes=[], keepBase=null, name=null, source, animation }={}) {
  const current = creationOf(identifier);
  if ( !current ) throw new Error(`no creation "${identifier}"`);
  const next = { ...current, recipes, keepBase: keepBase ?? current.keepBase, name: name ?? current.name, recipesVersion: engine.recipes().version };
  if ( source === null ) delete next.source;
  else if ( source !== undefined ) next.source = source;
  // The animation choice (core/animations.mjs): `undefined` leaves it, `null` goes back to the default (inherited or DAS · Animations').
  if ( animation === null ) delete next.animation;
  else if ( animation !== undefined ) next.animation = animation;
  const { problems } = preview(identifier, next);
  if ( problems.length ) return { saved: false, problems };
  await saveCreation(identifier, next);
  return { saved: true, problems: [] };
}

/**
 * Retire une création ; son item reste dans le compendium, sauf avec `deleteItem`. La création est retirée **avant** l'item : la
 * suppression de l'item n'a alors plus rien à nettoyer (voir `onItemDeleted`).
 */
export async function removeCreation(identifier, { deleteItem=false }={}) {
  const current = creationOf(identifier);
  if ( !current ) return false;
  await saveCreation(identifier, null);
  if ( deleteItem && current.uuid ) await (await fromUuid(current.uuid))?.delete();
  return true;
}

/** Les uuid d'items supprimés en attente de nettoyage, et l'écriture en cours (les suppressions sont traitées l'une après l'autre). */
const deleted = new Set();
let cleaning = Promise.resolve([]);

/**
 * Un item vient d'être supprimé (hook `deleteItem`, sur tous les clients) : le MJ actif retire la création dont c'était l'item
 * (issue #4). Comparé par uuid exact : une copie posée sur une fiche porte le même identifiant mais pas le même uuid.
 * Supprimer un dossier du compendium appelle le hook une fois par item : les uuid sont réunis puis retirés en **une** écriture
 * (deux écritures en parallèle du même réglage perdraient l'une des deux).
 * @returns {Promise<string[]>}  les noms des créations retirées
 */
export function onItemDeleted(item) {
  if ( !game.user.isActiveGM || !item?.pack ) return Promise.resolve([]);
  deleted.add(item.uuid);
  cleaning = cleaning.then(async () => {
    if ( !deleted.size ) return [];
    const store = readStore();
    const ids = [...deleted].flatMap(uuid => creationsOfItem(store, uuid));
    deleted.clear();
    if ( !ids.length ) return [];
    const names = ids.map(id => store.entries[id].name);
    await removeCreations(ids);
    log.info(`creation(s) removed with their item: ${ids.join(", ")}`);
    ui.notifications.info(loc("Nettoyage.Supprimee", { n: names.length, names: names.join(", ") }));
    return names;
  }).catch(err => { log.error(err); return []; });
  return cleaning;
}

/**
 * Retire les créations dont l'item n'existe plus (MJ actif, au chargement ; issue #4). Celles dont le compendium manque sont
 * gardées et signalées. `notify` : dire au MJ ce qui a été fait.
 * @returns {Promise<{ removed: string[], unknown: string[] }>}  les identifiants
 */
export async function cleanOrphans({ notify=true }={}) {
  if ( !game.user.isActiveGM ) return { removed: [], unknown: [] };
  const store = readStore();
  const { orphans, unknown } = orphansOf(store, itemExists);
  const names = ids => ids.map(id => store.entries[id].name).join(", ");
  if ( orphans.length ) {
    await removeCreations(orphans);
    log.info(`orphan creation(s) removed: ${orphans.join(", ")}`);
    if ( notify ) ui.notifications.info(loc("Nettoyage.Orphelins", { n: orphans.length, names: names(orphans) }));
  }
  if ( unknown.length ) {
    log.warn(`creation(s) whose compendium is missing, kept: ${unknown.join(", ")}`);
    if ( notify ) ui.notifications.warn(loc("Nettoyage.PackAbsent", { n: unknown.length, names: names(unknown) }));
  }
  return { removed: orphans, unknown };
}
