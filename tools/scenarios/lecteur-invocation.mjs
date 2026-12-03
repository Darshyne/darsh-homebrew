/**
 * A pasted summoning spell with its creature's stat block — an INVENTED spell, "Call Lantern Wisp":
 *  - the reading proposes the summon and keeps the block, ticked;
 *  - creating the spell creates the creature from the block in the workshop's creature compendium;
 *  - the spell's summon activity has one profile whose uuid resolves to that creature, with the AC, HP and damage bonuses of the
 *    spell's level and the caster's attack bonus.
 *
 * Needs an engine whose reader cuts embedded stat blocks (DAS · Core §612): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "call-lantern-wisp";
const CREATURE = "lantern-wisp";
const TEXT = `Call Lantern Wisp
Level 3 Conjuration
Casting Time: Action
Range: 60 feet
Components: V, S
Duration: Concentration, up to 1 hour

You call a lantern wisp in an unoccupied space you can see within range. It uses the Lantern Wisp stat block. In combat, the wisp shares your Initiative count, but it takes its turn immediately after yours.

Lantern Wisp
Small Elemental, Neutral
AC 12 + the spell's level
HP 20 + 10 for each spell level above 3
Speed 0 ft., Fly 40 ft. (hover)
STR 4 DEX 16 CON 12 INT 6 WIS 12 CHA 8
Senses Darkvision 60 ft., Passive Perception 11
Languages understands the languages you know
CR None (XP 0; PB equals your Proficiency Bonus)
Actions
Flicker. Ranged Attack Roll: Bonus equals your spell attack modifier, range 60 ft. Hit: 1d8 + 3 + the spell's level Fire damage.`;

export default {
  name: "homebrew — a pasted summoning spell creates its creature and a summon activity for it",

  async run(ctx) {
    // The connector waits 8 s at most (its maximum): a longer call (creating the creature) is asked for again by its `callId`.
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; !r.settled && r.callId && (i < 5); i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT });
    if ( !read?.fields || !("summon" in read.fields) ) { ctx.log("this engine does not cut embedded stat blocks: not applicable"); return; }
    if ( !ctx.expect(!!read.fields.summon, "the stat block is found and kept") ) return;
    const clean = async () => {
      await hb("retirer", { identifier: ID, deleteItem: true }).catch(() => {});
      await hb("creatureRetirer", { identifier: CREATURE, deleteActor: true }).catch(() => {});
    };
    await clean();
    ctx.restore(clean);

    ctx.expect(read.fields.summon.apply === true && read.fields.summon.name === "Lantern Wisp", `summon kept (${JSON.stringify({ apply: read.fields.summon.apply, name: read.fields.summon.name })})`);
    ctx.expect(read.fields.activity?.kind !== "attack", `the creature's attack is not the spell's (${read.fields.activity?.kind})`);

    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    if ( !ctx.expect(!!created?.uuid, `spell created (${created?.uuid})`) ) return;
    const { data: item } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
    const summon = Object.values(item.system.activities ?? {}).find(a => a.type === "summon");
    if ( !ctx.expect(!!summon, `summon activity (${Object.values(item.system.activities ?? {}).map(a => a.type).join(", ")})`) ) return;
    ctx.expect(summon.bonuses?.ac === "@item.level" && summon.bonuses?.hp === "10 * (@item.level - 3)" && summon.bonuses?.attackDamage === "@item.level",
      `bonuses ${JSON.stringify(summon.bonuses)}`);
    ctx.expect(summon.match?.attacks === true, `the caster's attack bonus (${JSON.stringify(summon.match)})`);
    const [profile] = summon.profiles ?? [];
    if ( !ctx.expect(!!profile?.uuid, `one profile (${JSON.stringify(summon.profiles)})`) ) return;
    const { data: actor } = await ctx.call("get-compendium-entry", { uuid: profile.uuid });
    ctx.expect(actor?.name === "Lantern Wisp" && actor?.type === "npc", `profile resolves to the created creature (${actor?.name}, ${actor?.type})`);
    ctx.expect((actor?.items ?? []).some(i => i.name === "Flicker"), `the creature has its attack (${(actor?.items ?? []).map(i => i.name).join(", ")})`);
  }
};
