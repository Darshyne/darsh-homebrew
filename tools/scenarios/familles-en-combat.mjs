/**
 * Three more families of automations a GM builds in the workshop (Homebrew ++), each created, read by DAS · Core, then played —
 * SRD 5.2 models and invented names only, d20s forced (`rigD20`), never left to chance:
 *
 *  1. A save with a condition and a duration: « Scenario Grasp », a variant of Hold Person made WITHOUT the model's own rules
 *     (`keepBase: false`), with two automations — Prone on a failed save, and the save repeated at the end of each of the target's
 *     turns. Cast at the Zombie (save forced to fail): Paralyzed from the item's own effect (dnd5e's duration kept), Prone from the
 *     automation. In combat, at the end of the Zombie's turn (save forced to succeed), the spell's effect leaves it.
 *  2. An aura: « Scenario Warding Presence », a feat from nothing given an effect (+1 AC), with the automation « Aura » (10 ft, allies).
 *     Carried by the Fighter: the Wizard who comes next to him gets the effect, loses it when he walks away; the Zombie (an enemy)
 *     never gets it.
 *  3. A limited use: « Scenario Once Bolt », a variant of Fire Bolt limited to once on each of the caster's turns. In combat, on the
 *     Wizard's turn: nothing stops the first cast; after it, DAS · Core says it was already used this turn.
 * Removes the creations and their items, the effects, the combats; hit points, positions and settings are put back.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios/familles-en-combat.mjs"`, or on the bench.
 */
