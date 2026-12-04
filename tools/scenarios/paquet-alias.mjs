/**
 * A pack in format 2, end to end (Homebrew ++ lot 2) — synthetic pack, built here: no third-party data.
 *
 *  - The Sorcerer is lent « Bolt of Fire (pack) »: his Fire Bolt (SRD) as an importer would bring it — another identifier
 *    (`bolt-of-fire-pack`), another activity id, no compendium source.
 *  - The pack: the alias `bolt-of-fire-pack → fire-bolt`, and under `fire-bolt` a rule that cites the attack by role
 *    (`noDamage: ["@attack"]`: the bolt hits and burns nothing). It also repeats, under `sacred-flame`, a rule DAS · Core ships.
 *  1. Summary before import: format 2, one alias, shown in the window; the rule DAS · Core already ships is flagged (a warning,
 *     the import stays possible).
 *  2. Imported: the engine received the alias with the table; the copy is read under `fire-bolt`, the rule names its own attack
 *     id; the verdict (and its window) says "alias" and names the pack.
 *  3. In play: the copy hits and deals no damage, and so does the original Fire Bolt. Same rule, same result.
 *  4. Disabled: the copy is itself again. Enabled, exported: the file is in the current format (3 since custom conditions) with its aliases, and reads back.
 *  5. A second pack sending the same identifier elsewhere: the conflict is told. An alias of an identifier DAS · Core ships
 *     content for: refused. A format 1 pack still imports (read in the current format, without aliases).
 * Removes the packs and the lent item.
 *
 * Needs an engine with aliases (`api.content.aliases`): skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const PACK = "alias-das-pack";
const OTHER = "alias-das-pack-other";
const OLD = "alias-das-pack-v1";
const TITLE = "Alias test pack";
const COPY = "bolt-of-fire-pack";
const ENGINE = "fire-bolt";
const COVERED = "sacred-flame";
const COPY_ACTIVITY = "importAttack0002";
const text = value => JSON.stringify(value);

const pack = (over={}) => ({
  format: "das-pack", formatVersion: 2, id: PACK, title: TITLE, version: "1.0.0", authors: ["Scenario"], license: "MIT",
  contentVersion: 1, requires: { "dnd5e-combat": ">=0.200.0", modules: [] }, sources: {},
  aliases: { [COPY]: ENGINE },
  rules: { [ENGINE]: { noDamage: ["@attack"] }, [COVERED]: { saveIgnoresCover: true } },
  ...over
});

export default {
  name: "homebrew — pack format 2 (alias, rule by role, same result in play as the original, Core-covered rule flagged)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const pause = () => new Promise(done => setTimeout(done, 500));
    const first = await hb("paquetApercu", { json: text(pack()) });
    if ( !first.status || !("notes" in first.status) ) { ctx.log("this workshop has no pack format 2: not applicable"); return; }
    if ( first.status.warnings.some(w => w.code === "AliasesUnsupported") ) { ctx.log("this engine has no aliases: not applicable"); return; }

    for ( const id of [PACK, OTHER, OLD] ) { await hb("paquetRetirer", { id }); ctx.restore(() => hb("paquetRetirer", { id })); }
    ctx.restore(() => hb("fermer"));

    // --- The copy, as an importer would bring it ------------------------------------------------------------------------
    const sorc = await ctx.token("Ensorceleur");
    const zombi = await ctx.token("Zombi");
    const { data: tok } = await ctx.call("get-scene-object", { type: "Token", objectId: sorc.id });
    const actor = await ctx.call("get-actor", { actorId: tok.actorId });
    const bolt = (actor.items ?? []).find(i => i.system?.identifier === ENGINE);
    const official = Object.values(bolt?.system.activities ?? {}).find(a => a.type === "attack");
    if ( !official ) { ctx.log("the Sorcerer has no Fire Bolt with an attack: not applicable"); return; }
    const { _id, folder, ownership, _stats, flags, ...data } = bolt;
    const itemData = { ...data, name: "Bolt of Fire (pack)",
      system: { ...data.system, identifier: COPY, activities: { [COPY_ACTIVITY]: { ...official, _id: COPY_ACTIVITY } } } };
    await ctx.call("upsert-actor-item", { actorId: tok.actorId, itemData, match: { path: "system.identifier", value: COPY } });
    const copyId = await ctx.itemId(sorc.id, COPY);
    ctx.restore(() => ctx.call("remove-embedded-item", { documentType: "Actor", id: tok.actorId, itemId: copyId }).catch(() => {}));
    const uuid = `Actor.${tok.actorId}.Item.${copyId}`;
    const originalUuid = `Actor.${tok.actorId}.Item.${bolt._id}`;
    const hp0 = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, hp0));
    /** Fires until a hit (six tries): what the hit did to the target. */
    const hit = async itemId => {
      for ( let shot = 1; shot <= 6; shot++ ) {
        await ctx.setHp(zombi, hp0);
        const used = await ctx.use({ tokenId: sorc.id, itemId, activityType: "attack", targetTokenIds: [zombi.id] });
        const r = await ctx.settle(used.usageMessageId);
        if ( !r.targets[0]?.hit ) continue;
        await new Promise(done => setTimeout(done, 1500));
        return { lost: hp0 - await ctx.hp(zombi), rolled: !!r.damageRoll };
      }
      return null;
    };
    const verdictOf = async id => (await hb("verdict", { uuid: id })).items[0]?.verdict;

    let seen = await hb("moteur", { uuid });
    ctx.expect(seen?.identifier === COPY && !seen.entry, `without the pack, the copy is read under "${seen?.identifier}", no rule`);

    // --- 1. Summary ---------------------------------------------------------------------------------------------------------
    const sum = await hb("paquetApercu", { json: text(pack()) });
    ctx.expect(sum.canImport && sum.pack.formatVersion >= 2 && sum.ruleCount === 2 && sum.aliasCount === 1
      && text(sum.aliases) === text([{ alias: COPY, target: ENGINE }]),
      `summary: importable, read in the current format (2 or later), 2 rules, 1 alias (${text({ canImport: sum.canImport, errors: sum.errors, ruleErrors: sum.ruleErrors, aliases: sum.aliases })})`);
    ctx.expect(!sum.aliasConflicts.length && !sum.aliasShadows.length, "summary: the alias meets nothing else");
    const covered = sum.coverage.find(c => c.identifier === COVERED);
    ctx.expect(sum.coverage.length === 1 && covered?.shipped.includes("saveIgnoresCover") && covered.same.includes("saveIgnoresCover"),
      `summary: the rule DAS · Core already ships is flagged, and told identical (${text(sum.coverage)})`);
    ctx.expect(sum.status.active && sum.status.notes.some(n => n.code === "CoreCovers") && !sum.status.warnings.length,
      `summary: a warning only, the pack will be active (${sum.status.notes.map(n => n.code).join(", ")})`);
    const win = await hb("paquetFenetre", { json: text(pack()) });
    ctx.expect((win.texte ?? "").includes(COPY) && win.texte.includes(COVERED), "the window shows the alias and the covered identifier");
    await hb("fermer");

    // --- 2. Imported --------------------------------------------------------------------------------------------------------
    const imp = await hb("paquetImporter", { json: text(pack()) });
    ctx.expect(imp.imported, "pack imported");
    await pause();
    const rec = (await hb("paquets")).find(p => p.id === PACK);
    ctx.expect(rec?.active && rec.aliasCount === 1 && rec.registered.includes(ENGINE) && rec.notes.some(n => n.code === "CoreCovers"),
      `listed: active, 1 alias, rule registered, Core-covered rule noted (${text({ registered: rec?.registered, notes: rec?.notes?.map(n => n.code) })})`);
    seen = await hb("moteur", { uuid });
    ctx.expect(seen?.identifier === ENGINE && text(seen.entry?.noDamage) === text([COPY_ACTIVITY]),
      `the copy is read under "${seen?.identifier}", the rule names its own attack (${text(seen?.entry)})`);
    const originalSeen = await hb("moteur", { uuid: originalUuid });
    ctx.expect(text(originalSeen?.entry?.noDamage) === text([official._id]), `the original reads the same rule with its own id (${text(originalSeen?.entry?.noDamage)})`);
    const v = await verdictOf(uuid);
    ctx.expect(v?.identifierFrom === "alias" && v.alias === COPY && v.layers.some(l => l.source === `pack:${PACK}`) && !v.unresolved.length,
      `verdict: alias of ${v?.alias}, brought by the pack, nothing unresolved`);
    const vw = await hb("verdictFenetre", { uuid });
    ctx.expect((vw.contenu ?? "").includes(COPY) && (vw.texte ?? "").includes(TITLE), "the verdict window names the pack, and under Advanced the identifier the item carries");
    await hb("fermer");

    // --- 3. In play ---------------------------------------------------------------------------------------------------------
    const onCopy = await hit(copyId);
    const onOriginal = await hit(bolt._id);
    if ( !onCopy || !onOriginal ) ctx.expect(false, `no hit in six tries (copy: ${!!onCopy}, original: ${!!onOriginal})`);
    else {
      ctx.expect(onCopy.lost === 0 && !onCopy.rolled, `in play, the copy: a hit, no damage (${onCopy.lost} hp)`);
      ctx.expect(onOriginal.lost === 0 && !onOriginal.rolled, `in play, the original: a hit, no damage (${onOriginal.lost} hp)`);
    }

    // --- 4. Disabled, enabled, exported -------------------------------------------------------------------------------------
    await hb("paquetActiver", { id: PACK, enabled: false });
    await pause();
    seen = await hb("moteur", { uuid });
    ctx.expect(seen?.identifier === COPY && !seen.entry, `disabled: the copy is "${seen?.identifier}" again, no rule`);
    const free = await hit(copyId);
    ctx.expect(!!free && free.lost > 0, `disabled: a hit deals damage (${free?.lost} hp)`);
    await hb("paquetActiver", { id: PACK, enabled: true });
    await pause();
    ctx.expect((await hb("moteur", { uuid }))?.identifier === ENGINE, "enabled: the alias is back");
    const file = await hb("paquetExporter", { id: PACK });
    const back = JSON.parse(file?.text ?? "{}");
    ctx.expect(back.formatVersion >= 2 && back.aliases?.[COPY] === ENGINE && text(back.rules?.[ENGINE]) === text({ noDamage: ["@attack"] }),
      `export: current format (2 or later), alias and rule by role as written (${file?.name})`);
    const again = await hb("paquetApercu", { json: file.text });
    ctx.expect(again.canImport && again.decision === "same", "the exported file reads back (same version)");

    // --- 5. Conflict, refusal, format 1 -------------------------------------------------------------------------------------
    const other = await hb("paquetApercu", { json: text(pack({ id: OTHER, title: "Alias test pack (other)", aliases: { [COPY]: COVERED }, rules: { [COPY]: { recast: true } } })) });
    ctx.expect(other.canImport && other.aliasConflicts.length === 1 && other.aliasConflicts[0].alias === COPY && other.aliasConflicts[0].claims.length === 2,
      `a second pack sending "${COPY}" elsewhere: importable, the conflict is told (${text(other.aliasConflicts)})`);
    ctx.expect(other.aliasShadows.some(s => s.alias === COPY), "…and so are the rules it writes under an aliased identifier");
    const taken = await hb("paquetApercu", { json: text(pack({ id: OTHER, aliases: { [COVERED]: ENGINE } })) });
    ctx.expect(!taken.canImport && taken.errors.some(e => e.code === "Aliases"),
      `an alias of an identifier DAS · Core ships content for is refused (${taken.errors.map(e => e.data?.errors ?? e.code).join(" ; ")})`);
    const { aliases, ...v1 } = pack({ id: OLD, title: "Alias test pack (format 1)", formatVersion: 1, rules: { [COPY]: { recast: true } } });
    const old = await hb("paquetApercu", { json: text(v1) });
    ctx.expect(old.canImport && old.pack.formatVersion >= 2 && old.aliasCount === 0, `a format 1 pack is read in the current format, without aliases (${text(old.errors)})`);

    // --- Removed ------------------------------------------------------------------------------------------------------------
    await hb("paquetRetirer", { id: PACK });
    await pause();
    seen = await hb("moteur", { uuid });
    ctx.expect(seen?.identifier === COPY && !seen.entry, "removed: the alias and the rule are withdrawn from the engine");
  }
};
