/**
 * A creation stored in the format of the released Homebrew 0.4.0 still works with the next version (Homebrew ++).
 *
 * Released 0.4.0 kept, per creation, `{ uuid, name, recipes, base, keepBase, recipesVersion }` in the world setting
 * `darsh-homebrew.creations` — no `from`, `animation`, `source` or `creature` (those came with Homebrew ++). The item itself is
 * unchanged between the two versions. So:
 *
 *  1. « Scenario Legacy Bolt » (a Fire Bolt variant, +1d4 cold on its own damage) is made, then its record is rewritten to the
 *     released 0.4.0 shape exactly (the extra fields stripped), as a world upgraded from 0.4.0 holds it.
 *  2. Read back: still a creation, still registered with DAS · Core, the engine still reads its rule on the item.
 *  3. The library lists it as a valid row; the creator opens on it without raw lang keys and without a console error.
 *  4. In a fight: the Wizard casts it at the Zombie (d20 forced to a hit): the damage card carries +1d4 cold.
 *  5. Saved again from the next version (`automatiser`, +1d6 cold): still valid, still registered, and nothing invented for
 *     the missing fields (no `from` made up).
 * Packs written by released 0.4.0 (format 1) are covered by `paquet-alias.mjs`. Removes the creation and its item.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios/format-publie.mjs"`, or on the bench.
 */
