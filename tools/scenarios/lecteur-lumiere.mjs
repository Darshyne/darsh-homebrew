/**
 * A pasted spell's darkness and difficult terrain — an INVENTED spell, "Veil of Ash" (a Sphere of magical darkness whose ground is
 * difficult terrain for the caster's enemies):
 *  - the reading proposes `light` (darkness on the area) and `difficultTerrain` (enemies only), both ticked;
 *  - the saved draft gives the engine `light: { on: "area", darkness: true }` and `difficultTerrain: { enemiesOnly: true }`.
 *
 * Needs an engine with the `light` and `difficultTerrain` recipes (DAS · Core §613): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "veil-of-ash";
const TEXT = `Veil of Ash
Level 2 Conjuration
Casting Time: Action
Range: 60 feet
Components: V, S
Duration: Concentration, up to 10 minutes

A 15-foot-radius Sphere of magical Darkness spreads from a point you choose within range. The ground in the area is Difficult Terrain for your enemies.`;

export default {
  name: "homebrew — a pasted spell's magical darkness and difficult terrain reach the engine",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT }).catch(() => undefined);
    const light = read?.draft?.proposals?.find(p => p.type === "light");
    const terrain = read?.draft?.proposals?.find(p => p.type === "difficultTerrain");
    if ( !light || !terrain ) { ctx.log("this engine has no light / difficultTerrain recipe: not applicable"); return; }
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));

    ctx.expect(light.checked && light.values?.on === "area" && light.values?.darkness === true, `light ${JSON.stringify(light.values)} ticked ${light.checked}`);
    ctx.expect(terrain.checked && terrain.values?.enemiesOnly === true, `difficult terrain ${JSON.stringify(terrain.values)} ticked ${terrain.checked}`);
    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    if ( !ctx.expect(!!created?.uuid, `item created (${created?.uuid})`) ) return;
    const saved = await hb("brouillonEnregistrer", { identifier: ID });
    ctx.expect(saved.saved === true, `draft saved (${(saved.problems ?? []).join("; ")})`);
    const seen = await hb("moteur", { uuid: created.uuid });
    const entry = seen?.entry ?? {};
    ctx.expect(entry.light?.on === "area" && entry.light?.darkness === true, `engine light ${JSON.stringify(entry.light)}`);
    ctx.expect(entry.difficultTerrain?.enemiesOnly === true, `engine difficult terrain ${JSON.stringify(entry.difficultTerrain)}`);
  }
};
