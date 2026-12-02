/**
 * Animation and sound of the workshop's objects, through DAS · Animations (SPEC « Animations et sons »). Read without eyes: what DAS ·
 * Animations has registered for the object and what it says it would play (`describe`), and what a preview actually starts (its
 * result names the animation and the sounds handed to Sequencer).
 *  1. a variant made from Fire Bolt plays as Fire Bolt, with nothing to do (inherited from its model);
 *  2. « same as » Ray of Frost: the choice is registered and described as Ray of Frost;
 *  3. « none »: nothing plays, and a preview plays nothing;
 *  4. a creation from nothing with an Advanced recipe (installed names, volume): registered as given; its preview plays them;
 *  5. back to automatic: the inherited look again;
 *  6. a pack's `animations` is imported and registered under the pack's source.
 * Needs DAS · Animations active with JB2A (free or Premium), PSFX and Sequencer; skipped otherwise. A token « Magicien » on the scene.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios"`, or on the bench.
 */
const FIRE_BOLT = "Compendium.dnd-players-handbook.spells.phbsplFireBolt00";
const VARIANT = "trait-essai-anim-das";
const BLANK = "eclat-essai-anim-das";
const PACK_ID = "essai-anim-das";
const PACK_ITEM = "souffle-essai-anim-das";

export default {
  name: "homebrew — animation et son par DAS · Animations : hérité, « comme », aucune, avancé, pack",

  async run(ctx) {
    const call = async (moduleId, fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId, fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`${moduleId}.${fn}: no answer`);
      return r.result;
    };
    const hb = (fn, args) => call("darsh-homebrew", fn, args);
    const da = (fn, args) => call("darsh-animations", fn, args);

    const detection = await da("detection").catch(e => ({ error: e.message }));
    if ( !detection?.sequencer ) return ctx.expect(false, `DAS · Animations active with Sequencer (${JSON.stringify(detection)})`);

    const cleanup = async () => {
      for ( const id of [VARIANT, BLANK] ) await hb("retirer", { identifier: id, deleteItem: true });
      await hb("paquetRetirer", { id: PACK_ID, deleteItems: true }).catch(() => null);
    };
    await cleanup();
    ctx.restore(cleanup);
    const mage = await ctx.token("Magicien");

    // --- 1. Inherited ------------------------------------------------------------------------------------------------------
    await hb("creer", { sourceUuid: FIRE_BOLT, name: "Trait d'essai", identifier: VARIANT });
    let a = await hb("animation", { identifier: VARIANT });
    ctx.expect(a.from === "fire-bolt", `the creation keeps its model's identifier (${a.from})`);
    ctx.expect(a.registered?.as === "fire-bolt", `DAS · Animations has « plays as fire-bolt » (${JSON.stringify(a.registered)})`);
    ctx.expect(a.described?.playsAs === "fire-bolt" && /^spell:firebolt/.test(a.described?.family ?? ""),
      `described as Fire Bolt's look (${JSON.stringify(a.described)})`);
    let p = await hb("animationApercu", { identifier: VARIANT });
    ctx.expect(/fire_bolt/.test(p?.played ?? "") && (p?.sounds?.length ?? 0) > 0, `the preview plays Fire Bolt with a sound (${JSON.stringify(p)})`);

    // --- 2. « Same as » ----------------------------------------------------------------------------------------------------
    let saved = await hb("animationChoisir", { identifier: VARIANT, choice: { as: "ray-of-frost" } });
    ctx.expect(saved.saved, "choice saved");
    a = await hb("animation", { identifier: VARIANT });
    ctx.expect(a.registered?.as === "ray-of-frost" && /^spell:rayoffrost/.test(a.described?.family ?? ""),
      `registered and described as Ray of Frost (${a.described?.family})`);

    // --- 3. None -----------------------------------------------------------------------------------------------------------
    await hb("animationChoisir", { identifier: VARIANT, choice: { none: true } });
    a = await hb("animation", { identifier: VARIANT });
    ctx.expect(a.registered?.none === true && a.described?.by === "none", `none registered and described (${JSON.stringify(a.described)})`);
    p = await hb("animationApercu", { identifier: VARIANT });
    ctx.expect(!p?.played && /no animation/.test(p?.skipped ?? ""), `nothing plays (${JSON.stringify(p)})`);

    // --- 4. Advanced recipe on a creation from nothing ----------------------------------------------------------------------
    await hb("creer", { nature: "spell", name: "Éclat d'essai", identifier: BLANK });
    a = await hb("animation", { identifier: BLANK });
    ctx.expect(!a.from && !a.registered, "a creation from nothing has no choice: DAS · Animations' default");
    const recipe = { play: { kind: "self", animation: "jb2a.static_electricity.01.blue", sound: "psfx.cantrips.thunderclap.v1", volume: 0.5 },
      bearer: { animation: "jb2a.thunderwave.center.blue", sound: "psfx.cantrips.thunderclap.v1" } };
    saved = await hb("animationChoisir", { identifier: BLANK, choice: recipe });
    ctx.expect(saved.saved, "advanced choice saved");
    a = await hb("animation", { identifier: BLANK });
    ctx.expect(a.registered?.play?.animation === recipe.play.animation && a.described?.bearer?.animation === recipe.bearer.animation,
      `registered as given (${JSON.stringify(a.registered)})`);
    p = await hb("animationApercu", { identifier: BLANK, choice: recipe });
    ctx.expect(/static_electricity/.test(p?.played ?? "") || /no target/.test(p?.skipped ?? ""), `the recipe's animation plays (${JSON.stringify(p)})`);
    const blankUuid = (await hb("etat")).creations?.[BLANK]?.uuid;
    const bearer = await da("playBearer", { item: blankUuid, token: mage.id, local: true });
    ctx.expect(/thunderwave/.test(bearer?.played ?? ""), `the bearer look plays on a creature (${JSON.stringify(bearer)})`);

    // --- 5. Back to automatic ------------------------------------------------------------------------------------------------
    await hb("animationChoisir", { identifier: VARIANT, choice: null });
    a = await hb("animation", { identifier: VARIANT });
    ctx.expect(a.stored === null && a.registered?.as === "fire-bolt", "automatic again: inherited from the model");

    // --- 6. A pack's animations ----------------------------------------------------------------------------------------------
    const pack = { format: "das-pack", formatVersion: 2, id: PACK_ID, title: "Essai animations", version: "1.0.0", contentVersion: 1,
      requires: { "dnd5e-combat": ">=0.200.0", modules: [] },
      rules: { [PACK_ITEM]: { triggers: [{ on: "preDamageRoll", if: { "activity.identifier": PACK_ITEM },
        do: [{ type: "damage", formula: "1d4", damageType: "thunder" }] }] } },
      animations: { [PACK_ITEM]: { as: "thunderwave" }, "not an id": { none: true } } };
    const summary = await hb("paquetApercu", { json: JSON.stringify(pack) });
    ctx.expect(summary.warnings?.some(w => w.code === "Animations"), "a bad animation is a warning, not a refusal");
    const imported = await hb("paquetImporter", { json: JSON.stringify(pack) });
    ctx.expect(imported.imported !== false, `pack imported (${JSON.stringify(imported.summary?.errors ?? [])})`);
    const choices = await da("itemChoices");
    ctx.expect(choices?.[PACK_ITEM]?.as === "thunderwave", `the pack's choice is registered (${JSON.stringify(choices?.[PACK_ITEM])})`);
  }
};
