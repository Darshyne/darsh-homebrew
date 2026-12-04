/**
 * The clear review screen of a pasted text — an INVENTED spell, "Bramble Ward", pasted as a web page prints it (a link-only line
 * under the title, a link in the Duration line, single line breaks, a trailing "Classes:" line with links):
 *  - the paste window opens on its Summary tab (tabs Summary, Text, Fields; the Summary badge counts what is left to the GM) with
 *    the four groups: automated (retaliation within 5 feet, disadvantage per creature type, creature types not affected), on the sheet
 *    (save, damage, concentration), by hand (self obscurement, light dimming, the resistance), and every group is painted in the
 *    pasted text; clicking a quoted sentence opens the Text tab with that sentence highlighted; nothing blocks Create;
 *  - the item is created: its name is the title (no link left), its description stops before "Classes:";
 *  - its draft is saved, and the Wizard casts it: a mark is put on him, and the Zombie that hits him in melee takes 2d8 piercing.
 *
 * Needs an engine with `api.content.readText` and the `casterMark` recipe: skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const ID = "bramble-ward";
const TEXT = `Bramble Ward
[Level 4 Abjuration](https://example.org/spells?level=4&school=abjuration)
[Sample Grimoire](https://example.org/sources/sg)

Casting Time: 1 action
Range: Self
Components: V, S, M (a sprig of holly)
Duration: [Concentration](https://example.org/rules/concentration), up to 10 minutes

Barbed vines coil around you. Whenever a creature within 5 feet of you hits you with an attack, the vines lash back, dealing it 2d8 piercing damage. While the spell lasts, you have resistance to slashing damage, and you are heavily obscured to creatures more than 10 feet away.

Each creature of your choice in a 20-foot emanation must make a Strength saving throw or take 3d6 piercing damage. Plants make this saving throw with disadvantage. Constructs and oozes aren’t affected by this spell. Dim light within 30 feet of you becomes darkness.

Classes: [Druid](https://example.org/classes/druid), [Ranger](https://example.org/classes/ranger)`;
const pause = ms => new Promise(r => setTimeout(r, ms));

export default {
  name: "homebrew — clear review screen of a pasted text (four groups, painted text), created, retaliation played",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT }).catch(() => undefined);
    if ( !read ) { ctx.log("no text reader (this Homebrew, or this engine): not applicable"); return; }
    if ( !read.draft.proposals.some(p => p.type === "casterMark") ) { ctx.log("this engine has no casterMark recipe: not applicable"); return; }
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));

    // --- The reading -----------------------------------------------------------------------------------------------------
    const f = read.fields;
    ctx.expect(f.name === "Bramble Ward" && f.level === 4 && f.school === "abj" && f.concentration && f.duration.value == 10 && f.duration.units === "minute",
      `name "${f.name}", level ${f.level} ${f.school}, concentration ${f.concentration}, ${f.duration.value} ${f.duration.units}`);
    const proposed = read.draft.proposals.map(p => `${p.type}${p.checked ? "" : "?"}`);
    ctx.expect(["retaliation", "casterMark", "saveByCreatureType", "unaffectedTypes"].every(t => read.draft.proposals.some(p => p.type === t && p.checked)),
      `ticked proposals: ${proposed.join(", ")}`);
    const ret = read.draft.proposals.find(p => p.type === "retaliation");
    ctx.expect(ret?.values?.formula === "2d8" && ret.values.damageType === "piercing", `retaliation ${JSON.stringify(ret?.values)}`);

    // --- The review screen -----------------------------------------------------------------------------------------------
    const win = await hb("collerFenetre", { text: TEXT, citation: true });
    const g = win.groupes ?? {};
    ctx.expect(win.step === "review", `the window is at its review screen (${win.step})`);
    const tabs = win.onglets ?? [];
    ctx.expect(tabs.map(t => t.id).join(",") === "summary,text,fields" && tabs.every(t => t.label), `review tabs: ${JSON.stringify(tabs)}`);
    ctx.expect(tabs.find(t => t.active)?.id === "summary" || win.citation?.before === "summary", `the Summary tab opens first (${win.citation?.before})`);
    const left = (g.manual ?? []).length + (g.unread ?? []).length;
    ctx.expect(String(tabs.find(t => t.id === "summary")?.badge) === String(left), `Summary badge ${tabs.find(t => t.id === "summary")?.badge} = ${left} left to the GM`);
    ctx.expect(!tabs.find(t => t.id === "fields")?.badge?.includes("!"), `no field blocks (Fields badge: ${tabs.find(t => t.id === "fields")?.badge ?? "none"})`);
    const c = win.citation;
    const words = s => String(s ?? "").replace(/\s+/g, " ").trim();
    ctx.expect(c?.after === "text" && c.highlighted && words(c.shown) === words(c.fragment),
      `a quoted sentence opens the Text tab, highlighted: ${JSON.stringify(c)}`);
    ctx.expect((g.automated ?? []).length >= 4 && (g.automated ?? []).some(l => /2d8/.test(l) && /within 5 feet/.test(l)),
      `automated group: ${JSON.stringify(g.automated)}`);
    ctx.expect((g.sheet ?? []).length >= 3, `on the sheet: ${JSON.stringify(g.sheet)}`);
    ctx.expect((g.manual ?? []).some(l => /obscured/.test(l)) && (g.manual ?? []).some(l => /darkness/.test(l)) && (g.manual ?? []).some(l => /resistance/.test(l)),
      `by hand: ${JSON.stringify(g.manual)}`);
    ctx.expect(["automated", "sheet", "manual"].every(k => (win.peint?.[k] ?? 0) > 0), `painted pieces per group: ${JSON.stringify(win.peint)}`);
    ctx.expect(!win.bloque, `nothing blocks Create (${win.bloque ?? "none"})`);
    ctx.expect(!/https?:\/\//.test(win.texte ?? ""), "no URL left in the window");
    await hb("fermer");

    // --- The item --------------------------------------------------------------------------------------------------------
    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    ctx.expect(!!created?.uuid && created.identifier === ID, `item created (${created?.uuid})`);
    const { data: item } = await ctx.call("get-compendium-entry", { uuid: created.uuid });
    const desc = item.system.description?.value ?? "";
    ctx.expect(item.name === "Bramble Ward" && /Barbed vines/.test(desc) && /Dim light/.test(desc) && !/Classes|Druid|https?:/.test(desc),
      `name "${item.name}", description without the class list nor links`);
    const saved = await hb("brouillonEnregistrer", { identifier: ID });
    ctx.expect(saved.saved === true, `draft saved (${(saved.problems ?? []).join("; ")})`);
    const seen = await hb("moteur", { uuid: created.uuid });
    ctx.expect(seen?.entry?.trace === true && (seen.entry.triggers ?? []).some(t => t.do.some(s => s.type === "damage")),
      `the engine reads the mark and the retaliation (${JSON.stringify(Object.keys(seen?.entry ?? {}))})`);

    // --- In combat: the Wizard casts it, the Zombie hits him in melee ----------------------------------------------------
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const mageHp = await ctx.hp(mage);
    const zombiHp = await ctx.hp(zombi);
    const grid = await ctx.gridSize();
    const zHome = await ctx.position(zombi);
    const magePos = await ctx.position(mage);
    const before = new Set((await ctx.effects(mage)).map(e => e._id ?? e.id));
    const newEffects = async () => (await ctx.effects(mage)).filter(e => !before.has(e._id ?? e.id));
    const clearNew = async () => {
      for ( const e of await newEffects() ) await ctx.call("remove-embedded-effect", { uuid: `Actor.${mage.actorId}`, effectId: e._id ?? e.id }).catch(() => {});
    };
    ctx.restore(() => ctx.setHp(mage, mageHp));
    ctx.restore(clearNew);
    ctx.restore(() => ctx.setHp(zombi, zombiHp));
    ctx.restore(() => ctx.call("move-token", { tokenId: zombi.id, x: zHome.x, y: zHome.y, elevation: zHome.elevation }).catch(() => {}));
    await ctx.ensureItem(mage, created.uuid, { system: { method: "atwill" } });
    // Far first, so the cast hits nobody; then in melee.
    await ctx.call("move-token", { tokenId: zombi.id, x: magePos.x - 8 * grid, y: magePos.y, elevation: zHome.elevation });
    await pause(600);
    const cast = await ctx.use({ tokenId: mage.id, identifier: ID, activityType: "save", targetTokenIds: [] });
    await ctx.settle(cast.usageMessageId).catch(() => null);
    await pause(1200);
    const mark = (await newEffects()).find(e => e.flags?.["dnd5e-combat"]?.trace);
    if ( !ctx.expect(!!mark, `a mark is put on the Wizard (${(await newEffects()).map(e => e.name).join(", ") || "none"})`) ) return;
    await ctx.call("move-token", { tokenId: zombi.id, x: magePos.x - grid, y: magePos.y, elevation: zHome.elevation });
    await pause(800);
    const items = (await ctx.call("get-actor", { actorId: zombi.actorId })).items ?? [];
    const weapon = items.find(i => (i.type === "weapon") && Object.values(i.system?.activities ?? {}).some(a => a.type === "attack"));
    if ( !ctx.expect(!!weapon, `the Zombie has a melee attack (${weapon?.name})`) ) return;
    let hit = null;
    for ( let i = 0; (i < 20) && !hit; i++ ) {
      await ctx.setHp(mage, mageHp);
      await ctx.setHp(zombi, zombiHp);
      const since = await ctx.lastMessageId();
      const used = await ctx.use({ tokenId: zombi.id, itemId: weapon._id, activityType: "attack", targetTokenIds: [mage.id] });
      const r = await ctx.settle(used.usageMessageId);
      if ( !r.targets.find(t => t.name === "Magicien")?.hit ) continue;
      await pause(2500);
      hit = { messages: await ctx.messagesSince(since), zombi: await ctx.hp(zombi) };
    }
    if ( !ctx.expect(!!hit, "the Zombie hits the Wizard (20 tries at most)") ) return;
    const card = hit.messages.find(m => m.flags?.["dnd5e-combat"]?.retaliation?.item === ID);
    ctx.expect(!!card, `retaliation card of Bramble Ward (${card ? "present" : "absent"})`);
    const lost = zombiHp - hit.zombi;
    ctx.expect(lost >= 2 && lost <= 16, `the Zombie takes 2d8 piercing: ${lost} HP lost`);
  }
};
