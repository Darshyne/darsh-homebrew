/**
 * Creation from a pasted text, end to end (Homebrew ++ lot 4) — an INVENTED spell, "Ember Lash":
 *  - `api.mcp.collerLire` reads the pasted text: header (level, school, casting time, range, components, duration), a Dexterity
 *    save, a 10-foot-radius Sphere, 3d6 Fire damage halved on a success, scaling with the slot; the review window shows it;
 *  - `api.mcp.collerCreer` creates the item in the Homebrew compendium: a spell dnd5e accepts, with one save activity whose id is
 *    16 characters, and the whole pasted body as its description;
 *  - its draft: the push and the Prone condition on a failed save are proposed, read word for word; "willingly moves" is listed
 *    as having no brick; `api.mcp.brouillonEnregistrer` saves the draft;
 *  - the Wizard casts it on the Zombie: on a failed save, pushed 10 ft, Prone, Fire damage applied;
 *  - "Frost Darts", invented, as a page prints a 2014 spell: its "At Higher Levels" paragraph (one more dart per slot level) is read
 *    as data, and the created spell's target count is dnd5e's own formula ("@item.level + 2").
 *
 * Needs an engine with `api.content.readText`: skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "ember-lash";
const TEXT = "Ember Lash\nLevel 1 Evocation (Wizard)\nCasting Time: Action\nRange: 60 feet\nComponents: V, S, M (a pinch of ash)\nDuration: Instantaneous\n"
  + "A lash of embers strikes each creature in a 10-foot-radius Sphere centered on a point within range. Each creature in the Sphere makes a Dexterity saving throw, "
  + "taking 3d6 Fire damage on a failed save or half as much damage on a successful one. On a failed save, a creature is also pushed 10 feet away from you and has the Prone condition. "
  + "A creature that willingly moves through the embers before the start of your next turn takes the damage again.\n"
  + "Using a Higher-Level Spell Slot. The damage increases by 1d6 for each spell slot level above 1.";
/** The same kind of invented spell, as a page prints a 2014 spell (header « level 1 - evocation », « At Higher Levels. When you cast … »). */
const ID_2014 = "frost-darts";
const TEXT_2014 = "Frost Darts\nlevel 1 - evocation\nCasting Time: 1 action\nRange: 120 feet\nComponents: V, S\nDuration: Instantaneous\n"
  + "You create three darts of rime. Each dart hits a creature of your choice that you can see within range. A dart deals 1d4 + 1 cold damage to its target.\n"
  + "At Higher Levels. When you cast this spell using a spell slot of 2nd level or higher, the spell creates one more dart for each slot level above 1st.";

