/**
 * The items DAS leaves alone: DAS · Core's world list of dnd5e identifiers (`api.vanilla`), seen from the workshop. An item on it
 * is never automated — each use goes through dnd5e alone and none of its rules applies. The other choice the workshop offers,
 * replacing DAS · Core's rule with one's own, is a creation (runtime/workshop.mjs); this is "no rule at all".
 * The list lives in DAS · Core: nothing is stored here.
 */
import { loc } from "../shared.mjs";
import * as engine from "../adapter/engine.mjs";
import { nameIndex } from "./recognize.mjs";
import { listedRows, filterRows, findCandidates, REFUSAL_REASONS } from "../core/without-das.mjs";

export const supported = () => engine.withoutDasSupported();

/** Is this item on the list? */
export const isListed = item => engine.isWithoutDas(item);

/** The rows of the list (all of them), named from what the world and its compendiums hold. */
export function rows() {
  return listedRows(engine.withoutDasList(), nameIndex().index, id => !!engine.rulesFor(id));
}

/** What the window shows for a search: the rows of the list it keeps, and the items it offers to add. */
export function search(query="") {
  const all = rows();
  return { total: all.length, rows: filterRows(all, query),
    candidates: findCandidates(nameIndex().index, query, { listed: all.map(r => r.identifier) }) };
}

/** What DAS · Core refused, said to the GM. */
function warnRefused(result, name) {
  for ( const { reason } of result?.refused ?? [] ) {
    ui.notifications.warn(loc(`SansDas.Refus.${REFUSAL_REASONS.includes(reason) ? reason : "invalid"}`, { name }));
  }
}

/**
 * Puts an item on the list (by its uuid or the document itself). DAS · Core tells the whole table in the chat.
 * @returns {Promise<{added: string[], refused: object[]}|null>}  null: no such item, or an older DAS · Core.
 */
export async function add(subject) {
  if ( !game.user.isGM ) { ui.notifications.warn(loc("Refus.MJSeul")); return null; }
  const item = (typeof subject === "string") ? await fromUuid(subject) : subject;
  if ( item?.documentName !== "Item" ) return null;
  const result = await engine.addWithoutDas(item);
  if ( !result ) { ui.notifications.warn(loc("SansDas.MoteurAncien")); return null; }
  warnRefused(result, item.name);
  return { added: result.added, refused: result.refused };
}

/**
 * Takes an item (document or uuid) or an identifier off the list.
 * @param {Item|string} subject                    An item, or a listed identifier.
 * @param {object} [options]
 * @param {boolean} [options.identifier=false]     `subject` is an identifier, not a uuid.
 */
export async function remove(subject, { identifier=false }={}) {
  if ( !game.user.isGM ) { ui.notifications.warn(loc("Refus.MJSeul")); return null; }
  const target = ((typeof subject === "string") && !identifier) ? await fromUuid(subject) : subject;
  if ( !target ) return null;
  const result = await engine.removeWithoutDas(target);
  if ( !result ) { ui.notifications.warn(loc("SansDas.MoteurAncien")); return null; }
  return { removed: result.removed };
}

/** Puts the item on the list, or takes it off: the button of an item's Homebrew window. */
export function toggle(item) {
  return isListed(item) ? remove(item) : add(item);
}
