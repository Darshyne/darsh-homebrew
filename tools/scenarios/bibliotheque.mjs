/**
 * The library, recognizing what already exists, and icons for created objects — invented content and SRD names only.
 *
 *  - Library: three creations (valid, without automation, in error), a copy of one on the Wizard's sheet, a synthetic pack with
 *    one item; their rows, states, copies and the Wizard's row; the window's search, filters, layouts; duplicate; timings.
 *  - Recognition: "Fireball" (an SRD name) looked up among the installed compendiums — official modules first when installed,
 *    the system's SRD, DAS · Core's verdict on the matches —, in well under a second; the workshop's own creation found under its
 *    name; the creator's identity step and the paste review say "this already exists".
 *  - Icons: a cold evocation gets icons from Foundry's ice folder, a ring from the finger folder, a model's image stays first.
 *
 * Run with the Core's runner: `node tools/scenario.mjs "<Homebrew repo>/tools/scenarios" bibliotheque` (from the Core's repo), or on
 * the bench: `npm run banc:passe -- "<Homebrew repo>/tools/scenarios/bibliotheque.mjs"`.
 */
const VALID = "essai-biblio-valide-das";
const EMPTY = "essai-biblio-vide-das";
const BROKEN = "essai-biblio-erreur-das";
const PACK = "essai-biblio-pack-das";
const PACK_ITEM = "essai-biblio-objet-pack-das";
const COPY = `${VALID}-copy`;
const RECIPES = [{ type: "bonusDamage", values: { formula: "1d4", damageType: "cold", scope: "own" } }];
const wait = ms => new Promise(r => setTimeout(r, ms));

const pack = {
  format: "das-pack", formatVersion: 2, id: PACK, title: "Library test pack", version: "1.0.0", authors: ["Scenario"], license: "MIT",
  contentVersion: 1, requires: { "dnd5e-combat": ">=0.200.0", modules: [] }, sources: {}, aliases: {},
  rules: { [PACK_ITEM]: { triggers: [{ on: "preDamageRoll", if: { "activity.identifier": PACK_ITEM }, do: [{ type: "damage", formula: "1d4", damageType: "cold" }] }] } },
  items: { documents: [{ name: "Library test trinket", type: "loot", img: "icons/commodities/gems/gem-cluster-blue-white.webp", system: { identifier: PACK_ITEM } }] }
};

// An invented text with an SRD name: only the name matters here.
const PASTED = `Fireball
Level 3 Evocation (Wizard)
Casting Time: Action
Range: 120 feet
Components: V, S
Duration: Instantaneous
A test ember grows into a burst. Each creature in a 10-foot-radius Sphere makes a Dexterity saving throw, taking 3d6 Fire damage on a failed save or half as much on a success.`;

