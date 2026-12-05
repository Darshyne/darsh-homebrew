/**
 * The "left to handle by hand" reminder is discreet — an INVENTED spell, "Hush Rime Test", whose text has a save with damage and one
 * statement DAS does not automate (so its item carries a reminder). The Wizard casts it at the Zombie, then, in the chat log:
 *  - GM client: the block under the usage card is folded (one line: title and count, the quoted sentence hidden), and quiet (dimmed,
 *    no frame, no side bar, no background, no capitals, small);
 *  - a click on its line opens it (the sentence shows, full opacity); the card drawn again — as when DAS · Core updates it — keeps it
 *    open; a second click folds it, and the card drawn again stays folded;
 *  - player client (`players: true`, the bench's « claude player »): the same card carries the block, folded, for as long as
 *    `REMINDER_AUDIENCE` is "everyone"; with "gm" the player's card must not carry it. The GM opening his does not open the player's.
 *
 * Screenshots when `DHB_CAPTURE_DIR` is set (the bench's pages, through Chrome's debugging protocol): `rappel-discret-replie.png`,
 * `rappel-discret-ouvert.png` (GM), `rappel-discret-replie-joueur.png`, `rappel-discret-ouvert-joueur.png` (player).
 *
 * Needs the bench's player client (`BANC_JOUEUR`) and an engine with `api.content.readText`: not applicable otherwise.
 * Run on the bench: `npm run banc:passe -- "<Homebrew repo>/tools/scenarios/rappel-discret.mjs"`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const ID = "hush-rime-test";
const TEXT = `Hush Rime Test
Level 1 Evocation
Casting Time: 1 action
Range: 60 feet
Components: V, S
Duration: Instantaneous

A hush of frozen air reaches one creature you can see within range. The target must succeed on a Constitution saving throw or take 2d6 cold damage. Dim light within 30 feet of the target becomes darkness.`;
const pause = ms => new Promise(r => setTimeout(r, ms));
/** Chrome's debugging ports of the benches, by connector port: the GM's page, the player's page. */
const CDP = { gm: { 31426: 9333, 31436: 9334, 31446: 9335 }, player: { 31426: 9343, 31436: 9344, 31446: 9345 } };

/** A PNG of one of the bench's pages (`who`: "gm" or "player"), cut around `rect`: Page.captureScreenshot reads the page, changes nothing. */
async function capture(ctx, name, who, rect) {
  const dir = process.env.DHB_CAPTURE_DIR;
  if ( !dir ) return;
  try {
    const port = CDP[who][new URL(process.env.MCP_URL ?? "http://x").port];
    if ( !port ) return ctx.log(`capture ${name}: no debugging port`);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = targets.find(t => (t.type === "page") && /\/game/.test(t.url));
    if ( !page ) return ctx.log(`capture ${name}: no game page on ${port}`);
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    const params = { format: "png" };
    if ( rect?.width && rect?.height ) params.clip = { x: Math.max(0, rect.x - 8), y: Math.max(0, rect.y - 8), width: rect.width + 16, height: rect.height + 16, scale: 2 };
    const data = await new Promise((resolve, reject) => {
      ws.onmessage = event => { const m = JSON.parse(event.data); if ( m.id === 1 ) (m.result ? resolve(m.result.data) : reject(new Error(JSON.stringify(m.error)))); };
      ws.send(JSON.stringify({ id: 1, method: "Page.captureScreenshot", params }));
    });
    ws.close();
    const file = join(dir, `${name}.png`);
    writeFileSync(file, Buffer.from(data, "base64"));
    ctx.log(`capture: ${file}`);
  } catch ( err ) { ctx.log(`capture ${name}: ${err.message}`); }
}

