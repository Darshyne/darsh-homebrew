import { describe, it, expect } from "vitest";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { draftFrom } from "../module/scripts/core/draft.mjs";
import { fieldsFrom, descriptionOf } from "../module/scripts/core/import.mjs";
import { summaryOf, paintedText, blockersOf, choicesOf, proposalKey, SUMMARY_GROUPS } from "../module/scripts/core/summary.mjs";

/**
 * The four-group summary of a pasted text (automated / on the sheet / by hand / not understood). The reader and the recipes are
 * DAS · Core's (DAS_CORE); every text here is invented.
 */
const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { readText } = await core("text/spell-text.mjs");
const { RECIPES } = await core("content/recipes.mjs");

const BRAMBLE = `Bramble Ward
[Level 4 Abjuration](https://example.org/spells?level=4&school=abjuration)
[Sample Grimoire](https://example.org/sources/sg)

Casting Time: 1 action
Range: Self
Components: V, S, M (a sprig of holly)
Duration: [Concentration](https://example.org/rules/concentration), up to 10 minutes

Barbed vines coil around you. Whenever a creature within 5 feet of you hits you with an attack, the vines lash back, dealing it 2d8 piercing damage. While the spell lasts, you have resistance to slashing damage, and you are heavily obscured to creatures more than 10 feet away.

Each creature of your choice in a 20-foot emanation must make a Strength saving throw or take 3d6 piercing damage. Plants make this saving throw with disadvantage. Undead and constructs aren't affected by this spell. Dim light within 30 feet of you becomes darkness.

Classes: [Druid](https://example.org/classes/druid), [Ranger](https://example.org/classes/ranger)`;

const pasted = text => {
  const reading = readText({ text, language: "en" });
  const { fields } = fieldsFrom(reading, {});
  const draft = draftFrom(reading, { catalogue: RECIPES });
  return { reading, fields, draft, summary: summaryOf(reading, draft, fields, { catalogue: RECIPES }) };
};

describe("the summary of a pasted text", () => {
  const { reading, fields, draft, summary } = pasted(BRAMBLE);

  it("lists the proposed recipes as automated, ticked when read word for word", () => {
    const types = summary.automated.map(a => a.type);
    expect(types).toEqual(expect.arrayContaining(["retaliation", "saveByCreatureType", "unaffectedTypes"]));
    const retaliation = summary.automated.find(a => a.type === "retaliation");
    expect(retaliation.checked).toBe(true);
    expect(retaliation.fragments.join(" ")).toMatch(/within 5 feet/);
    expect(summary.counts.proposed).toBe(summary.automated.length);
    expect(summary.counts.automated).toBe(summary.automated.filter(a => a.checked).length);
  });

  it("puts what the item's data holds on the sheet", () => {
    expect(fields.activity?.kind).toBe("save");
    const kinds = summary.sheet.map(s => s.kind);
    expect(kinds).toEqual(expect.arrayContaining(["save", "damage", "concentration"]));
  });

  it("lists by hand what is understood and not automated, with a reason", () => {
    const manual = Object.fromEntries(summary.manual.map(m => [m.kind, m.reason]));
    expect(manual).toMatchObject({ obscuredSelf: "engineCannot", lightChange: "engineCannot" });
    expect(Object.keys(manual)).toContain("activeEffect");
    for ( const m of summary.manual ) expect(["noRecipe", "engineCannot", "notOnSheet"]).toContain(m.reason);
  });

  it("leaves no rule sentence unpainted", () => {
    const body = reading.text.slice(reading.body.start, reading.body.end);
    const pieces = paintedText(reading.text, summary.spans, { from: reading.body.start, to: reading.body.end });
    expect(pieces.map(p => p.text).join("")).toBe(body);
    const bare = pieces.filter(p => !p.group).map(p => p.text).join(" ");
    expect(bare).not.toMatch(/damage|saving throw|darkness|resistance|obscured|affected/i);
    expect(new Set(pieces.map(p => p.group).filter(Boolean))).toEqual(new Set(SUMMARY_GROUPS.filter(g => g !== "unread")));
  });

  it("keeps the trailing class list out of the description", () => {
    const body = reading.text.slice(reading.body.start, reading.body.end);
    expect(body).not.toMatch(/Classes:/);
    expect(descriptionOf(`${body}\n\nClasses: Druid, Ranger`)).not.toMatch(/Classes/);
  });

  it("carries the GM's ticks to the creator by recipe and values", () => {
    const off = { ...draft, proposals: draft.proposals.map((p, i) => ({ ...p, checked: i !== 0 })) };
    const { ticked, unticked } = choicesOf(off);
    expect(unticked).toEqual([proposalKey(draft.proposals[0])]);
    expect(ticked).toHaveLength(draft.proposals.length - 1);
    expect(proposalKey({ type: "a", values: { y: 1, x: [2] } })).toBe(proposalKey({ type: "a", values: { x: [2], y: 1 } }));
  });
});

describe("a sentence with rule words the reader did not understand", () => {
  it("is listed as not understood, and painted so", () => {
    const { reading, summary } = pasted(`Glimmer Knot
Level 1 Enchantment
Casting Time: 1 action
Range: 30 feet
Duration: 1 minute

A creature you can see within range must succeed on a Wisdom saving throw or have the Charmed condition. The knot borrows the creature's shadow and weaves it into a ribbon of damage that remembers.`);
    expect(summary.unread.length).toBeGreaterThan(0);
    const pieces = paintedText(reading.text, summary.spans);
    expect(pieces.some(p => p.group === "unread" && /ribbon/.test(p.text))).toBe(true);
  });
});

describe("why Create waits", () => {
  it("names the faulty field", () => {
    expect(blockersOf([["Identite.NomRequis", {}], ["Identite.Format", { id: "x" }]], { pack: false })).toEqual([
      { key: "Identite.NomRequis", field: "name", data: {} },
      { key: "Identite.Format", field: "identifier", data: { id: "x" } },
      { key: "Pack.Absent", field: null, data: {} }
    ]);
    expect(blockersOf([], { creature: true })).toEqual([{ key: "Coller.Note.creature", field: null, data: {} }]);
  });
});

describe("paintedText", () => {
  it("lets the narrower span win", () => {
    expect(paintedText("abcdef", [{ start: 0, end: 6, group: "automated" }, { start: 2, end: 4, group: "sheet" }])).toEqual([
      { text: "ab", group: "automated" }, { text: "cd", group: "sheet" }, { text: "ef", group: "automated" }]);
  });
});
