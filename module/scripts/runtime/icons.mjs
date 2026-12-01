/**
 * Icons for a created object, in this world: list the folders core/icons.mjs names through the file picker's browse API (Foundry's
 * own icon library, served by Foundry — nothing is copied), keep each listing for the session, and rank. A folder the browse API
 * cannot list (The Forge, a user without the permission to browse files) is left out without an error: the row then offers
 * what it can, and "More…" still opens the file picker.
 */
import { log } from "../shared.mjs";
import { iconFacts, rankFolders, proposeIcons, bestFolder } from "../core/icons.mjs";

/** Folder → its images (a promise while being listed); null: it could not be listed. */
const listings = new Map();

const IMAGE = /\.(webp|png|jpe?g|svg|avif|gif)$/i;

/** The images of a folder of Foundry's public files, or null when it cannot be listed. */
export function listFolder(folder) {
  if ( !listings.has(folder) ) {
    const FilePicker = foundry.applications.apps.FilePicker.implementation;
    listings.set(folder, Promise.resolve()
      .then(() => FilePicker.browse("public", folder))
      .then(result => (result?.files ?? []).filter(f => IMAGE.test(f)).map(f => decodeURIComponent(f.replace(/^\//, ""))))
      .catch(err => { log.info(`icons: ${folder} cannot be listed (${err?.message ?? err})`); return null; }));
  }
  return listings.get(folder);
}

/**
 * The icons proposed for an object, best first (see core/icons.mjs `proposeIcons`), and the folder "More…" opens.
 * @param {object} facts   `iconFacts(...)` input
 * @param {{model?: string|null, limit?: number}} [options]
 * @returns {Promise<{icons: string[], folder: string}>}
 */
export async function proposeFor(facts, { model=null, limit=8 }={}) {
  const f = iconFacts(facts);
  const folders = rankFolders(f).slice(0, 4).map(r => r.folder);
  const lists = await Promise.all(folders.map(folder => listFolder(folder)));
  const found = Object.fromEntries(folders.map((folder, i) => [folder, lists[i] ?? []]));
  return { icons: proposeIcons({ facts: f, listings: found, model, limit }), folder: bestFolder(f) };
}

/** The damage types an item's activities deal (dnd5e 6: `activity.damage.parts[].types`, a set), for the ranking. */
export function damageTypesOf(item) {
  const out = new Set();
  for ( const activity of item?.system?.activities ?? [] ) {
    for ( const part of activity?.damage?.parts ?? [] ) for ( const t of part.types ?? [] ) out.add(t);
    for ( const t of activity?.healing?.types ?? [] ) out.add(t);
  }
  return [...out];
}

/** The facts of an existing item (a model). */
export function factsOfItem(item, name=null) {
  return { type: item?.type ?? null, subtype: item?.system?.type?.value ?? null, baseItem: item?.system?.type?.baseItem ?? null,
    school: item?.system?.school ?? null, damageTypes: damageTypesOf(item), name: name ?? item?.name ?? "" };
}

/**
 * "More…": the file picker, opened in the best folder; `callback(path)` when the GM picks.
 */
export function openPicker(folder, current, callback) {
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  return new FilePicker({ type: "image", current: current || `${folder}/`, callback }).render({ force: true });
}
