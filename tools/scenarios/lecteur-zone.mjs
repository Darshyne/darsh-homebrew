/**
 * A pasted spell whose area is a square — an INVENTED spell, "Briar Patch" (a 15-foot square of vines, Difficult Terrain, a
 * Strength save or Restrained):
 *  - the reading finds the square area, and the difficult terrain said of it is ticked (it was a guess before family 7);
 *  - the created item's target is dnd5e's `square` template of 15 feet;
 *  - the saved draft gives the engine `difficultTerrain`.
 *
 * Needs an engine that reads square areas (DAS · Core §618): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "briar-patch";
const TEXT = `Briar Patch
Level 1 Conjuration
Casting Time: Action
Range: 90 feet
Components: V, S
Duration: Concentration, up to 1 minute

Thorny vines sprout in a 15-foot square within range. For the duration, they turn the ground in the area into Difficult Terrain. Each creature in the square makes a Strength saving throw. On a failed save, it has the Restrained condition until the spell ends.`;

export default {
  name: "homebrew — a pasted spell's square area and its difficult terrain reach the item and the engine",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; !r.settled && r.callId && (i < 5); i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT });
    if ( read?.fields?.area?.shape !== "square" ) { ctx.log(`this engine reads no square area (${JSON.stringify(read?.fields?.area)}): not applicable`); return; }
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));

    const terrain = read.draft?.proposals?.find(p => p.type === "difficultTerrain");
    ctx.expect(read.fields.area.size === 15, `area ${JSON.stringify(read.fields.area)}`);
    ctx.expect(!!terrain?.checked, `difficult terrain proposed and ticked (${terrain ? `ticked ${terrain.checked}` : "absent"})`);

    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    if ( !ctx.expect(!!created?.uuid, `item created (${created?.uuid})`) ) return;
    const { data: item } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
    const template = item.system?.target?.template ?? {};
    ctx.expect(template.type === "square" && String(template.size) === "15", `item template ${JSON.stringify(template)}`);
    const saved = await hb("brouillonEnregistrer", { identifier: ID });
    ctx.expect(saved.saved === true, `draft saved (${(saved.problems ?? []).join("; ")})`);
    const seen = await hb("moteur", { uuid: created.uuid });
    ctx.expect(!!seen?.entry?.difficultTerrain, `engine difficult terrain ${JSON.stringify(seen?.entry?.difficultTerrain)}`);
  }
};
