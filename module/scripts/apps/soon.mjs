/**
 * Features kept in the code but not offered yet (core/features.mjs): their entry points stay visible, greyed, with a "Soon" badge
 * and a tooltip that says why. Display only.
 */
import { loc, escape } from "../shared.mjs";
import { creaturesEnabled } from "../core/features.mjs";
import { statBlockSupported } from "../adapter/engine.mjs";

/** Is creature creation shown as "coming soon" here (this DAS · Core could read stat blocks, the switch keeps it off)? */
export const creaturesSoon = () => statBlockSupported() && !creaturesEnabled();

/** The "Soon" badge. */
export const soonBadge = () => `<span class="dhb-soon-badge">${escape(loc("Bientot.Badge"))}</span>`;

/**
 * A button that will come: disabled, with its badge; the tooltip sits on a wrapper because a disabled button gets no pointer events.
 * @param {string} icon   Font Awesome classes
 * @param {string} label  already translated
 */
export function soonButton(icon, label) {
  return `<span class="dhb-soon" data-tooltip="${escape(loc("Bientot.Creatures"))}">
      <button type="button" disabled aria-disabled="true"><i class="${escape(icon)}" inert></i> ${escape(label)} ${soonBadge()}</button></span>`;
}

/** Says, once, that creatures are coming (a click on a "Soon" entry, a pasted stat block). */
export function warnCreaturesSoon() {
  ui.notifications.info(loc("Bientot.Creatures"));
}
