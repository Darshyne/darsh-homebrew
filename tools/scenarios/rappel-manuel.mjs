/**
 * "Left to handle by hand" in chat — an INVENTED spell, "Rime Whisper", whose text has a save with damage (on the sheet) and one
 * statement DAS does not automate:
 *  - the paste window's Summary tab offers the switch "Remind in chat what is left to handle by hand", ticked by default;
 *  - the item created from the text carries the reminder (`flags.darsh-homebrew.reminder`: on, the statement and its sentence);
 *  - the Wizard casts it at the Zombie: the usage card in chat carries the reminder block, folded (title, count; the line with its
 *    quoted sentence inside);
 *  - the GM unticks the switch in the creator: the creation's record says off, and casting again (the copy already on the sheet)
 *    shows no reminder.
 *
 * Needs an engine with `api.content.readText`: skipped otherwise.
 * Run with the engine's runner, or on the bench: `npm run banc:passe -- "<Homebrew>/tools/scenarios/rappel-manuel.mjs"`.
 */
const ID = "rime-whisper";
const TEXT = `Rime Whisper
Level 1 Evocation
Casting Time: 1 action
Range: 60 feet
Components: V, S
Duration: Instantaneous

A breath of frozen air rushes at one creature you can see within range. The target must succeed on a Constitution saving throw or take 2d6 cold damage. Dim light within 30 feet of the target becomes darkness.`;
const pause = ms => new Promise(r => setTimeout(r, ms));

export default {
  name: "homebrew — reminder in chat of what is left to handle by hand (switch, card, switched off)",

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

    // --- The review window: the switch, ticked ----------------------------------------------------------------------------------
    const win = await hb("collerFenetre", { text: TEXT });
    const g = win.groupes ?? {};
    const left = (g.manual ?? []).length + (g.unread ?? []).length;
    ctx.expect(win.step === "review" && left >= 1, `the summary leaves something to the GM (by hand ${JSON.stringify(g.manual)}, not understood ${JSON.stringify(g.unread)})`);
    ctx.expect(/Remind in chat what is left to handle by hand|Rappeler dans le chat/.test(win.texte ?? ""), "the Summary tab offers the reminder switch");
    await hb("fermer");

    // --- The item: it carries the reminder ----------------------------------------------------------------------------------
    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    ctx.expect(!!created?.uuid && created.identifier === ID, `item created (${created?.uuid})`);
    const lines = created?.reminder?.lines ?? [];
    // By hand + not understood + proposals left unticked (none are unticked here: the window's default ticks).
    ctx.expect(created?.reminder?.on === true && (lines.length >= 1) && (lines.length >= left),
      `the reminder is stored, on, ${lines.length} line(s): ${JSON.stringify(lines)}`);
    ctx.expect(lines.some(l => /Dim light within 30 feet/.test(l.fragment)), "the statement left by hand is quoted");
    ctx.expect(lines.every(l => l.fragment.length <= 241), "quotes are short");

    // --- In play: the Wizard casts it at the Zombie ------------------------------------------------------------------------
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const zombiHp = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, zombiHp));
    await ctx.ensureItem(mage, created.uuid, { system: { method: "atwill" } });
    const cast = async () => {
      const used = await ctx.use({ tokenId: mage.id, identifier: ID, activityType: "save", targetTokenIds: [zombi.id] });
      await ctx.settle(used.usageMessageId).catch(() => null);
      await pause(800);
      return { used, card: await hb("rappelCarte", { messageId: used.usageMessageId }) };
    };
    const first = await cast();
    ctx.expect(first.card.found, `the usage card exists (${first.used.usageMessageId}, type ${first.card.type})`);
    ctx.expect(first.card.present && /Left to handle by hand|À gérer à la main/.test(first.card.title ?? ""),
      `the reminder is attached to the card: "${first.card.title}", open ${first.card.open}`);
    ctx.expect(first.card.lines.length === lines.length && first.card.lines.some(l => /Dim light/.test(l)), `its lines: ${JSON.stringify(first.card.lines)}`);
    ctx.expect(first.card.inLog, "and it shows in the chat log");
    ctx.expect(first.card.open === false, `folded by default (open ${first.card.open}); opening it: scenario rappel-discret`);
    const shown = await hb("rappel", { uuid: created.uuid });
    ctx.expect(shown.audience === "everyone", `audience: ${shown.audience}`);

    // --- Switched off in the creator: no reminder any more, the copy on the sheet included ----------------------------------
    const off = await hb("rappelBasculer", { identifier: ID, on: false });
    ctx.expect(off.found && off.stored === false && off.checked === false, `the creator's switch is unticked and saved (${JSON.stringify({ found: off.found, stored: off.stored })})`);
    await hb("fermer");
    const second = await cast();
    ctx.expect(second.card.found && !second.card.present, `cast again: no reminder on the card (${JSON.stringify({ present: second.card.present, lines: second.card.lines })})`);
    const item = await hb("rappel", { uuid: created.uuid });
    ctx.expect(item.flag?.on === false && item.stored === false && !item.shown, `the compendium item and the record say off (${JSON.stringify({ on: item.flag?.on, stored: item.stored })})`);
  }
};
