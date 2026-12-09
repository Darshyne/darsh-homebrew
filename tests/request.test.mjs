import { describe, it, expect } from "vitest";
import { buildRequest, itemFacts, importerOf, searchFor, existingIssue, requestOffer, REPOSITORY, URL_LIMIT, FORM_FIELDS, ISSUE_FORM }
  from "../module/scripts/core/request.mjs";
import { describeVerdict } from "../module/scripts/core/verdict.mjs";
import { draftFrom, requestOf } from "../module/scripts/core/draft.mjs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";

const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { readText } = await core("text/spell-text.mjs");
const { RECIPES } = await core("content/recipes.mjs");

const DESCRIPTION = "Zorblax quintessix shimmerglot wieldrunk humbleflap forgottix lullabork crimsoon moonvex";
const item = {
  name: "Frost Wave", type: "spell",
  system: {
    identifier: "frost-wave",
    description: { value: `<p>${DESCRIPTION}</p>`, chat: "Wibblewobble chat flavor" },
    source: { book: "Homebrew Almanac", page: "12", rules: "2024", custom: "", license: "" },
    unidentified: { description: "Snorkelfritz secret" }
  },
  flags: { "some-importer": { page: "spells.html", source: "HBA", hash: "frost-wave_hba" } },
  _stats: { compendiumSource: "Compendium.some-importer.spells.Item.abcdefghijklmnop" }
};
const verdict = { status: "data", applies: true, identifier: "frost-wave", identifierFrom: "item", layers: [], keys: [],
  dataOnly: false, data: { activities: { save: 1, damage: 1 }, effects: 1 } };
const view = describeVerdict(verdict, { ownSource: "darsh-homebrew" });
const versions = { core: "0.300.0", homebrew: "0.4.0", dnd5e: "6.0.6", foundry: "14.367" };
const decode = url => decodeURIComponent(url);

