/**
 * What a player touches of the workshop (Homebrew ++), on a real player client (« claude player », owner of the « Mage des refus »,
 * opened by the bench: `players: true`) — « Arène des refus », SRD model, invented name.
 *
 *  - The GM makes « Scenario Player Bolt » (a variant of Fire Bolt, +1d4 cold on its own damage) and lends it to the player's Mage.
 *  - On the player's client: DAS · Core has the workshop's rule for that item (it arrived with the world setting, no reload); the
 *    workshop's windows are refused to a player (creator, library: nothing opens).
 *  - The player casts it at the Dummy (his d20 forced to a hit, on his own client): the damage card carries +1d4 cold, and the GM's
 *    client applies the damage to the Dummy.
 *  - The GM changes the automation (+1d4 → +1d6 cold): the player's client sees the new rule without reloading.
 * Removes the creation, its item and the lent copy; the Dummy's hit points and the settings are put back.
 *
 * Needs the bench's player client (`BANC_JOUEUR`): not applicable on the user's Foundry.
 * Run on the bench: `npm run banc:passe -- "<Homebrew repo>/tools/scenarios/cote-joueur.mjs"`.
 */
const MODULE_ID = "dnd5e-combat";
const FIRE_BOLT = "Compendium.dnd5e.spells24.Item.phbsplFireBolt00";
const ID = "scenario-player-bolt";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export default {
  name: "homebrew — player side: a workshop item used from the player's client, windows refused, rule updated live",
  scene: "Arène des refus",
  players: true,

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));

    const mage = await ctx.token("Mage des refus");
    const dummy = await ctx.token("Mannequin des refus");
    const hp0 = await ctx.hp(dummy);
    ctx.restore(() => ctx.setHp(dummy, hp0));
    for ( const [key, value] of [["successAtCost", false], ["damageFlow", "auto"]] ) {
      const before = (await ctx.engine("setting", { key }))?.now;
      ctx.restore(() => ctx.engine("setting", { key, value: before }));
      await ctx.engine("setting", { key, value });
    }

    const uuid = await hb("creer", { sourceUuid: FIRE_BOLT, name: "Scenario Player Bolt", identifier: ID });
    const saved = await hb("automatiser", { identifier: ID, recipes: [{ type: "bonusDamage", values: { formula: "1d4", damageType: "cold", scope: "own" } }] });
    ctx.expect(saved.saved, "the GM saves the automation");
    const itemId = await ctx.ensureItem(mage, uuid);
    const { data: mtok } = await ctx.call("get-scene-object", { type: "Token", objectId: mage.id });
    const lent = `Actor.${mtok.actorId}.Item.${itemId}`;
    const { sceneId } = await ctx.scene();
    await pause(1500);

    // --- What the player's client has ---------------------------------------------------------------------------------------------
    const ruleSeen = () => ctx.asPlayer(`
      const item = await fromUuid(args.item);
      const of = game.modules.get("${MODULE_ID}")?.api?.content?.of?.(item);
      const steps = (of?.entry?.triggers ?? []).flatMap(t => t.do.filter(s => s.type === "damage").map(s => s.formula + " " + s.damageType));
      return { user: game.user.name, gm: game.user.isGM, owner: !!item?.isOwner, identifier: of?.identifier ?? null, steps };`, { item: lent });
    const who = await ruleSeen();
    ctx.log(`player client: ${JSON.stringify(who)}`);
    if ( !ctx.expect(!who.gm && who.owner, "a player client, owner of the Mage") ) return;
    ctx.expect(who.identifier === ID && who.steps.includes("1d4 cold"), `DAS · Core on the player's client has the workshop's rule (${who.steps.join(", ")})`);
    const windows = await ctx.asPlayer(`
      const api = game.modules.get("darsh-homebrew")?.api;
      await api?.open?.(); await api?.library?.();
      await new Promise(r => setTimeout(r, 800));
      return Array.from(foundry.applications.instances.values()).filter(a => a.rendered && a.id.startsWith("darsh-homebrew")).map(a => a.id);`);
    ctx.expect(Array.isArray(windows) && !windows.length, `the workshop's windows are refused to a player (${JSON.stringify(windows)})`);

    // --- The player casts it ------------------------------------------------------------------------------------------------------
    let hit = null;
    for ( let i = 0; (i < 4) && !hit; i++ ) {
      await ctx.setHp(dummy, hp0);
      const since = await ctx.lastMessageId();
      const used = await ctx.asPlayer(`
        try {
          const scene = game.scenes.get(args.scene);
          if ( canvas.scene?.id !== scene.id ) { await scene.view(); await new Promise(r => setTimeout(r, 4000)); }
          canvas.tokens.get(args.dummy)?.setTarget(true, { releaseOthers: true });
          // The player's own dice: the next d20 shows 17 (a hit on AC 15, never a critical), then the dice are left alone.
          const original = CONFIG.Dice.randomUniform;
          let left = 1;
          CONFIG.Dice.randomUniform = () => { if ( --left <= 0 ) CONFIG.Dice.randomUniform = original; return 1 - ((17 - 0.5) / 20); };
          setTimeout(() => { CONFIG.Dice.randomUniform = original; }, 20000);
          const item = await fromUuid(args.item);
          const activity = item.system.activities.find(a => a.type === "attack");
          await activity.use({ "${MODULE_ID}": { confirmed: true, autoReact: "none" } }, { configure: false }, {});
          return { ok: true };
        } catch(err) { return { error: String(err?.stack ?? err).slice(0, 600) }; }`, { item: lent, dummy: dummy.id, scene: sceneId });
      if ( used?.error ) { ctx.expect(false, `player: error (${used.error})`); return; }
      let res = null;
      for ( const stop = Date.now() + 25000; (Date.now() < stop) && !res?.damage; await pause(500) ) {
        const msgs = await ctx.messagesSince(since);
        const resolution = msgs.map(m => m.flags?.[MODULE_ID]?.resolution).filter(Boolean).pop() ?? null;
        const damage = msgs.find(m => m.type === "damage");
        res = { resolution, damage };
        if ( resolution && ["missed", "undone"].includes(resolution.step) ) break;
      }
      if ( !res?.damage ) continue;
      await pause(2000);
      hit = { ...res, hp: await ctx.hp(dummy) };
    }
    ctx.expect(!!hit, "the player's cast hits the Dummy and rolls damage");
    if ( hit ) {
      const bonuses = (hit.damage.flags?.[MODULE_ID]?.bonuses ?? []).map(b => `${b.formula} ${b.damageType}`);
      const rolled = (hit.damage.rolls ?? []).map(x => x.formula).join(" | ");
      ctx.expect(bonuses.includes("1d4 cold") || /cold/.test(rolled), `the player's damage card carries +1d4 cold (${bonuses.join(", ")} — ${rolled})`);
      ctx.expect(hit.hp < hp0, `the GM applies it: the Dummy ${hp0} → ${hit.hp} HP`);
    }

    // --- The GM changes the rule: the player sees it at once ----------------------------------------------------------------------
    await hb("automatiser", { identifier: ID, recipes: [{ type: "bonusDamage", values: { formula: "1d6", damageType: "cold", scope: "own" } }] });
    let now = null;
    for ( let i = 0; (i < 10) && !now?.steps?.includes("1d6 cold"); i++ ) { await pause(500); now = await ruleSeen(); }
    ctx.expect(now?.steps?.includes("1d6 cold") && !now.steps.includes("1d4 cold"), `the player's client has the new rule without reloading (${now?.steps?.join(", ")})`);
  }
};
