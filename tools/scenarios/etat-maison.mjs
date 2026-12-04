/**
 * A custom condition, end to end — synthetic, built here: no third-party data.
 *
 *  1. Created in the workshop: the condition window, summary step, on a draft "Glued (scenario)" that counts as Restrained and stops
 *     movement; "Save" writes it. A wrong identifier and an identifier dnd5e owns are refused before that.
 *  2. Applied the way the token HUD does: the Zombi carries it, counts as Restrained, and DAS · Core gives the Advantage to an attack
 *     against it. The library lists the condition with its bearer.
 *  3. Exported in a pack: format 3, the condition travels in the file.
 *  4. Deleted from the world, the effect taken off: nothing of it is left, as on a world that never had it. The pack is imported: the
 *     summary names the condition, DAS · Core declares it under the pack's source, and it works on the Zombi as before.
 *  5. The pack switched off: the condition is no longer offered. Removed: what creatures still carry is said by the library's count.
 * Removes the pack, the condition and its effects.
 *
 * Needs a DAS · Core that declares statuses (`api.statuses`): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "scenarioGlue";
const NAME = "Glued (scenario)";
const PACK = "scenario-conditions-pack";
const text = value => JSON.stringify(value);
const pause = (ms=500) => new Promise(done => setTimeout(done, ms));

export default {
  name: "homebrew — custom condition (created in the window, HUD, counts as Restrained, pack format 3 out and back in)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const script = async (code, args={}) => (await ctx.call("run-script", { waitMs: 8000, args, code }))?.result;
    const state = await hb("etats").catch(() => null);
    if ( !state?.supported ) { ctx.log("this workshop or this DAS · Core has no custom conditions: not applicable"); return; }
    const { tokens } = await ctx.scene();
    if ( !["Ensorceleur", "Zombi"].every(n => tokens.some(t => t.name === n)) ) { ctx.log("Ensorceleur or Zombi missing: not applicable"); return; }
    const sorc = await ctx.token("Ensorceleur");
    const zombi = await ctx.token("Zombi");
    const bolt = await ctx.itemId(sorc.id, "fire-bolt").catch(() => null);

    const strip = () => script(`const actor = canvas.tokens.get(args.id)?.actor;
      const ids = actor ? actor.effects.filter(e => e.statuses.has(args.status)).map(e => e.id) : [];
      if ( ids.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
      return ids.length;`, { id: zombi.id, status: ID });
    const cleanup = async () => {
      await hb("fermer");
      await strip();
      await hb("paquetRetirer", { id: PACK });
      await hb("etatRetirer", { identifier: ID });
    };
    await cleanup();
    ctx.restore(cleanup);

    /** Applies the condition as the token HUD does, and says what the Zombi is then. */
    const apply = active => script(`const token = canvas.tokens.get(args.id);
      const offered = Object.values(CONFIG.statusEffects).some(s => (s.id === args.status) && (s.hud !== false));
      if ( !offered ) return { offered };
      await token.actor.toggleStatusEffect(args.status, { active: args.active });
      await new Promise(r => setTimeout(r, 400));
      return { offered, statuses: [...token.actor.statuses], walk: token.actor.system.attributes.movement.walk,
        sheet: args.status in CONFIG.DND5E.conditionTypes };`, { id: zombi.id, status: ID, active });
    const advantage = async () => bolt ? ((await ctx.engine("attackReasons", { attackerId: sorc.id, targetId: zombi.id, itemId: bolt }))?.advantage ?? []) : null;
    const works = async label => {
      const on = await apply(true);
      ctx.expect(on.offered, `${label}: the token HUD offers the condition`);
      if ( !on.offered ) return;
      ctx.expect(on.statuses.includes(ID) && on.statuses.includes("restrained"), `${label}: the Zombi carries it and counts as Restrained (${on.statuses.join(", ")})`);
      ctx.expect(on.sheet && (on.walk === 0), `${label}: a real condition (sheet list), speed 0 (walk ${on.walk})`);
      const reasons = await advantage();
      if ( reasons ) ctx.expect(reasons.some(r => /restrained/i.test(r)), `${label}: DAS · Core gives the Advantage against it, as against a Restrained target (${text(reasons)})`);
      else ctx.log("the Sorcerer has no Fire Bolt: the attack is not checked");
    };

    // --- 1. Created in the workshop ---------------------------------------------------------------------------------------------
    const condition = { name: NAME, img: "icons/svg/net.svg", description: "Stuck in glue.", kind: "condition", statuses: ["restrained"], effects: ["noMovement"] };
    const codes = async draft => (await hb("etatProblemes", draft)).map(([code]) => code);
    ctx.expect(text(await codes({ identifier: "bad-id", condition })) === text(["IdentifiantForme"]), "an identifier with a dash is refused");
    ctx.expect((await codes({ identifier: "prone", condition })).includes("Core"), "an identifier dnd5e owns is refused by DAS · Core");
    ctx.expect(!(await codes({ identifier: ID, condition })).length, "the draft has no problem");

    const blank = await hb("etatFenetre");
    ctx.expect(blank.step === "start" && blank.boutons.some(b => b.action === "next"), `the window opens at its first step (${blank.step})`);
    await hb("fermer");
    const win = await hb("etatFenetre", { step: "summary", draft: { identifier: ID, condition } });
    ctx.expect((win.texte ?? "").includes(NAME) && win.texte.includes(ID) && /Restrained|Entravé/.test(win.texte),
      "the summary names the condition, its identifier, and what it counts as");
    ctx.expect(win.boutons.some(b => (b.action === "save") && !b.disabled), "\"Save\" is offered");
    const saved = await hb("etatAction", { id: win.id, action: "save" });
    await pause();
    ctx.expect(saved && !saved.open, "saved: the window closes");
    let now = await hb("etats");
    const mine = now.declared.find(s => s.id === ID);
    ctx.expect(!!now.conditions.find(c => c.identifier === ID && c.origin === "creation" && c.inForce) && (mine?.source === "darsh-homebrew")
      && (mine.placement === "conditionTypes"), `DAS · Core declares it under the workshop's source, as a condition (${text(mine)})`);

    // --- 2. On the token --------------------------------------------------------------------------------------------------------
    await works("created");
    const lib = await hb("bibliotheque");
    const row = lib.rows.find(r => r.key === `condition:${ID}`);
    ctx.expect(row?.kind === "condition" && row.count >= 1 && row.state === "valid", `the library lists it with its bearer (${text(row && { kind: row.kind, count: row.count, state: row.state })})`);

    // --- 3. Exported ------------------------------------------------------------------------------------------------------------
    const file = await hb("exporterCreations", { identifiers: [], conditions: [ID], title: "Scenario conditions", id: PACK, includeItems: false });
    const exported = JSON.parse(file.text);
    ctx.expect(exported.formatVersion === 3 && exported.conditions?.[ID]?.name === NAME && text(exported.conditions[ID].statuses) === text(["restrained"]),
      `the pack file is in format 3 and carries the condition (${text({ format: exported.formatVersion, conditions: Object.keys(exported.conditions ?? {}) })})`);

    // --- 4. As on a world that never had it, then imported ------------------------------------------------------------------------
    const bearers = await hb("etatPorteurs", { identifier: ID });
    ctx.expect(bearers.length >= 1, `before deleting: carried by ${bearers.length} creature(s) (${bearers.join(", ")})`);
    const removed = await hb("etatRetirer", { identifier: ID });
    await pause();
    ctx.expect(removed.removed && removed.bearers >= 1 && removed.cleaned === 0, `deleted: the effect is left on its bearers unless asked (${text(removed)})`);
    const left = await strip();
    ctx.expect(left === 1, "the effect was still on the Zombi");
    now = await hb("etats");
    const offered = await apply(true);
    ctx.expect(!now.conditions.length || !now.conditions.some(c => c.identifier === ID), "the world no longer has the condition");
    ctx.expect(!now.declared.some(s => s.id === ID) && !offered.offered, "DAS · Core no longer declares it, the token HUD no longer offers it");

    const sum = await hb("paquetApercu", { json: file.text });
    ctx.expect(sum.canImport && sum.conditionCount === 1 && sum.conditions[0]?.identifier === ID && !sum.conditionConflicts.length,
      `summary: importable, one condition named (${text({ canImport: sum.canImport, errors: sum.errors, conditions: sum.conditions })})`);
    const imp = await hb("paquetImporter", { json: file.text });
    ctx.expect(imp.imported, "pack imported");
    await pause();
    now = await hb("etats");
    const fromPack = now.declared.find(s => s.id === ID);
    ctx.expect(fromPack?.source === `pack:${PACK}` && fromPack.inForce, `DAS · Core declares it under the pack's source (${text(fromPack)})`);
    ctx.expect((await hb("paquets")).find(p => p.id === PACK)?.conditionCount === 1, "the pack is listed with one condition");
    await works("imported");

    // --- 5. Switched off, removed -----------------------------------------------------------------------------------------------
    await hb("paquetActiver", { id: PACK, enabled: false });
    await pause();
    now = await hb("etats");
    ctx.expect(!now.declared.some(s => s.id === ID), "pack switched off: the condition is no longer declared");
    const stale = (await hb("bibliotheque")).rows.find(r => r.key === `condition:${PACK}:${ID}`);
    ctx.expect(stale?.state === "inactive" && stale.count >= 1, `the library still says who carries it (${text(stale && { state: stale.state, count: stale.count })})`);
    await hb("paquetActiver", { id: PACK, enabled: true });
    await pause();
    ctx.expect((await hb("etats")).declared.some(s => s.id === ID && s.inForce), "switched on again: declared again");
  }
};
