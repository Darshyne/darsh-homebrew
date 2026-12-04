/**
 * A creature from a pasted stat block, end to end — an INVENTED creature, the "Bog Strangler" (2024 layout):
 *  - `api.mcp.creatureLire` reads it: header (AC, HP, speeds, abilities, CR) and four features; what DAS will do with each:
 *    Multiattack and the Lash's Prone are read by DAS · Core in play (code and NPC text layer), the Sticky Mire is dnd5e's data
 *    (a save with a native Restrained effect);
 *  - the review window shows it — or, while creature creation is switched off (core/features.mjs `FEATURES.creatures`), every entry
 *    point says "Soon": the creator's button and the paste window's nature are greyed, a pasted stat block gets a "coming soon"
 *    note instead of the review, `api.creature` opens nothing;
 *  - `api.mcp.creatureCreer` creates it in the creature compendium: an NPC dnd5e accepts, features as items whose identifiers are
 *    `bog-strangler-<feature>`, activities with 16-character ids, the whole text of each feature in its description;
 *  - placed on the scene against the Zombie: the Lash hits and damages, and on a hit DAS · Core lays Prone from the text alone;
 *    the Sticky Mire, on a failed save, applies Restrained;
 *  - `api.mcp.creatureRetirer` removes it cleanly: actor, record, automations.
 *
 * Needs an engine with `api.content.readStatBlock`: skipped otherwise.
 */
const ID = "bog-strangler";
const TEXT = `Bog Strangler
Medium Monstrosity, Unaligned
AC 13 Initiative +2 (12)
HP 30 (4d8 + 12)
Speed 30 ft., Swim 30 ft.
MOD SAVE MOD SAVE MOD SAVE
Str 16 +3 +3 Dex 14 +2 +2 Con 16 +3 +3
Int 3 −4 −4 Wis 12 +1 +1 Cha 5 −3 −3
Senses Darkvision 60 ft.; Passive Perception 11
Languages None
CR 1 (XP 200; PB +2)
Traits
Amphibious. The strangler can breathe air and water.
Actions
Multiattack. The strangler makes two Lash attacks.
Lash. Melee Attack Roll: +5, reach 10 ft. Hit: 7 (1d8 + 3) Bludgeoning damage. If the target is a Large or smaller creature, it has the Prone condition.
Sticky Mire (Recharge 5–6). Strength Saving Throw: DC 13, each creature in a 15-foot Cone. Failure: 7 (2d6) Bludgeoning damage, and the target has the Restrained condition until the end of its next turn. Success: Half damage.`;