const MODULE_ID = "dnd5e-combat";
const FIRE_BOLT = "Compendium.dnd5e.spells24.Item.phbsplFireBolt00";
const ID = "scenario-legacy-bolt";
const RAW_KEY = /\b(?:DHB|DND5ECOMBAT|DND5E)\.[A-Z][\w.]*/g;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export default {
  name: "homebrew — a creation stored in the released 0.4.0 format still opens, works and saves again",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const script = (code, args={}, waitMs=15000) => ctx.call("run-script", { code, args, waitMs }).then(r => r?.result);
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));

    // --- 1. Made, then stored as released 0.4.0 stored it --------------------------------------------------------------------
    const uuid = await hb("creer", { sourceUuid: FIRE_BOLT, name: "Scenario Legacy Bolt", identifier: ID });
    const first = await hb("automatiser", { identifier: ID, recipes: [{ type: "bonusDamage", values: { formula: "1d4", damageType: "cold", scope: "own" } }] });
    ctx.expect(first?.saved, "made with +1d4 cold");
    const legacy = await script(`
      const store = foundry.utils.deepClone(game.settings.get("darsh-homebrew", "creations"));
      const c = store.entries[args.id];
      if ( !c ) return { error: "no record" };
      const extra = Object.keys(c).filter(k => !["uuid", "name", "recipes", "base", "keepBase", "recipesVersion"].includes(k));
      store.entries[args.id] = { uuid: c.uuid, name: c.name, recipes: c.recipes, base: c.base, keepBase: c.keepBase, recipesVersion: 1 };
      await game.settings.set("darsh-homebrew", "creations", store);
      await new Promise(r => setTimeout(r, 1500));
      return { stripped: extra, now: Object.keys(game.settings.get("darsh-homebrew", "creations").entries[args.id] ?? {}) };`, { id: ID });
    ctx.log(`record rewritten to the released shape: stripped ${JSON.stringify(legacy?.stripped)}, now ${JSON.stringify(legacy?.now)}`);
    ctx.expect(!legacy?.error && legacy.now?.join() === "uuid,name,recipes,base,keepBase,recipesVersion", "the record has exactly the released 0.4.0 fields");

    // --- 2. Read back ----------------------------------------------------------------------------------------------------------
    let etat = await hb("etat");
    ctx.expect(!!etat.creations[ID] && etat.enregistre.includes(ID), "still a creation, still registered with DAS · Core");
    const seen = await hb("moteur", { uuid });
    ctx.expect(seen?.identifier === ID && (seen.entry?.triggers ?? []).some(t => t.do.some(s => (s.type === "damage") && (s.damageType === "cold"))),
      `DAS · Core reads its rule on the item (${seen?.identifier})`);
    const anim = await hb("animation", { identifier: ID }).catch(e => ({ error: e.message }));
    ctx.log(`animation of a released-format creation: ${JSON.stringify(anim)}`);
    ctx.expect(!anim?.error && !anim?.from && !anim?.stored, "no model or choice is made up for it (DAS · Animations' own default)");

    // --- 3. Library and creator ------------------------------------------------------------------------------------------------
    await ctx.clientErrors();
    const lib = await hb("bibliotheque");
    const row = lib.rows.find(r => r.key === `creation:${ID}`);
    ctx.expect(row?.kind === "spell" && row.state === "valid" && row.automations === 1, `the library: a valid spell, one automation (${JSON.stringify(row)})`);
    const win = await hb("bibliothequeFenetre", { query: "legacy bolt" });
    ctx.expect(win.visible?.includes(`creation:${ID}`), "the library window shows it");
    const ui = await script(`
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const app = await game.modules.get("darsh-homebrew").api.open(args.id); await sleep(1200);
      const out = { open: !!app?.rendered, step: app?.draft?.step ?? null, recipes: (app?.draft?.recipes ?? []).map(r => r.type), texte: app?.element?.innerText ?? "" };
      await app?.close({ discard: true });
      return out;`, { id: ID }, 20000);
    ctx.expect(ui?.open && ui.recipes?.includes("bonusDamage"), `the creator opens on it with its recipe (step ${ui?.step}, ${JSON.stringify(ui?.recipes)})`);
    const raw = [...new Set(`${win.texte ?? ""} ${ui?.texte ?? ""}`.match(RAW_KEY) ?? [])];
    ctx.expect(!raw.length, `library and creator: no translation key shown raw${raw.length ? ` (${raw.join(", ")})` : ""}`);
    await hb("fermer");

    // --- 4. In a fight ---------------------------------------------------------------------------------------------------------
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const hp0 = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, hp0));
    const atCost = (await ctx.engine("setting", { key: "successAtCost" }))?.now ?? false;
    ctx.restore(() => ctx.engine("setting", { key: "successAtCost", value: atCost }));
    await ctx.engine("setting", { key: "successAtCost", value: false });
    const itemId = await ctx.ensureItem(mage, uuid);
    let hit = null;
    for ( let i = 0; (i < 4) && !hit; i++ ) {
      await ctx.setHp(zombi, hp0);
      await ctx.engine("rigD20", { face: 15, count: 1 });
      const since = await ctx.lastMessageId();
      const u = await ctx.use({ tokenId: mage.id, itemId, activityType: "attack", targetTokenIds: [zombi.id] });
      const r = await ctx.settle(u.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
      if ( r?.targets?.[0]?.hit !== true ) continue;
      await pause(1500);
      const damage = (await ctx.messagesSince(since)).find(m => m.type === "damage");
      hit = { bonuses: (damage?.flags?.[MODULE_ID]?.bonuses ?? []).map(b => `${b.formula} ${b.damageType}`),
        rolled: (damage?.rolls ?? []).map(x => x.formula).join(" | ") };
    }
    ctx.expect(!!hit, "the Wizard's cast hits the Zombie (d20 forced)");
    if ( hit ) ctx.expect(hit.bonuses.includes("1d4 cold") || /cold/.test(hit.rolled), `+1d4 cold on the damage (${hit.bonuses.join(", ")} — ${hit.rolled})`);

    // --- 5. Saved again by the next version ------------------------------------------------------------------------------------
    const again = await hb("automatiser", { identifier: ID, recipes: [{ type: "bonusDamage", values: { formula: "1d6", damageType: "cold", scope: "own" } }] });
    ctx.expect(again?.saved, `saved again (${(again?.problems ?? []).join(" ; ")})`);
    etat = await hb("etat");
    const c = etat.creations[ID];
    ctx.expect(c?.uuid === uuid && c.recipes?.[0]?.values?.formula === "1d6" && etat.enregistre.includes(ID), "still the same item, new rule, registered");
    ctx.expect(!c?.from && !c?.creature, `nothing made up for the missing fields (${JSON.stringify(Object.keys(c ?? {}))})`);
    const seen2 = await hb("moteur", { uuid });
    ctx.expect((seen2?.entry?.triggers ?? []).some(t => t.do.some(s => (s.type === "damage") && (s.formula === "1d6"))), "DAS · Core reads the new rule");
    const errors = (await ctx.clientErrors()).filter(e => /darsh-homebrew/.test(`${e.message ?? e.text ?? ""} ${e.stack ?? ""}`));
    ctx.expect(!errors.length, `no Homebrew error in the console (${errors.length})`);
  }
};
