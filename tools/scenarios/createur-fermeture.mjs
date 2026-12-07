/**
 * The creator asks before closing over unsaved changes (user's decision, 2026-12-07; the draft's `saved` flag).
 *
 *  1. A blank creator, closed by its header button: it closes at once (nothing to lose), no question.
 *  2. A creator from nothing: « Next », « Feat » ticked, « Next », a name typed; the header button: the question opens, in the
 *     dnd5e look (`dnd5e2`) with its title shown (the system hides a dialog's title), naming the draft; a second click on the
 *     header button opens no second question. « Back to the creator »: the window stays, with what was typed. Closed again,
 *     « Close without saving »: the window closes.
 *  3. A creation reopened (saved): closed at once. Reopened, an automation added: the question; « Back »; the automation removed
 *     and « Save »: closed at once.
 *  4. The test tools (`api.mcp.fermer`) close a window with unsaved changes without asking.
 *  Every step: no translation key shown raw, no console error from the workshop.
 * Removes its creation and its item.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios/createur-fermeture.mjs"` (from the Core's
 * repo), or on the bench: `npm run banc:passe -- --module darsh-homebrew "<Homebrew repo>" createur-fermeture`.
 */
const WARD = "scenario-close-ward";
const RAW_KEY = /\b(?:DHB|DND5ECOMBAT|DND5E)\.[A-Z][\w.]*/g;