export default {
  name: "homebrew — library, recognizing what already exists, proposed icons",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 15000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const ids = [VALID, EMPTY, BROKEN, COPY];
    const cleanUp = async () => {
      await hb("fermer");
      for ( const id of ids ) await hb("retirer", { identifier: id, deleteItem: true });
      await hb("paquetRetirer", { id: PACK, deleteItems: true });
    };
    await cleanUp();
    ctx.restore(cleanUp);

    // --- 1. What the library holds ----------------------------------------------------------------------------------------
    const validUuid = await hb("creer", { nature: "spell", name: "Library test frost", identifier: VALID, img: "icons/magic/water/projectile-ice-faceted-blue.webp" });
    const saved = await hb("automatiser", { identifier: VALID, recipes: RECIPES });
    ctx.expect(saved.saved, `automation saved (${saved.problems.join(" ; ")})`);
    await hb("creer", { nature: "feat", name: "Library test empty", identifier: EMPTY });
    await hb("creer", { nature: "weapon", name: "Library test broken", identifier: BROKEN });
    // A creation DAS · Core cannot build (an automation it does not know): written straight into the store, as an old version would.
    const store = await ctx.call("get-setting", { namespace: "darsh-homebrew", key: "creations" });
    const value = store.value ?? store.settings?.[0]?.value ?? store;
    value.entries[BROKEN].recipes = [{ type: "unknown-recipe-das", values: {} }];
    await ctx.call("set-setting", { namespace: "darsh-homebrew", key: "creations", value });
    const imported = await hb("paquetImporter", { json: JSON.stringify(pack) });
    ctx.expect(imported.imported && imported.items === 1, `pack imported with its item (${JSON.stringify(imported.summary?.errors ?? [])})`);

    const wizard = await ctx.token("Magicien");
    const { data: tok } = await ctx.call("get-scene-object", { type: "Token", objectId: wizard.id });
    await ctx.call("upsert-actor-item", { actorId: tok.actorId, itemData: { name: "Library test frost", type: "spell",
      system: { identifier: VALID }, flags: { "darsh-homebrew": { creation: true } } }, match: { path: "system.identifier", value: VALID } });
    const copyId = await ctx.itemId(wizard.id, VALID);
    ctx.restore(() => ctx.call("remove-embedded-item", { documentType: "Actor", id: tok.actorId, itemId: copyId }).catch(() => {}));
    await wait(800);

    const lib = await hb("bibliotheque", { textes: true });
    const row = key => lib.rows.find(r => r.key === key);
    ctx.log(`library: ${lib.rows.length} row(s); index ${lib.timing.index} ms, rows ${lib.timing.rows} ms, total ${lib.timing.total} ms`);
    ctx.expect(row(`creation:${VALID}`)?.state === "valid" && row(`creation:${VALID}`)?.kind === "spell", "the valid creation: a spell, valid");
    ctx.expect(row(`creation:${EMPTY}`)?.state === "empty" && row(`creation:${EMPTY}`)?.kind === "feature", "the creation without automation: a feature, « no automation »");
    ctx.expect(row(`creation:${BROKEN}`)?.state === "error" && row(`creation:${BROKEN}`)?.kind === "weapon", "the creation DAS · Core cannot build: in error");
    ctx.expect(row(`creation:${VALID}`)?.copies?.actors >= 1, `its copy on the Wizard is counted (${JSON.stringify(row(`creation:${VALID}`)?.copies)})`);
    const packRow = lib.rows.find(r => r.origin === "pack" && r.originId === PACK);
    ctx.expect(packRow?.state === "valid" && packRow?.automations === 1 && packRow?.kind === "otherItem", `the pack's item, grouped under its pack (${JSON.stringify(packRow)})`);
    const wizardRow = lib.rows.find(r => r.document === "Actor" && r.uuid === `Actor.${tok.actorId}`);
    ctx.expect(wizardRow?.count >= 1 && wizardRow.carried.includes(`creation:${VALID}`), "the Wizard's row: an actor carrying a library object");
    ctx.expect(lib.timing.total < 1500, `gathered in ${lib.timing.total} ms (index reads only)`);

    // The window: search, filters, layouts.
    let win = await hb("bibliothequeFenetre", { query: "library test", prefs: { layout: "grid", group: "kind", kinds: [], states: [] } });
    ctx.expect([VALID, EMPTY, BROKEN].every(id => win.visible.includes(`creation:${id}`)), `the search finds the three creations (${win.visible.length} shown)`);
    ctx.log(`library window: drawn in ${win.drawMs} ms, opened in ${win.openMs} ms — ${win.count}`);
    win = await hb("bibliothequeFenetre", { query: "LIBRARY TÉST", prefs: { states: ["error"] } });
    ctx.expect(win.visible.length === 1 && win.visible[0] === `creation:${BROKEN}`, `search without case or accents, filtered on « in error »: one (${win.visible.join(", ")})`);
    win = await hb("bibliothequeFenetre", { query: "bonus", prefs: { states: [], layout: "list" } });
    ctx.expect(win.visible.includes(`creation:${VALID}`), "an automation's name finds its creation, in the compact list");
    ctx.expect(/Library test frost/.test(win.texte ?? ""), "the list draws the names");

    // Duplicate.
    const copy = await hb("dupliquer", { identifier: VALID });
    ctx.expect(copy?.identifier === COPY, `duplicated as ${copy?.identifier}`);
    const etat = await hb("etat");
    ctx.expect(etat.creations[COPY]?.recipes?.length === RECIPES.length && etat.creations[COPY].uuid !== validUuid, "the copy keeps the automations, on a new object");

    // --- 2. Recognizing what already exists -------------------------------------------------------------------------------
    const first = await hb("reconnaitre", { name: "Fireball", types: ["spell"], verdicts: true, rebuild: true });
    ctx.log(`name index: ${first.entries} entries built in ${first.indexMs} ms; lookup ${first.ms} ms; ${first.hits.map(h => `${h.packageTitle} › ${h.packLabel} (${h.rank}, ${h.status})`).join(" | ")}`);
    ctx.expect(first.hits.length >= 1, "Fireball already exists in the installed compendiums");
    ctx.expect(first.hits.some(h => h.rank === "system"), "the system's SRD is among the matches");
    const ranks = first.hits.map(h => ["official", "system", "world", "module"].indexOf(h.rank));
    ctx.expect(ranks.every((r, i) => !i || r >= ranks[i - 1]), "official modules first, then the system, the world, other modules");
    ctx.expect(first.hits.slice(0, 6).every(h => h.status !== undefined), "DAS · Core's verdict read on the first matches");
    ctx.expect(first.indexMs < 1000, `name index built in ${first.indexMs} ms`);
    const second = await hb("reconnaitre", { name: "fireball!", types: ["spell"] });
    ctx.expect(!second.built && second.ms < 50, `lookup from the session's index in ${second.ms} ms`);
    ctx.expect(second.hits.length === first.hits.length, "case and punctuation ignored");
    const own = await hb("reconnaitre", { name: "Library test frost", types: ["spell"] });
    ctx.expect(own.hits.some(h => h.uuid === validUuid && h.rank === "world"), "the workshop's own creation counts (rank: world)");
    const other = await hb("reconnaitre", { name: "Fireball", types: ["weapon"] });
    ctx.expect(!other.hits.length, "another item type does not match");

    const identity = await hb("identiteFenetre", { name: "Fireball", nature: "spell" });
    ctx.expect(identity.existing.length >= 1 && /already exists/i.test(identity.texte ?? ""), "the creator's identity step says « This already exists »");
    await hb("fermer");
    const paste = await hb("collerFenetre", { text: PASTED, language: "en", nature: "spell" });
    ctx.expect(paste.step === "review" && /already exists/i.test(paste.texte ?? ""), "the paste review says « This already exists »");
    await hb("fermer");

    // --- 3. Icons -----------------------------------------------------------------------------------------------------------
    const cold = await hb("icones", { type: "spell", school: "evo", damageTypes: ["cold"], name: "Test ice wave" });
    ctx.log(`icons (${cold.ms} ms): ${cold.icons.join(", ")}`);
    ctx.expect(cold.icons.length >= 4 && cold.icons[0].startsWith("icons/magic/water/"), "a cold spell gets ice icons first");
    ctx.expect(cold.folder === "icons/magic/water", "« More… » opens the ice folder");
    const ring = await hb("icones", { type: "equipment", name: "Anneau d'essai" });
    ctx.expect(ring.icons[0]?.startsWith("icons/equipment/finger/"), `a ring (named in French) gets rings (${ring.icons[0]})`);
    const model = await hb("icones", { uuid: validUuid });
    ctx.expect(model.icons[0] === "icons/magic/water/projectile-ice-faceted-blue.webp", "a model's image stays the first proposal");
    const again = await hb("icones", { type: "spell", school: "evo", damageTypes: ["cold"], name: "Test ice wave" });
    ctx.expect(again.ms < 100, `listings kept for the session (${again.ms} ms)`);
  }
};
