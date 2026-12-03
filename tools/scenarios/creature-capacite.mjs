/**
 * A workshop creature (Homebrew ++): its limits, then one of its features automated by hand and used in a fight — an INVENTED
 * creature, the « Reed Stalker » (2024 layout), with two features of the same name.
 *
 *  1. Limits, as specified (SPEC « Créatures »): two features of the same name get `<creature>-<feature>` and `…-2`; making the same
 *     creature again is refused (« already created »), and allowed when forced — the old actor, its record and its automations
 *     replaced, not doubled.
 *  2. The first Claw gets an automation from the workshop (`creatureAutomatiser`: +1d4 cold on its own damage): stored as a creation
 *     of that feature (`creature` set), registered with DAS · Core, read on the compendium actor's item.
 *  3. Placed on the scene (an unlinked copy of the compendium actor): its Claw hits the Zombie (d20 forced) and the damage card
 *     carries +1d4 cold — the automation follows the identifier onto the copy. The second Claw, not automated, adds nothing.
 *  4. Removed: actor, record, automations.
 *
 * Needs an engine with `api.content.readStatBlock`: skipped otherwise.
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios/creature-capacite.mjs"`, or on the bench.
 */
const MODULE_ID = "dnd5e-combat";
const ID = "reed-stalker";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const TEXT = `Reed Stalker
Medium Beast, Unaligned
AC 12 Initiative +2 (12)
HP 22 (4d8 + 4)
Speed 30 ft., Swim 20 ft.
MOD SAVE MOD SAVE MOD SAVE
Str 14 +2 +2 Dex 14 +2 +2 Con 12 +1 +1
Int 2 −4 −4 Wis 12 +1 +1 Cha 4 −3 −3
Senses Passive Perception 11
Languages None
CR 1 (XP 200; PB +2)
Actions
Claw. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing damage.
Claw. Melee Attack Roll: +4, reach 5 ft. Hit: 4 (1d4 + 2) Piercing damage.`;

