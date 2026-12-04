/**
 * Switches for whole features of the workshop that are kept in the code but not offered to GMs yet. Pure: no Foundry.
 *
 * `creatures`: creating a creature from a pasted stat block (apps/creature-review.mjs, runtime/creatures.mjs). Off for now (user's
 * decision, 2026-12-04: "focus on items"): every entry point shows a "Soon" badge and a pasted stat block says creatures are coming.
 * Set it to `true` to offer creatures again. What stays on whatever it says: managing a creature already created (its features, its
 * sheet), the creature a pasted summon spell embeds (runtime/reader.mjs `summonedCreature`), and the test functions of `api.mcp`.
 */
export const FEATURES = Object.freeze({
  creatures: false
});

/** Is creating a creature from a stat block offered to the GM? */
export const creaturesEnabled = () => FEATURES.creatures === true;
