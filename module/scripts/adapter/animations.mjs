/**
 * The contract with DAS · Animations (`darsh-animations`), optional both ways: this module never requires it, and it never names this
 * one. Everything goes through its public API, from here only:
 *   register(source, { items }) / unregister(source)   the choices of the creations and of the packs (core/animations.mjs)
 *   describe({ item, choice })                         what would play (the panel's proposal)
 *   previewChoice({ item, choice, part })              plays it on the canvas, on this client only
 *   catalogue({ query })                               the « same as… » models installed here
 *   media({ query, type })                             installed names for the Advanced settings
 *   checkItems(items)                                  its own check of a pack's `animations`
 * Absent or too old: every function says so by returning null / false, and the panel tells the GM in one line.
 */
export const ANIMATIONS_ID = "darsh-animations";

/** The API of DAS · Animations, when it is active and knows per-item choices; else null. */
export function api() {
  const mod = game.modules.get(ANIMATIONS_ID);
  const a = mod?.active ? mod.api : null;
  return (typeof a?.describe === "function") && (typeof a?.register === "function") ? a : null;
}

export const supported = () => !!api();

/** Registers a table of choices under a source; replaces the source's previous table. */
export function register(source, items) {
  const a = api();
  if ( !a ) return null;
  if ( !Object.keys(items ?? {}).length ) { a.unregister?.(source); return null; }
  return a.register(source, { items });
}

export function unregister(source) {
  return api()?.unregister?.(source) ?? false;
}

export async function describe(item, choice=null) {
  const a = api();
  return a ? a.describe({ item, choice }) : null;
}

export async function preview(item, choice=null, part="use") {
  const a = api();
  return a ? a.previewChoice({ item, choice, part }) : null;
}

export async function catalogue(query="") {
  const a = api();
  return a ? a.catalogue({ query }) : [];
}

export function media(query, type) {
  return api()?.media?.({ query, type }) ?? [];
}

/** What the pack reader takes: DAS · Animations' check of an `animations` table, when it is there. */
export function validators() {
  const a = api();
  return (typeof a?.checkItems === "function") ? { checkAnimations: items => a.checkItems(items) } : {};
}
