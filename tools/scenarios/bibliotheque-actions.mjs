/**
 * The library's buttons, clicked as a GM clicks them (Homebrew ++), and its look in light and dark — invented names, SRD models.
 *
 *  - Two creations (a variant of Fire Bolt with one automation, a feat without) and a workshop creature: each has its row, with its
 *    kind, origin and state; the creature's row offers its own actions (no duplicate, no remove).
 *  - On the variant's row: « Sheet » opens the item's sheet, « Automation » the creator on its automation step, « Homebrew » the verdict
 *    window, « Duplicate » makes `<id>-copy` (its own item, same automations) — it appears in the library; « Remove » asks first, and
 *    confirmed (« delete the item too » ticked) removes the creation and its item, and its row.
 *  - Clicking the creature's name opens the creature window.
 *  - Light and dark (DAS theme for this user, `uiThemeUser`): the library and the creator take the scheme (`theme-light` / `theme-dark`),
 *    their background changes, no translation key is shown raw, and the window's words are those of the client's language.
 *  - No console error from the workshop.
 * Removes what it made; the user's theme and library preferences are put back.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios/bibliotheque-actions.mjs"`, or on the bench
 * (`LANGUE=fr` for the French client).
 */
const FIRE_BOLT = "Compendium.dnd5e.spells24.Item.phbsplFireBolt00";
const BOLT = "scenario-library-bolt";
const EMPTY = "scenario-library-feat";
const COPY = `${BOLT}-copy`;
const CREATURE = "library-newt";
const RAW_KEY = /\b(?:DHB|DND5ECOMBAT|DND5E)\.[A-Z][\w.]*/g;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const NEWT = `Library Newt
Tiny Beast, Unaligned
AC 11 Initiative +1 (11)
HP 3 (1d4 + 1)
Speed 20 ft., Swim 20 ft.
MOD SAVE MOD SAVE MOD SAVE
Str 3 −4 −4 Dex 12 +1 +1 Con 12 +1 +1
Int 1 −5 −5 Wis 10 +0 +0 Cha 3 −4 −4
Senses Passive Perception 10
Languages None
CR 0 (XP 10; PB +2)
Actions
Bite. Melee Attack Roll: +3, reach 5 ft. Hit: 1 (1d4 − 1) Piercing damage.`;

