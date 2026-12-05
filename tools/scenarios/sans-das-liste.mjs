/**
 * "Items without DAS" (owner's request, 2026-12-05): the workshop's card and window over DAS · Core's world list of items it
 * leaves alone (`api.vanilla.list` / `add` / `remove`), and the button of an item's Homebrew window. An INVENTED world spell
 * (name and text made up here) is created for the scenario:
 *  1. the workshop tab of the DAS settings carries the "Items without DAS" card, and the card opens the window;
 *  2. the window: an empty search offers nothing; searching the spell's name finds it; "Stop automating" puts its identifier on
 *     DAS · Core's list and the row moves to "On the list"; DAS · Core's verdict says `withoutDas`;
 *  3. the item's Homebrew window says "Without DAS" and its button reads "Automate again with DAS"; clicked, the item is off the
 *     list and the button reads "Stop automating this item"; clicked again, listed again;
 *  4. back in the list window, "Automate again" takes it off: DAS · Core's list is as before.
 * Needs a DAS · Core with the list (`api.vanilla.list`): skipped otherwise. The list, the spell and the windows are put back.
 *
 * Screenshots (optional, read-only): with `DHB_CAPTURE_DIR` set, each window is captured alone (clipped to its own frame) through
 * the debugging port of the bench's off-screen Chrome (`DHB_CAPTURE_CDP`, else read from the bench's connector port).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const CORE = "dnd5e-combat";
const NAME = "Quillfire Lance (test)";
const IDENTIFIER = "test-quillfire-lance";
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** A PNG of one window of the bench's GM page (Page.captureScreenshot with a clip: reads the page, changes nothing). */
async function capture(ctx, name, rect) {
  const dir = process.env.DHB_CAPTURE_DIR;
  if ( !dir || !rect ) return;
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
      ws.send(JSON.stringify({ id: 1, method: "Page.captureScreenshot", params: { format: "png", clip: { ...rect, scale: 1 } } }));
    });
    ws.close();
    const file = join(dir, `sans-das-liste-${name}.png`);
    writeFileSync(file, Buffer.from(data, "base64"));
    ctx.log(`capture: ${file}`);
  } catch ( err ) { ctx.log(`capture ${name}: ${err.message}`); }
}

