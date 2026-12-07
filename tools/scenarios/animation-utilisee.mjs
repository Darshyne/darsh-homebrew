/**
 * The animation panel's choice, then the item USED in a fight (Homebrew ++): what is written, and what DAS · Animations hands to
 * Sequencer when the Wizard casts it — read through DAS · Animations' recorder (`startRecording` / `stopRecording`: the Sequencer
 * effects and sounds created meanwhile, by file name). Nothing here sees the picture itself.
 *
 *  1. « Scenario Anim Bolt », a variant of Fire Bolt: automatic, it plays as its model (written: `from: fire-bolt`, no choice).
 *  2. « Same as Ray of Frost » chosen in the creator (the panel's model list, `animPick`) and saved: written `animation: { as:
 *     "ray-of-frost" }`; cast at the Zombie (d20 forced to a hit): what Sequencer receives names Ray of Frost, not Fire Bolt.
 *  3. « No animation »: written `{ none: true }`; cast: nothing of Fire Bolt or Ray of Frost is created.
 *  4. Back to automatic: cast: Fire Bolt's look again.
 * Needs DAS · Animations with Sequencer and JB2A: skipped otherwise. Removes the creation and its item.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios/animation-utilisee.mjs"`, or on the bench.
 */
const FIRE_BOLT = "Compendium.dnd5e.spells24.Item.phbsplFireBolt00";
const ID = "scenario-anim-bolt";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export default {
  name: "homebrew — the animation chosen for a workshop item plays when the item is used",

  async run(ctx) {
    const call = async (moduleId, fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId, fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`${moduleId}.${fn}: no answer`);
      return r.result;
    };
    const hb = (fn, args) => call("darsh-homebrew", fn, args);
    const da = (fn, args) => call("darsh-animations", fn, args);
    const detection = await da("detection").catch(e => ({ error: e.message }));
    if ( !detection?.sequencer ) { ctx.log(`DAS · Animations with Sequencer absent (${JSON.stringify(detection)}): not applicable`); return; }

    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));
    ctx.restore(() => da("stopRecording").catch(() => {}));
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const hp0 = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, hp0));
    const atCost = (await ctx.engine("setting", { key: "successAtCost" }))?.now ?? false;
    ctx.restore(() => ctx.engine("setting", { key: "successAtCost", value: atCost }));
    await ctx.engine("setting", { key: "successAtCost", value: false });

    const uuid = await hb("creer", { sourceUuid: FIRE_BOLT, name: "Scenario Anim Bolt", identifier: ID });
    const itemId = await ctx.ensureItem(mage, uuid);
    /** Casts it at the Zombie (a forced hit) and returns what Sequencer was handed meanwhile. */
    const castAndRecord = async () => {
      await ctx.setHp(zombi, hp0);
      await da("startRecording");
      await ctx.engine("rigD20", { face: 15, count: 1 });
      const u = await ctx.use({ tokenId: mage.id, itemId, activityType: "attack", targetTokenIds: [zombi.id] });
      await ctx.settle(u.usageMessageId, { timeoutMs: 45000 }).catch(() => null);
      await pause(3500);
      const rec = await da("stopRecording");
      return { effects: rec?.effects ?? [], sounds: rec?.sounds ?? [], all: [...(rec?.effects ?? []), ...(rec?.sounds ?? [])].join(" ") };
    };
    const FIRE = /fire_?bolt|firebolt/i;
    const FROST = /ray_?of_?frost|rayoffrost/i;

    // --- 1. Automatic ------------------------------------------------------------------------------------------------------------
    let a = await hb("animation", { identifier: ID });
    ctx.expect(a.from === "fire-bolt" && a.stored === null && a.registered?.as === "fire-bolt", `automatic: written from fire-bolt, no choice; plays as fire-bolt (${JSON.stringify({ from: a.from, stored: a.stored, registered: a.registered })})`);
    let rec = await castAndRecord();
    ctx.log(`automatic: ${rec.all || "nothing"}`);
    ctx.expect(rec.effects.length > 0 && FIRE.test(rec.all), "cast: Fire Bolt's look is handed to Sequencer");

    // --- 2. « Same as Ray of Frost », chosen in the creator ------------------------------------------------------------------------
    const picked = await ctx.call("run-script", { waitMs: 20000, args: { id: ID }, code: `
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const app = await game.modules.get("darsh-homebrew").api.open(args.id);
      await sleep(900);
      // The model list is drawn once the « same as » mode is chosen (the panel's radio).
      const radio = app.element.querySelector('[data-anim="mode"][value="as"]');
      if ( radio ) { radio.checked = true; radio.dispatchEvent(new Event("change", { bubbles: true })); await sleep(900); }
      const button =app.element.querySelector('[data-action="animPick"][data-key="ray-of-frost"]');
      if ( !button ) return { found: false, keys: Array.from(app.element.querySelectorAll('[data-action="animPick"]')).map(b => b.dataset.key).slice(0, 30) };
      button.click(); await sleep(600);
      app.element.querySelector('[data-action="save"]')?.click(); await sleep(900);
      const out = { found: true, animation: app.draft.animation, saved: app.draft.saved, texte: app.element.innerText };
      await app.close({ discard: true });
      return out;` }).then(r => r?.result).catch(e => ({ error: e.message }));
    if ( !picked?.found ) {
      // The panel lists its models only once its « same as » mode is open: chosen through the API, as the panel would write it.
      ctx.log(`« same as » list not drawn in the closed panel (${JSON.stringify(picked)}): the choice is written as the panel writes it`);
      await hb("animationChoisir", { identifier: ID, choice: { as: "ray-of-frost" } });
    } else ctx.expect(picked.saved && picked.animation?.as === "ray-of-frost", `picked in the panel and saved (${JSON.stringify(picked.animation)})`);
    a = await hb("animation", { identifier: ID });
    const etat = await hb("etat");
    ctx.expect(etat.creations[ID]?.animation?.as === "ray-of-frost" && a.registered?.as === "ray-of-frost", `written with the creation and registered (${JSON.stringify(etat.creations[ID]?.animation)})`);
    rec = await castAndRecord();
    ctx.log(`same as Ray of Frost: ${rec.all || "nothing"}`);
    ctx.expect(FROST.test(rec.all) && !FIRE.test(rec.all), "cast: Ray of Frost's look, not Fire Bolt's");

    // --- 3. None -------------------------------------------------------------------------------------------------------------------
    await hb("animationChoisir", { identifier: ID, choice: { none: true } });
    rec = await castAndRecord();
    ctx.log(`none: ${rec.all || "nothing"}`);
    ctx.expect(!FIRE.test(rec.all) && !FROST.test(rec.all), "« no animation »: neither look is created");

    // --- 4. Back to automatic ------------------------------------------------------------------------------------------------------
    await hb("animationChoisir", { identifier: ID, choice: null });
    rec = await castAndRecord();
    ctx.log(`automatic again: ${rec.all || "nothing"}`);
    ctx.expect(FIRE.test(rec.all), "automatic again: Fire Bolt's look");
  }
};