export default {
  name: "homebrew — a creature from a pasted stat block (read, reviewed, created, placed, played, removed)",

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

    // --- The stat block, read ------------------------------------------------------------------------------------------------
    const f = read.fields;
    ctx.expect(read.language === "en" && read.layout === "2024", `read as ${read.language}, ${read.layout} layout`);
    ctx.expect(f.name === "Bog Strangler" && f.identifier === ID && f.size === "med" && f.type.value === "monstrosity", `${f.name} (${f.identifier}), ${f.size} ${f.type.value}`);
    ctx.expect(f.ac.value === 13 && f.hp.value === 30 && f.hp.formula === "4d8 + 12" && f.speed.walk === 30 && f.speed.swim === 30 && f.cr === 1,
      `AC ${f.ac.value}, HP ${f.hp.value} (${f.hp.formula}), speed ${JSON.stringify(f.speed)}, CR ${f.cr}`);
    ctx.expect(f.abilities.str === 16 && f.abilities.cha === 5 && f.senses.darkvision === 60, `abilities ${JSON.stringify(f.abilities)}`);
    const byName = Object.fromEntries(read.features.map(x => [x.name, x]));
    ctx.expect(read.features.map(x => x.name).join() === "Amphibious,Multiattack,Lash,Sticky Mire", `features: ${read.features.map(x => x.name).join(", ")}`);
    ctx.expect(byName.Multiattack?.status === "engine" && byName.Multiattack.engine.includes("multiattack"), `Multiattack: ${byName.Multiattack?.status} (${byName.Multiattack?.engine})`);
    ctx.expect(byName.Lash?.status === "engine" && byName.Lash.layer.length > 0, `Lash: ${byName.Lash?.status}, text layer keys ${JSON.stringify(byName.Lash?.layer)}`);
    ctx.expect(["dnd5e", "engine"].includes(byName["Sticky Mire"]?.status), `Sticky Mire: ${byName["Sticky Mire"]?.status}`);
    ctx.expect(byName.Lash.identifier === "bog-strangler-lash", `feature identifier ${byName.Lash.identifier}`);

    // --- The review window, or "coming soon" while creature creation is switched off (core/features.mjs) --------------------
    const soon = await hb("creatureBientot", { text: TEXT });
    await hb("fermer");
    if ( soon.enabled ) {
      const review = await hb("creatureFenetre", { text: TEXT });
      ctx.expect(/Bog Strangler/.test(review.texte ?? "") && /Sticky Mire/.test(review.texte ?? ""), "the review window shows the creature and its features");
      ctx.expect(/DAS · Core/.test(review.texte ?? ""), "it says what DAS · Core reads in play");
      await hb("fermer");
    } else {
      ctx.expect(soon.creator?.soon && soon.creator.disabled && !!soon.creator.badge && !!soon.creator.tooltip && !soon.creator.active,
        `the creator's "Paste a stat block" button is greyed with its badge and tooltip (${JSON.stringify(soon.creator)})`);
      ctx.expect(soon.paste?.optionDisabled && /·/.test(soon.paste.option ?? ""), `the paste window's "Creature" nature is greyed (${JSON.stringify(soon.paste?.option)})`);
      ctx.expect(soon.paste?.step === "paste" && !!soon.paste.note, `a pasted stat block says creatures are coming, the window stays on the text (${soon.paste?.step}: ${soon.paste?.note})`);
      ctx.expect(!soon.review && soon.api === "refused" && !soon.reviewAfterApi, `the creature review never opens, not even through api.creature (${soon.api})`);
      const fenetre = await hb("creatureFenetre", { text: TEXT });
      ctx.expect(fenetre.soon === true && fenetre.opened === false, `creatureFenetre with a text opens nothing (${JSON.stringify({ soon: fenetre.soon, opened: fenetre.opened })})`);
      await hb("fermer");
      // What follows plays the creature code through the test functions, which the switch leaves on: it keeps working for the day
      // creatures are offered again.
    }

    // --- The creature ------------------------------------------------------------------------------------------------------
    const created = await hb("creatureCreer", { text: TEXT });
    ctx.expect(!!created?.uuid && created.identifier === ID, `creature created (${created?.uuid})`);
    const pack = await hb("creaturePack");
    ctx.expect(pack === "world.darsh-homebrew-creatures", `in the creature compendium (${pack})`);
    const { data: actor } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
    ctx.expect(actor.type === "npc" && actor.system.identifier === ID && actor.system.attributes.hp.max === 30 && actor.system.attributes.ac.flat === 13,
      `an NPC: identifier ${actor.system.identifier}, HP ${actor.system.attributes.hp.max}, AC ${actor.system.attributes.ac.flat}`);
    const items = actor.items ?? [];
    ctx.expect(items.length === 4 && items.every(i => i.system.identifier.startsWith(`${ID}-`)), `four features, identifiers ${items.map(i => i.system.identifier).join(", ")}`);
    const lash = items.find(i => i.name === "Lash");
    const spray = items.find(i => i.name === "Sticky Mire");
    ctx.expect(lash?.type === "weapon" && lash.system.type.value === "natural" && lash.system.range.reach === 10 && lash.system.damage.base.denomination === 8,
      `Lash: a natural weapon, reach ${lash?.system.range.reach}, base ${JSON.stringify(lash?.system.damage.base)}`);
    ctx.expect(Object.values(spray?.system.activities ?? {}).some(a => a.type === "save" && /^[A-Za-z0-9]{16}$/.test(a._id)) && (spray?.effects ?? []).some(e => e.statuses.includes("restrained")),
      "Sticky Mire: a save activity and a native Restrained effect");
    ctx.expect(/If the target is a Large or smaller creature, it has the Prone condition\./.test(lash?.system.description.value ?? ""), "the Lash keeps its whole text");
    const list = await hb("creatures");
    ctx.expect(list.some(c => c.identifier === ID && c.features.length === 4), "the creature is recorded in the workshop");

    // --- On the scene, against the Zombie ----------------------------------------------------------------------------------
    const zombi = await ctx.token("Zombi");
    const cast = await ctx.cast({ "Bog Strangler": created.uuid }, { near: zombi, disposition: -1 });
    const strangler = cast["Bog Strangler"];
    ctx.expect(!!strangler, "the creature is placed on the scene");
    if ( !strangler ) return;
    const hp0 = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, hp0));
    ctx.restore(() => ctx.removeStatusEffects(zombi, "prone").catch(() => {}));
    ctx.restore(() => ctx.removeStatusEffects(zombi, "restrained").catch(() => {}));
    let hit = null;
    for ( let i = 0; (i < 6) && !hit; i++ ) {
      await ctx.removeStatusEffects(zombi, "prone").catch(() => {});
      const before = await ctx.hp(zombi);
      const used = await ctx.use({ tokenId: strangler.id, identifier: `${ID}-lash`, activityType: "attack", targetTokenIds: [zombi.id] });
      const r = await ctx.settle(used.usageMessageId);
      if ( r.targets[0]?.hit ) hit = { r, before };
    }
    ctx.expect(!!hit, "the Lash hits the Zombie in six tries");
    if ( hit ) {
      await new Promise(res => setTimeout(res, 1500));
      const after = await ctx.hp(zombi);
      ctx.expect((hit.r.targets[0].damage?.applied ?? 0) > 0 && (hit.before - after === hit.r.targets[0].damage.applied), `damage applied: ${hit.before} → ${after}`);
      const effects = await ctx.effects(zombi);
      ctx.expect(effects.some(e => (e.statuses ?? []).includes("prone")), `on a hit, DAS · Core lays Prone from the text (${effects.map(e => e.name).join(", ")})`);
    }
    let failed = null;
    for ( let i = 0; (i < 12) && !failed; i++ ) {
      await ctx.removeStatusEffects(zombi, "restrained").catch(() => {});
      const box = await ctx.box(zombi);
      const used = await ctx.use({ tokenId: strangler.id, identifier: `${ID}-sticky-mire`, activityType: "save", area: { shape: "rectangle", ...box } });
      if ( used.regionId ) ctx.restore(() => ctx.call("delete-scene-object", { type: "Region", objectId: used.regionId }).catch(() => {}));
      const r = await ctx.settle(used.usageMessageId);
      const target = r.targets.find(t => t.name === "Zombi");
      if ( target?.save && !target.save.success ) failed = target;
      const itemId = await ctx.itemId(strangler.id, `${ID}-sticky-mire`);
      await ctx.refill(strangler, itemId).catch(() => {});
    }
    ctx.expect(!!failed, "the Zombie fails a save against the Sticky Mire");
    if ( failed ) {
      await new Promise(res => setTimeout(res, 1500));
      const effects = await ctx.effects(zombi);
      ctx.expect(effects.some(e => (e.statuses ?? []).includes("restrained")), `on a failed save, the Zombie is Restrained (${effects.map(e => e.name).join(", ")})`);
    }

    // --- Removed cleanly ---------------------------------------------------------------------------------------------------
    const removed = await hb("creatureRetirer", { identifier: ID, deleteActor: true });
    const after = await hb("creatures");
    ctx.expect(!after.some(c => c.identifier === ID), `the creature is no longer recorded (${JSON.stringify(removed)})`);
    const gone = await ctx.call("get-compendium-entry", { uuid: created.uuid }).then(() => false).catch(() => true);
    ctx.expect(gone, "its actor is deleted from the compendium");
  }
};