describe("automation request: the issue", () => {
  it("never carries the item's description or any other text of the item", () => {
    const request = buildRequest({ item, view, versions });
    const sent = [request.title, request.body, decode(request.url), decode(request.formUrl)].join("\n");
    for ( const word of [...DESCRIPTION.split(" "), "Wibblewobble", "Snorkelfritz"] ) expect(sent).not.toContain(word);
  });

  it("item facts are a fixed list of fields", () => {
    expect(Object.keys(itemFacts(item)).sort()).toEqual(["book", "compendiumSource", "custom", "name", "page", "rules", "type"]);
    expect(itemFacts({ ...item, _stats: { compendiumSource: "Compendium.world.my-stuff.Item.abcdefghijklmnop" } }).compendiumSource).toBe(null);
  });

  it("a request: title, identifier, book, importer, verdict, versions", () => {
    const r = buildRequest({ item, view, versions, importer: { id: "some-importer", title: "Some Importer" } });
    expect(r.kind).toBe("request");
    expect(r.title).toBe("Automation request: Frost Wave (frost-wave)");
    for ( const s of ["`frost-wave` (written on the item)", "Homebrew Almanac, p. 12 · rules 2024", "Some Importer (some-importer)",
      "Status: data only", "save × 1, damage × 1 · effects: 1", "DAS · Core 0.300.0 · DAS · Homebrew 0.4.0 · dnd5e 6.0.6 · Foundry 14.367",
      "Compendium.some-importer.spells.Item.abcdefghijklmnop", "never included"] ) expect(r.body).toContain(s);
    expect(r.url.startsWith(`https://github.com/${REPOSITORY}/issues/new?title=`)).toBe(true);
    expect(decode(r.url)).toContain(r.body);
    expect(r.truncated).toBe(false);
  });

  it("a problem with an item that has rules, its origins named by title", () => {
    const ruled = describeVerdict({ ...verdict, status: "rules", keys: ["recast", "aura"], layers: [
      { layer: "shipped", source: null, keys: ["recast"], redundant: [] },
      { layer: "registered", source: "pack:winter", keys: ["aura"], redundant: [] }] }, { ownSource: "darsh-homebrew" });
    const r = buildRequest({ item, view: ruled, versions, titles: { packs: { winter: "Winter Pack" } },
      homebrew: { pack: { id: "winter", title: "Winter Pack" } } });
    expect(r.kind).toBe("problem");
    expect(r.title).toBe("Automation problem: Frost Wave (frost-wave)");
    expect(r.body).toContain("- DAS · Core: `recast`");
    expect(r.body).toContain("- pack \"Winter Pack\" (`winter`): `aura`");
    expect(r.body).toContain("imported with the automation pack \"Winter Pack\" (`winter`)");
    expect(r.body).toContain("What happens / what is expected");
  });

  it("a Homebrew creation is named as origin", () => {
    const r = buildRequest({ item, view, versions, homebrew: { creation: "frost-wave" } });
    expect(r.body).toContain("DAS · Homebrew creation `frost-wave`");
  });

  it("prints what the text asks for when the GM had it read (lot 4's requestOf), and nothing when it was not read", () => {
    expect(buildRequest({ item, view, versions }).body).not.toContain("Mechanics the text asks for");
    const reading = { missing: [{ gap: "noBrick", kind: "push", key: null }, { gap: "engineOnly", kind: "laterTurnsAction", key: "recast" }], unread: 2 };
    const r = buildRequest({ item, view, versions, reading });
    expect(r.body).toContain("Mechanics the text asks for and no recipe writes (read by DAS · Homebrew):\n"
      + "- push — nothing does it yet\n- laterTurnsAction (engine key `recast`) — the engine has a key for it, no recipe writes it");
    expect(r.body).toContain("Sentences of the text DAS did not understand: 2 (not quoted).");
  });

  it("a real reading of a made-up text: the request carries its mechanics, not a word of the text", () => {
    const text = "<p>The target must make a Strength saving throw or be pushed 10 feet away from you. Zorblax the target if it "
      + "willingly moves. Its quizzle turns blue while it can't sing.</p>";
    const reading = requestOf(draftFrom(readText({ html: text }), { catalogue: RECIPES }));
    expect(reading.unread).toBeGreaterThan(0);
    const r = buildRequest({ item, view, versions, reading });
    const sent = `${r.title}\n${r.body}\n${decodeURIComponent(r.url)}`;
    // Mechanic codes of the engine (`willinglyMoves`) are fine; the words of the text are not.
    expect(sent).not.toMatch(/Zorblax|quizzle|willingly moves|turns blue|\bsing\b|pushed 10 feet/);
    for ( const m of reading.missing ) expect(r.body).toContain(`- ${m.kind}`);
    expect(r.body).toContain(`Sentences of the text DAS did not understand: ${reading.unread}`);
  });

  it("an item recognized through an alias: the request names both identifiers, searches the engine's", () => {
    const aliased = describeVerdict({ ...verdict, identifier: "booming-blade", identifierFrom: "alias", alias: "booming-blade-xge" },
      { ownSource: "darsh-homebrew" });
    const r = buildRequest({ item, view: aliased, versions });
    expect(r.title).toContain("(booming-blade)");
    expect(r.body).toContain("`booming-blade` (through an alias: the item's own identifier is `booming-blade-xge`)");
    expect(r.search.query).toContain("\"booming-blade\"");
  });

  it("role selectors that found nothing are listed", () => {
    const sel = describeVerdict({ ...verdict, status: "rules", keys: ["recast"],
      layers: [{ layer: "registered", source: "pack:winter", keys: ["recast"], redundant: [] }],
      unresolved: [{ layer: "registered", source: "pack:winter", key: "zone", selector: "@save" }] }, { ownSource: "darsh-homebrew" });
    const r = buildRequest({ item, view: sel, versions, titles: { packs: { winter: "Winter Pack" } } });
    expect(r.body).toContain("- `zone`: the selector `@save` found nothing on the item (pack \"Winter Pack\" (`winter`))");
  });

  it("stays under the URL limit: lists are cut, never the identifier", () => {
    const reading = { missing: Array.from({ length: 400 }, (_, i) => ({ gap: "noBrick", kind: `mechanicNumber${i}WithAFairlyLongName`, key: null })) };
    const r = buildRequest({ item, view, versions, reading });
    expect(r.url.length).toBeLessThanOrEqual(URL_LIMIT);
    expect(r.truncated).toBe(true);
    expect(r.title).toContain("frost-wave");
    expect(r.body).toContain("`frost-wave`");
    expect(r.body).toMatch(/… and \d+ more/);
    const tiny = buildRequest({ item, view, versions, reading, limit: 900 });
    expect(tiny.url.length).toBeLessThanOrEqual(900);
    expect(tiny.title).toContain("frost-wave");
    expect(tiny.body).toContain("(truncated)");
  });

  it("the issue form URL prefills each field by its id", () => {
    const r = buildRequest({ item, view, versions });
    expect(r.formUrl).toContain(`template=${ISSUE_FORM}`);
    for ( const id of FORM_FIELDS ) expect(r.formUrl).toContain(`&${id}=`);
  });

  it("an item with no identifier: a request all the same, no search", () => {
    const r = buildRequest({ item: { name: "Odd thing", type: "feat" }, view: describeVerdict({ ...verdict, identifier: null }, { ownSource: "x" }), versions });
    expect(r.title).toBe("Automation request: Odd thing");
    expect(r.body).toContain("none — the item has no identifier");
    expect(r.search).toBe(null);
  });
});

