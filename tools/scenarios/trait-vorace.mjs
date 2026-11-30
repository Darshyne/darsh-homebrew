/**
 * A creation made of the lot 6 recipes (2026-11-30), played in combat from end to end:
 *  - "Trait vorace", a variant of Fire Bolt made by `api.mcp.creer` under the identifier `trait-vorace`;
 *  - five recipes added by `api.mcp.automatiser`: a hit point cost (`hpCost`, 2 points that cannot be reduced), cover ignored by
 *    its attacks (`ignoreCover`), a reminder to the GM (`gmAlert`), half damage on a miss (`halfOnMiss`) and Advantage on saves
 *    against two conditions (`saveAdvantage`);
 *  - the engine reads the five rules under the new identifier;
 *  - the creator window, opened on the creation: the five automations are shown, the list of conditions is drawn as tick boxes
 *    with the two chosen ones ticked, and the catalogue search narrows the automations offered;
 *  - the Fighter (Guerrier) stands between the Sorcerer (Ensorceleur) and the Zombie: Half Cover against the Sorcerer's own Fire Bolt,
 *    none against the creation;
 *  - the Sorcerer casts it at the Zombie: 2 hit points paid, the cost card and the GM reminder posted.
 * The creation and its item are removed at the end; hit points and the Fighter's place are restored.
 *
 * Played by the Core's launcher, from the Core's repository: `node tools/scenario.mjs "<this repository>/tools/scenarios"`.
 */
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const ID = "trait-vorace";
const FIRE_BOLT = "Compendium.dnd-players-handbook.spells.phbsplFireBolt00";
const ENGINE = "dnd5e-combat";
const REMINDER = "Trait vorace: describe what the flame takes from its caster.";
const pause = ms => new Promise(res => setTimeout(res, ms));

