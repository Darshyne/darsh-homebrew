/**
 * The world option "Reminders in chat" (`darsh-homebrew.reminderCards`) — an INVENTED spell, "Frost Murmur Test", whose text has
 * a save with damage and one statement DAS does not automate (so its item carries a "left to handle by hand" reminder):
 *  1. the option shows in the DAS settings window, Homebrew's Workshop tab, ticked by default here (set on by the scenario);
 *  2. option on: the Wizard casts the spell at the Zombie, the usage card carries the reminder block;
 *  3. option off: that card, already in the chat log, loses the block (drawn again); a new cast shows none; the paste window and
 *     the creator keep their switch (still ticked) and say that the option is off; the item's stored reminder is untouched;
 *  4. option back on: the block comes back on both cards, and the creator's hint is gone.
 * The option, the item, HP and windows are restored.
 *
 * Screenshot (optional, read-only): with `DHB_CAPTURE_DIR` set, the bench's GM page is captured through its debugging port
 * (`DHB_CAPTURE_CDP`, else read from the bench's connector port) with the settings window open on the option.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const ID = "frost-murmur-test";
const TEXT = `Frost Murmur Test
Level 1 Evocation
Casting Time: 1 action
Range: 60 feet
Components: V, S
Duration: Instantaneous

A murmur of frozen air reaches one creature you can see within range. The target must succeed on a Constitution saving throw or take 2d6 cold damage. Dim light within 30 feet of the target becomes darkness.`;
const pause = ms => new Promise(r => setTimeout(r, ms));
const OFF_HINT = /turned off for the whole world|désactivés pour tout le monde/;

/** A PNG of the bench's GM page, through Chrome's debugging protocol (Page.captureScreenshot: reads the page, changes nothing). */
async function capture(ctx, name) {
  const dir = process.env.DHB_CAPTURE_DIR;
  if ( !dir ) return;
  try {
    const port = process.env.DHB_CAPTURE_CDP ?? { 31426: 9333, 31436: 9334 }[new URL(process.env.MCP_URL ?? "http://x").port];
    if ( !port ) return ctx.log(`capture ${name}: no debugging port`);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = targets.find(t => (t.type === "page") && /\/game/.test(t.url));
    if ( !page ) return ctx.log(`capture ${name}: no game page on ${port}`);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const data = await new Promise((resolve, reject) => {
      ws.onmessage = event => { const m = JSON.parse(event.data); if ( m.id === 1 ) (m.result ? resolve(m.result.data) : reject(new Error(JSON.stringify(m.error)))); };
      ws.send(JSON.stringify({ id: 1, method: "Page.captureScreenshot", params: { format: "png" } }));
    });
    ws.close();
    const file = join(dir, `${name}.png`);
    writeFileSync(file, Buffer.from(data, "base64"));
    ctx.log(`capture: ${file}`);
  } catch ( err ) { ctx.log(`capture ${name}: ${err.message}`); }
}

export default {
  name: "homebrew — the world option that turns every reminder card off, and back on",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; (i < 8) && !r.settled && r.callId; i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT }).catch(() => undefined);
    if ( !read ) { ctx.log("no text reader (this Homebrew, or this engine): not applicable"); return; }
    let before;
    try { before = await hb("rappelOption"); }
    catch ( err ) { ctx.log(`no rappelOption (an older Homebrew): not applicable — ${err.message}`); return; }
    ctx.restore(() => hb("rappelOption", { on: before.on }));
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));
    ctx.restore(() => hb("fermer"));
    ctx.restore(() => hb("rappelReglages", { close: "only" }));
    await hb("rappelOption", { on: true });

    // --- 1. Where the GM finds it ------------------------------------------------------------------------------------------
    const settings = await hb("rappelReglages", { close: false });
    ctx.expect(settings.found && settings.checked === true && /Reminders in chat|Rappels dans le chat/.test(settings.texte ?? ""),
      `the option is in the DAS settings window, Workshop tab, ticked (${JSON.stringify({ found: settings.found, checked: settings.checked, texte: settings.texte })})`);
    await pause(400);
    await capture(ctx, "rappel-option");
    await hb("rappelReglages", { close: "only" });

    // --- 2. Option on: the card carries the block ------------------------------------------------------------------------------
    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    ctx.expect(!!created?.uuid && (created.reminder?.lines?.length ?? 0) >= 1, `item created with a reminder (${JSON.stringify(created?.reminder)})`);
    const stored = JSON.stringify(created?.reminder ?? null);
    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const zombiHp = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, zombiHp));
    await ctx.ensureItem(mage, created.uuid, { system: { method: "atwill" } });
    const cast = async () => {
      const used = await ctx.use({ tokenId: mage.id, identifier: ID, activityType: "save", targetTokenIds: [zombi.id] });
      await ctx.settle(used.usageMessageId).catch(() => null);
      await pause(800);
      return { id: used.usageMessageId, card: await hb("rappelCarte", { messageId: used.usageMessageId }) };
    };
    const first = await cast();
    ctx.expect(first.card.found && first.card.present && first.card.inLog, `option on: the card carries the reminder (${JSON.stringify({ present: first.card.present, inLog: first.card.inLog })})`);

    // --- 3. Option off: no block anywhere, switches kept with a hint, nothing stored changed ----------------------------------
    const off = await hb("rappelOption", { on: false, messageId: first.id });
    ctx.expect(off.on === false && off.inLog === false, `option off: the card already in the log loses its block (${JSON.stringify(off)})`);
    const firstAgain = await hb("rappelCarte", { messageId: first.id });
    ctx.expect(firstAgain.found && !firstAgain.present, "that card drawn again: no block");
    const second = await cast();
    ctx.expect(second.card.found && !second.card.present && !second.card.inLog, `a new cast: no block (${JSON.stringify({ present: second.card.present, inLog: second.card.inLog })})`);
    const win = await hb("collerFenetre", { text: TEXT });
    ctx.expect(/Remind in chat what is left to handle by hand|Rappeler dans le chat/.test(win.texte ?? "") && OFF_HINT.test(win.texte ?? ""),
      "the paste window keeps its switch and says the option is off");
    await hb("fermer");
    const creatorOff = await hb("rappelCreateur", { identifier: ID });
    ctx.expect(creatorOff.found && creatorOff.checked && creatorOff.offHint && OFF_HINT.test(creatorOff.texte ?? ""),
      `the creator keeps its switch ticked and says the option is off (${JSON.stringify(creatorOff)})`);
    await hb("fermer");
    const item = await hb("rappel", { uuid: created.uuid });
    ctx.expect(!item.shown && JSON.stringify(item.flag) === stored, `the item's stored reminder is untouched (${JSON.stringify({ shown: item.shown, flag: item.flag })})`);

    // --- 4. Option back on: the blocks come back ------------------------------------------------------------------------------
    const on = await hb("rappelOption", { on: true, messageId: second.id });
    ctx.expect(on.on === true && on.inLog === true, `option on again: the card drawn while it was off now carries the block (${JSON.stringify(on)})`);
    const back = await hb("rappelOption", { messageId: first.id });
    ctx.expect(back.inLog === true, "and so does the first card");
    const creatorOn = await hb("rappelCreateur", { identifier: ID });
    ctx.expect(creatorOn.found && !creatorOn.offHint, "the creator's hint is gone");
    await hb("fermer");
  }
};
