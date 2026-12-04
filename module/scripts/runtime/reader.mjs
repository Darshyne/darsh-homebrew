/**
 * Reading texts, outside any window (Homebrew ++ lot 4): the draft of an item's text, a pasted text turned into fields and into
 * an item, the "its source text changed" check. The windows (apps/creator.mjs, apps/verdict.mjs, apps/paste.mjs) and the test
 * functions (`api.mcp`) go through here.
 *
 * The engine reads (`api.content.readText`, `reading`); this file only puts its answer in the workshop's shape. A reading is
 * made when the GM asks for it, never by itself, and nothing it proposes is saved until the GM saves.
 */
import { draftFrom, recipesOf, sourceOf } from "../core/draft.mjs";
import { sourceChanged, suggestIdentifier } from "../core/creations.mjs";
import { fieldsFrom, itemDataFrom, descriptionOf, markedText, PASTE_NATURES, PASTE_NATURE_KEYS } from "../core/import.mjs";
import { summaryOf } from "../core/summary.mjs";
import { readStore, readCreatures, creationOf } from "../adapter/store.mjs";
import { log } from "../shared.mjs";
import * as engine from "../adapter/engine.mjs";
import { createCreation, saveAutomation } from "./workshop.mjs";
import { readCreatureText, createCreature } from "./creatures.mjs";
import { withCreatureIdentifier } from "../core/creature.mjs";

/** The identifier of the creation this item carries (a copy on a sheet included), or null. */
export function creationIdOf(item) {
  const id = engine.content()?.identifierOf?.(item)?.id ?? item?.system?.identifier;
  return (id && readStore().entries[id]) ? id : null;
}

/**
 * The draft of an item's text, read now.
 * @param {Item} item
 * @returns {{draft: object, status: string, source: string}|null}  null when the engine cannot read.
 *   `status`: the engine's derived reading ("automated", "partial", "notAutomated", "nothingRead"); `source`: which text was
 *   read ("original": the untranslated text a translation module kept; "description").
 */
export function draftOfItem(item) {
  if ( !item || !engine.readerSupported() ) return null;
  const result = engine.readingOf(item, { language: game.i18n.lang });
  if ( !result?.reading ) return null;
  return { draft: draftFrom(result.reading, { catalogue: engine.recipes()?.list ?? {} }), status: result.view?.status ?? "nothingRead",
    source: result.source ?? "description" };
}

/**
 * Has the text a creation's draft was read from changed since? Compares fingerprints; reads nothing.
 * @returns {boolean}
 */
export function sourceTextChanged(identifier, item) {
  const creation = creationOf(identifier);
  if ( !creation?.source || !item ) return false;
  return sourceChanged(creation, engine.textFingerprintOf(item));
}

/**
 * A pasted text, read: the fields the GM corrects, the text marked for the review screen, and its draft.
 * @param {string} text
 * @param {{language?: string|null, nature?: string|null, entry?: object|null}} [options]   the GM's choices, when the text does not
 *   decide; `entry`: a rule DAS · Core already reads for the item, so that what it covers is told apart (DAS · Core's `readText`)
 * @returns {{reading: object, fields: object, marks: object, notes: string[], pieces: object[], draft: object}|null}
 */
export function readPasted(text, { language=null, nature=null, entry=null }={}) {
  if ( !engine.readerSupported() ) return null;
  const reading = engine.readText({ text: String(text ?? ""), language: language ?? game.i18n.lang, ...(entry ? { entry } : {}) });
  if ( !reading ) return null;
  const { fields, marks, notes } = fieldsFrom(reading, { nature: (nature in PASTE_NATURES) ? nature : null });
  return { reading, fields, marks, notes, pieces: markedText(reading), draft: draftFrom(reading, { catalogue: engine.recipes()?.list ?? {} }) };
}

