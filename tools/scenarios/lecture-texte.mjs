/**
 * A draft read from an item's text, end to end (Homebrew ++ lot 4) — SRD 5.2 only:
 *  - Thunderwave (dnd5e's SRD pack) is copied under a new identifier, `ember-wave`, WITHOUT any rule: the engine knows the push of
 *    `thunderwave`, not of this copy — the verdict says "data";
 *  - `api.mcp.lire` reads its text: the push on a failed save is proposed, read word for word; the save, the damage and the half
 *    damage are data the item already carries (no rule proposed for them: the false-positive guard);
 *  - `api.mcp.brouillonEnregistrer` saves the ticked proposals, with the fingerprint of the text;
 *  - the Wizard casts the copy, then the original, on the Zombie: on a failed save, the same push (10 ft) for both;
 *  - the description changes: the creation is flagged "its source text changed", and nothing is read again by itself.
 *
 * Needs an engine with `api.content.reading`: skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "ember-wave";
const THUNDERWAVE = "Compendium.dnd5e.spells24.Item.phbsplThunderwav";

export default {
  name: "homebrew — a draft read from an item's text (SRD Thunderwave copied without rule, read, saved, cast like the original)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 10000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const etat = await hb("etat");
    if ( !(await hb("lire", { uuid: THUNDERWAVE }).catch(() => null)) ) { ctx.log("no text reader (this Homebrew, or this engine): not applicable"); return; }

    // --- The copy, with no rule ----------------------------------------------------------------------------------------
    await hb("retirer", { identifier: ID, deleteItem: true });
    const uuid = await hb("creer", { sourceUuid: THUNDERWAVE, name: "Ember Wave", identifier: ID, base: null });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));
    ctx.expect(!!etat.pack && !!uuid, `the copy is in the Homebrew compendium (${uuid})`);
    const before = await hb("moteur", { uuid });
    ctx.expect(before?.identifier === ID && !(before?.entry?.triggers ?? []).length, `the engine reads no rule for "${before?.identifier}" (${JSON.stringify(before?.entry)})`);

    // --- Its text, read ------------------------------------------------------------------------------------------------
    const read = await hb("lire", { uuid });
    if ( !read ) { ctx.log("this engine cannot read texts (api.content.reading): not applicable"); return; }
    const { draft } = read;
    const push = draft.proposals.find(p => p.type === "forcedMove");
    ctx.expect(push?.state === "read" && push.checked === true, `the push is proposed, read word for word (${JSON.stringify(push?.values)}, ${push?.state})`);
    ctx.expect(push?.values?.on === "failedSave" && push.values.mode === "push" && push.values.distance === 10 && push.values.units === "ft", "on a failed save, pushed 10 ft");
    ctx.expect((push?.fragments ?? []).some(f => /pushed 10 feet away from you/.test(f)), `with the fragment it was read from (« ${push?.fragments?.[0]} »)`);
    ctx.expect(draft.proposals.every(p => p.type !== "outcomeStatus"), "no condition proposed: the text gives none");
    const native = draft.native.filter(n => ["save", "damage", "saveHalf", "area"].includes(n.kind));
    ctx.expect(native.length >= 3 && native.every(n => n.onItem), `the save, the damage and the half damage are the item's own data, nothing proposed for them (${native.map(n => `${n.kind}:${n.onItem}`).join(", ")})`);
    ctx.expect(draft.language.read === "en" && draft.language.rulesRead === true && /^t1:/.test(draft.fingerprint), `language ${draft.language.read}, markup ${draft.markup.join("+")}, fingerprint ${draft.fingerprint}`);
    ctx.expect(read.status === "partial", `derived reading: partly automated — data resolves the save, the text asks for a push (${read.status})`);

    // --- The draft in the creator: shown, not saved --------------------------------------------------------------------
    const window = await hb("brouillonFenetre", { identifier: ID });
    ctx.expect(/pushed 10 feet away from you/.test(window.texte ?? ""), "the creator shows the fragment beside the proposal");
    ctx.expect((window.recettes ?? []).some(r => r.type === "forcedMove"), `the ticked proposal is set as a recipe in the window (${JSON.stringify(window.recettes)})`);
    const unsaved = (await hb("etat")).creations[ID];
    ctx.expect(!(unsaved?.recipes ?? []).length && !unsaved?.source, "nothing is saved until the GM saves");
    await hb("fermer");

    // --- Saved ---------------------------------------------------------------------------------------------------------
    const saved = await hb("brouillonEnregistrer", { identifier: ID });
    ctx.expect(saved.saved === true, `draft saved (${(saved.problems ?? []).join("; ")})`);
    const stored = (await hb("etat")).creations[ID];
    ctx.expect(stored?.recipes?.length === 1 && stored.recipes[0].type === "forcedMove", `one recipe stored (${JSON.stringify(stored?.recipes)})`);
    ctx.expect(stored?.source?.fingerprint === draft.fingerprint && stored.source.language === "en", `with the fingerprint of its text (${JSON.stringify(stored?.source)})`);
    const seen = await hb("moteur", { uuid });
    const steps = (seen?.entry?.triggers ?? []).flatMap(t => t.do.map(s => s.type));
    ctx.expect(steps.includes("move"), `the engine now reads the push for "${seen?.identifier}" (${steps.join(", ")})`);
    const again = await hb("lire", { uuid });
    ctx.expect(again.draft.proposals.find(p => p.type === "forcedMove")?.reason === "rules", "read again: the push is now 'already done' by a rule, and unticked");

    // --- In combat: the copy, then the original ------------------------------------------------------------------------
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    await ctx.ensureItem(mage, uuid, { system: { method: "atwill" } });
    await ctx.ensureItem(mage, THUNDERWAVE, { system: { method: "atwill" } });
    const hp0 = await ctx.hp(zombi);
    const home = await ctx.position(zombi);
    const magePos = await ctx.position(mage);
    const grid = await ctx.gridSize();
    ctx.restore(() => ctx.setHp(zombi, hp0));
    ctx.restore(() => ctx.call("move-token", { tokenId: zombi.id, x: home.x, y: home.y, elevation: home.elevation }).catch(() => {}));
    const pos0 = { x: magePos.x, y: magePos.y + 2 * grid, elevation: magePos.elevation };

    const castUntilFailed = async identifier => {
      for ( let i = 0; i < 20; i++ ) {
        await ctx.setHp(zombi, hp0);
        await ctx.call("move-token", { tokenId: zombi.id, x: pos0.x, y: pos0.y, elevation: pos0.elevation });
        const box = await ctx.box(zombi);
        const used = await ctx.use({ tokenId: mage.id, identifier, activityType: "save", area: { shape: "rectangle", ...box } });
        if ( used.regionId ) ctx.restore(() => ctx.call("delete-scene-object", { type: "Region", objectId: used.regionId }).catch(() => {}));
        const r = await ctx.settle(used.usageMessageId);
        const target = r.targets.find(t => t.name === "Zombi");
        if ( !target?.save ) return { error: `the Zombie is not a target of the area (${r.targets.map(t => t.name).join(", ")})` };
        if ( target.save.success ) continue;
        await new Promise(res => setTimeout(res, 1500));   // the move follows the application
        const pos = await ctx.position(zombi);
        return { moved: Math.round(Math.hypot(pos.x - pos0.x, pos.y - pos0.y) / grid), steps: r.plan.steps.map(s => s.type), applied: target.damage?.applied ?? 0 };
      }
      return { error: "no failed save in 20 casts" };
    };
    const copy = await castUntilFailed(ID);
    if ( copy.error ) { ctx.expect(false, `copy: ${copy.error}`); return; }
    const original = await castUntilFailed("thunderwave");
    if ( original.error ) { ctx.expect(false, `original: ${original.error}`); return; }
    ctx.expect(copy.steps.includes("move") && copy.moved === 2, `the copy, failed save: pushed ${copy.moved} square(s) (expected 2 = 10 ft), plan ${JSON.stringify(copy.steps)}`);
    ctx.expect(original.moved === copy.moved, `the original, failed save: pushed ${original.moved} square(s) — the same`);
    ctx.expect(copy.applied > 0 && original.applied > 0, `damage applied by both (${copy.applied}, ${original.applied})`);

    // --- The text changes: flagged, not re-read ------------------------------------------------------------------------
    ctx.expect((await hb("texteChange", { identifier: ID })) === false, "the text has not changed: no flag");
    await ctx.call("run-script", { code: `const item = await fromUuid(${JSON.stringify(uuid)});
      await item.update({ "system.description.value": item.system.description.value.replace("10 feet away", "20 feet away") });` });
    ctx.expect((await hb("texteChange", { identifier: ID })) === true, "the description changed: the creation is flagged 'its source text changed'");
    const kept = (await hb("etat")).creations[ID];
    ctx.expect(kept.recipes[0].values.distance === 10 && kept.source.fingerprint === draft.fingerprint, "and nothing was read again by itself: the saved recipe is unchanged");
    const flagged = await hb("ouvrir", { identifier: ID });
    ctx.expect(/has changed|a changé/.test(flagged.texte ?? ""), "the creator says so when the creation is reopened");
    const reread = await hb("lire", { uuid });
    ctx.expect(reread.draft.proposals.some(p => p.type === "forcedMove" && p.values.distance === 20 && p.state === "read"), "read again on demand: the new distance is proposed");
  }
};