export default {
  name: "homebrew — the reminder under the card is discreet: folded by default, opened by a click and kept open, quiet look, player's view",
  players: true,

  async run(ctx) {
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; (i < 8) && !r.settled && r.callId; i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("collerLire", { text: TEXT }).catch(() => undefined);
    if ( !read ) { ctx.log("no text reader (this Homebrew, or this engine): not applicable"); return; }
    const option = await hb("rappelOption");
    ctx.restore(() => hb("rappelOption", { on: option.on }));
    await hb("rappelOption", { on: true });
    await hb("retirer", { identifier: ID, deleteItem: true });
    ctx.restore(() => hb("retirer", { identifier: ID, deleteItem: true }));

    const created = await hb("collerCreer", { text: TEXT, identifier: ID });
    const count = created?.reminder?.lines?.length ?? 0;
    if ( !ctx.expect(!!created?.uuid && (count >= 1), `item created with a reminder of ${count} line(s)`) ) return;
    const audience = (await hb("rappel", { uuid: created.uuid })).audience;

    const mage = await ctx.token("Magicien");
    const zombi = await ctx.token("Zombi");
    const zombiHp = await ctx.hp(zombi);
    ctx.restore(() => ctx.setHp(zombi, zombiHp));
    await ctx.ensureItem(mage, created.uuid, { system: { method: "atwill" } });
    const used = await ctx.use({ tokenId: mage.id, identifier: ID, activityType: "save", targetTokenIds: [zombi.id] });
    await ctx.settle(used.usageMessageId).catch(() => null);
    await pause(1000);
    const messageId = used.usageMessageId;
    const view = (args={}) => hb("rappelVue", { messageId, ...args });
    const brief = v => JSON.stringify({ present: v.present, open: v.open, linesVisible: v.linesVisible, look: v.look });

    // --- GM: folded and quiet -------------------------------------------------------------------------------------------------
    const folded = await view({ show: true });
    if ( !ctx.expect(folded.card && folded.present, `GM: the card in the chat log carries the reminder (${brief(folded)})`) ) return;
    ctx.expect(folded.open === false && !folded.linesVisible, "GM: folded by default, the quoted sentence hidden");
    ctx.expect(/Left to handle by hand|À gérer à la main/.test(folded.title ?? "") && (folded.count === count), `GM: its line gives the title and the count ("${folded.title}", ${folded.count})`);
    const look = folded.look ?? {};
    ctx.expect((look.opacity < 1) && (look.borderLeft === 0) && (look.borderTop === 0) && (look.background === "none") && !look.capitals && (Number(look.weight) <= 400),
      `GM: quiet while folded — dimmed, no frame, no side bar, no background, no capitals, not bold (${JSON.stringify(look)})`);
    ctx.expect(look.chevron === true, "GM: a chevron at the end of the line says it opens");
    ctx.expect(look.height <= 22, `GM: folded, it adds one thin line to the card (${look.height} px)`);
    await capture(ctx, "rappel-discret-replie", "gm", folded.rect);

    // --- Player: the same card, before the GM opens anything -------------------------------------------------------------------
    const asPlayer = (args={}) => ctx.asPlayer(`
      for ( let i = 0; (i < 40) && !game.messages.get(args.messageId); i++ ) await new Promise(r => setTimeout(r, 250));
      const api = game.modules.get("darsh-homebrew")?.api?.mcp;
      if ( !api?.rappelVue ) return { error: "no api.mcp.rappelVue on the player's client" };
      return api.rappelVue(args);`, { messageId, ...args });
    const player = await asPlayer({ show: true });
    ctx.log(`player client: ${JSON.stringify({ user: player.user, gm: player.gm, card: player.card, present: player.present, open: player.open })}`);
    if ( ctx.expect(!player.error && (player.gm === false) && player.card, `a player client sees the usage card (${player.error ?? player.user})`) ) {
      if ( audience === "gm" ) ctx.expect(!player.present, "player: no reminder under the card (audience: GM only)");
      else {
        ctx.expect(player.present && (player.open === false) && !player.linesVisible, `player: the reminder is there, folded (audience ${audience}; ${brief(player)})`);
        ctx.expect((player.look?.opacity < 1) && (player.look?.borderLeft === 0) && !player.look?.capitals, "player: as quiet as the GM's");
      }
      await capture(ctx, "rappel-discret-replie-joueur", "player", player.rect);
    }

    // --- GM: a click opens it, the card drawn again keeps it open --------------------------------------------------------------
    const open = await view({ click: true, show: true });
    ctx.expect(open.open === true && open.linesVisible && open.lines.some(l => /Dim light/.test(l)), `GM: a click opens it, the sentence shows (${JSON.stringify(open.lines)})`);
    ctx.expect((open.look?.opacity === 1) && (open.look?.borderLeft === 0) && !open.look?.capitals, `GM: open, full opacity and still no frame (${JSON.stringify(open.look)})`);
    await capture(ctx, "rappel-discret-ouvert", "gm", open.rect);
    const redrawn = await view({ redraw: true });
    ctx.expect(redrawn.present && redrawn.open === true && redrawn.linesVisible, `GM: the card drawn again keeps it open (${brief(redrawn)})`);
    const fresh = await hb("rappelCarte", { messageId });
    ctx.expect(fresh.present && fresh.open === true, "GM: and so does any other drawing of that card (pop-out, notification)");

    if ( !player.error && player.card && (audience !== "gm") ) {
      const still = await asPlayer();
      ctx.expect(still.present && still.open === false, "player: the GM opening his does not open the player's (per client)");
      const playerOpen = await asPlayer({ click: true, show: true });
      ctx.expect(playerOpen.open === true && playerOpen.linesVisible, "player: his own click opens it");
      await capture(ctx, "rappel-discret-ouvert-joueur", "player", playerOpen.rect);
    }

    // --- GM: folded back, and it stays folded ----------------------------------------------------------------------------------
    const closed = await view({ click: true });
    ctx.expect(closed.open === false && !closed.linesVisible, "GM: a second click folds it back");
    const redrawnClosed = await view({ redraw: true });
    ctx.expect(redrawnClosed.present && redrawnClosed.open === false, "GM: the card drawn again stays folded");
  }
};