/** Page-side helpers prepended to every snippet run in the GM client: the creator `args.id`, its question, clicks. */
const PAGE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
const app = () => foundry.applications.instances.get(args.id);
const settle = async (ms=450) => { await sleep(ms); for ( let i = 0; (i < 40) && !app()?.rendered; i++ ) await sleep(50); };
const click = async sel => { const b = app()?.element?.querySelector(sel); if ( !b ) return false; b.click(); await settle(); return true; };
const change = async (sel, value) => {
  const el = app()?.element?.querySelector(sel);
  if ( !el ) return false;
  if ( (el.type === "checkbox") || (el.type === "radio") ) el.checked = true; else el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
  await settle();
  return true;
};
const questions = () => Array.from(foundry.applications.instances.values()).filter(a => a.rendered && a.element?.classList.contains("dhb-confirm"));
/** The header's close button, as the GM clicks it. */
const headerClose = async () => { app()?.element?.querySelector('.window-header [data-action="close"]')?.click(); await sleep(600); };
const question = () => {
  const q = questions()[0];
  const title = q?.element?.querySelector(".window-header .window-title");
  return q ? { count: questions().length, classes: Array.from(q.element.classList), title: title?.textContent?.trim() ?? null,
    titleVisible: title ? getComputedStyle(title).visibility === "visible" : false, texte: q.element.innerText ?? "",
    buttons: Array.from(q.element.querySelectorAll("button[data-action]")).map(b => b.dataset.action) } : null;
};
const answer = async action => { questions()[0]?.element?.querySelector(\`button[data-action="\${action}"]\`)?.click(); await sleep(600); };
const view = () => { const a = app(); return { rendered: !!a?.rendered, step: a?.draft?.step ?? null, name: a?.draft?.name ?? null,
  saved: a ? !!a.draft.saved : null, texte: a?.element?.innerText ?? "" }; };
`;

export default {
  name: "homebrew — the creator asks before closing over unsaved changes",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const js = async (code, args={}) => {
      const r = await ctx.call("run-script", { code: PAGE + code, args, waitMs: 20000 });
      if ( r?.error ) throw new Error(`run-script: ${r.error}`);
      return r?.result;
    };
    const cleanUp = async () => {
      await js(`for ( const q of questions() ) await q.close(); return true;`, {}).catch(() => {});
      await hb("fermer").catch(() => {});
      await hb("retirer", { identifier: WARD, deleteItem: true }).catch(() => {});
    };
    await cleanUp();
    ctx.restore(cleanUp);
    await ctx.clientErrors();

    const words = await js(`return Object.fromEntries(["DHB.Fermer.Titre", "DHB.Fermer.Oui", "DHB.Fermer.Non"].map(k => [k, game.i18n.localize(k)]));`);
    const noRaw = (texte, label) => {
      const raw = [...new Set(String(texte ?? "").match(RAW_KEY) ?? [])];
      ctx.expect(!raw.length, `${label}: no translation key shown raw${raw.length ? ` (${raw.join(", ")})` : ""}`);
    };

    // --- 1. Blank: closes at once -----------------------------------------------------------------------------------------------
    const blankId = await js(`const a = await game.modules.get("darsh-homebrew").api.open(); await sleep(600); return a?.id ?? null;`);
    ctx.expect(!!blankId, "a blank creator opens");
    let r = await js(`await headerClose(); return { view: view(), question: question() };`, { id: blankId });
    ctx.expect(!r.question, `blank creator: no question on closing (${JSON.stringify(r.question)})`);
    ctx.expect(!r.view.rendered, "blank creator: closed at once");

    // --- 2. From nothing, a name typed: the question ----------------------------------------------------------------------------
    const id = await js(`const a = await game.modules.get("darsh-homebrew").api.open(); await sleep(600); return a?.id ?? null;`);
    r = await js(`await click('[data-action="next"]'); await change('[data-state="nature"][value="feat"]');
      await click('[data-action="next"]'); await change('[data-state="name"]', "Scenario Close Ward"); return view();`, { id });
    ctx.expect(r.step === "identity" && r.name === "Scenario Close Ward" && r.saved === false, `typed at the identity step, unsaved (${JSON.stringify({ step: r.step, name: r.name, saved: r.saved })})`);
    r = await js(`await headerClose(); const first = question(); await headerClose(); return { first, second: question(), view: view() };`, { id });
    const q = r.first;
    ctx.expect(!!q, "closing over unsaved changes asks first");
    ctx.expect(q?.classes?.includes("dnd5e2") && q.classes.includes("dhb-confirm"), `the question wears the dnd5e look (${(q?.classes ?? []).join(" ")})`);
    ctx.expect(q?.titleVisible && q.title === words["DHB.Fermer.Titre"], `its title is shown: « ${q?.title} »`);
    ctx.expect(q?.texte?.includes("Scenario Close Ward"), `it names the draft (${q?.texte?.replace(/\s+/g, " ").slice(0, 160)})`);
    // The dnd5e look sets buttons in capitals: compared without case.
    const upper = String(q?.texte ?? "").toUpperCase();
    ctx.expect(upper.includes(words["DHB.Fermer.Oui"].toUpperCase()) && upper.includes(words["DHB.Fermer.Non"].toUpperCase()),
      `its two buttons say close / back (${(q?.buttons ?? []).join(", ")})`);
    noRaw(q?.texte, "the question");
    ctx.expect(r.second?.count === 1, `a second click on the header asks no second question (${r.second?.count})`);
    ctx.expect(r.view.rendered, "the creator stays open while the question is asked");
    r = await js(`await answer("no"); return { view: view(), question: question() };`, { id });
    ctx.expect(!r.question && r.view.rendered && r.view.step === "identity" && r.view.name === "Scenario Close Ward",
      `« Back to the creator »: the window stays, with what was typed (${JSON.stringify({ rendered: r.view.rendered, step: r.view.step, name: r.view.name })})`);
    r = await js(`await headerClose(); const asked = !!question(); await answer("yes"); return { asked, view: view(), question: question() };`, { id });
    ctx.expect(r.asked && !r.view.rendered && !r.question, `« Close without saving »: the window closes (${JSON.stringify({ asked: r.asked, rendered: r.view.rendered })})`);

    // --- 3. A saved creation: closes at once; an unsaved change asks; saved again, closes at once ------------------------------
    await hb("creer", { nature: "feat", name: "Scenario Close Ward", identifier: WARD });
    const wardId = `darsh-homebrew-creator-${WARD}`;
    r = await js(`await game.modules.get("darsh-homebrew").api.open(args.ward); await sleep(800); const before = view();
      await headerClose(); return { before, view: view(), question: question() };`, { id: wardId, ward: WARD });
    ctx.expect(r.before.rendered && r.before.saved === true, `a creation reopened is saved (${JSON.stringify({ step: r.before.step, saved: r.before.saved })})`);
    ctx.expect(!r.question && !r.view.rendered, "a saved creation closes at once");
    r = await js(`await game.modules.get("darsh-homebrew").api.open(args.ward); await sleep(800);
      const added = await click('[data-action="addRecipe"]'); const after = view();
      await headerClose(); const asked = question(); await answer("no");
      return { added, after, asked, view: view() };`, { id: wardId, ward: WARD });
    ctx.expect(r.added && r.after.saved === false, `an automation added: unsaved (${JSON.stringify({ added: r.added, saved: r.after.saved })})`);
    ctx.expect(!!r.asked && r.view.rendered, "closing asks; « Back » keeps the window");
    r = await js(`await click('[data-action="removeRecipe"]'); await click('[data-action="save"]'); await sleep(400); const after = view();
      await headerClose(); return { after, view: view(), question: question() };`, { id: wardId });
    ctx.expect(r.after.saved === true, `removed and saved (${JSON.stringify({ saved: r.after.saved })})`);
    ctx.expect(!r.question && !r.view.rendered, "saved again: closes at once");
    noRaw(r.after.texte, "the creator");

    // --- 4. Test tools close without asking -------------------------------------------------------------------------------------
    const toolId = await js(`const a = await game.modules.get("darsh-homebrew").api.open(); await sleep(600);
      a.draft.name = "Dirty"; a.draft.saved = false; return a.id;`);
    await hb("fermer");
    r = await js(`await sleep(400); return { view: view(), question: question() };`, { id: toolId });
    ctx.expect(!r.view.rendered && !r.question, "api.mcp.fermer closes an unsaved creator without asking");

    const errors = (await ctx.clientErrors()).filter(e => /darsh-homebrew/.test(`${e.message ?? e.text ?? ""} ${e.stack ?? ""}`));
    ctx.expect(!errors.length, `no console error from the workshop${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
