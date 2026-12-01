/**
 * The first thing the GM is told about a pasted text: is this spell (feature, item) already automated, already in the world, or
 * new? One answer, from what already exists under the name read (core/recognize.mjs, with DAS · Core's verdict on each match)
 * and from the rules DAS · Core ships under the identifier the name gives — those count even when no compendium holds the item.
 *
 * Pure: no Foundry.
 */

/**
 * `automated`: DAS · Core already has rules for it (a match it automates, or rules under its identifier).
 * `checking`: matches exist, their verdicts are being read.
 * `exists`: it is already installed or in the world, and DAS reads no rule for it.
 * `new`: nothing of that name here.
 */
export const KNOWN_STATES = Object.freeze(["automated", "checking", "exists", "new"]);

/**
 * @param {{hits?: Array<{name: string, status?: string|null}>, coreRules?: {identifier: string, keys: string[]}|null}} input
 *   `hits`: what exists under the name, each with its verdict status once read (`undefined` until then).
 *   `coreRules`: the rules DAS · Core ships under the identifier the name gives, or null.
 * @returns {{state: string, automated: string[], identifier: string|null}}  `automated`: the names of the matches DAS automates.
 */
export function knownState({ hits=[], coreRules=null }={}) {
  const automated = hits.filter(h => h.status === "rules").map(h => h.name);
  if ( automated.length || coreRules?.keys?.length ) return { state: "automated", automated: [...new Set(automated)], identifier: coreRules?.identifier ?? null };
  if ( hits.some(h => h.status === undefined) ) return { state: "checking", automated: [], identifier: null };
  return { state: hits.length ? "exists" : "new", automated: [], identifier: null };
}
