/**
 * The first thing the GM is told about a pasted text: is this spell (feature, item) already automated, already in the world, or
 * new? One answer, from what already exists under the name read (core/recognize.mjs, with DAS · Core's verdict on each match),
 * from what exists under the identifier (compendium indexes carry `system.identifier`), and from the rules DAS · Core (or another
 * module) has under that identifier — those count even when no compendium holds the item.
 *
 * Also: what an existing rule needs from the item it automates (`ruleNeeds`), so that creating the item and letting that rule
 * automate it can say what the created item lacks.
 *
 * Pure: no Foundry.
 */

/**
 * `automated`: an item that DAS automates is already here (a match with rules, or an item under the identifier while rules exist).
 * `ruleOnly`: DAS (or another module) has rules under the identifier, but no item here carries them: only the item is missing.
 * `checking`: matches exist, their verdicts are being read.
 * `exists`: it is already installed or in the world, and DAS reads no rule for it.
 * `new`: nothing of that name here.
 */
export const KNOWN_STATES = Object.freeze(["automated", "ruleOnly", "checking", "exists", "new"]);

/**
 * @param {{hits?: Array<{name: string, status?: string|null}>, byIdentifier?: Array<{name: string}>,
 *   coreRules?: {identifier: string, keys: string[]}|null}} input
 *   `hits`: what exists under the name, each with its verdict status once read (`undefined` until then).
 *   `byIdentifier`: what exists under the identifier itself (any name).
 *   `coreRules`: the rules DAS · Core reads under the identifier, or null.
 * @returns {{state: string, automated: string[], identifier: string|null, where: object|null}}
 *   `automated`: the names of the items DAS automates; `where`: the first of them (a hit: `packLabel`, `packageTitle`, `rank`).
 */
export function knownState({ hits=[], byIdentifier=[], coreRules=null }={}) {
  const ruled = hits.filter(h => h.status === "rules");
  const rules = !!coreRules?.keys?.length;
  // Under the identifier itself, an item carries the rules whatever its verdict says (it may not be read yet).
  const carriers = [...ruled, ...(rules ? byIdentifier : [])];
  if ( carriers.length ) {
    return { state: "automated", automated: [...new Set(carriers.map(h => h.name))], identifier: coreRules?.identifier ?? null, where: carriers[0] };
  }
  if ( hits.some(h => h.status === undefined) ) return { state: "checking", automated: [], identifier: null, where: null };
  if ( rules ) return { state: "ruleOnly", automated: [], identifier: coreRules.identifier, where: null };
  return { state: hits.length ? "exists" : "new", automated: [], identifier: null, where: null };
}

/** The moments of an item's own use that need one kind of activity: a hit needs an attack, a save outcome a save. */
const MOMENT_NEEDS = { hit: "attack", failedSave: "save", savedSave: "save" };

/** What may stand for each need: an enchanted weapon's attack stands for the item's own attack (True Strike's shape). */
const ACCEPTS = { attack: ["attack", "enchant"], meleeAttack: ["attack", "enchant"], save: ["save"], summon: ["summon"], enchant: ["enchant"] };

/**
 * What a rule needs from the item it automates, read from the rule's entry (public data of DAS · Core, `api.content.shipped`):
 * the activity kinds its moments and keys work on. DAS · Core publishes no such list: this is read from the entry's shape, and
 * only for the needs that are sure (an item-side "hit" moment, a save outcome, a melee test on the activity, a summon, an
 * enchantment of a weapon). A need not listed here is not checked.
 * @param {object|null} entry
 * @returns {string[]}  codes among `RULE_NEEDS`
 */
export function ruleNeeds(entry) {
  if ( !entry || (typeof entry !== "object") ) return [];
  const needs = new Set();
  for ( const t of [entry.triggers ?? []].flat() ) {
    // A declaration carried by an effect (`via: "effect"`) plays on the bearer, not on the item's own use.
    if ( !t || (t.via === "effect") ) continue;
    for ( const on of [t.on].flat() ) if ( MOMENT_NEEDS[on] ) needs.add(MOMENT_NEEDS[on]);
  }
  // "ownWeapon": the caster's own weapon attack (an attack of the item stands for it); "weapon": another creature's weapon, enchanted.
  if ( entry.enchantTarget === "ownWeapon" ) needs.add("attack");
  if ( entry.enchantTarget === "weapon" ) needs.add("enchant");
  if ( needs.has("attack") && /"activity\.isMelee":true/.test(JSON.stringify(entry)) ) { needs.delete("attack"); needs.add("meleeAttack"); }
  if ( entry.summon ) needs.add("summon");
  return [...needs];
}

/**
 * The needs of a rule that the created item does not meet.
 * @param {string[]} needs  `ruleNeeds(entry)`
 * @param {{kinds: string[], melee?: boolean}} item  the kinds of the item's activities ("attack", "save", "enchant", "summon"…);
 *   `melee`: its attack is a melee one (an enchanted weapon counts as melee: the rule tests the weapon's attack)
 * @returns {string[]}
 */
export function missingForRule(needs, { kinds=[], melee=false }={}) {
  return (needs ?? []).filter(n => {
    const ok = (ACCEPTS[n] ?? [n]).some(k => kinds.includes(k));
    if ( n === "meleeAttack" ) return !(ok && (melee || kinds.includes("enchant")));
    return !ok;
  });
}

/** The codes `ruleNeeds` gives (lang keys `DHB.Regle.Manque.<code>`). */
export const RULE_NEEDS = Object.freeze(["attack", "meleeAttack", "save", "summon", "enchant"]);