describe("automation request: importer", () => {
  const modules = { "ddb-importer": { title: "D&D Beyond Importer" }, "some-importer": { title: "Some Importer" }, "midi-qol": { title: "Midi" } };
  const moduleOf = id => modules[id] ?? null;
  it("knows DDB Importer by its flag", () => {
    expect(importerOf({ ddbimporter: { id: 12 } }, moduleOf)).toEqual({ id: "ddb-importer", title: "D&D Beyond Importer" });
  });
  it("finds a module-id-keyed flag carrying an import mark", () => {
    expect(importerOf(item.flags, moduleOf)).toEqual({ id: "some-importer", title: "Some Importer" });
  });
  it("ignores modules that do not mark an import, unknown scopes, the system and DAS", () => {
    expect(importerOf({ "midi-qol": { onUseMacroName: "x" } }, moduleOf)).toBe(null);
    expect(importerOf({ "not-installed": { source: "x" } }, moduleOf)).toBe(null);
    expect(importerOf({ dnd5e: { source: "x" }, "dnd5e-combat": { source: "y" } }, () => ({ title: "x" }))).toBe(null);
    expect(importerOf(null, moduleOf)).toBe(null);
  });
});

describe("automation request: existing issue", () => {
  it("searches the repository for the identifier only", () => {
    const s = searchFor("frost-wave");
    expect(s.query).toBe(`repo:${REPOSITORY} is:issue is:open "frost-wave"`);
    expect(s.url.startsWith("https://api.github.com/search/issues?q=")).toBe(true);
    expect(decode(s.url)).not.toMatch(/Frost Wave|Homebrew Almanac/);
  });
  it("keeps an open issue naming the identifier as a whole word", () => {
    const answer = { items: [
      { number: 3, title: "Frost wave-2 request", body: "frost-wave-2", html_url: "u3", state: "open" },
      { number: 4, title: "PR", body: "frost-wave", html_url: "u4", state: "open", pull_request: {} },
      { number: 5, title: "Automation request: Frost Wave (frost-wave)", body: "", html_url: "https://github.com/x/5", state: "open" }] };
    expect(existingIssue(answer, "frost-wave")).toEqual({ number: 5, title: "Automation request: Frost Wave (frost-wave)", url: "https://github.com/x/5" });
    expect(existingIssue({ items: [answer.items[0]] }, "frost-wave")).toBe(null);
    expect(existingIssue({}, "frost-wave")).toBe(null);
  });
});

describe("automation request: when it is offered", () => {
  it("request for data and none, or rules when the text read asks for more; problem for rules", () => {
    expect(requestOffer({ status: "data" })).toBe("request");
    expect(requestOffer({ status: "none" })).toBe("request");
    expect(requestOffer({ status: "rules" })).toBe("problem");
    expect(requestOffer({ status: "rules" }, { missing: [{ gap: "noBrick", kind: "push", key: null }] })).toBe("request");
    expect(requestOffer({ status: "rules" }, { missing: [], unread: 3 })).toBe("problem");
    expect(requestOffer(null)).toBe(null);
    expect(requestOffer({ status: "engine" })).toBe("problem");
    expect(requestOffer({ status: "data" }, null, { state: "dnd5eEnough" })).toBe("problem");
    expect(requestOffer({ status: "data" }, { missing: [{ kind: "push" }] }, { state: "toAutomate" })).toBe("request");
    expect(requestOffer({ status: "data" }, null, { state: "notEnglish" })).toBe("request");
    expect(requestOffer({ status: "rules" }, null, { state: "automated" })).toBe("problem");
  });
});
