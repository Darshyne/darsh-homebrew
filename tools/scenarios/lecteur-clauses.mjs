/**
 * Every clause of a pasted spell lands in a group — two INVENTED spells:
 *  - "Shard Orb" (a conjured orb, two melee spell attacks, a critical hit on 19 or higher with extra damage, moved later, passing
 *    through barriers): the created item's attack carries dnd5e's critical threshold and critical damage; the orb, its move and the
 *    barriers are listed by hand; nothing unread.
 *  - "Static Hook" ("Self (15-foot radius)", one creature of your choice within 15 feet, pulled toward the caster, damage only within
 *    5 feet): the item has a 15-foot range and no area; the pull is proposed; the close-range damage is by hand; nothing unread.
 *
 * Needs an engine that reads them (DAS · Core §620): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ORB = `Shard Orb
Level 9 Conjuration
Casting Time: Bonus Action
Range: 60 feet
Components: V, S
Duration: Concentration, up to 1 minute

You conjure a spinning orb of shards in an unoccupied space you can see within range. When you cast this spell, you can make up to two melee spell attacks with the orb against creatures within 5 feet of it. On a hit, the target takes 3d10 piercing damage. This attack scores a critical hit if the number on the d20 is 19 or higher. On a critical hit, the orb deals an extra 6d10 piercing damage (for a total of 9d10 piercing damage).
As a Bonus Action on your turn, you can move the orb up to 20 feet and make the attacks again.
The orb can pass through any barrier.`;

const HOOK = `Static Hook
Evocation cantrip
Casting Time: Action
Range: Self (15-foot radius)
Components: V
Duration: Instantaneous

A crackling hook lashes out at one creature of your choice that you can see within 15 feet of you. The target must succeed on a Strength saving throw or be pulled up to 10 feet in a straight line toward you and then take 1d8 thunder damage if it is within 5 feet of you.`;

export default {
  name: "homebrew — every clause of a pasted spell lands in a group (critical data, target range, by-hand clauses)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; !r.settled && r.callId && (i < 5); i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const orb = await hb("collerLire", { text: ORB });
    if ( !orb?.fields?.activity?.critical ) { ctx.log("this engine reads no critical threshold: not applicable"); return; }
    for ( const id of ["shard-orb", "static-hook"] ) {
      await hb("retirer", { identifier: id, deleteItem: true });
      ctx.restore(() => hb("retirer", { identifier: id, deleteItem: true }));
    }
    ctx.restore(() => hb("fermer"));

    // Shard Orb.
    ctx.expect(!(orb.draft?.proposals ?? []).some(p => p.type === "bonusDamage"), "no extra damage on every hit proposed for the critical damage");
    const orbWin = await hb("collerFenetre", { text: ORB });
    const og = orbWin.groupes ?? {};
    ctx.expect((og.unread ?? []).length === 0, `Shard Orb: nothing unread (${(og.unread ?? []).join(" | ")})`);
    ctx.expect((og.manual ?? []).length >= 3, `Shard Orb: the orb, its move and the barriers by hand (${(og.manual ?? []).join(" | ")})`);
    const created = await hb("collerCreer", { text: ORB, identifier: "shard-orb" });
    if ( ctx.expect(!!created?.uuid, `Shard Orb created (${created?.uuid})`) ) {
      const { data: item } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
      const activity = Object.values(item.system?.activities ?? {})[0] ?? {};
      ctx.expect(activity.type === "attack", `attack activity (${activity.type})`);
      ctx.expect(activity.attack?.critical?.threshold === 19, `critical threshold ${activity.attack?.critical?.threshold}`);
      ctx.expect(activity.damage?.critical?.bonus === "6d10", `critical damage ${activity.damage?.critical?.bonus}`);
      ctx.expect((activity.damage?.parts ?? []).length === 1, `one damage part (${JSON.stringify(activity.damage?.parts)})`);
    }
    await hb("fermer");

    // Static Hook.
    const hook = await hb("collerLire", { text: HOOK });
    ctx.expect(!hook?.fields?.area, `Static Hook: no area (${JSON.stringify(hook?.fields?.area)})`);
    ctx.expect((hook?.draft?.proposals ?? []).some(p => (p.type === "forcedMove") && (p.values?.mode === "pull")), "the pull is proposed");
    const hookWin = await hb("collerFenetre", { text: HOOK });
    const hg = hookWin.groupes ?? {};
    ctx.expect((hg.unread ?? []).length === 0, `Static Hook: nothing unread (${(hg.unread ?? []).join(" | ")})`);
    ctx.expect((hg.manual ?? []).length >= 1, `Static Hook: the close-range damage by hand (${(hg.manual ?? []).join(" | ")})`);
    const made = await hb("collerCreer", { text: HOOK, identifier: "static-hook" });
    if ( ctx.expect(!!made?.uuid, `Static Hook created (${made?.uuid})`) ) {
      const { data: item } = await ctx.call("get-compendium-entry", { uuid: made.uuid });
      ctx.expect((item.system?.range?.units === "ft") && (String(item.system?.range?.value) === "15"), `range ${JSON.stringify(item.system?.range)}`);
      ctx.expect(!item.system?.target?.template?.type, `no template ${JSON.stringify(item.system?.target?.template)}`);
    }
    await hb("fermer");
  }
};