export default {
  name: "homebrew — a workshop creature: its limits, a feature automated by hand, used in a fight",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("creatureLire", { text: TEXT }).catch(() => undefined);
    if ( !read ) { ctx.log("no stat-block reader (this Homebrew, or this engine): not applicable"); return; }
    await hb("creatureRetirer", { identifier: ID, deleteActor: true });
    ctx.restore(() => hb("creatureRetirer", { identifier: ID, deleteActor: true }));
    ctx.restore(() => hb("fermer"));

    // --- 1. Limits -----------------------------------------------------------------------------------------------------------------
    const ids = read.features.map(f => f.identifier);
    ctx.expect(ids.join() === `${ID}-claw,${ID}-claw-2`, `two features of the same name: ${ids.join(", ")}`);
    const first = await hb("creatureCreer", { text: TEXT, proposals: false });
    ctx.expect(!!first?.uuid && first.items.length === 2, `created (${first?.uuid}), two features`);
    // A refusal comes back as the connector's error (thrown by the call, or carried in its answer).
    const again = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn: "creatureCreer", args: { text: TEXT, proposals: false }, waitMs: 8000 })
      .catch(err => ({ error: err.message }));
    const refused = again?.error ? String(again.error?.message ?? again.error) : (again?.result?.uuid ? null : JSON.stringify(again));
    ctx.expect(!!refused && /DejaCreee|already/i.test(refused), `made again: refused (${refused})`);
    const forced = await hb("creatureCreer", { text: TEXT, proposals: false, override: true });
    ctx.expect(!!forced?.uuid && forced.uuid !== first.uuid, `forced: made again (${forced?.uuid})`);
    const list = (await hb("creatures")).filter(c => c.identifier === ID);
    ctx.expect(list.length === 1 && list[0].uuid === forced.uuid, `one record, the new actor (${list.length})`);
    const oldGone = await ctx.call("get-compendium-entry", { uuid: first.uuid }).then(() => false).catch(() => true);
    ctx.expect(oldGone, "the old actor is gone from the compendium");

    // --- 2. A feature automated by hand --------------------------------------------------------------------------------------------
    const claw = `${ID}-claw`;
    const saved = await hb("creatureAutomatiser", { creature: ID, feature: claw, recipes: [
      { type: "bonusDamage", values: { formula: "1d4", damageType: "cold", scope: "own" } }
    ] });
    ctx.expect(saved?.saved, `the Claw's automation saved (${(saved?.problems ?? []).join(" ; ")})`);
    const etat = await hb("etat");
    const c = etat.creations[claw];
    ctx.expect(c?.creature === ID && c.recipes?.[0]?.type === "bonusDamage" && etat.enregistre.includes(claw),
      `stored as a creation of the feature (creature ${c?.creature}), registered`);
    ctx.expect(!etat.creations[`${ID}-claw-2`], "the second Claw has none");
    const seen = await hb("moteur", { uuid: c?.uuid });
    ctx.expect(seen?.identifier === claw && (seen.entry?.triggers ?? []).some(t => t.do.some(s => (s.type === "damage") && (s.damageType === "cold"))),
      `DAS · Core reads it on the compendium actor's item (${seen?.identifier})`);

    // --- 3. In a fight -------------------------------------------------------------------------------------------------------------
    const zombi = await ctx.token("Zombi");
    const cast = await ctx.cast({ "Reed Stalker": forced.uuid }, { near: zombi, disposition: -1 });
    const stalker = cast["Reed Stalker"];
    if ( !ctx.expect(!!stalker, "the creature is placed next to the Zombie") ) return;
    const hp0 = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, hp0));
    const atCost = (await ctx.engine("setting", { key: "successAtCost" }))?.now ?? false;
    ctx.restore(() => ctx.engine("setting", { key: "successAtCost", value: atCost }));
    await ctx.engine("setting", { key: "successAtCost", value: false });
    const strike = async identifier => {
      for ( let i = 0; i < 4; i++ ) {
        await ctx.setHp(zombi, hp0);
        await ctx.engine("rigD20", { face: 16, count: 1 });
        const since = await ctx.lastMessageId();
        const u = await ctx.use({ tokenId: stalker.id, identifier, activityType: "attack", targetTokenIds: [zombi.id] });
        const r = await ctx.settle(u.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
        if ( r?.targets?.[0]?.hit !== true ) continue;
        await pause(1500);
        const damage = (await ctx.messagesSince(since)).find(m => m.type === "damage");
        return { bonuses: (damage?.flags?.[MODULE_ID]?.bonuses ?? []).map(b => `${b.formula} ${b.damageType}`),
          rolled: (damage?.rolls ?? []).map(x => x.formula).join(" | "), applied: r.targets[0].damage?.applied ?? 0 };
      }
      return null;
    };
    const hit = await strike(claw);
    ctx.expect(!!hit, "the Claw hits the Zombie (d20 forced)");
    if ( hit ) ctx.expect(hit.bonuses.includes("1d4 cold") || /cold/.test(hit.rolled), `+1d4 cold on the copy's Claw (${hit.bonuses.join(", ")} — ${hit.rolled})`);
    const plain = await strike(`${ID}-claw-2`);
    ctx.expect(!!plain, "the second Claw hits too");
    if ( plain ) ctx.expect(!plain.bonuses.includes("1d4 cold") && !/cold/.test(plain.rolled), `the second Claw adds nothing (${plain.bonuses.join(", ") || "no bonus"} — ${plain.rolled})`);

    // --- 4. Removed ----------------------------------------------------------------------------------------------------------------
    await hb("creatureRetirer", { identifier: ID, deleteActor: true });
    const after = await hb("etat");
    ctx.expect(!after.creations[claw] && !after.enregistre.includes(claw), "removed: the Claw's automation goes with the creature");
  }
};
