/**
 * The "left to handle by hand" reminder (core/reminder.mjs) and the creature switch (core/features.mjs). Invented sentences only.
 */
import { describe, it, expect } from "vitest";
import { reminderFrom, reminderOf, remindsNow, withoutAutomated, shortQuote, QUOTE_MAX, REMINDER_KINDS } from "../module/scripts/core/reminder.mjs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { proposalKey, summaryOf } from "../module/scripts/core/summary.mjs";
import { fieldsFrom } from "../module/scripts/core/import.mjs";
import { draftFrom } from "../module/scripts/core/draft.mjs";
import { normalizeStore } from "../module/scripts/core/creations.mjs";
import { FEATURES, creaturesEnabled } from "../module/scripts/core/features.mjs";

/** A summary as core/summary.mjs `summaryOf` returns it, for an invented spell. */
const summary = () => ({
  automated: [
    { proposal: 0, type: "retaliation", values: { formula: "1d6", damageType: "cold" }, state: "read", checked: true, fragments: ["Frost answers any blow."] },
    { proposal: 1, type: "casterMark", values: {}, state: "toCheck", checked: false, fragments: ["A pale sigil glows on you."] }
  ],
  sheet: [{ kind: "save", values: {}, fragment: "Each creature makes a Dexterity saving throw." }],
  manual: [
    { kind: "lightDim", reason: "engineCannot", fragment: "Bright   light within 10 feet\nturns dim." },
    { kind: "lightDim", reason: "engineCannot", fragment: "Bright   light within 10 feet\nturns dim." }
  ],
  unread: [{ fragment: "The snow remembers your name." }],
  counts: {}, spans: []
});

describe("reminderFrom", () => {
  it("lists what is by hand, not understood and left unticked, once each, with short one-line quotes", () => {
    const r = reminderFrom(summary());
    expect(r.on).toBe(true);
    expect(r.lines.map(l => l.kind)).toEqual(["manual", "unread", "unticked"]);
    expect(r.lines[0]).toEqual({ kind: "manual", mechanic: "lightDim", reason: "engineCannot", fragment: "Bright light within 10 feet turns dim." });
    expect(r.lines[2]).toMatchObject({ kind: "unticked", recipe: "casterMark", key: proposalKey({ type: "casterMark", values: {} }), fragment: "A pale sigil glows on you." });
    expect(REMINDER_KINDS).toEqual(["manual", "unread", "unticked"]);
  });

  it("keeps the GM's switch, and gives no line when nothing is left", () => {
    expect(reminderFrom(summary(), { on: false }).on).toBe(false);
    expect(reminderFrom({ automated: [{ type: "x", values: {}, checked: true, fragments: [] }], manual: [], unread: [] }).lines).toEqual([]);
    expect(reminderFrom(null).lines).toEqual([]);
  });

  it("cuts a long quote at a word, with an ellipsis", () => {
    const long = "The frost spreads ".repeat(30);
    const q = shortQuote(long);
    expect(q.length).toBeLessThanOrEqual(QUOTE_MAX + 1);
    expect(q.endsWith("…")).toBe(true);
    expect(q).not.toMatch(/\s…$/);
  });
});

describe("the reminder of a pasted text read by DAS · Core", async () => {
  const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
  const { readText } = await core("text/spell-text.mjs");
  const { RECIPES } = await core("content/recipes.mjs");
  // The bench scenario's invented spell (tools/scenarios/rappel-manuel.mjs).
  const RIME = `Rime Whisper
Level 1 Evocation
Casting Time: 1 action
Range: 60 feet
Components: V, S
Duration: Instantaneous

A breath of frozen air rushes at one creature you can see within range. The target must succeed on a Constitution saving throw or take 2d6 cold damage. Dim light within 30 feet of the target becomes darkness.`;
  it("keeps the statement DAS leaves to the GM, and nothing the sheet holds", () => {
    const reading = readText({ text: RIME, language: "en" });
    const { fields } = fieldsFrom(reading, {});
    const draft = draftFrom(reading, { catalogue: RECIPES });
    const r = reminderFrom(summaryOf(reading, draft, fields, { catalogue: RECIPES }));
    expect(r.lines.length).toBeGreaterThanOrEqual(1);
    expect(r.lines.some(l => /Dim light/.test(l.fragment))).toBe(true);
    expect(r.lines.some(l => /Constitution saving throw/.test(l.fragment))).toBe(false);
  });
});