/** Page-side: the library window, a row's button, the open windows. */
const PAGE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lib = () => foundry.applications.instances.get("darsh-homebrew-library");
const rendered = () => Array.from(foundry.applications.instances.values()).filter(a => a.rendered);
const press = async (key, action) => {
  const b = lib()?.element?.querySelector(\`[data-key="\${CSS.escape(key)}"] [data-action="\${action}"]\`);
  if ( !b ) return false;
  b.click();
  await sleep(900);
  return true;
};
`;

export default {
  name: "homebrew — the library's buttons (sheet, automation, verdict, duplicate, remove, creature), light and dark",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const js = async (code, args={}) => (await ctx.call("run-script", { code: PAGE + code, args, waitMs: 20000 }))?.result;
    const cleanUp = async () => {
      await js(`for ( const a of rendered() ) if ( /^darsh-homebrew|ItemSheet|DialogV2/.test(a.id + " " + a.constructor.name) && !a.id.startsWith("darsh-homebrew-library") ) await a.close({ discard: true }); return true;`).catch(() => {});
      await hb("fermer").catch(() => {});
      for ( const id of [BOLT, EMPTY, COPY] ) await hb("retirer", { identifier: id, deleteItem: true }).catch(() => {});
      await hb("creatureRetirer", { identifier: CREATURE, deleteActor: true }).catch(() => {});
    };
    await cleanUp();
    ctx.restore(cleanUp);
    // This user's DAS theme and library choices, put back at the end.
    const before = await js(`return { theme: game.settings.get("dnd5e-combat", "uiThemeUser"), prefs: game.settings.get("darsh-homebrew", "library") };`);
    ctx.restore(() => js(`await game.settings.set("dnd5e-combat", "uiThemeUser", args.theme); await game.settings.set("darsh-homebrew", "library", args.prefs); return true;`, before));
    await js(`await game.settings.set("darsh-homebrew", "library", { ...game.settings.get("darsh-homebrew", "library"), layout: "grid", group: "kind", kinds: [], states: [] }); return true;`);
    await ctx.clientErrors();
    const lang = await js(`const en = k => foundry.utils.getProperty(game.i18n._fallback ?? {}, k) ?? null;
      const keys = ["DHB.Bibliotheque.Creer", "DHB.Bibliotheque.Coller", "DHB.Bouton.Enregistrer"];
      return { lang: game.i18n.lang, words: Object.fromEntries(keys.map(k => [k, game.i18n.localize(k)])), english: Object.fromEntries(keys.map(k => [k, en(k)])) };`);
    ctx.log(`client language: ${lang.lang}`);
    const looks = (texte, label, keys) => {
      const raw = [...new Set(String(texte ?? "").match(RAW_KEY) ?? [])];
      ctx.expect(!raw.length, `${label}: no translation key shown raw${raw.length ? ` (${raw.join(", ")})` : ""}`);
      for ( const k of keys ) {
        const word = lang.words[k];
        ctx.expect(String(texte ?? "").toLowerCase().includes(String(word).toLowerCase()) && ((lang.lang === "en") || (word !== lang.english[k])),
          `${label}: « ${word} » in the client's language (${lang.lang})`);
      }
    };

    // --- Rows ----------------------------------------------------------------------------------------------------------------------
    const boltUuid = await hb("creer", { sourceUuid: FIRE_BOLT, name: "Scenario Library Bolt", identifier: BOLT });
    const saved = await hb("automatiser", { identifier: BOLT, recipes: [{ type: "bonusDamage", values: { formula: "1d4", damageType: "cold", scope: "own" } }] });
    ctx.expect(saved.saved, "the variant's automation saved");
    await hb("creer", { nature: "feat", name: "Scenario Library Feat", identifier: EMPTY });
    const newt = await hb("creatureCreer", { text: NEWT, proposals: false });
    ctx.expect(!!newt?.uuid, `a workshop creature (${newt?.uuid})`);
    const lib = await hb("bibliotheque");
    const row = key => lib.rows.find(r => r.key === key);
    ctx.expect(row(`creation:${BOLT}`)?.kind === "spell" && row(`creation:${BOLT}`).state === "valid" && row(`creation:${BOLT}`).automations === 1,
      `the variant: a spell, valid, one automation (${JSON.stringify(row(`creation:${BOLT}`))})`);
    ctx.expect(row(`creation:${EMPTY}`)?.kind === "feature" && row(`creation:${EMPTY}`).state === "empty", "the feat: a feature, « no automation »");
    const creatureRow = lib.rows.find(r => r.document === "Actor" && r.creature && r.identifier === CREATURE);
    ctx.expect(creatureRow?.kind === "creature" && creatureRow.origin === "creation", `the creature: its own row (${JSON.stringify(creatureRow && { kind: creatureRow.kind, origin: creatureRow.origin, state: creatureRow.state })})`);

    // --- The window and its buttons ------------------------------------------------------------------------------------------------
    let win = await hb("bibliothequeFenetre", { query: "scenario library" });
    ctx.expect(win.visible.includes(`creation:${BOLT}`) && win.visible.includes(`creation:${EMPTY}`), `the search shows both creations (${win.visible.join(", ")})`);
    looks(win.texte, "library", ["DHB.Bibliotheque.Creer", "DHB.Bibliotheque.Coller"]);
    await hb("bibliothequeFenetre", { query: "" });
    const actionsOf = key => js(`return Array.from(lib()?.element?.querySelectorAll(\`[data-key="\${CSS.escape(args.key)}"] [data-action]\`) ?? []).map(b => b.dataset.action);`, { key });
    const creatureKey = creatureRow?.key ?? "";
    const cActions = await actionsOf(creatureKey);
    ctx.expect(cActions.includes("automation") && cActions.includes("sheet") && !cActions.includes("duplicate") && !cActions.includes("remove"),
      `the creature's row: its window, sheet, no duplicate or remove (${cActions.join(", ")})`);

    let r = await js(`await press(args.key, "sheet"); const item = await fromUuid(args.uuid); const open = !!item?.sheet?.rendered; await item?.sheet?.close(); return open;`, { key: `creation:${BOLT}`, uuid: boltUuid });
    ctx.expect(r, "« Sheet » opens the item's sheet");
    r = await js(`await press(args.key, "automation"); const a = foundry.applications.instances.get("darsh-homebrew-creator-" + args.id);
      const out = { open: !!a?.rendered, step: a?.draft?.step ?? null, texte: a?.element?.innerText ?? "" }; return out;`, { key: `creation:${BOLT}`, id: BOLT });
    ctx.expect(r.open && r.step === "automation", `« Automation » opens the creator on its automation step (${r.step})`);
    looks(r.texte, "creator", ["DHB.Bouton.Enregistrer"]);
    await hb("fermer");
    await hb("bibliothequeFenetre", {});
    r = await js(`await press(args.key, "verdict"); const v = rendered().find(a => a.constructor.name === "VerdictWindow");
      const out = { open: !!v, texte: v?.element?.innerText ?? "" }; await v?.close(); return out;`, { key: `creation:${BOLT}` });
    ctx.expect(r.open, "« Homebrew » opens the verdict window");
    const vraw = [...new Set(r.texte.match(RAW_KEY) ?? [])];
    ctx.expect(!vraw.length, `verdict window: no translation key shown raw${vraw.length ? ` (${vraw.join(", ")})` : ""}`);
    await js(`await press(args.key, "duplicate"); await sleep(1200); return true;`, { key: `creation:${BOLT}` });
    const etat = await hb("etat");
    ctx.expect(etat.creations[COPY]?.recipes?.length === 1 && etat.creations[COPY].uuid !== boltUuid, `« Duplicate »: ${COPY}, its own item, same automation`);
    win = await hb("bibliothequeFenetre", {});
    ctx.expect(win.visible.includes(`creation:${COPY}`), "the copy appears in the library");
    r = await js(`press(args.key, "remove");
      let d = null;
      for ( let i = 0; (i < 40) && !d; i++ ) { await sleep(100); d = rendered().find(a => a.constructor.name === "DialogV2" && a.element?.querySelector('[data-action="yes"]')); }
      if ( !d ) return { dialog: false };
      const texte = d.element.innerText;
      const box = d.element.querySelector('input[name="deleteItem"]');
      d.element.querySelector('[data-action="yes"]').click();
      await sleep(1500);
      return { dialog: true, texte, ticked: !!box?.checked };`, { key: `creation:${COPY}` });
    ctx.expect(r.dialog && r.ticked, `« Remove » asks first, « delete the item too » ticked (${(r.texte ?? "").replace(/\s+/g, " ").slice(0, 120)})`);
    const after = await hb("etat");
    const copyUuid = etat.creations[COPY]?.uuid;
    ctx.expect(!after.creations[COPY] && !after.enregistre.includes(COPY), "confirmed: the creation is gone, DAS · Core no longer has it");
    ctx.expect(!(await hb("existe", { uuid: copyUuid })), "its item is deleted from the compendium");
    await pause(500);
    win = await hb("bibliothequeFenetre", {});
    ctx.expect(!win.visible.includes(`creation:${COPY}`), "its row is gone");
    r = await js(`const el = lib()?.element?.querySelector(\`[data-key="\${CSS.escape(args.key)}"] [data-action="openRow"]\`); el?.click(); await sleep(1200);
      const w = rendered().find(a => a.constructor.name === "CreatureReview"); return { open: !!w, texte: w?.element?.innerText ?? "" };`, { key: creatureKey });
    ctx.expect(r.open && /Library Newt/.test(r.texte), "clicking the creature's name opens the creature window");
    await hb("fermer");

    // --- Light and dark ----------------------------------------------------------------------------------------------------------
    const look = async theme => js(`await game.settings.set("dnd5e-combat", "uiThemeUser", args.theme);
      await sleep(600);
      const api = game.modules.get("darsh-homebrew").api;
      await api.library(); await sleep(900);
      const c = await api.open(args.id); await sleep(900);
      const of = app => { const el = app?.element; const body = el?.querySelector(".window-content") ?? el;
        return { classes: Array.from(el?.classList ?? []).filter(x => /^theme-|^das-theme|dnd5e2/.test(x)), bg: body ? getComputedStyle(body).backgroundColor : null,
          color: body ? getComputedStyle(body).color : null, texte: el?.innerText ?? "" }; };
      const out = { library: of(lib()), creator: of(foundry.applications.instances.get("darsh-homebrew-creator-" + args.id)) };
      for ( const a of rendered() ) if ( a.id.startsWith("darsh-homebrew-") ) await a.close({ discard: true });
      return out;`, { theme, id: BOLT });
    const light = await look("dnd5e-light");
    const dark = await look("dnd5e-dark");
    for ( const [name, l, d] of [["library", light.library, dark.library], ["creator", light.creator, dark.creator]] ) {
      ctx.expect(l.classes.includes("theme-light") && d.classes.includes("theme-dark"), `${name}: light then dark scheme (${l.classes.join(" ")} | ${d.classes.join(" ")})`);
      ctx.expect(!!l.bg && !!d.bg && (l.bg !== d.bg || l.color !== d.color), `${name}: its colours change (${l.bg}/${l.color} → ${d.bg}/${d.color})`);
      for ( const [scheme, v] of [["light", l], ["dark", d]] ) {
        const raw = [...new Set(v.texte.match(RAW_KEY) ?? [])];
        ctx.expect(!raw.length, `${name}, ${scheme}: no translation key shown raw${raw.length ? ` (${raw.join(", ")})` : ""}`);
      }
    }

    const errors = (await ctx.clientErrors()).filter(e => /darsh-homebrew/.test(`${e.message ?? e.text ?? ""} ${e.stack ?? ""}`));
    ctx.expect(!errors.length, `no console error from the workshop${errors.length ? ` — ${errors.map(e => e.message ?? e.text).join(" | ").slice(0, 300)}` : ""}`);
  }
};
