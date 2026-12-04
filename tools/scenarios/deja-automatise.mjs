/**
 * The paste window when DAS · Core already has a rule for the identifier, and no item carries it here: an INVENTED melee cantrip
 * (name and text invented for this scenario) given the identifier `booming-blade`, for which DAS · Core ships its own rule
 * (content/tashas.mjs: a hit marks the target, a willing move of 5 ft deals thunder damage) — the case of a GM whose world lacks
 * the book that holds the item.
 *  1. the review: no block — two choices in the always-visible head, "create the item, let DAS automate it" ticked; the banner says
 *     the rule exists and only the item is missing (or, in a world that has such an item, that it is already here); the summary
 *     says the automation comes from the existing rule and its proposals are disabled; what the rule works on (a melee attack) is
 *     found on the item read; Create is enabled, the Fields tab carries no "!";
 *  2. a real block (an identifier that is not one): clicking the footer's reason opens the Fields tab on the identifier;
 *  3. choice (a): the item is created with the identifier, no Homebrew rule, no draft opened; DAS · Core reads its own rule for it;
 *     in combat, the created cantrip's hit marks the target and a willing step deals the thunder damage;
 *  4. choice (b): the item is created and the creator opens on its draft — today's override.
 * Lent item, created items, HP, AC, positions restored.
 *
 * Screenshots (optional, read-only): with `DHB_CAPTURE_DIR` set, the GM page of the bench's off-screen Chrome is captured through
 * its debugging port (`DHB_CAPTURE_CDP`, else read from the bench's connector port) at the two-choice state.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const ID = "booming-blade";
const MODULE_ID = "dnd5e-combat";
const TEXT = "Thunder Edge Test\nEvocation Cantrip (Sorcerer, Wizard)\nCasting Time: Action\nRange: Self\nComponents: S, M (a melee weapon)\nDuration: 1 round\n"
  + "You make a melee weapon attack against one creature within 5 feet of you. On a hit, the target takes 1d8 Slashing damage and a low hum "
  + "clings to it until the start of your next turn. If it willingly moves 5 feet or more before then, it takes 1d8 Thunder damage and the hum fades.\n"
  + "Cantrip Upgrade. The Thunder damage increases by 1d8 when you reach levels 5, 11 and 17.";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** A PNG of the bench's GM page, through Chrome's debugging protocol (Page.captureScreenshot: reads the page, changes nothing). */
async function capture(ctx, name) {
  const dir = process.env.DHB_CAPTURE_DIR;
  if ( !dir ) return;
  try {
    const port = process.env.DHB_CAPTURE_CDP ?? { 31426: 9333, 31436: 9334 }[new URL(process.env.MCP_URL ?? "http://x").port];
    if ( !port ) return ctx.log(`capture ${name}: no debugging port`);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = targets.find(t => (t.type === "page") && /\/game/.test(t.url));
    if ( !page ) return ctx.log(`capture ${name}: no game page on ${port}`);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const data = await new Promise((resolve, reject) => {
      ws.onmessage = event => { const m = JSON.parse(event.data); if ( m.id === 1 ) (m.result ? resolve(m.result.data) : reject(new Error(JSON.stringify(m.error)))); };
      ws.send(JSON.stringify({ id: 1, method: "Page.captureScreenshot", params: { format: "png" } }));
    });
    ws.close();
    const file = join(dir, `deja-automatise-${name}.png`);
    writeFileSync(file, Buffer.from(data, "base64"));
    ctx.log(`capture: ${file}`);
  } catch ( err ) { ctx.log(`capture ${name}: ${err.message}`); }
}