const MODULE_ID = "dnd5e-combat";
const HOLD_PERSON = "Compendium.dnd5e.spells24.Item.phbsplHoldPerson";
const FIRE_BOLT = "Compendium.dnd5e.spells24.Item.phbsplFireBolt00";
const GRASP = "scenario-grasp";
const WARD = "scenario-warding-presence";
const ONCE = "scenario-once-bolt";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export default {
  name: "homebrew — save + condition + repeated save, aura, once per turn: created, read by DAS · Core, played",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const js = async (code, args={}) => (await ctx.call("run-script", { code, args, waitMs: 20000 }))?.result;
    const cleanUp = async () => {
      await hb("fermer").catch(() => {});
      for ( const id of [GRASP, WARD, ONCE] ) await hb("retirer", { identifier: id, deleteItem: true }).catch(() => {});
    };
    await cleanUp();
    ctx.restore(cleanUp);

    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const fighter = await ctx.token("Guerrier");
    const zhp0 = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, zhp0));
    for ( const [key, value] of [["successAtCost", false], ["aurasOnlyInCombat", false]] ) {
      const before = (await ctx.engine("setting", { key }))?.now;
      ctx.restore(() => ctx.engine("setting", { key, value: before }));
      await ctx.engine("setting", { key, value });
    }
    const grid = await ctx.gridSize();
    const home = {};
    for ( const t of [mage, zombi, fighter] ) home[t.id] = await ctx.position(t);
    ctx.restore(async () => {
      for ( const t of [mage, zombi, fighter] ) {
        await ctx.call("move-token", { tokenId: t.id, x: home[t.id].x, y: home[t.id].y, elevation: home[t.id].elevation }).catch(() => {});
      }
    });
    const place = async (token, x, y) => { await ctx.call("move-token", { tokenId: token.id, x, y, elevation: 0 }); await pause(700); };
    const state = async () => { const s = await ctx.combat(); return s.combat ?? s.combats?.[0] ?? s; };
    const current = async () => { const c = await state(); return c.combatants?.find(x => x.id === c.currentCombatantId)?.tokenId ?? null; };
    /** A combat of these tokens, `first` acting now. */
    const fight = async (tokens, first) => {
      await ctx.startCombat(tokens);
      const combat = await state();
      for ( const t of tokens ) {
        await ctx.call("set-initiative", { combatId: ctx.ownCombat, combatantId: combat.combatants.find(x => x.tokenId === t.id).id, value: t === first ? 20 : 5 });
      }
      for ( let i = 0; (i < 3) && ((await current()) !== first.id); i++ ) { await ctx.call("previous-turn", { combatId: ctx.ownCombat }); await pause(1200); }
      return (await current()) === first.id;
    };
    const endFight = async () => { if ( ctx.ownCombat ) await ctx.call("end-combat", { combatId: ctx.ownCombat }).catch(() => {}); ctx.ownCombat = null; await pause(800); };

    // --- 1. Save, condition, duration, repeated save ------------------------------------------------------------------------------
    await hb("creer", { sourceUuid: HOLD_PERSON, name: "Scenario Grasp", identifier: GRASP, keepBase: false });
    let saved = await hb("automatiser", { identifier: GRASP, recipes: [
      { type: "outcomeStatus", values: { on: "failedSave", status: "prone" } },
      { type: "repeatSave", values: { moments: ["endOfTurn"] } }
    ] });
    ctx.expect(saved.saved, `Scenario Grasp saved (${saved.problems.join(" ; ")})`);
    let etat = await hb("etat");
    const graspUuid = etat.creations[GRASP]?.uuid;
    ctx.expect(etat.creations[GRASP]?.keepBase === false && etat.enregistre.includes(GRASP), "made without the model's own rules, registered");
    let seen = await hb("moteur", { uuid: graspUuid });
    const on = (seen?.entry?.triggers ?? []).map(t => `${[t.on].flat().join("+")}${t.via ? `/${t.via}` : ""}:${t.do.map(s => s.type).join("+")}`);
    ctx.expect(on.includes("failedSave:status") && on.includes("endOfTurn/effect:resave"), `DAS · Core reads Prone on a failed save and a save at the end of each turn (${on.join(", ")})`);

    // At will on the Wizard's sheet: a level 2 spell, whatever slots the pre-made Wizard has left.
    const graspId = await ctx.ensureItem(mage, graspUuid, { system: { method: "atwill" } });
    ctx.restore(() => ctx.removeEffectsFrom(zombi, GRASP).catch(() => {}));
    ctx.restore(() => ctx.removeEffectsFrom(mage, GRASP).catch(() => {}));
    ctx.restore(() => ctx.removeStatusEffects(zombi, "prone").catch(() => {}));
    await ctx.engine("rigD20", { face: 2, count: 1 });
    const used = await ctx.use({ tokenId: mage.id, itemId: graspId, activityType: "save", targetTokenIds: [zombi.id] });
    const r = await ctx.settle(used.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
    const saveRoll = r?.targets?.find(t => t.name === "Zombi")?.save;
    ctx.expect(saveRoll && !saveRoll.success, `the Zombie fails its save (forced: ${JSON.stringify(saveRoll)})`);
    await pause(2000);
    const held = (await ctx.effectsFrom(zombi, GRASP)).find(e => (e.statuses ?? []).includes("paralyzed"));
    ctx.expect(!!held, `Paralyzed by the item's own effect (${JSON.stringify((await ctx.effectsFrom(zombi, GRASP)).map(e => e.statuses))})`);
    const raw = held ? (await ctx.effects(zombi)).find(e => e._id === held.id) : null;
    // Foundry 14 keeps a duration as `{ value, units }`; older data as `{ rounds, seconds }`.
    const lasts = d => ((d?.value ?? 0) > 0 && !!d.units) || ((d?.rounds ?? 0) > 0) || ((d?.seconds ?? 0) > 0);
    ctx.expect(!!raw && lasts(raw.duration),`with dnd5e's duration (${JSON.stringify(raw?.duration)})`);
    ctx.expect((await ctx.effects(zombi)).some(e => (e.statuses ?? []).includes("prone")), "Prone from the automation");

    if ( ctx.expect(await fight([mage, zombi], zombi), "combat: the Zombie's turn") ) {
      await ctx.engine("rigD20", { face: 20, count: 1 });
      await ctx.nextTurn();
      let left = false;
      for ( let i = 0; (i < 20) && !left; i++ ) {
        await pause(500);
        left = !(await ctx.effectsFrom(zombi, GRASP)).some(e => (e.statuses ?? []).includes("paralyzed"));
      }
      ctx.expect(left, "end of the Zombie's turn: it saves again (forced success), the spell's effect leaves it");
    }
    await endFight();
    await ctx.removeEffectsFrom(mage, GRASP).catch(() => {});

    // --- 2. An aura ------------------------------------------------------------------------------------------------------------------
    const wardUuid = await hb("creer", { nature: "feat", name: "Scenario Warding Presence", identifier: WARD });
    const effectId = await js(`const item = await fromUuid(args.uuid);
      const [e] = await item.createEmbeddedDocuments("ActiveEffect", [{ name: "Scenario Ward", img: "icons/svg/aura.svg", transfer: false,
        changes: [{ key: "system.attributes.ac.bonus", mode: 2, value: "+1" }] }]);
      return e?.id ?? null;`, { uuid: wardUuid });
    ctx.expect(!!effectId, "the feat is given an effect (+1 AC) on its sheet");
    saved = await hb("automatiser", { identifier: WARD, recipes: [{ type: "aura", values: { radius: 10, units: "ft", affects: "ally", includeSelf: false, effect: effectId } }] });
    ctx.expect(saved.saved, `Scenario Warding Presence saved (${saved.problems.join(" ; ")})`);
    seen = await hb("moteur", { uuid: wardUuid });
    ctx.expect(seen?.entry?.aura?.radius === 10 && seen.entry.aura.affects === "ally" && seen.entry.aura.effect === effectId, `DAS · Core reads a 10 ft aura for allies (${JSON.stringify(seen?.entry?.aura)})`);
    const f = home[fighter.id];
    await place(zombi, f.x - 2 * grid, f.y);   // an enemy 10 ft away, inside the radius
    await place(mage, f.x + 8 * grid, f.y);
    await ctx.ensureItem(fighter, wardUuid);
    ctx.restore(() => ctx.removeEffectsFrom(mage, WARD).catch(() => {}));
    ctx.restore(() => ctx.removeEffectsFrom(zombi, WARD).catch(() => {}));
    await pause(1500);
    ctx.expect(!(await ctx.effectsFrom(mage, WARD)).length, "the Wizard, 40 ft away: no aura");
    await place(mage, f.x + grid, f.y);
    let inside = false;
    for ( let i = 0; (i < 12) && !inside; i++ ) { await pause(400); inside = (await ctx.effectsFrom(mage, WARD)).length > 0; }
    ctx.expect(inside, "the Wizard steps next to the Fighter: he gets the aura's effect");
    ctx.expect(!(await ctx.effectsFrom(zombi, WARD)).length, "the Zombie, an enemy inside the radius: nothing");
    await place(mage, f.x + 8 * grid, f.y);
    let outside = false;
    for ( let i = 0; (i < 12) && !outside; i++ ) { await pause(400); outside = !(await ctx.effectsFrom(mage, WARD)).length; }
    ctx.expect(outside, "he walks away: the effect leaves him");
    await place(zombi, home[zombi.id].x, home[zombi.id].y);
    await place(mage, home[mage.id].x, home[mage.id].y);

    // --- 3. Once on each of your turns ---------------------------------------------------------------------------------------------
    const onceUuid = await hb("creer", { sourceUuid: FIRE_BOLT, name: "Scenario Once Bolt", identifier: ONCE });
    const { data: onceItem } = await ctx.call("get-compendium-entry", { uuid: onceUuid });
    const attackId = Object.values(onceItem?.system?.activities ?? {}).find(a => a.type === "attack")?._id;
    ctx.expect(!!attackId, `the variant keeps its attack activity (${attackId})`);
    saved = await hb("automatiser", { identifier: ONCE, recipes: [{ type: "usageLimit", values: { activity: attackId, oncePerTurn: true, cost: "" } }] });
    ctx.expect(saved.saved, `Scenario Once Bolt saved (${saved.problems.join(" ; ")})`);
    seen = await hb("moteur", { uuid: onceUuid });
    ctx.expect(seen?.entry?.usageLimits?.[attackId]?.oncePerTurn === true, `DAS · Core reads « once per turn » on its attack (${JSON.stringify(seen?.entry?.usageLimits)})`);
    const onceId = await ctx.ensureItem(mage, onceUuid);
    if ( ctx.expect(await fight([mage, zombi], mage), "combat: the Wizard's turn") ) {
      const issues = async () => (await ctx.engine("issues", { tokenId: mage.id, itemId: onceId, activityType: "attack" })) ?? [];
      const onceLine = lines => lines.map(l => (typeof l === "string") ? l : JSON.stringify(l)).find(l => /once|une fois|déjà|already/i.test(l));
      const before = await issues();
      ctx.expect(!onceLine(before), `before the first cast, nothing about the limit (${JSON.stringify(before)})`);
      await ctx.setHp(zombi, zhp0);
      await ctx.engine("rigD20", { face: 15, count: 1 });
      const u = await ctx.use({ tokenId: mage.id, itemId: onceId, activityType: "attack", targetTokenIds: [zombi.id] });
      await ctx.settle(u.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
      await pause(1000);
      const after = await issues();
      ctx.expect(!!onceLine(after), `after it, DAS · Core says it was already used this turn (${JSON.stringify(after)})`);
    }
    await endFight();
  }
};
