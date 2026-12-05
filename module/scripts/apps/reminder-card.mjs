/**
 * The "left to handle by hand" reminder in chat (core/reminder.mjs, runtime/reminder.mjs): when an item created from a pasted text
 * is used, a block attached to its usage card lists what DAS does not automate — one line per statement, a short label and the
 * quoted sentence. Folded by default: one quiet line, opened by a click. Drawn on each client as the card is drawn (dnd5e's `dnd5e.renderChatMessage` hook): no extra message, nothing
 * written, and it follows whatever DAS · Core folds into the card.
 */
import { loc, engineLoc, escape } from "../shared.mjs";
import { reminderShown, reminderFlagOf } from "../runtime/reminder.mjs";
import { remindersOn } from "../adapter/store.mjs";
import { mechanicLabel } from "./paste-summary.mjs";

/**
 * Who sees the reminder under the card (among those who can see the card):
 *  - "everyone": every user (default: the player needs it as much as the GM);
 *  - "owner": the GM and the users who own the item (its actor's players);
 *  - "gm": the GMs only.
 */
export const REMINDER_AUDIENCE = "everyone";

/** Does this client show the reminder of this item's card? */
export function audienceSees(item, { audience=REMINDER_AUDIENCE, user=game.user }={}) {
  if ( audience === "gm" ) return !!user?.isGM;
  if ( audience === "owner" ) return !!user?.isGM || !!item?.testUserPermission?.(user, "OWNER");
  return true;
}

/** Is this message an activity's usage card (dnd5e 6.1: a "usage" message; older: the `messageType` flag)? */
function isUsageCard(message) {
  return (message?.type === "usage") || (message?.flags?.dnd5e?.messageType === "usage");
}

/**
 * The cards whose reminder this client opened: the block is folded by default (one quiet line under the card), and a card drawn again
 * (DAS · Core updates its cards) keeps the block open where the user had opened it. Per client, forgotten on reload.
 */
const opened = new Set();

/** Is the reminder of this card open on this client? Folded unless the user opened it. */
export function reminderOpen(id) {
  return !!id && opened.has(id);
}

/** Remembers that this client opened (or folded back) the reminder of this card. */
export function rememberReminder(id, open) {
  if ( !id ) return;
  if ( open ) opened.add(id);
  else opened.delete(id);
}

/** One line of the list: its label, in the GM's language, and the quoted sentence. */
function lineHtml(line) {
  const label = (line.kind === "manual") ? (line.mechanic ? mechanicLabel(line.mechanic) : loc("Coller.Groupe.manual"))
    : (line.kind === "unread") ? loc("Coller.Groupe.unread")
    : `${game.i18n.has(`DND5ECOMBAT.Recette.${line.recipe}.Nom`) ? engineLoc(`Recette.${line.recipe}.Nom`) : line.recipe} (${loc("Rappel.Decoche")})`;
  const tip = (line.kind === "manual") && line.reason && game.i18n.has(`DHB.Coller.Raison.${line.reason}`) ? ` data-tooltip="${escape(loc(`Coller.Raison.${line.reason}`))}"` : "";
  return `<li class="dhb-reminder-line dhb-reminder-${line.kind}"><strong${tip}>${escape(label)}</strong>${line.fragment ? ` <q>${escape(line.fragment)}</q>` : ""}</li>`;
}

/**
 * The block, as HTML: one thin line (hand, short title, the count, a chevron), then the list, shown once the line is clicked.
 * Folded unless this client opened it.
 * @param {{lines: object[]}} reminder
 * @param {{id?: string, open?: boolean}} [options]   the message's id (remembers the opening); `open`: forced open or folded
 */
export function reminderHtml(reminder, { id=null, open=null }={}) {
  open ??= reminderOpen(id);
  return `<details class="dhb-reminder"${open ? " open" : ""}${id ? ` data-dhb-reminder="${escape(id)}"` : ""}>
      <summary><i class="fa-solid fa-hand" inert></i> <span class="dhb-reminder-title">${escape(loc("Rappel.Titre"))}</span>
        <span class="dhb-reminder-count">${reminder.lines.length}</span></summary>
      <ul>${reminder.lines.map(lineHtml).join("")}</ul>
    </details>`;
}

/**
 * Under a reminder switch (paste window, creator): while the world option is off, says that no card shows the reminder and where
 * to turn it back on. The switch itself stays usable: it is the item's, and counts again once the option is back on.
 */
export function reminderOffHint() {
  if ( remindersOn() ) return "";
  return `<p class="dhb-hint dhb-reminder-off"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(loc("Rappel.OptionCoupee"))}</p>`;
}

/**
 * The world option "Reminder cards" changed: the usage cards on screen whose item carries a reminder are drawn again (chat log,
 * its pop-out and notifications, through `ChatLog#updateMessage`), so the block leaves or comes back without a reload.
 * Cards not drawn yet follow the option when they are.
 */
export function redrawUsageCards() {
  try {
    const ids = new Set([...document.querySelectorAll(".chat-message[data-message-id]")].map(li => li.dataset.messageId));
    for ( const id of ids ) {
      const message = game.messages.get(id);
      if ( !isUsageCard(message) ) continue;
      const item = message.getAssociatedItem?.() ?? fromUuidSync(message.flags?.dnd5e?.item?.uuid ?? "", { strict: false });
      if ( !reminderFlagOf(item) ) continue;
      ui.chat?.updateMessage?.(message)?.catch?.(err => console.error("darsh-homebrew | reminder: redrawing a card", err));
    }
  }
  catch ( err ) {
    console.error("darsh-homebrew | reminder: redrawing the cards", err);
  }
}

/**
 * `dnd5e.renderChatMessage`: adds the reminder to a usage card of an item that carries one, for the audience above.
 * @param {ChatMessage} message
 * @param {HTMLElement} html
 */
export function decorateUsageCard(message, html) {
  try {
    if ( !isUsageCard(message) || !(html instanceof HTMLElement) ) return;
    const item = message.getAssociatedItem?.() ?? fromUuidSync(message.flags?.dnd5e?.item?.uuid ?? "", { strict: false });
    const reminder = item ? reminderShown(item) : null;
    if ( !reminder || !audienceSees(item) ) return;
    html.querySelector(".dhb-reminder")?.remove();
    const host = html.querySelector(".message-content") ?? html;
    host.insertAdjacentHTML("beforeend", reminderHtml(reminder, { id: message.id }));
    host.querySelector(".dhb-reminder")?.addEventListener("toggle", event => rememberReminder(message.id, event.currentTarget.open));
  }
  catch ( err ) {
    console.error("darsh-homebrew | reminder on the chat card", err);
  }
}
