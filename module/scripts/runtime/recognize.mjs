/**
 * Recognizing what already exists, in this world: the name index of every installed compendium (and the world's items and
 * actors), built from the compendium INDEXES only — Foundry loads them at startup, Babele translates them in place — and kept
 * for the session. It is built again when a compendium or the world gains or loses an entry (`indexSignature`), and on the
 * hooks that may rename one.
 *
 * Nothing of a matched document is copied anywhere: the GM only sees where it lives and may open it or start a creation from it.
 * The creator, the paste window and the verdict window go through here (and `api.mcp`).
 */
import { MODULE_ID, log } from "../shared.mjs";
import { buildNameIndex, findExisting, findByIdentifier, rankOf, indexSignature } from "../core/recognize.mjs";
import { describeVerdict } from "../core/verdict.mjs";
import * as engine from "../adapter/engine.mjs";

/** The session's name index, its signature, and the verdicts already read (uuid → status). */
let cache = null;
const verdicts = new Map();

/** Drops the name index (it is built again at the next lookup). */
export function invalidate() {
  cache = null;
  verdicts.clear();
}

/** The collections the index is built from: every compendium of Items and Actors, then the world's items and actors. */
function collections() {
  const out = [];
  for ( const pack of game.packs ) {
    if ( !["Item", "Actor"].includes(pack.documentName) ) continue;
    const { packageType, packageName } = pack.metadata;
    const pkg = (packageType === "module") ? game.modules.get(packageName) : ((packageType === "system") ? game.system : null);
    out.push({ documentName: pack.documentName, rank: rankOf({ packageType, protected: !!pkg?.protected }), packId: pack.collection,
      packLabel: pack.metadata.label ?? pack.title ?? pack.collection, packageId: packageName ?? null,
      packageTitle: pkg?.title ?? ((packageType === "world") ? game.world.title : (packageName ?? "")), size: pack.index.size,
      entries: pack.index.values() });
  }
  const world = (documentName, collection) => ({ documentName, rank: "world", packId: null, packLabel: game.i18n.localize(`DOCUMENT.${documentName}s`),
    packageId: null, packageTitle: game.world.title, size: collection.size,
    entries: Array.from(collection, d => ({ uuid: d.uuid, name: d.name, type: d.type, img: d.img, identifier: d.system?.identifier ?? null })) });
  out.push(world("Item", game.items), world("Actor", game.actors));
  return out;
}

/** The name index, built now if it is missing or out of date. @returns {{index: object, built: boolean, ms: number}} */
export function nameIndex() {
  const t = performance.now();
  const list = collections();
  const signature = indexSignature(list);
  if ( cache?.signature === signature ) return { index: cache.index, built: false, ms: Math.round(performance.now() - t) };
  const index = buildNameIndex(list);
  cache = { signature, index };
  const ms = Math.round(performance.now() - t);
  log.info(`name index: ${index.entries} entries in ${ms} ms`);
  return { index, built: true, ms };
}

/**
 * What already exists under this name (see core/recognize.mjs `findExisting`), each hit with its verdict status when already
 * read (`status`: "rules", "data", "none", or undefined until `withVerdicts` reads it).
 * @param {{name: string, documentName?: string, types?: string[]|null, exclude?: string[]}} query
 * @returns {{hits: object[], ms: number, built: boolean}}
 */
export function lookUp(query) {
  const t = performance.now();
  const { index, built } = nameIndex();
  const hits = findExisting(index, query).map(h => (verdicts.has(h.uuid) ? { ...h, status: verdicts.get(h.uuid) } : h));
  return { hits, ms: Math.round((performance.now() - t) * 100) / 100, built };
}

/** What already exists under this dnd5e identifier, whatever its name (`findByIdentifier`). */
export function lookUpIdentifier(query) {
  return findByIdentifier(nameIndex().index, query);
}

/**
 * Reads DAS · Core's verdict on the first hits (their documents are loaded: a few, never the whole compendium) and keeps it for
 * the session. @returns {Promise<boolean>} whether a verdict was read now (the window draws again)
 */
export async function withVerdicts(hits, { limit=6 }={}) {
  if ( !engine.verdictSupported() ) return false;
  let read = false;
  for ( const hit of hits.slice(0, limit) ) {
    if ( verdicts.has(hit.uuid) ) continue;
    let status = null;
    try {
      const doc = await fromUuid(hit.uuid);
      if ( doc?.documentName === "Item" ) status = describeVerdict(engine.verdictOf(doc), { ownSource: MODULE_ID })?.status ?? null;
    } catch(err) { log.warn(`verdict of ${hit.uuid}`, err); }
    verdicts.set(hit.uuid, status);
    read = true;
  }
  return read;
}

/** The dnd5e item types a creation of this nature (or a pasted text of this nature) can be confused with. */
export function typesOfNature(nature, natures) {
  const type = natures?.[nature]?.type;
  return type ? [type] : null;
}

/** Hooks that may rename or move an entry without changing a compendium's size: the index is built again. */
export function registerRecognition() {
  for ( const hook of ["updateItem", "updateActor"] ) Hooks.on(hook, (doc, changes) => { if ( changes && ("name" in changes) ) invalidate(); });
  Hooks.on("babele.ready", () => invalidate());
}
