/**
 * The "left to handle by hand" reminder (core/reminder.mjs), outside any window: built when a pasted text becomes an item, read
 * when the item's card is drawn in chat, switched on or off by the GM from the creator.
 *
 * Where it lives: on the item (`flags.darsh-homebrew.reminder`), so a copy on a sheet, an item exported in a Homebrew pack and
 * imported elsewhere keep it; the GM's later switch is also written in the creation's record of this world (`reminder`), which
 * copies already on sheets follow.
 */
import { MODULE_ID } from "../shared.mjs";
import { reminderFrom, reminderOf, remindsNow, withoutAutomated } from "../core/reminder.mjs";
import { creationOf, saveCreation, remindersOn } from "../adapter/store.mjs";
import { summaryOfPasted, creationIdOf } from "./reader.mjs";

/** The flag's key under the module's flags. */
export const REMINDER_FLAG = "reminder";

/** The raw reminder an item carries (copy, scaled clone or compendium item), or null. */
export function reminderFlagOf(item) {
  return item?.flags?.[MODULE_ID]?.[REMINDER_FLAG] ?? null;
}

/**
 * The reminder of a pasted text read by `readPasted`, for the fields and ticks as the GM leaves them.
 * @returns {{on: boolean, lines: object[]}}
 */
export function reminderForPasted(result, fields, { on=true }={}) {
  return reminderFrom(summaryOfPasted(result, fields), { on });
}

/**
 * The reminder to show with this item's card, or null (none, empty, or switched off — for the whole world by the module option, on
 * the item, or by the GM for its creation). Synchronous: called while a chat message is drawn.
 */
export function reminderShown(item) {
  const raw = reminderFlagOf(item);
  if ( !raw ) return null;
  const id = creationIdOf(item);
  const stored = id ? creationOf(id)?.reminder : undefined;
  return remindsNow(raw, stored, { enabled: remindersOn() }) ? reminderOf(raw) : null;
}

/** Is the reminder of this creation on, as the creator shows it (the record's switch, else the item's)? */
export function reminderOnFor(identifier, item) {
  const stored = creationOf(identifier)?.reminder;
  return (typeof stored === "boolean") ? stored : reminderOf(reminderFlagOf(item)).on;
}

/**
 * Switches a creation's reminder on or off (GM): in its record (copies on sheets follow) and on its compendium item.
 * @returns {Promise<boolean>} whether the creation exists
 */
export async function setReminderOn(identifier, on) {
  const current = creationOf(identifier);
  if ( !current ) return false;
  await saveCreation(identifier, { ...current, reminder: !!on });
  const item = current.uuid ? await fromUuid(current.uuid) : null;
  if ( item && reminderFlagOf(item) ) await item.update({ [`flags.${MODULE_ID}.${REMINDER_FLAG}.on`]: !!on });
  return true;
}

/**
 * After the creator saved these recipes: the proposals the GM had left unticked and has now set leave the list (compendium item
 * only; copies already on sheets keep the list they were made with).
 * @returns {Promise<boolean>} whether the list changed
 */
export async function shrinkReminder(identifier, recipes) {
  const uuid = creationOf(identifier)?.uuid;
  const item = uuid ? await fromUuid(uuid) : null;
  const raw = reminderFlagOf(item);
  if ( !raw ) return false;
  const { reminder, changed } = withoutAutomated(raw, recipes);
  if ( changed ) await item.update({ [`flags.${MODULE_ID}.${REMINDER_FLAG}.lines`]: reminder.lines });
  return changed;
}