export default {
  name: "homebrew — creation from a pasted text (an invented spell read, reviewed, created, drafted, saved, cast)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT }).catch(() => undefined);
    if ( !read ) { ctx.log("no text reader (this Homebrew, or this engine): not applicable"); return; }
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));

    // --- The text, read --------------------------------------------------------------------------------------------------
    const f = read.fields;
    ctx.expect(read.nature === "spell" && f.nature === "spell" && f.name === "Ember Lash", `a spell named "${f.name}" (${read.nature})`);
    ctx.expect(f.level === 1 && f.school === "evo" && f.activation.type === "action" && f.range.units === "ft" && f.range.value === 60,
      `level ${f.level}, school ${f.school}, ${f.activation.type}, range ${f.range.value} ${f.range.units}`);
    ctx.expect(f.components.vocal && f.components.somatic && f.components.material && f.components.materials === "a pinch of ash" && f.duration.units === "inst" && !f.concentration,
      `components V S M (${f.components.materials}), duration ${f.duration.units}`);
    ctx.expect(f.activity.kind === "save" && f.activity.ability === "dex" && f.activity.onSave === "half" && f.activity.damage?.[0]?.formula === "3d6" && f.activity.damage[0].type === "fire",
      `a ${f.activity.ability} save, ${f.activity.damage?.[0]?.formula} ${f.activity.damage?.[0]?.type}, ${f.activity.onSave} on a success`);
    ctx.expect(f.area?.shape === "sphere" && f.area.size === 10 && f.scaling.mode === "slot" && f.scaling.formula === "1d6", `a ${f.area?.size}-ft ${f.area?.shape}, +${f.scaling.formula} per slot level`);
    ctx.expect(["level", "school", "range", "activity", "area", "scaling"].every(k => read.marks[k] === "read") && read.marks.status === "guess", `marks: ${JSON.stringify(read.marks)}`);

    // --- The review screen -----------------------------------------------------------------------------------------------
    const review = await hb("collerFenetre", { text: TEXT });
    ctx.expect(review.step === "review" && /Ember Lash/.test(review.texte ?? ""), `the window is at its review screen (${review.step})`);
    ctx.expect(/willingly moves through the embers/.test(review.texte ?? "") && /A lash of embers strikes/.test(review.texte ?? ""), "it shows the whole pasted text");
    ctx.expect(/English|anglais/.test(review.texte ?? ""), "it says which language was read");
    await hb("fermer");

    // --- The item --------------------------------------------------------------------------------------------------------
    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    ctx.expect(!!created?.uuid && created.identifier === ID, `item created (${created?.uuid})`);
    const { data: item } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
    const activities = Object.values(item.system.activities ?? {});
    ctx.expect(item.type === "spell" && item.system.level === 1 && item.system.school === "evo" && item.system.range.units === "ft" && String(item.system.range.value) === "60",
      `dnd5e kept it: a level-${item.system.level} ${item.system.school} spell, range ${item.system.range.value} ${item.system.range.units}`);
    ctx.expect(["vocal", "somatic", "material"].every(p => (item.system.properties ?? []).includes(p)) && item.system.materials?.value === "a pinch of ash", `properties ${JSON.stringify(item.system.properties)}`);
    ctx.expect(item.system.target?.template?.type === "sphere" && String(item.system.target.template.size) === "10", `area: ${JSON.stringify(item.system.target?.template)}`);
    ctx.expect(activities.length === 1 && /^[A-Za-z0-9]{16}$/.test(activities[0]._id) && activities[0].type === "save", `one save activity, id ${activities[0]?._id}`);
    const part = activities[0]?.damage?.parts?.[0];
    ctx.expect([activities[0]?.save?.ability].flat().includes("dex") && activities[0]?.damage?.onSave === "half" && part?.number === 3 && Number(part?.denomination) === 6
      && [part?.types].flat().includes("fire") && part?.scaling?.mode === "whole", `save ${JSON.stringify(activities[0]?.save?.ability)}, damage ${JSON.stringify(part)}`);
    ctx.expect(/A lash of embers strikes/.test(item.system.description?.value ?? "") && /willingly moves/.test(item.system.description.value) && !/Casting Time/.test(item.system.description.value),
      "its description is the pasted body, whole, without the header");

    // --- A 2014 page: "At Higher Levels. When you cast this spell using a spell slot of 2nd level or higher, … one more dart" ----
    // Its scaling is data: one more target per slot level, from three darts — the target count dnd5e writes for its own Magic Missile.
    const read14 = await hb("collerLire", { text: TEXT_2014 });
    const s14 = read14.fields.scaling;
    ctx.expect(read14.fields.level === 1 && read14.fields.school === "evo" && s14.mode === "slot" && s14.what === "count" && s14.noun === "projectile" && s14.base === 3 && s14.above === 1
      && !(read14.notes ?? []).includes("upcastKept"), `2014 page: level ${read14.fields.level} ${read14.fields.school}, scaling ${JSON.stringify(s14)}, notes ${JSON.stringify(read14.notes)}`);
    const review14 = await hb("collerFenetre", { text: TEXT_2014 });
    ctx.expect(/3 projectile/.test(review14.texte ?? "") && !/not in the simple form|pas sous la forme simple/.test(review14.texte ?? ""), "the review screen shows the scaling, not the « kept as text » note");
    await hb("fermer");
    await hb("retirer", { identifier: ID_2014, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID_2014, deleteItem: true }));
    const created14 = await hb("collerCreer", { text: TEXT_2014, identifier: ID_2014 });
    const { data: item14 } = await ctx.call("get-compendium-entry", { uuid: created14.uuid });
    ctx.expect(item14.system.target?.affects?.count === "@item.level + 2", `target count ${JSON.stringify(item14.system.target?.affects?.count)} (expected "@item.level + 2")`);

    // --- Its draft, saved ------------------------------------------------------------------------------------------------
    const draftRead = await hb("lire", { uuid: created.uuid });
    const types = draftRead.draft.proposals.filter(p => p.checked).map(p => p.type).sort();
    ctx.expect(types.join() === "forcedMove,outcomeStatus", `ticked proposals: ${types.join(", ")}`);
    // "willingly moves" is never hidden: listed as having no brick, or — once the engine has one — proposed unticked (the text gives no
    // distance nor dice: the GM fills them in).
    const willing = draftRead.draft.gaps.some(g => g.kind === "willinglyMoves") || draftRead.draft.proposals.some(p => p.kinds.includes("willinglyMoves") && !p.checked);
    ctx.expect(willing, `"willingly moves" is listed (${JSON.stringify(draftRead.draft.gaps.map(g => g.kind))}, ${JSON.stringify(draftRead.draft.proposals.map(p => `${p.type}:${p.checked}`))})`);
    ctx.expect(draftRead.draft.fingerprint === read.fingerprint, "the item's text has the fingerprint of the pasted text");
    const window = await hb("brouillonFenetre", { identifier: ID });
    ctx.expect(/willingly moves/.test(window.texte ?? "") && (window.recettes ?? []).length === 2, "the creator shows the draft: two recipes set, the gap listed");
    await hb("fermer");
    const saved = await hb("brouillonEnregistrer", { identifier: ID });
    ctx.expect(saved.saved === true, `draft saved (${(saved.problems ?? []).join("; ")})`);
    const seen = await hb("moteur", { uuid: created.uuid });
    const steps = (seen?.entry?.triggers ?? []).flatMap(t => t.do.map(s => s.type));
    ctx.expect(seen?.identifier === ID && steps.includes("move") && steps.includes("status"), `the engine reads the push and the condition for "${seen?.identifier}" (${steps.join(", ")})`);

    // --- In combat -------------------------------------------------------------------------------------------------------
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    await ctx.ensureItem(mage, created.uuid, { system: { method: "atwill" } });
    const hp0 = await ctx.hp(zombi);
    const home = await ctx.position(zombi);
    const magePos = await ctx.position(mage);
    const grid = await ctx.gridSize();
    ctx.restore(() => ctx.setHp(zombi, hp0));
    ctx.restore(() => ctx.removeStatusEffects(zombi, "prone").catch(() => {}));
    ctx.restore(() => ctx.call("move-token", { tokenId: zombi.id, x: home.x, y: home.y, elevation: home.elevation }).catch(() => {}));
    const pos0 = { x: magePos.x, y: magePos.y + 2 * grid, elevation: magePos.elevation };
    let failed = null;
    for ( let i = 0; i < 20 && !failed; i++ ) {
      await ctx.setHp(zombi, hp0);
      await ctx.removeStatusEffects(zombi, "prone").catch(() => {});
      await ctx.call("move-token", { tokenId: zombi.id, x: pos0.x, y: pos0.y, elevation: pos0.elevation });
      const box = await ctx.box(zombi);
      const used = await ctx.use({ tokenId: mage.id, identifier: ID, activityType: "save", area: { shape: "rectangle", ...box } });
      if ( used.regionId ) ctx.restore(() => ctx.call("delete-scene-object", { type: "Region", objectId: used.regionId }).catch(() => {}));
      const r = await ctx.settle(used.usageMessageId);
      const target = r.targets.find(t => t.name === "Zombi");
      if ( !target?.save ) { ctx.expect(false, `the Zombie is not a target of the area (${r.targets.map(t => t.name).join(", ")})`); return; }
      if ( target.save.success ) continue;
      await new Promise(res => setTimeout(res, 1500));
      failed = { r, target };
    }
    if ( !failed ) { ctx.expect(false, "no failed save in 20 casts"); return; }
    const pos = await ctx.position(zombi);
    const moved = Math.round(Math.hypot(pos.x - pos0.x, pos.y - pos0.y) / grid);
    ctx.expect(moved === 2, `failed save: the Zombie was pushed ${moved} square(s) (expected 2 = 10 ft)`);
    const effects = await ctx.effects(zombi);
    ctx.expect(effects.some(e => (e.statuses ?? []).includes("prone")), `the Zombie is Prone (${effects.map(e => e.name).join(", ")})`);
    const damageTypes = (failed.r.damageRoll?.damages ?? []).map(d => d.type);
    ctx.expect((failed.target.damage?.applied ?? 0) > 0, `Fire damage applied (${failed.target.damage?.applied}, ${JSON.stringify(damageTypes)})`);
  }
};
