/**
 * The verdict window (apps/verdict.mjs) over the engine's `api.content.verdict` — synthetic pack, built here: no third-party data.
 *
 *  - The Sorcerer's actor: the engine gives a verdict on each item; the window reads the texts of those without a rule, then lists
 *    them from the most to the least in need of attention, with counts in the same words as the rows.
 *  - A creature's item DAS · Core handles in its own code (Multiattack…): "engine", shown as automated, not as "no rule".
 *  - An item with rules: the window names DAS · Core (or another origin) and its keys, and carries the "not tested" caveat.
 *  - An item resolved by its data alone: a pack that declares a rule under its identifier makes it "rules", the window names the pack
 *    by its title; pack removed, the item is "data" again.
 *
 * Needs an engine with `api.content.verdict`: skipped otherwise.
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios"` (from the engine's repository).
 */
const PACK = "verdict-das-pack";
const TITLE = "Verdict test pack";

export default {
  name: "homebrew — verdict window (an actor's items, an item with rules, a pack naming itself, removed)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const sorc = await ctx.token("Ensorceleur");
    const { data: tok } = await ctx.call("get-scene-object", { type: "Token", objectId: sorc.id });
    const uuid = `Actor.${tok.actorId}`;

    const first = await hb("verdict", { uuid });
    if ( !first.supported ) { ctx.log("this engine has no api.content.verdict: not applicable"); return; }
    await hb("paquetRetirer", { id: PACK });
    ctx.restore(() => hb("paquetRetirer", { id: PACK }));
    ctx.restore(() => hb("fermer"));

    // --- The actor ---------------------------------------------------------------------------------------------------
    const ruled = first.items.filter(i => i.verdict?.status === "rules");
    const plain = first.items.filter(i => (i.verdict?.status === "data") && !i.verdict.keys.length && i.verdict.identifier);
    ctx.expect(first.items.length && first.items.every(i => i.verdict), `a verdict for each of the ${first.items.length} items`);
    ctx.expect(ruled.length > 0, `some items have rules (${ruled.length})`);
    const list = await hb("verdictFenetre", { uuid, avance: false });
    ctx.restore(() => ctx.call("run-script", { code: "await game.user.unsetFlag('darsh-homebrew', 'verdictAdvanced');" }).catch(() => {}));
    ctx.expect(!!list.assessed && !/Reading the texts|Lecture des textes/.test(list.texte ?? ""), "every item read, the list shown (no progress line left)");
    ctx.expect(!!list.texte && ruled.slice(0, 3).every(i => list.texte.includes(i.name)), "the list names the items with rules");
    const automated = first.items.filter(i => ["rules", "engine"].includes(i.verdict?.status)).length;
    const counted = Number((list.texte.match(/(?:Automated|Automatisé) ?: (\d+)/) ?? [])[1]);
    ctx.expect(counted === automated, `the count line says "Automated: ${automated}", the word of the rows (${counted})`);
    const states = list.assessed.rows.map(r => r.assessment.state);
    const order = ["toAutomate", "unrecognised", "notEnglish", "noText", "notRead", "dnd5eEnough", "automated"];
    ctx.expect(states.every((s, i) => !i || (order.indexOf(states[i - 1]) <= order.indexOf(s))), `items in need of attention first (${[...new Set(states)].join(", ")})`);
    ctx.expect(!/\bRules\b\s*$|Data only|Données seules/m.test(list.texte), "no engine word as a status (Rules, Data only)");
    ctx.expect(list.boutonsFiche === list.assessed.rows.length, `each row has its own "open the sheet" button (${list.boutonsFiche})`);
    const row = list.assessed.rows[0];
    const opened = row ? await hb("verdictFenetre", { uuid, ficheDe: row.id }) : null;
    ctx.expect(!row || opened.fiche === true, `the button of a row opens that item's sheet (${row?.name})`);
    await hb("fermer");

    // --- An item with rules ------------------------------------------------------------------------------------------
    const shipped = ruled.find(i => i.verdict.layers.some(l => l.layer === "shipped")) ?? ruled[0];
    const detail = await hb("verdictFenetre", { uuid, itemId: shipped.id });
    const keys = shipped.verdict.layers.flatMap(l => l.keys);
    ctx.expect(detail.texte.includes(shipped.name) && /(?:Automated|Automatisé)\b/.test(detail.texte), `item view: ${shipped.name}, automated`);
    // Only camelCase keys are looked for in the GM's view: a one-word key ("aura") can be an ordinary word of a sentence.
    ctx.expect(!keys.filter(k => /[A-Z]/.test(k)).some(k => detail.texte.includes(k)) && !detail.texte.includes(shipped.verdict.identifier),
      "the GM's view shows no rule key and no identifier (they are under Advanced, closed)");
    ctx.expect(keys.every(k => detail.contenu.includes(k)) && detail.contenu.includes(shipped.verdict.identifier), `Advanced holds them (${keys.join(", ")})`);
    ctx.expect(/(?:Automated by|Automatisé par) ?:[^\n]*DAS · Core/.test(detail.texte) === shipped.verdict.layers.some(l => l.layer === "shipped"), "DAS · Core named as origin when it ships the rule");
    ctx.expect(/tested|testée/.test(detail.texte), "the caveat: declared, not tested");
    ctx.expect(/^Homebrew — /.test(detail.titre ?? "") && !/verdict/i.test(`${detail.titre} ${detail.texte}`),
      `the window is "Homebrew — <name>", no "verdict" a GM can read (${detail.titre})`);
    ctx.expect(!detail.modifier && /Not a Homebrew creation|Pas une création Homebrew/i.test(detail.texte),
      "an item that is not a creation: one line says so, no \"Edit the automation\"");
    const advanced = await hb("verdictFenetre", { uuid, itemId: shipped.id, avance: true });
    await hb("fermer");
    const again = await hb("verdictFenetre", { uuid, itemId: shipped.id });
    ctx.expect(keys.every(k => (advanced.texte ?? "").includes(k)) && keys.every(k => (again.texte ?? "").includes(k)), "Advanced opened stays open for this user");
    await hb("verdictFenetre", { uuid, itemId: shipped.id, avance: false });
    await hb("fermer");

    // --- An item DAS · Core handles in its own code --------------------------------------------------------------------
    const handled = await hb("verdictCherche", { status: "engine" });
    if ( !handled ) ctx.log("no creature item handled in the engine's code in this world: that step is not applicable");
    else {
      const win = await hb("verdictFenetre", { uuid: handled.uuid, itemId: handled.item.id });
      ctx.expect(handled.item.handled.length > 0 && /^(?:Automated|Automatisé)\b/m.test(win.texte ?? ""),
        `${handled.name}, ${handled.item.name}: handled in the engine's code (${handled.item.handled.join(", ")}), shown as automated`);
      ctx.expect(/Handled by DAS · Core's code|Géré par le code de DAS · Core/.test(win.texte ?? ""), "and the window says what DAS · Core does with it");
      await hb("fermer");
    }

    // --- A creation of the workshop: "Edit the automation" first ------------------------------------------------------
    const CREATION = "scenario-homebrew-door";
    await hb("retirer", { identifier: CREATION, deleteItem: true }).catch(() => {});
    const created = await hb("creer", { sourceUuid: "Compendium.dnd5e.spells24.Item.phbsplThunderwav", name: "Door Wave", identifier: CREATION, base: null });
    ctx.restore(() => hb("retirer", { identifier: CREATION, deleteItem: true }).catch(() => {}));
    const own = await hb("verdictFenetre", { uuid: created });
    ctx.expect(own.modifier === true && /Edit the automation|Modifier l'automatisation/i.test(own.texte ?? "")
      && !/Not a Homebrew creation|Pas une création Homebrew/i.test(own.texte ?? ""), "a creation: its Homebrew window offers \"Edit the automation\"");
    await hb("fermer");
    await hb("retirer", { identifier: CREATION, deleteItem: true });

    // --- A pack names itself -----------------------------------------------------------------------------------------
    const target = plain.find(i => plain.filter(o => o.verdict.identifier === i.verdict.identifier).length === 1);
    if ( !target ) { ctx.log("no item resolved by its data alone: pack steps skipped"); return; }
    const id = target.verdict.identifier;
    const pack = { format: "das-pack", formatVersion: 1, id: PACK, title: TITLE, version: "1.0.0", authors: ["Scenario"], license: "MIT",
      contentVersion: 1, requires: { "dnd5e-combat": ">=0.200.0", modules: [] }, sources: {}, rules: { [id]: { noReactions: true } } };
    const imported = await hb("paquetImporter", { json: JSON.stringify(pack) });
    ctx.expect(imported.imported === true, `pack imported, a rule under "${id}" (${target.name})`);
    const after = (await hb("verdict", { uuid })).items.find(i => i.id === target.id).verdict;
    ctx.expect((after.status === "rules") && after.layers.some(l => l.source === `pack:${PACK}`), `the engine reads the pack's rule (${after.status}, ${JSON.stringify(after.layers)})`);
    await hb("fermer");
    const named = await hb("verdictFenetre", { uuid, itemId: target.id });
    ctx.expect(named.texte.includes(TITLE) && named.contenu.includes("noReactions"), "the window names the pack by its title (its key under Advanced)");

    await hb("paquetRetirer", { id: PACK });
    const back = (await hb("verdict", { uuid })).items.find(i => i.id === target.id).verdict;
    ctx.expect((back.status === "data") && !back.layers.length, `pack removed: data again (${back.status})`);
    await hb("fermer");
  }
};
