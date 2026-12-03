/**
 * The creator window, step by step, as a GM clicks it (Homebrew ++), then the creations in a fight — SRD 5.2 models only.
 *
 *  1. A variant of Fire Bolt: the creator is opened, Fire Bolt is dropped on its start step, « Next » leads to the identity step,
 *     the name is typed (the identifier follows), « Create » writes the item into the Homebrew compendium (its attack activity kept),
 *     « Next » reaches the automation step; two automations are added from the catalogue and filled in through the form
 *     (+1d6 cold on its own damage, Advantage on its own attacks); « Save ». The store and DAS · Core read what was typed.
 *  2. A feat from nothing: start → nature (« Feat » ticked) → identity → item created (no activity) → automation: « Retaliation »
 *     (1d4 fire to whoever hits the bearer in melee); saved. Its item is a feat, DAS · Core reads an `isHit` rule.
 *  3. In a fight: the Wizard casts the variant at the Zombie (d20s forced to a hit): the attack is rolled with Advantage, the damage
 *     card carries +1d6 cold. The Fighter carries the feat; the Zombie hits him in melee (forced): the Zombie takes fire damage.
 *  4. Edited and saved again: the variant is reopened in the creator (automation step), the cold formula changed to 2d6 and the
 *     Advantage removed, « Save »; cast again: a plain d20, +2d6 cold.
 *  Every step: no translation key shown raw, the window's own words are those of the client's language (a French client reads the
 *  French texts, not the English fallback), and no console error from the workshop.
 * Removes both creations and their items; hit points and positions are put back.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios/createur-etapes.mjs"` (from the Core's repo), or
 * on the bench: `npm run banc:passe -- "<Homebrew repo>/tools/scenarios/createur-etapes.mjs"` (`LANGUE=fr` for the French client).
 */
const MODULE_ID = "dnd5e-combat";
const FIRE_BOLT = "Compendium.dnd5e.spells24.Item.phbsplFireBolt00";
const BOLT = "scenario-rime-bolt";
const HIDE = "scenario-ember-hide";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const RAW_KEY = /\b(?:DHB|DND5ECOMBAT|DND5E)\.[A-Z][\w.]*/g;

/** Page-side helpers prepended to every snippet run in the GM client: the creator window `args.id`, clicks, changes, a view. */
const PAGE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
const app = () => foundry.applications.instances.get(args.id);
const settle = async (ms=450) => { await sleep(ms); for ( let i = 0; (i < 40) && !app()?.rendered; i++ ) await sleep(50); };
const click = async sel => { const b = app()?.element?.querySelector(sel); if ( !b ) return false; b.click(); await settle(); return true; };
const change = async (sel, value) => {
  const el = app()?.element?.querySelector(sel);
  if ( !el ) return false;
  if ( (el.type === "checkbox") || (el.type === "radio") ) el.checked = (value === undefined) ? true : !!value; else el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  return true;
};
const view = () => { const a = app(); return { rendered: !!a?.rendered, step: a?.draft?.step ?? null, texte: a?.element?.innerText ?? "",
  recipes: a?.draft?.recipes ?? null, identifier: a?.draft?.identifier ?? null, itemUuid: a?.draft?.itemUuid ?? null,
  source: a?.draft?.sourceUuid ?? null, saved: !!a?.draft?.saved }; };
