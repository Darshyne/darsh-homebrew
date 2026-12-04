/**
 * A pasted spell that offers options — an INVENTED spell, "Twin Hex" (choose one of two labelled effects, each a save or a condition):
 *  - the review screen lists the choice by hand ("the caster picks one of several options");
 *  - each option's automation carries its option's name ("Option: Ashen Veil", "Option: Iron Weight"), and the hint says only one applies.
 *
 * Needs an engine that reads choices (DAS · Core §619): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const TEXT = `Twin Hex
Level 2 Enchantment
Casting Time: Action
Range: 60 feet
Components: V, S
Duration: 1 minute

When you cast the spell, choose one of the following effects.
Ashen Veil. Each creature in a 20-foot-radius Sphere must succeed on a Wisdom saving throw or have the Blinded condition until the end of your next turn.
Iron Weight. Each creature in the Sphere must succeed on a Wisdom saving throw or have the Prone condition.`;

export default {
  name: "homebrew — a pasted spell's options are shown apart, the choice listed by hand",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; !r.settled && r.callId && (i < 5); i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT });
    const options = (read?.draft?.proposals ?? []).filter(p => p.option);
    if ( !options.length ) { ctx.log("this engine reads no options: not applicable"); return; }
    ctx.restore(() => hb("fermer"));

    ctx.expect(options.map(p => p.option.label).join(",") === "Ashen Veil,Iron Weight", `options of the proposals: ${options.map(p => p.option.label).join(", ")}`);
    const win = await hb("collerFenetre", { text: TEXT });
    const g = win.groupes ?? {};
    const automated = (g.automated ?? []).join(" | ");
    ctx.expect(/Ashen Veil/.test(automated) && /Iron Weight/.test(automated), `option names on the automated lines: ${automated}`);
    ctx.expect((g.manual ?? []).some(l => /option/i.test(l)), `the choice listed by hand: ${(g.manual ?? []).join(" | ")}`);
    ctx.expect((g.unread ?? []).length === 0, `nothing unread (${(g.unread ?? []).join(" | ")})`);
    await hb("fermer");
  }
};