describe("reminderOf and remindsNow", () => {
  it("drops malformed lines and unknown kinds", () => {
    const r = reminderOf({ on: true, lines: [{ kind: "manual", mechanic: "x", fragment: "A sentence." }, { kind: "bogus", fragment: "no" }, "text", { kind: "unread" }] });
    expect(r.lines).toEqual([{ kind: "manual", mechanic: "x", reason: "", fragment: "A sentence." }]);
    expect(reminderOf(undefined)).toEqual({ on: false, lines: [] });
  });

  it("shows when on and not empty; the creation record's switch wins over the item's", () => {
    const raw = reminderFrom(summary());
    expect(remindsNow(raw)).toBe(true);
    expect(remindsNow({ ...raw, on: false })).toBe(false);
    expect(remindsNow(raw, false)).toBe(false);
    expect(remindsNow({ ...raw, on: false }, true)).toBe(true);
    expect(remindsNow({ on: true, lines: [] }, true)).toBe(false);
  });

  it("the world option off hides every reminder, whatever the item and the record say", () => {
    const raw = reminderFrom(summary());
    expect(remindsNow(raw, undefined, { enabled: false })).toBe(false);
    expect(remindsNow(raw, true, { enabled: false })).toBe(false);
    expect(remindsNow({ ...raw, on: true }, undefined, { enabled: false })).toBe(false);
  });

  it("the world option on (the default) leaves the decision to the item and the record", () => {
    const raw = reminderFrom(summary());
    expect(remindsNow(raw, undefined, { enabled: true })).toBe(true);
    expect(remindsNow(raw, false, { enabled: true })).toBe(false);
    expect(remindsNow({ ...raw, on: false }, true, { enabled: true })).toBe(true);
    expect(remindsNow({ on: true, lines: [] }, undefined, { enabled: true })).toBe(false);
  });

  it("switching the option off then on again finds the stored reminder unchanged", () => {
    const raw = reminderFrom(summary());
    const before = JSON.stringify(raw);
    expect(remindsNow(raw, undefined, { enabled: false })).toBe(false);
    expect(JSON.stringify(raw)).toBe(before);
    expect(remindsNow(raw, undefined, { enabled: true })).toBe(true);
  });
});

describe("withoutAutomated", () => {
  it("removes an unticked proposal once it is among the recipes, and keeps the statements with no recipe", () => {
    const raw = reminderFrom(summary());
    const same = withoutAutomated(raw, [{ type: "retaliation", values: { formula: "1d6", damageType: "cold" } }]);
    expect(same.changed).toBe(false);
    const set = withoutAutomated(raw, [{ type: "casterMark", values: {} }]);
    expect(set.changed).toBe(true);
    expect(set.reminder.lines.map(l => l.kind)).toEqual(["manual", "unread"]);
  });
});

describe("the creation record keeps the GM's reminder switch", () => {
  it("normalizeStore keeps a boolean `reminder`, drops anything else", () => {
    const base = { uuid: "Compendium.world.x.Item.abc", name: "Frost Ward", recipes: [] };
    const store = normalizeStore({ v: 1, entries: { a: { ...base, reminder: false }, b: { ...base, reminder: "no" }, c: base } });
    expect(store.entries.a.reminder).toBe(false);
    expect("reminder" in store.entries.b).toBe(false);
    expect("reminder" in store.entries.c).toBe(false);
  });
});

describe("creatures are switched off for now", () => {
  it("one constant decides; the creature code itself is untouched (tests/creature.test.mjs runs it)", () => {
    expect(FEATURES.creatures).toBe(false);
    expect(creaturesEnabled()).toBe(false);
  });
});
