/**
 * Advantage against the bearer of a pasted spell's effect — an INVENTED spell, "Glimmer Brand" (save, no condition, no concentration:
 * under concentration the proposal stays unticked, the caster's concentration effect would carry the rule too):
 *  - the reading proposes `bearerAttackModifier` (advantage, against the bearer), ticked;
 *  - the created item's save activity applies one plain effect (the rule needs one to ride on), and the saved draft gives the engine
 *    a `preAttackRoll` rule through the effect, on the condition that the target bears it;
 *  - cast on the Zombie until it fails: the Wizard's Ray of Frost on it has Advantage from the content; the Zombie's own attack on the
 *    Wizard has none (the side holds).
 *
 * Needs an engine with the `bearerAttackModifier` recipe: skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "glimmer-brand";
const TEXT = `Glimmer Brand
Level 1 Divination
Casting Time: Action
Range: 60 feet
Components: V, S
Duration: 1 minute

A mote of light seeks one creature you can see within range. The target makes a Wisdom saving throw. On a failed save, the target glows faintly for the duration. Attack rolls against the target have Advantage.`;
const pause = ms => new Promise(r => setTimeout(r, ms));

export default {
  name: "homebrew — a pasted spell's Advantage against the bearer of its effect, and not on the bearer's own attacks",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT }).catch(() => undefined);
    const proposal = read?.draft?.proposals?.find(p => p.type === "bearerAttackModifier");
    if ( !proposal ) { ctx.log("this engine has no bearerAttackModifier recipe: not applicable"); return; }
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));

    ctx.expect(proposal.checked && proposal.values?.side === "againstBearer" && proposal.values?.mode === "advantage",
      `proposal ${JSON.stringify(proposal.values)} ticked ${proposal.checked}`);
    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    if ( !ctx.expect(!!created?.uuid, `item created (${created?.uuid})`) ) return;
    const { data: item } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
    const [activity] = Object.values(item.system.activities ?? {});
    ctx.expect(activity?.type === "save" && (item.effects ?? []).length === 1 && (activity.effects ?? []).length === 1,
      `save activity applying one effect (${(item.effects ?? []).map(e => e.name).join(", ")})`);
    const saved = await hb("brouillonEnregistrer", { identifier: ID });
    ctx.expect(saved.saved === true, `draft saved (${(saved.problems ?? []).join("; ")})`);
    const seen = await hb("moteur", { uuid: created.uuid });
    const rule = (seen?.entry?.triggers ?? []).find(t => t.on === "preAttackRoll");
    ctx.expect(rule?.via === "effect" && JSON.stringify(rule.if ?? {}).includes("target.hasEffect") && rule.do?.some(s => s.type === "advantage"),
      `engine rule ${JSON.stringify(rule)}`);

    // --- In play --------------------------------------------------------------------------------------------------------
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const hp0 = await ctx.hp(zombi);
    const mageHp = await ctx.hp(mage);
    ctx.restore(() => ctx.setHp(zombi, hp0));
    ctx.restore(() => ctx.setHp(mage, mageHp));
    const zBefore = new Set((await ctx.effects(zombi)).map(e => e._id ?? e.id));
    const mBefore = new Set((await ctx.effects(mage)).map(e => e._id ?? e.id));
    ctx.restore(async () => {
      for ( const [tok, before] of [[zombi, zBefore], [mage, mBefore]] ) {
        for ( const e of (await ctx.effects(tok)).filter(e => !before.has(e._id ?? e.id)) ) {
          await ctx.call("remove-embedded-effect", { uuid: `Actor.${tok.actorId}`, effectId: e._id ?? e.id }).catch(() => {});
        }
      }
    });
    await ctx.ensureItem(mage, created.uuid, { system: { method: "atwill" } });
    let branded = false;
    for ( let i = 0; (i < 20) && !branded; i++ ) {
      const used = await ctx.use({ tokenId: mage.id, identifier: ID, activityType: "save", targetTokenIds: [zombi.id] });
      const r = await ctx.settle(used.usageMessageId);
      branded = r.targets.find(t => t.name === "Zombi")?.save?.success === false;
    }
    if ( !ctx.expect(branded, "the Zombie fails its save (20 tries at most)") ) return;
    await pause(1000);
    const onZombie = (await ctx.effects(zombi)).filter(e => !zBefore.has(e._id ?? e.id)).map(e => e.name);
    ctx.expect(onZombie.includes("Glimmer Brand"), `effect on the Zombie (${onZombie.join(", ") || "none"})`);

    const reasons = async (attacker, target, query) => {
      const used = await ctx.use({ tokenId: attacker.id, ...query, activityType: "attack", targetTokenIds: [target.id] });
      await ctx.settle(used.usageMessageId);
      const message = (await ctx.messagesSince(used.usageMessageId)).find(m => m.type === "attack");
      const flags = message?.flags ?? {};
      return flags["dnd5e-combat"]?.modifiers ?? flags.modifiers ?? { advantage: [], disadvantage: [] };
    };
    const names = list => (list ?? []).map(r => `${r.who}.${r.key}`).join(", ") || "none";
    const against = await reasons(mage, zombi, { identifier: "ray-of-frost" });
    ctx.expect((against.advantage ?? []).some(r => r.who === "content"), `Ray of Frost on the branded Zombie: Advantage from the content (${names(against.advantage)})`);
    const weapon = ((await ctx.call("get-actor", { actorId: zombi.actorId })).items ?? [])
      .find(i => (i.type === "weapon") && Object.values(i.system?.activities ?? {}).some(a => a.type === "attack"));
    if ( !ctx.expect(!!weapon, `the Zombie has an attack (${weapon?.name})`) ) return;
    const grid = await ctx.gridSize();
    const zHome = await ctx.position(zombi);
    const magePos = await ctx.position(mage);
    ctx.restore(() => ctx.call("move-token", { tokenId: zombi.id, x: zHome.x, y: zHome.y, elevation: zHome.elevation }).catch(() => {}));
    await ctx.call("move-token", { tokenId: zombi.id, x: magePos.x - grid, y: magePos.y, elevation: zHome.elevation });
    await pause(800);
    const own = await reasons(zombi, mage, { itemId: weapon._id });
    ctx.expect(!(own.advantage ?? []).some(r => r.who === "content"), `the branded Zombie's own attack: no Advantage from the content (${names(own.advantage)})`);
  }
};