`;

export default {
  name: "homebrew — the creator window step by step (variant and feat), edited, then played in a fight",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const js = async (code, args={}) => {
      const r = await ctx.call("run-script", { code: PAGE + code, args, waitMs: 20000 });
      if ( r?.error ) throw new Error(`run-script: ${r.error}`);
      return r?.result;
    };
    const cleanUp = async () => {
      await hb("fermer").catch(() => {});
      for ( const id of [BOLT, HIDE] ) await hb("retirer", { identifier: id, deleteItem: true }).catch(() => {});
    };
    await cleanUp();
    ctx.restore(cleanUp);
    await ctx.clientErrors();

    // The client's language, and a few of the creator's own words in it (and in the English fallback).
    const lang = await js(`const t = k => game.i18n.localize(k);
      const en = k => foundry.utils.getProperty(game.i18n._fallback ?? {}, k) ?? null;
      const keys = ["DHB.Bouton.Suivant", "DHB.Bouton.Creer", "DHB.Bouton.Enregistrer", "DHB.Etape.automation"];
      return { lang: game.i18n.lang, words: Object.fromEntries(keys.map(k => [k, t(k)])), english: Object.fromEntries(keys.map(k => [k, en(k)])) };`);
    ctx.log(`client language: ${lang.lang}`);
    /** One step of the window: no raw key, the client's words, said in one line. */
    const looks = (v, label, keys=[]) => {
      const raw = [...new Set(v.texte.match(RAW_KEY) ?? [])];
      ctx.expect(!raw.length, `${label}: no translation key shown raw${raw.length ? ` (${raw.join(", ")})` : ""}`);
      for ( const k of keys ) {
        const word = lang.words[k];
        const fallback = (lang.lang !== "en") && (word === lang.english[k]);
        ctx.expect(v.texte.toLowerCase().includes(String(word).toLowerCase()) && !fallback,
          `${label}: « ${word} » shown in the client's language (${lang.lang})`);
      }
    };

    // --- 1. A variant of Fire Bolt, through the window --------------------------------------------------------------------------
    const id1 = await js(`const a = await game.modules.get("darsh-homebrew").api.open(); return a?.id ?? null;`);
    if ( !ctx.expect(!!id1, "the creator opens") ) return;
    let v = await js(`await settle(); return view();`, { id: id1 });
    ctx.expect(v.step === "start", `first step: start (${v.step})`);
    looks(v, "start step", ["DHB.Bouton.Suivant"]);
    v = await js(`const dt = new DataTransfer();
      dt.setData("text/plain", JSON.stringify({ type: "Item", uuid: args.uuid }));
      app().element.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      await settle(900);
      return { ...view(), modelName: (await fromUuid(args.uuid))?.name ?? null };`, { id: id1, uuid: FIRE_BOLT });
    ctx.expect(v.source === FIRE_BOLT && v.texte.includes(v.modelName), `Fire Bolt dropped on the start step: it is the model (« ${v.modelName} »)`);
    v = await js(`await click('[data-action="next"]'); return view();`, { id: id1 });
    ctx.expect(v.step === "identity", `« Next » with a model goes straight to the identity step (${v.step})`);
    v = await js(`await change('[data-state="name"]', "Scenario Rime Bolt"); return view();`, { id: id1 });
    ctx.expect(v.identifier === BOLT, `the identifier follows the typed name (${v.identifier})`);
    looks(v, "identity step", ["DHB.Bouton.Creer"]);
    v = await js(`await click('[data-action="createItem"]');
      for ( let i = 0; (i < 60) && (app()?.draft?.step !== "native"); i++ ) await sleep(100);
      await settle();
      const item = app()?.draft?.itemUuid ? await fromUuid(app().draft.itemUuid) : null;
      return { ...view(), item: item ? { pack: item.pack, type: item.type, identifier: item.system.identifier,
        activities: Array.from(item.system.activities ?? [], a => a.type) } : null };`, { id: id1 });
    ctx.expect(v.step === "native" && v.item?.pack === "world.darsh-homebrew" && v.item.identifier === BOLT,
      `« Create »: the item is in the Homebrew compendium under ${v.item?.identifier} (step ${v.step})`);
    ctx.expect(v.item?.type === "spell" && v.item.activities.includes("attack"), `a spell with the model's attack activity (${v.item?.activities?.join(", ")})`);
    const boltUuid = v.itemUuid;
    v = await js(`await click('[data-action="next"]'); return view();`, { id: id1 });
    ctx.expect(v.step === "automation", `« Next »: the automation step (${v.step})`);
    v = await js(`await click('[data-action="addRecipe"][data-type="bonusDamage"]');
      await change('[data-recipe="0"][data-field="formula"]', "1d6");
      await change('[data-recipe="0"][data-field="damageType"]', "cold");
      await click('[data-action="addRecipe"][data-type="attackModifier"]');
      await change('[data-recipe="1"][data-field="mode"]', "advantage");
      await change('[data-recipe="1"][data-field="scope"]', "own");
      return view();`, { id: id1 });
    ctx.expect(v.recipes?.length === 2 && v.recipes[0].values.formula === "1d6" && v.recipes[0].values.damageType === "cold"
      && v.recipes[1].values.mode === "advantage", `the form holds what was typed (${JSON.stringify(v.recipes)})`);
    looks(v, "automation step", ["DHB.Bouton.Enregistrer"]);
    v = await js(`await click('[data-action="save"]'); await settle(600); return view();`, { id: id1 });
    ctx.expect(v.saved, "« Save »: saved");
    let etat = await hb("etat");
    const stored = etat.creations[BOLT];
    ctx.expect(stored?.recipes?.length === 2 && stored.from === "fire-bolt" && stored.uuid === boltUuid,
      `stored: two automations, made from fire-bolt (${JSON.stringify({ recipes: stored?.recipes?.map(r => r.type), from: stored?.from })})`);
    ctx.expect(etat.enregistre.includes(BOLT), "registered with DAS · Core");
    let seen = await hb("moteur", { uuid: boltUuid });
    const triggers = seen?.entry?.triggers ?? [];
    ctx.expect(triggers.some(t => t.on === "preDamageRoll" && t.do.some(s => (s.type === "damage") && (s.formula === "1d6") && (s.damageType === "cold")))
      && triggers.some(t => t.on === "preAttackRoll" && t.do.some(s => s.type === "advantage")), `DAS · Core reads +1d6 cold and Advantage (${JSON.stringify(triggers.map(t => t.on))})`);
    await hb("fermer");

    // --- 2. A feat from nothing ----------------------------------------------------------------------------------------------------
    const id2 = await js(`const a = await game.modules.get("darsh-homebrew").api.open(); return a?.id ?? null;`);
    v = await js(`await settle(); await click('[data-action="next"]'); return view();`, { id: id2 });
    ctx.expect(v.step === "nature", `without a model, « Next » asks for the nature (${v.step})`);
    looks(v, "nature step");
    v = await js(`await change('input[data-state="nature"][value="feat"]', true); await click('[data-action="next"]');
      await change('[data-state="name"]', "Scenario Ember Hide"); return view();`, { id: id2 });
    ctx.expect(v.step === "identity" && v.identifier === HIDE, `identity step, identifier ${v.identifier}`);
    v = await js(`await click('[data-action="createItem"]');
      for ( let i = 0; (i < 60) && (app()?.draft?.step !== "native"); i++ ) await sleep(100);
      await settle();
      const item = app()?.draft?.itemUuid ? await fromUuid(app().draft.itemUuid) : null;
      await click('[data-action="next"]');
      await click('[data-action="addRecipe"][data-type="retaliation"]');
      await change('[data-recipe="0"][data-field="formula"]', "1d4");
      await change('[data-recipe="0"][data-field="damageType"]', "fire");
      const before = view();
      await click('[data-action="save"]'); await settle(600);
      return { ...view(), before, item: item ? { type: item.type, subtype: item.system.type?.value ?? null, activities: item.system.activities?.size ?? 0 } : null };`, { id: id2 });
    ctx.expect(v.item?.type === "feat" && v.item.subtype === "feat" && v.item.activities === 0, `a feat with no activity (${JSON.stringify(v.item)})`);
    looks(v.before, "automation step of the feat");
    etat = await hb("etat");
    const hideUuid = etat.creations[HIDE]?.uuid;
    ctx.expect(etat.creations[HIDE]?.recipes?.[0]?.type === "retaliation" && !etat.creations[HIDE].from && etat.enregistre.includes(HIDE),
      `stored and registered, no model (${JSON.stringify(etat.creations[HIDE]?.recipes)})`);
    seen = await hb("moteur", { uuid: hideUuid });
    ctx.expect((seen?.entry?.triggers ?? []).some(t => (t.on === "isHit") && t.do.some(s => (s.type === "damage") && (s.to === "source") && (s.damageType === "fire"))),
      `DAS · Core reads « whoever hits the bearer takes 1d4 fire » (${JSON.stringify(seen?.entry)})`);
    await hb("fermer");

    // --- 3. In a fight -------------------------------------------------------------------------------------------------------------
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const fighter = await ctx.token("Guerrier");
    const zhp0 = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, zhp0));
    const fhp0 = await ctx.hp(fighter);
    ctx.restore(() => ctx.setHp(fighter, fhp0));
    const atCost = (await ctx.engine("setting", { key: "successAtCost" }))?.now ?? false;
    ctx.restore(() => ctx.engine("setting", { key: "successAtCost", value: atCost }));
    await ctx.engine("setting", { key: "successAtCost", value: false });
    const boltId = await ctx.ensureItem(mage, boltUuid);
    // Nothing else may weigh on the d20: the Wizard stands 30 ft from the Zombie (no hostile within 5 ft of a ranged attack).
    const grid0 = await ctx.gridSize();
    const mpos = await ctx.position(mage);
    const zpos0 = await ctx.position(zombi);
    ctx.restore(() => ctx.call("move-token", { tokenId: mage.id, x: mpos.x, y: mpos.y, elevation: mpos.elevation }).catch(() => {}));
    await ctx.call("move-token", { tokenId: mage.id, x: zpos0.x - (6 * grid0), y: zpos0.y, elevation: zpos0.elevation });
    await pause(600);
    const statusesOf = async t => (await ctx.effects(t)).flatMap(e => e.disabled ? [] : (e.statuses ?? []));
    ctx.log(`before the cast: Wizard ${JSON.stringify(await statusesOf(mage))}, Zombie ${JSON.stringify(await statusesOf(zombi))}`);
    /** The Wizard casts the variant at the Zombie, the d20s forced to `face`; the attack's formula and the damage card's bonuses. */
    const cast = async () => {
      await ctx.setHp(zombi, zhp0);
      await ctx.engine("rigD20", { face: 15, count: 2 });
      const since = await ctx.lastMessageId();
      const u = await ctx.use({ tokenId: mage.id, itemId: boltId, activityType: "attack", targetTokenIds: [zombi.id] });
      const r = await ctx.settle(u.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
      await pause(1500);
      const msgs = await ctx.messagesSince(since);
      const damage = msgs.find(m => m.type === "damage");
      const attack = msgs.find(m => m.type === "attack");
      ctx.log(`attack roll: ${attack?.rolls?.[0]?.formula} — options ${JSON.stringify(attack?.rolls?.[0]?.options ?? {}).slice(0, 300)}`);
      return { hit: r?.targets?.find(t => t.name === "Zombi")?.hit === true, formula: attack?.rolls?.[0]?.formula ?? "",
        bonuses: (damage?.flags?.[MODULE_ID]?.bonuses ?? []).map(b => `${b.formula} ${b.damageType}`),
        rolled: (damage?.rolls ?? []).map(x => x.formula).join(" | ") };
    };
    let shot = await cast();
    ctx.expect(shot.hit, "the variant hits the Zombie (d20 forced)");
    ctx.expect(/kh|adv/.test(shot.formula), `rolled with Advantage (${shot.formula})`);
    ctx.expect(shot.bonuses.includes("1d6 cold") || /1d6.*cold|cold.*1d6/.test(shot.rolled), `+1d6 cold on its damage (${shot.bonuses.join(", ")} — ${shot.rolled})`);

    // The feat: the Zombie hits the Fighter in melee and takes fire.
    await ctx.ensureItem(fighter, hideUuid);
    const fpos = await ctx.position(fighter);
    const zpos = await ctx.position(zombi);
    ctx.restore(() => ctx.call("move-token", { tokenId: zombi.id, x: zpos.x, y: zpos.y, elevation: zpos.elevation }).catch(() => {}));
    const grid = await ctx.gridSize();
    await ctx.call("move-token", { tokenId: zombi.id, x: fpos.x, y: fpos.y - grid, elevation: fpos.elevation });
    await pause(800);
    const { data: ztok } = await ctx.call("get-scene-object", { type: "Token", objectId: zombi.id });
    const slam = ((await ctx.call("get-actor", { actorId: ztok.actorId })).items ?? [])
      .find(i => Object.values(i.system?.activities ?? {}).some(a => a.type === "attack"));
    if ( ctx.expect(!!slam, `the Zombie has a melee attack (${slam?.name})`) ) {
      let burnt = null;
      for ( let i = 0; (i < 4) && !burnt; i++ ) {
        await ctx.setHp(zombi, zhp0);
        await ctx.setHp(fighter, fhp0);
        await ctx.engine("rigD20", { face: 19, count: 1 });
        const since = await ctx.lastMessageId();
        const u = await ctx.use({ tokenId: zombi.id, itemId: slam._id, activityType: "attack", targetTokenIds: [fighter.id] });
        const r = await ctx.settle(u.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
        if ( r?.targets?.find(t => t.name === "Guerrier")?.hit !== true ) continue;
        await pause(2500);
        // DAS · Core posts a riposte as its own card, flagged with the item it comes from (as its own `riposte` scenario reads it).
        const card = (await ctx.messagesSince(since)).find(m => m.flags?.[MODULE_ID]?.retaliation?.item === HIDE);
        burnt = { hp: await ctx.hp(zombi), card, logged: (r.log ?? []).some(l => l.kind === "retaliation") };
      }
      ctx.expect(!!burnt, "the Zombie hits the Fighter in melee (d20 forced)");
      if ( burnt ) {
        ctx.expect(!!burnt.card, `the riposte card of « Scenario Ember Hide » follows the hit (${JSON.stringify(burnt.card?.flags?.[MODULE_ID]?.retaliation ?? null)})`);
        ctx.expect(burnt.logged, "the riposte is logged in the attack's resolution");
        ctx.expect(burnt.hp < zhp0, `the Zombie takes it: ${zhp0} → ${burnt.hp} HP`);
      }
    }

    // --- 4. Edited and saved again --------------------------------------------------------------------------------------------------
    const id3 = await js(`const a = await game.modules.get("darsh-homebrew").api.open(args.identifier); return a?.id ?? null;`, { identifier: BOLT });
    v = await js(`await settle(); return view();`, { id: id3 });
    ctx.expect(v.step === "automation" && v.recipes?.length === 2, `reopened on its automation step with its two automations (${v.step})`);
    v = await js(`await change('[data-recipe="0"][data-field="formula"]', "2d6");
      await click('[data-action="removeRecipe"][data-recipe="1"]');
      await click('[data-action="save"]'); await settle(600); return view();`, { id: id3 });
    ctx.expect(v.saved && v.recipes?.length === 1, "changed and saved again");
    etat = await hb("etat");
    ctx.expect(etat.creations[BOLT]?.recipes?.length === 1 && etat.creations[BOLT].recipes[0].values.formula === "2d6", `stored: one automation, 2d6 (${JSON.stringify(etat.creations[BOLT]?.recipes)})`);
    await hb("fermer");
    await pause(500);
    shot = await cast();
    ctx.expect(shot.hit, "cast again: it hits");
    ctx.expect(!/kh|adv/.test(shot.formula), `no Advantage any more (${shot.formula})`);
    ctx.expect(shot.bonuses.includes("2d6 cold") || /2d6.*cold|cold.*2d6/.test(shot.rolled), `+2d6 cold now (${shot.bonuses.join(", ")} — ${shot.rolled})`);

    const errors = (await ctx.clientErrors()).filter(e => /darsh-homebrew/.test(`${e.message ?? e.text ?? ""} ${e.stack ?? ""}`));
    ctx.expect(!errors.length, `no console error from the workshop${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
