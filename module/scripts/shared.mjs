/**
 * Ce que toutes les couches (hors core/) partagent : identifiant, journal, traductions, réglages.
 */
export const MODULE_ID = "darsh-homebrew";

export const log = {
  info: (...args) => console.log(`${MODULE_ID} |`, ...args),
  warn: (...args) => console.warn(`${MODULE_ID} |`, ...args),
  error: (...args) => console.error(`${MODULE_ID} |`, ...args)
};

/** Texte traduit de la clé `DHB.<key>`. */
export function loc(key, data) {
  const full = `DHB.${key}`;
  return data ? game.i18n.format(full, data) : game.i18n.localize(full);
}

/** Texte traduit d'une clé du moteur (`DND5ECOMBAT.<key>`) : les libellés des recettes vivent chez lui. */
export function engineLoc(key) {
  return game.i18n.localize(`DND5ECOMBAT.${key}`);
}

export function setting(key) {
  return game.settings.get(MODULE_ID, key);
}

export const escape = s => foundry.utils.escapeHTML(String(s ?? ""));

/** An `<option>` of a `<select>`, escaped. */
export const option = (value, label, selected) => `<option value="${escape(value)}" ${selected ? "selected" : ""}>${escape(label)}</option>`;

/** The localized label of a CONFIG entry: a key, or an object with `label` or `name`. */
export const labelOf = entry => game.i18n.localize((typeof entry === "string") ? entry : (entry?.label ?? entry?.name ?? ""));

/**
 * The class that marks a DAS entry of a sheet's header menu: added to the entry's icon (a header control has no class of its own:
 * client/applications/api/application.mjs `_headerControlContextEntries` passes only label, icon and onClick), it gives the entry
 * the DAS pink (styles/darsh-homebrew.css) and lets `dasEntriesLast` put it at the bottom of the menu.
 */
export const DAS_ENTRY = "das-entry";

/** With DAS_ENTRY: the entry says its subject needs nothing more (dimmed pink, still clickable). */
export const DAS_ENTRY_DONE = "das-entry-done";

/** Moves the DAS entries of a header menu to its end, in their own order (the others keep theirs). */
export function dasEntriesLast(controls) {
  if ( !Array.isArray(controls) ) return;
  const das = controls.filter(c => String(c?.icon ?? "").split(/\s+/).includes(DAS_ENTRY));
  if ( !das.length ) return;
  const others = controls.filter(c => !das.includes(c));
  controls.splice(0, controls.length, ...others, ...das);
}
