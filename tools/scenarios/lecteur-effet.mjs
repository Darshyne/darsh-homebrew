/**
 * A pasted spell whose only mechanic is a buff — an INVENTED spell, "Ember Mantle" (self, 10 minutes, concentration):
 *  - the reading proposes two buffs, ticked: Resistance to Fire damage and a +2 bonus to AC;
 *  - the created item has one utility activity on oneself carrying one effect with both changes, for 600 seconds;
 *  - the Wizard casts it: the effect lands on him with `system.traits.dr.value` fire and `system.attributes.ac.bonus` +2.
 *
 * Needs a Homebrew that builds buffs (`fields.buffs`): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "ember-mantle";
const TEXT = `Ember Mantle
Level 2 Abjuration
Casting Time: Action
Range: Self
Components: V, S
Duration: Concentration, up to 10 minutes

Embers settle on your shoulders like a cloak. Until the spell ends, you have Resistance to Fire damage and a +2 bonus to AC.`;
const pause = ms => new Promise(r => setTimeout(r, ms));

export default {
  name: "homebrew — a pasted buff spell built as a dnd5e effect (resistance, AC), cast on oneself",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT }).catch(() => undefined);
    if ( !read?.fields?.buffs ) { ctx.log("this Homebrew builds no buffs: not applicable"); return; }
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));

    // --- The reading -----------------------------------------------------------------------------------------------------
    const buffs = read.fields.buffs.map(b => `${b.what}${b.apply ? "" : "?"}`);
    ctx.expect(read.fields.buffs.some(b => b.what === "resistance" && b.apply && b.values.types?.includes("fire"))
      && read.fields.buffs.some(b => b.what === "ac" && b.apply && b.values.bonus === 2), `ticked buffs: ${buffs.join(", ")}`);

    // --- The item --------------------------------------------------------------------------------------------------------
    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    if ( !ctx.expect(!!created?.uuid, `item created (${created?.uuid})`) ) return;
    const { data: item } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
    const activities = Object.values(item.system.activities ?? {});
    const keys = (item.effects ?? []).flatMap(e => (e.system?.changes ?? e.changes ?? []).map(c => `${c.key}=${c.value}`));
    ctx.expect(activities.length === 1 && activities[0].type === "utility" && activities[0].target?.affects?.type === "self"
      && (activities[0].effects ?? []).length === 1, `one utility activity on oneself with one effect (${activities.map(a => a.type).join(", ")})`);
    ctx.expect(keys.includes("system.traits.dr.value=fire") && keys.includes("system.attributes.ac.bonus=2"), `effect changes: ${keys.join(", ")}`);

    // --- Cast by the Wizard ----------------------------------------------------------------------------------------------
    const mage = await ctx.token("Magicien");
    const before = new Set((await ctx.effects(mage)).map(e => e._id ?? e.id));
    const newEffects = async () => (await ctx.effects(mage)).filter(e => !before.has(e._id ?? e.id));
    ctx.restore(async () => {
      for ( const e of await newEffects() ) await ctx.call("remove-embedded-effect", { uuid: `Actor.${mage.actorId}`, effectId: e._id ?? e.id }).catch(() => {});
    });
    await ctx.ensureItem(mage, created.uuid, { system: { method: "atwill" } });
    const cast = await ctx.use({ tokenId: mage.id, identifier: ID, activityType: "utility", targetTokenIds: [] });
    await ctx.settle(cast.usageMessageId).catch(() => null);
    await pause(1500);
    const landed = (await newEffects()).find(e => e.name === "Ember Mantle" || (e.origin ?? "").includes(created.uuid.split(".").pop()));
    const all = (await newEffects()).map(e => e.name);
    if ( !ctx.expect(!!landed, `the effect lands on the Wizard (${all.join(", ") || "none"})`) ) return;
    const got = (landed.system?.changes ?? landed.changes ?? []).map(c => `${c.key}=${c.value}`);
    ctx.expect(got.includes("system.traits.dr.value=fire") && got.includes("system.attributes.ac.bonus=2"), `changes on the Wizard: ${got.join(", ")}`);
  }
};