export default {
  name: "homebrew — items without DAS: the workshop card, its window (search, add, remove) and the item's button",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      let r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      for ( let i = 0; (i < 8) && !r.settled && r.callId; i++ ) r = await ctx.call("call-module-api", { callId: r.callId, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer (${JSON.stringify(r).slice(0, 300)})`);
      return r.result;
    };
    const script = (code, args={}) => ctx.call("run-script", { waitMs: 15000, args, code }).then(r => r.result ?? {});

    let first;
    try { first = await hb("sansDas"); }
    catch ( err ) {
      if ( /not a function|no function|not found|introuvable/i.test(err.message) ) { ctx.log(`no sansDas (an older Homebrew): not applicable — ${err.message}`); return; }
      throw err;
    }
    if ( !first.supported ) { ctx.log("this DAS · Core keeps no list of items without DAS: not applicable"); return; }
    const before = first.liste;
    ctx.restore(() => ctx.engine("setting", { key: "withoutDas", value: before }));
    ctx.restore(() => hb("fermer"));
    ctx.restore(() => script(`
      for ( const app of foundry.applications.instances.values() ) if ( app.element?.querySelector?.(".das-settings__cards") ) await app.close();
      const ids = game.items.filter(i => i.system?.identifier === args.identifier).map(i => i.id);
      if ( ids.length ) await Item.implementation.deleteDocuments(ids);
      return true;`, { identifier: IDENTIFIER }).catch(() => {}));
    await ctx.engine("setting", { key: "withoutDas", value: before.filter(id => id !== IDENTIFIER) });

    const made = await script(`
      const old = game.items.filter(i => i.system?.identifier === args.identifier).map(i => i.id);
      if ( old.length ) await Item.implementation.deleteDocuments(old);
      const item = await Item.implementation.create({ name: args.name, type: "spell", img: "icons/svg/fire.svg",
        system: { identifier: args.identifier, level: 1, school: "evo",
          description: { value: "<p>A lance of crackling quills streaks toward one creature you can see within range.</p>" } } });
      return { uuid: item.uuid, identifier: game.modules.get("${CORE}").api.content.identifierOf(item).id };`, { name: NAME, identifier: IDENTIFIER });
    if ( !ctx.expect(made.identifier === IDENTIFIER, `the invented spell is read under its identifier (${made.identifier})`) ) return;

    // --- 1. The card of the workshop tab ----------------------------------------------------------------------------------
    const shown = await hb("sansDasCarte", {});
    await capture(ctx, "carte-atelier", shown.rect);
    const card = await hb("sansDasCarte", { cliquer: true });
    ctx.log(`client language: ${card.language}`);
    ctx.expect(card.carte && /without DAS|sans DAS/i.test(card.texte ?? ""), `the workshop tab carries the card (${(card.texte ?? "").replace(/\s+/g, " ").slice(0, 120)})`);
    ctx.expect(card.fenetre === true, "the card opens the window");
    // The settings window is closed: the screenshots of the next windows show nothing behind them.
    await script(`
      for ( const app of foundry.applications.instances.values() ) if ( app.element?.querySelector?.(".das-settings__cards") ) await app.close();
      return true;`);

    // --- 2. The window: search, add ---------------------------------------------------------------------------------------
    const empty = await hb("sansDasFenetre", {});
    ctx.expect(empty.ouverte && empty.classes.includes("das-themed") && /without DAS|sans DAS/i.test(empty.titre ?? ""), `the window is open, themed (${empty.titre})`);
    ctx.expect(!empty.candidats.length && !empty.lignes.includes(IDENTIFIER), "no search: nothing offered, the spell not listed");
    ctx.expect(/dnd5e/.test(empty.texte ?? "") && /(creator|créateur)/i.test(empty.texte ?? ""), "the window says what the list does, and where to replace a rule instead");
    const found = await hb("sansDasFenetre", { chercher: "quillfire" });
    ctx.expect(found.candidats.includes(made.uuid), `searching its name finds the spell (${found.candidats.length} found)`);
    const added = await hb("sansDasFenetre", { chercher: "quillfire", ajouter: made.uuid });
    ctx.expect(added.clique && added.liste.includes(IDENTIFIER), `"Stop automating": the identifier is on DAS · Core's list (${JSON.stringify(added.liste)})`);
    ctx.expect(added.lignes.includes(IDENTIFIER) && !added.candidats.includes(made.uuid) && (added.texte ?? "").includes(NAME),
      "the row is now \"On the list\", by its name, and no longer offered");
    const verdict = (await hb("verdict", { uuid: made.uuid })).items[0]?.verdict;
    ctx.expect(verdict?.withoutDas === true, "DAS · Core's verdict says the item is listed");
    const engineView = await hb("moteur", { uuid: made.uuid });
    ctx.expect(engineView?.entry === null, "DAS · Core reads no rule for it");
    await capture(ctx, "fenetre-liste", added.rect);
    await hb("sansDasFenetre", { fermer: true });

    // --- 3. The item's Homebrew window ------------------------------------------------------------------------------------
    const view = await hb("sansDasObjet", { uuid: made.uuid });
    ctx.expect(view.ouverte && /Without DAS|Sans DAS/.test(view.texte ?? ""), "the item's window says \"Without DAS\"");
    ctx.expect(/Automate again with DAS|Automatiser de nouveau avec DAS/i.test(view.bouton ?? ""), `its button puts it back (${view.bouton})`);
    await capture(ctx, "objet-sans-das", view.rect);
    const back = await hb("sansDasObjet", { uuid: made.uuid, basculer: true });
    ctx.expect(back.listed === false && back.verdict === false, "clicked: the item is off the list");
    ctx.expect(/Stop automating this item|Ne plus automatiser cet objet/i.test(back.apres ?? "") && !/Without DAS|Sans DAS/.test((back.texte ?? "").replace(back.apres ?? "", "")),
      `the button now offers to stop (${back.apres})`);
    await capture(ctx, "objet-bouton", back.rect);
    const listWindow = await hb("sansDasFenetre", { chercher: "" });
    ctx.expect(!listWindow.lignes.includes(IDENTIFIER), "the list window follows (the row is gone)");
    const again = await hb("sansDasObjet", { uuid: made.uuid, basculer: true });
    ctx.expect(again.listed === true && /Automate again with DAS|Automatiser de nouveau avec DAS/i.test(again.apres ?? ""), "clicked again: listed again");

    // --- 4. Taken off from the list window --------------------------------------------------------------------------------
    const removed = await hb("sansDasFenetre", { chercher: "", retirer: IDENTIFIER });
    ctx.expect(removed.clique && !removed.liste.includes(IDENTIFIER) && !removed.lignes.includes(IDENTIFIER), "\"Automate again\" in the list window takes it off");
    const final = (await hb("verdict", { uuid: made.uuid })).items[0]?.verdict;
    ctx.expect(final?.withoutDas === false, "the verdict no longer says listed");
    await pause(300);
  }
};
