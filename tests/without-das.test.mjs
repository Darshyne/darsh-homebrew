import { describe, it, expect } from "vitest";
import { buildNameIndex } from "../module/scripts/core/recognize.mjs";
import { listedRows, filterRows, findCandidates } from "../module/scripts/core/without-das.mjs";
import { describeVerdict, assessItem, entryDone, summarizeActor, ASSESSMENTS } from "../module/scripts/core/verdict.mjs";

const entry = (name, identifier, type="spell") => ({ uuid: `Item.${identifier}`, name, type, img: `${identifier}.webp`, identifier });
const index = buildNameIndex([
  { documentName: "Item", rank: "system", packId: "sys.spells", packLabel: "Spells", entries: [entry("Ember Lance", "ember-lance"), entry("Ember Ward", "ember-ward", "feat"),
    entry("Tide Step", "tide-step"), entry("Wanderer", "wanderer", "class")] },
  { documentName: "Item", rank: "world", packId: null, packLabel: "Items", entries: [{ ...entry("Lance de braise", "ember-lance"), uuid: "Item.worldCopy" }] }
]);

describe("items without DAS: the rows of the list", () => {
  it("names each identifier by the best-ranked item that carries it, sorted by name", () => {
    const rows = listedRows(["tide-step", "ember-lance", "nowhere-to-be-found"], index, id => id === "ember-lance");
    expect(rows.map(r => r.identifier)).toEqual(["ember-lance", "nowhere-to-be-found", "tide-step"]);
    expect(rows[0]).toMatchObject({ name: "Ember Lance", uuid: "Item.ember-lance", rule: true });
    expect(rows[1]).toMatchObject({ name: null, uuid: null, rule: false });
  });

  it("a search keeps the rows whose name or identifier holds every word", () => {
    const rows = listedRows(["tide-step", "ember-lance"], index);
    expect(filterRows(rows, "").length).toBe(2);
    expect(filterRows(rows, "lance emb").map(r => r.identifier)).toEqual(["ember-lance"]);
    expect(filterRows(rows, "tide-step").map(r => r.identifier)).toEqual(["tide-step"]);
    expect(filterRows(rows, "frost")).toEqual([]);
  });
});

describe("items without DAS: what a search offers to add", () => {
  it("one hit per identifier, the listed ones and the classes left out", () => {
    expect(findCandidates(index, "e")).toEqual([]);
    const found = findCandidates(index, "ember");
    expect(found.map(h => h.identifier)).toEqual(["ember-ward", "ember-lance"]);
    expect(found.find(h => h.identifier === "ember-lance").uuid).toBe("Item.ember-lance");
    expect(findCandidates(index, "ember", { listed: ["ember-lance"] }).map(h => h.identifier)).toEqual(["ember-ward"]);
    expect(findCandidates(index, "wanderer")).toEqual([]);
    expect(findCandidates(index, "braise").map(h => h.identifier)).toEqual(["ember-lance"]);
  });
});

describe("items without DAS: the verdict in the workshop's words", () => {
  const verdict = { status: "rules", applies: true, withoutDas: true, identifier: "ember-lance", identifierFrom: "item", layers: [{ layer: "shipped", source: null, keys: ["triggers"], redundant: [], unresolved: [] }] };
  it("a listed item is \"withoutDas\", whatever rules it has, and is not shown as done", () => {
    const view = describeVerdict(verdict, { ownSource: "darsh-homebrew" });
    expect(view.withoutDas).toBe(true);
    expect(assessItem(view, null)).toEqual({ state: "withoutDas", missing: [], unread: 0 });
    expect(entryDone(verdict)).toBe(false);
    expect(ASSESSMENTS.at(-1)).toBe("withoutDas");
  });
  it("the same item off the list is automated; an actor's list counts both", () => {
    const off = { ...verdict, withoutDas: false };
    expect(assessItem(describeVerdict(off, { ownSource: "x" }), null).state).toBe("automated");
    expect(entryDone(off)).toBe(true);
    const summary = summarizeActor([{ id: "a", name: "A", verdict }, { id: "b", name: "B", verdict: off }], { ownSource: "x" });
    expect(summary.counts).toMatchObject({ withoutDas: 1, automated: 1 });
  });
});