export default {
  name: "homebrew — a pasted text whose identifier DAS · Core already automates: two choices, the item created for the existing rule",
  scene: "Arène des sorts",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      // The connector waits 8 s at most per call: a longer function is waited for by its `callId`.
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; (i < 8) && !r.settled && r.callId; i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer (${JSON.stringify(r).slice(0, 300)})`);
      return r.result;
    };
    await hb("retirer", { identifier: ID, deleteItem: true }).catch(() => null);
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));

    // --- 1. The review: two choices, no block ------------------------------------------------------------------------------
    let seen;
    try { seen = await hb("collerRegle", { text: TEXT, identifier: ID }); }
    catch ( err ) {
      if ( /not a function|no function|not found|introuvable/i.test(err.message) ) { ctx.log(`no collerRegle (an older Homebrew): not applicable — ${err.message}`); return; }
      throw err;
    }
    ctx.log(`banner: ${seen.known} · choice: ${seen.choiceText}`);
    ctx.expect(seen.choice && seen.options.map(o => `${o.value}:${o.checked}`).join() === "keep:true,replace:false",
      `two choices in the head, "keep" ticked (${JSON.stringify(seen.options)})`);
    ctx.expect(["ruleOnly", "automated"].includes(seen.knownState), `the banner says the rule exists (${seen.knownState}: ${seen.known})`);
    if ( seen.knownState === "ruleOnly" ) ctx.expect(/only the item is missing|seul l'objet manque/.test(seen.known ?? ""), `ruleOnly banner: ${seen.known}`);
    ctx.expect(!seen.createDisabled && !seen.blocked && (seen.fieldsBadge !== "!"), `Create enabled (${seen.create}), no blocked reason (${seen.blocked}), no "!" (${seen.fieldsBadge})`);
    ctx.expect(/booming-blade/.test(seen.automatedGroup ?? "") && seen.proposalsDisabled, `the summary names the existing rule, proposals disabled (${seen.automatedGroup})`);
    ctx.expect(/booming-blade/.test(seen.count ?? ""), `count line: ${seen.count}`);
    ctx.expect((seen.activity?.kind === "attack") && (seen.activity?.range === "melee"), `the text is read as a melee attack (${JSON.stringify(seen.activity)})`);
    ctx.expect(!!seen.met && !seen.missing, `what the rule works on is there (${seen.met ?? seen.missing})`);
    await capture(ctx, "choix-garder");
    const replaceView = await hb("collerRegle", { text: TEXT, identifier: ID, choix: "replace" });
    ctx.expect(replaceView.options.find(o => o.value === "replace")?.checked && /replace|remplacer/i.test(replaceView.create ?? "") && !replaceView.proposalsDisabled,
      `"replace" ticked: the button says so (${replaceView.create}), the proposals are live again`);
    await capture(ctx, "choix-remplacer");
    await hb("fermer");

    // --- 2. A real block leads to its field ------------------------------------------------------------------------------
    const bad = await hb("collerRegle", { text: TEXT, identifier: "Not An Identifier", voirChamp: true });
    ctx.expect(!!bad.blocked && bad.createDisabled, `an identifier that is not one blocks (${bad.blocked})`);
    ctx.expect(bad.afterClick?.tab === "fields" && bad.afterClick?.focused === "identifier", `clicking the reason opens the Fields tab on the identifier (${JSON.stringify(bad.afterClick)})`);
    await hb("fermer");

    // --- 3. Choice (a): the item, for the existing rule --------------------------------------------------------------------
    const kept = await hb("collerRegle", { text: TEXT, identifier: ID, creer: true });
    const made = kept.created ?? {};
    ctx.expect(!!made.uuid && (made.recipes === 0) && !made.creatorOpen && !made.ownTable,
      `item created with no Homebrew rule and no draft opened (${JSON.stringify(made)})`);
    await hb("fermer");
    if ( !made.uuid ) return;
    const { data: item } = await ctx.call("get-compendium-entry", { uuid: made.uuid });
    const activities = Object.values(item.system?.activities ?? {});
    ctx.expect(item.type === "spell" && item.system.identifier === ID && item.system.level === 0 && activities.some(a => a.type === "attack"),
      `a cantrip "${item.name}" with the identifier ${item.system.identifier} and an attack (${activities.map(a => a.type).join(", ")})`);
    const engineView = await hb("moteur", { uuid: made.uuid });
    const moments = (engineView?.entry?.triggers ?? []).map(t => [t.on].flat().join("/"));
    ctx.expect((engineView?.identifier === ID) && moments.includes("hit") && moments.includes("movesWillingly"),
      `DAS · Core reads its own rule for the created item (${engineView?.identifier}: ${moments.join(", ")})`);

    // In combat: the created cantrip's hit marks the target; a willing step deals one d8 thunder, the mark is gone.
    const caster = await ctx.token("Lanceur");
    const target = await ctx.token("Ennemi au contact");
    if ( !caster || !target ) { ctx.log("Lanceur / Ennemi au contact missing: combat part not applicable"); }
    else {
      const spellId = await ctx.ensureItem(caster, made.uuid, { system: { method: "atwill" } });
      const casterData = await ctx.call("get-actor", { actorId: caster.actorId });
      const level0 = { spell: casterData?.system?.attributes?.spell?.level ?? 0, details: casterData?.system?.details?.level ?? null };
      await ctx.call("update-actor", { actorId: caster.actorId, actorData: { "system.attributes.spell.level": 1, "system.details.level": 0 } });
      ctx.restore(() => ctx.call("update-actor", { actorId: caster.actorId, actorData: { "system.attributes.spell.level": level0.spell, "system.details.level": level0.details } }).catch(() => {}));
      const targetData = await ctx.call("get-actor", { actorId: target.actorId });
      const ac0 = { calc: targetData?.system?.attributes?.ac?.calc ?? "default", flat: targetData?.system?.attributes?.ac?.flat ?? null };
      await ctx.call("update-actor", { actorId: target.actorId, actorData: { "system.attributes.ac.calc": "flat", "system.attributes.ac.flat": 1 } });
      ctx.restore(() => ctx.call("update-actor", { actorId: target.actorId, actorData: { "system.attributes.ac.calc": ac0.calc, "system.attributes.ac.flat": ac0.flat } }).catch(() => {}));
      const home = await ctx.position(target);
      const hp0 = await ctx.hp(target);
      ctx.restore(() => ctx.setHp(target, hp0).catch(() => {}));
      ctx.restore(() => ctx.call("move-token", { tokenId: target.id, x: home.x, y: home.y, elevation: home.elevation ?? 0 }).catch(() => {}));
      await ctx.setHp(target, 300);
      const marks = async () => (await ctx.effects(target)).filter(e => (e.flags?.[MODULE_ID]?.mark ?? e.flags?.mark) === ID);
      const { sceneId } = await ctx.scene();
      const { data: tdata } = await ctx.call("get-scene-object", { type: "Token", objectId: target.id });
      const holder = tdata.actorLink ? { documentType: "Actor", id: tdata.actorId } : { uuid: `Scene.${sceneId}.Token.${target.id}.Actor.${tdata.actorId}` };
      ctx.restore(async () => { for ( const e of await marks() ) await ctx.call("remove-embedded-effect", { ...holder, effectId: e._id ?? e.id }).catch(() => {}); });

      await ctx.startCombat([caster, target]);
      const state = async () => { const s = await ctx.combat(); return s.combat ?? s.combats?.[0] ?? s; };
      const combat0 = await state();
      for ( const [t, v] of [[caster, 20], [target, 10]] ) {
        await ctx.call("set-initiative", { combatantId: combat0.combatants.find(x => x.tokenId === t.id).id, value: v, combatId: ctx.ownCombat });
      }
      const current = async () => { const c = await state(); return c.combatants?.find(x => x.id === c.currentCombatantId)?.tokenId ?? null; };
      for ( let i = 0; (i < 3) && ((await current()) !== caster.id); i++ ) { await ctx.call("previous-turn", { combatId: ctx.ownCombat }); await pause(1200); }

      let hit = false;
      for ( let i = 0; (i < 4) && !hit; i++ ) {
        const used = await ctx.use({ tokenId: caster.id, itemId: spellId, activityType: "attack", consume: false, targetTokenIds: [target.id] });
        const res = used?.usageMessageId ? await ctx.settle(used.usageMessageId, { timeoutMs: 45000 }).catch(() => null) : null;
        await pause(2500);
        hit = !!res?.targets?.some(t => t.hit);
      }
      if ( ctx.expect(hit, "the created cantrip hits (4 tries, AC 1)") ) {
        ctx.expect((await marks()).length === 1, "the target carries DAS · Core's mark after the hit");
        const grid = await ctx.gridSize();
        const since = await ctx.lastMessageId();
        const hp = await ctx.hp(target);
        await ctx.engine("rawMove", { tokenId: target.id, cell: { i: Math.round(home.y / grid), j: Math.round(home.x / grid) - 1 }, action: "walk", settleMs: 2500 });
        await pause(1500);
        const cards = (await ctx.messagesSince(since)).filter(m => (m.flags?.[MODULE_ID]?.bearerDamage ?? m.flags?.bearerDamage)?.moment === "movesWillingly");
        const formulas = cards.flatMap(m => (m.rolls ?? []).map(x => String(x.formula ?? ""))).join(" + ");
        ctx.expect(cards.length === 1 && /^1d8/.test(formulas), `a willing step: one thunder damage card, 1d8 (${cards.length}: ${formulas})`);
        ctx.expect((await ctx.hp(target)) < hp, `thunder damage applied (${hp} → ${await ctx.hp(target)})`);
        ctx.expect((await marks()).length === 0, "the mark is gone");
      }
    }
    await hb("retirer", { identifier: ID, deleteItem: true });

    // --- 4. Choice (b): replace, today's override --------------------------------------------------------------------------
    const replaced = await hb("collerRegle", { text: TEXT, identifier: ID, choix: "replace", creer: true });
    ctx.expect(!!replaced.created?.uuid && replaced.created.creatorOpen, `"replace": item created, the creator opens on its draft (${JSON.stringify(replaced.created)})`);
    await hb("fermer");
    await hb("retirer", { identifier: ID, deleteItem: true });
    const errors = await ctx.clientErrors();
    ctx.expect(!errors.length, `no error in the GM console${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