/**
 * The four-group summary of a pasted text read by `readPasted` (core/summary.mjs), for the fields as the GM corrected them.
 * @returns {ReturnType<typeof summaryOf>}
 */
export function summaryOfPasted(result, fields) {
  return summaryOf(result?.reading, result?.draft, fields ?? result?.fields, { catalogue: engine.recipes()?.list ?? {} });
}

/** A condition's name as dnd5e shows it, for the effect that applies it. */
function statusName(status) {
  const entry = CONFIG.DND5E?.conditionTypes?.[status] ?? CONFIG.statusEffects?.find(s => s.id === status);
  const label = entry?.name ?? entry?.label;
  return label ? game.i18n.localize(label) : status;
}

/**
 * Creates the item of a pasted text in the workshop's compendium, as a creation without automation yet. The pasted text
 * becomes the item's description — in the GM's world, and nowhere else.
 * @param {object} args
 * @param {object} args.reading     what `readPasted` returned (`reading`)
 * @param {object} args.fields      its fields, corrected by the GM
 * @param {string} [args.identifier]  default: drawn from the name
 * @param {string} [args.img]
 * @param {boolean} [args.override]
 * @param {{on: boolean, lines: object[]}|null} [args.reminder]  what is left to handle by hand (core/reminder.mjs), kept on the item
 * @returns {Promise<Item>}
 */
export async function createFromText({ reading, fields, identifier=null, img="", override=false, reminder=null }) {
  // The body only: not the header, nor the metadata a page prints after it ("Classes: …", `body.end` of DAS · Core's reader).
  const body = String(reading?.text ?? "").slice(reading?.body?.start ?? 0, reading?.body?.end ?? undefined);
  const summon = await summonedCreature(fields);
  const data = itemDataFrom(summon ? { ...fields, summon: { ...fields.summon, uuid: summon } } : fields,
    { description: descriptionOf(body), randomId: () => foundry.utils.randomID(), statusName });
  if ( reminder?.lines?.length ) foundry.utils.setProperty(data, "flags.darsh-homebrew.reminder", reminder);
  const type = data.type;
  const nature = PASTE_NATURE_KEYS.find(n => PASTE_NATURES[n].type === type) ?? "feat";
  const artwork = img || (Item.implementation.getDefaultArtwork?.({ type })?.img ?? "");
  return createCreation({ data, nature, name: data.name, img: artwork, identifier: identifier ?? suggestIdentifier(data.name), override, base: null });
}

/**
 * §612 of DAS · Core: the creature a pasted summoning spell prints, kept by the GM — created from its stat block in the creature
 * compendium (as a pasted creature is), or the one already created under the same identifier. Its actor's uuid, or null (no
 * block, not kept, DAS · Core cannot read stat blocks, or the creation was refused: the spell is created without its summon).
 */
async function summonedCreature(fields) {
  if ( !fields?.summon?.apply || !fields.summon.text ) return null;
  try {
    const read = readCreatureText(fields.summon.text, { language: "en" });
    if ( !read ) return null;
    const identifier = suggestIdentifier(read.fields.name || fields.summon.name);
    const known = readCreatures().entries[identifier];
    if ( known?.uuid && await fromUuid(known.uuid) ) return known.uuid;
    const { actor } = await createCreature({ reading: read.reading, fields: withCreatureIdentifier(read.fields, identifier), spells: read.spells });
    return actor?.uuid ?? null;
  }
  catch ( err ) {
    log.warn("paste: the summoned creature could not be created", err);
    return null;
  }
}

/**
 * Saves the ticked proposals of a draft as the creation's automation, with the fingerprint of the text they were read from.
 * Extra recipes (set by hand) are saved after them.
 * @returns {Promise<{saved: boolean, problems: string[]}>}
 */
export function saveDraft(identifier, draft, { recipes=[] }={}) {
  return saveAutomation(identifier, { recipes: [...recipesOf(draft), ...recipes], source: sourceOf(draft) });
}