export default {
  name: "homebrew — Trait vorace (HP cost + cover ignored + GM reminder + half damage on a miss)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const { tokens } = await ctx.scene();
    if ( !["Ensorceleur", "Zombi", "Guerrier"].every(n => tokens.some(t => t.name === n)) ) { ctx.log("Ensorceleur, Zombi or Guerrier missing: not applicable"); return; }
    const sorc = await ctx.token("Ensorceleur");
    const zombi = await ctx.token("Zombi");
    const guerrier = await ctx.token("Guerrier");

    // --- The creation --------------------------------------------------------------------------------------------------
    await hb("retirer", { identifier: ID, deleteItem: true });
    const uuid = await hb("creer", { sourceUuid: FIRE_BOLT, name: "Trait vorace", identifier: ID });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    const saved = await hb("automatiser", { identifier: ID, recipes: [
      { type: "hpCost", values: { formula: "2", damageType: "necrotic", irreducible: true } },
      { type: "ignoreCover", values: { roll: "attackRoll", cover: "anyPartial" } },
      { type: "gmAlert", values: { text: REMINDER } },
      { type: "halfOnMiss", values: {} },
      { type: "saveAdvantage", values: { statuses: ["charmed", "frightened"], magic: false } }
    ] });
    ctx.expect(saved.saved, `automation saved (${saved.problems.join(" ; ")})`);
    const seen = await hb("moteur", { uuid });
    const entry = seen?.entry ?? {};
    ctx.expect(seen?.identifier === ID, `the engine reads the item as "${seen?.identifier}"`);
    ctx.expect(entry.hpCost?.formula === "2" && entry.hpCost?.irreducible === true, `hpCost read by the engine (${JSON.stringify(entry.hpCost)})`);
    ctx.expect(entry.attackIgnoresCover === true, `attackIgnoresCover read by the engine (${entry.attackIgnoresCover})`);
    ctx.expect(entry.halfOnMiss === true, `halfOnMiss read by the engine (${entry.halfOnMiss})`);
    ctx.expect([entry.gmAlert].flat().some(a => a?.text === REMINDER), `gmAlert read by the engine (${JSON.stringify(entry.gmAlert)})`);

    ctx.expect(JSON.stringify(entry.saveAdvantage) === JSON.stringify(["charmed", "frightened"]), `saveAdvantage read by the engine (${JSON.stringify(entry.saveAdvantage)})`);

    // --- The window ------------------------------------------------------------------------------------------------------
    ctx.restore(() => hb("fermer").catch(() => {}));
    const opened = await hb("ouvrir", { identifier: ID });
    const recipeNames = (await hb("etat"))?.recettes ?? [];
    ctx.expect(recipeNames.length >= 31, `the creator offers the engine's ${recipeNames.length} automations (31 expected at least)`);
    const text = String(opened?.texte ?? "");
    ctx.expect(!/DND5ECOMBAT\.Recette\./.test(text), "every automation, field and value of the window has its label (no raw key shown)");
    const inputs = await hb("saisies");
    const boxes = (inputs ?? []).filter(i => (i.field === "statuses") && i.option);
    const ticked = boxes.filter(i => i.checked).map(i => i.option).sort();
    ctx.expect(boxes.length >= 10, `the conditions are drawn as tick boxes (${boxes.length})`);
    ctx.expect(JSON.stringify(ticked) === JSON.stringify(["charmed", "frightened"]), `the two chosen conditions are ticked (${ticked.join(", ")})`);
    ctx.expect((inputs ?? []).some(i => (i.field === "text") && (i.value === REMINDER)), "the GM reminder is shown in its text field");
    const all = await hb("chercher", { query: "" });
    const few = await hb("chercher", { query: "cover" });
    const none = await hb("chercher", { query: "zzzz" });
    ctx.expect((all ?? []).length >= 31, `catalogue search, nothing typed: every automation is offered (${(all ?? []).length})`);
    ctx.expect((few ?? []).includes("ignoreCover") && (few.length < 6), `"cover" narrows the catalogue (${(few ?? []).join(", ")})`);
    ctx.expect(Array.isArray(none) && !none.length, `"zzzz" leaves nothing (${(none ?? []).length})`);
    await hb("fermer");

    // --- Cover: kept against the Sorcerer's Fire Bolt, ignored by the creation -------------------------------------------
    const itemId = await ctx.ensureItem(sorc, uuid);
    const boltId = await ctx.itemId(sorc.id, "fire-bolt");
    const { coveringCell } = await import(pathToFileURL(resolve(process.cwd(), "tools/scenarios/abri.mjs")).href);
    const home = { x: guerrier.x, y: guerrier.y };
    ctx.restore(() => ctx.call("move-token", { tokenId: guerrier.id, x: home.x, y: home.y }).catch(() => {}));
    const cell = coveringCell({ sorc, zombi, guerrier, tokens, size: await ctx.gridSize() });
    if ( cell && boltId ) {
      await ctx.call("move-token", { tokenId: guerrier.id, x: cell.x, y: cell.y });
      await pause(800);
      const left = async id => (await ctx.engine("cover", { attackerId: sorc.id, targetId: zombi.id, itemId: id, effective: true }))?.degree ?? "none";
      const plain = await left(boltId);
      const ours = await left(itemId);
      ctx.expect(plain === "half", `Fire Bolt: the Fighter gives the Zombie Half Cover (${plain})`);
      ctx.expect(ours === "none", `Trait vorace: that cover is ignored (${ours})`);
      await ctx.call("move-token", { tokenId: guerrier.id, x: home.x, y: home.y });
      await pause(600);
    }
    else ctx.log("no free square where the Fighter would cover, or no Fire Bolt on the Sorcerer: cover not played");

    // --- In play: the cast costs 2 hit points, the GM is reminded --------------------------------------------------------
    const hpSorc = await ctx.hp(sorc);
    const hpZombi = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(sorc, hpSorc));
    ctx.restore(() => ctx.setHp(zombi, hpZombi));
    const since = await ctx.lastMessageId();
    const used = await ctx.use({ tokenId: sorc.id, itemId, activityType: "attack", targetTokenIds: [zombi.id] });
    await ctx.settle(used.usageMessageId);
    await pause(1500);
    const messages = await ctx.messagesSince(since);
    const lost = hpSorc - (await ctx.hp(sorc));
    ctx.expect(lost === 2, `the Sorcerer pays 2 hit points (lost ${lost})`);
    ctx.expect(messages.filter(m => m.flags?.[ENGINE]?.hpCost).length === 1, "the cost card is posted once");
    ctx.expect(messages.some(m => m.flags?.[ENGINE]?.gmAlert?.text === REMINDER), "the GM reminder is posted");
  }
};
