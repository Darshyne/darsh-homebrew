/**
 * A pasted spell that teleports the caster anywhere within its range — an INVENTED spell, "Rift Hop" (120 feet, with a passenger):
 *  - the teleport recipe is proposed and ticked, its distance the spell's range (120 feet);
 *  - the passenger is listed by hand (a teleport the recipe cannot place);
 *  - the saved draft gives the engine `teleport` of 120 feet.
 *
 * Needs an engine that reads a teleport within range (DAS · Core §621): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "rift-hop";
const TEXT = `Rift Hop
Level 3 Conjuration
Casting Time: Bonus Action
Range: 120 feet
Components: V
Duration: Instantaneous

With a crack of thunder, you teleport yourself to an unoccupied space you can see within range. You can also teleport one willing creature.`;

export default {
  name: "homebrew — a pasted teleport within range reaches the engine with the range as its distance",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; !r.settled && r.callId && (i < 5); i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT });
    const hop = (read?.draft?.proposals ?? []).find(p => p.type === "teleport");
    if ( !hop ) { ctx.log("this engine reads no teleport within range: not applicable"); return; }
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));

    ctx.expect(hop.checked && (hop.values?.distance === 120), `teleport proposed and ticked (${JSON.stringify(hop.values)}, ticked ${hop.checked})`);
    const win = await hb("collerFenetre", { text: TEXT });
    const g = win.groupes ?? {};
    ctx.expect((g.manual ?? []).length >= 1, `the passenger by hand (${(g.manual ?? []).join(" | ")})`);
    ctx.expect((g.unread ?? []).length === 0, `nothing unread (${(g.unread ?? []).join(" | ")})`);
    await hb("fermer");

    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    if ( !ctx.expect(!!created?.uuid, `item created (${created?.uuid})`) ) return;
    const saved = await hb("brouillonEnregistrer", { identifier: ID });
    ctx.expect(saved.saved === true, `draft saved (${(saved.problems ?? []).join("; ")})`);
    const seen = await hb("moteur", { uuid: created.uuid });
    ctx.expect(Number(seen?.entry?.teleport?.distance) === 120, `engine teleport ${JSON.stringify(seen?.entry?.teleport)}`);
  }
};
