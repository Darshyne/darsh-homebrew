/**
 * runtime/workshop.mjs on a fake Foundry (tests/fake-foundry.mjs): what the workshop writes to the world setting `creations`
 * when items are deleted, at start-up clean-up, when a creation is removed or its automation saved. Until now only the bench
 * scenarios covered these writes (structure audit of 2026-12-07, §3.3).
 */
import { describe, it, expect, beforeEach, beforeAll } from "vitest";
import { installFakeFoundry, FakePack, FakeItem, writes, notices, engine, store, tick } from "./fake-foundry.mjs";

const PACK = "world.darsh-homebrew";
let workshop;

/** A world with the Homebrew compendium and these items in it (`{ id: name }`), and the creations given. */
function world({ items={}, creations={}, isActiveGM=true, extraPacks=[] }={}) {
  const pack = new FakePack(PACK);
  installFakeFoundry({ isActiveGM, packs: [pack, ...extraPacks], settings: { pack: PACK, creations: store(creations) } });
  const made = Object.fromEntries(Object.entries(items).map(([id, name]) => [id, new FakeItem(pack, id, name)]));
  return { pack, items: made };
}

const uuid = id => `Compendium.${PACK}.Item.${id}`;
const creations = () => game.settings.get("darsh-homebrew", "creations").entries;
const creationWrites = () => writes.filter(w => w.key === "creations");

beforeAll(async () => {
  installFakeFoundry();
  workshop = await import("../module/scripts/runtime/workshop.mjs");
});

describe("onItemDeleted (issue #4)", () => {
  beforeEach(() => world({
    items: { a: "Frost", b: "Flame", c: "Storm" },
    creations: { frost: { uuid: uuid("a"), name: "Frost" }, flame: { uuid: uuid("b"), name: "Flame" }, storm: { uuid: uuid("c"), name: "Storm" } }
  }));

  it("a folder deleted at once removes every creation in one write: none is lost to a crossing write", async () => {
    // A compendium folder deleted: the core fires `deleteItem` once per item, without waiting for anything in between.
    const pending = ["a", "b"].map(id => workshop.onItemDeleted({ pack: PACK, uuid: uuid(id) }));
    // The first call answers for the whole batch; the next ones find nothing left.
    const [names, rest] = await Promise.all(pending);
    expect(Object.keys(creations())).toEqual(["storm"]);
    expect(creationWrites()).toHaveLength(1);
    expect(names).toEqual(["Frost", "Flame"]);
    expect(rest).toEqual([]);
    expect(notices).toEqual([{ level: "info", text: expect.stringContaining("Nettoyage.Supprimee") }]);
  });

  it("matches the exact uuid: a copy on a sheet, a world item or another client's hook removes nothing", async () => {
    await workshop.onItemDeleted({ pack: null, uuid: "Actor.x.Item.a" });
    await workshop.onItemDeleted({ pack: PACK, uuid: uuid("zzz") });
    game.user.isActiveGM = false;
    await workshop.onItemDeleted({ pack: PACK, uuid: uuid("a") });
    expect(Object.keys(creations())).toEqual(["frost", "flame", "storm"]);
    expect(writes).toEqual([]);
  });
});

describe("cleanOrphans", () => {
  it("removes the creations whose item is gone, keeps those of a missing compendium, and says so", async () => {
    world({
      items: { a: "Frost" },
      creations: {
        frost: { uuid: uuid("a"), name: "Frost" },
        gone: { uuid: uuid("b"), name: "Gone" },
        elsewhere: { uuid: "Compendium.world.deleted-pack.Item.x", name: "Elsewhere" },
        nouuid: { uuid: null, name: "No item" }
      }
    });
    const result = await workshop.cleanOrphans();
    expect(result).toEqual({ removed: ["gone", "nouuid"], unknown: ["elsewhere"] });
    expect(Object.keys(creations())).toEqual(["frost", "elsewhere"]);
    expect(creationWrites()).toHaveLength(1);
    expect(notices.map(n => n.level)).toEqual(["info", "warn"]);
  });

  it("does nothing on a client that is not the active GM", async () => {
    world({ creations: { gone: { uuid: uuid("b"), name: "Gone" } }, isActiveGM: false });
    expect(await workshop.cleanOrphans()).toEqual({ removed: [], unknown: [] });
    expect(writes).toEqual([]);
  });
});

describe("removeCreation", () => {
  it("with deleteItem, removes the creation before its item: the deletion hook then finds nothing left to clean", async () => {
    const { items } = world({ items: { a: "Frost" }, creations: { frost: { uuid: uuid("a"), name: "Frost" } } });
    let storeAtDeletion = null;
    const deleteItem = items.a.delete.bind(items.a);
    items.a.delete = async () => { storeAtDeletion = Object.keys(creations()); return deleteItem(); };
    expect(await workshop.removeCreation("frost", { deleteItem: true })).toBe(true);
    expect(storeAtDeletion).toEqual([]);
    expect(Object.keys(creations())).toEqual([]);
    expect(items.a.packRef.index.has("a")).toBe(false);
  });

  it("without deleteItem the item stays; an unknown identifier changes nothing", async () => {
    const { pack } = world({ items: { a: "Frost" }, creations: { frost: { uuid: uuid("a"), name: "Frost" } } });
    expect(await workshop.removeCreation("nothing")).toBe(false);
    expect(await workshop.removeCreation("frost")).toBe(true);
    expect(pack.index.has("a")).toBe(true);
    expect(creationWrites()).toHaveLength(1);
  });
});

describe("saveAutomation", () => {
  beforeEach(() => world({ items: { a: "Frost" }, creations: {
    frost: { uuid: uuid("a"), name: "Frost", recipes: [{ type: "save" }], source: { fingerprint: "t1:deadbeef", language: "en" }, animation: { none: true } }
  } }));

  it("refuses recipes that do not build, and writes nothing", async () => {
    const result = await workshop.saveAutomation("frost", { recipes: [{ type: "bad" }] });
    expect(result).toEqual({ saved: false, problems: ["cannot build bad"] });
    expect(writes).toEqual([]);
  });

  it("writes the recipes with the engine's catalogue version; `source` and `animation` kept when omitted, removed with null", async () => {
    await workshop.saveAutomation("frost", { recipes: [{ type: "damage", values: { formula: "1d6" } }] });
    let frost = creations().frost;
    expect(frost.recipes).toEqual([{ type: "damage", values: { formula: "1d6" } }]);
    expect(frost.recipesVersion).toBe(engine.version);
    expect(frost.source).toEqual({ fingerprint: "t1:deadbeef", language: "en" });
    expect(frost.animation).toEqual({ none: true });
    await workshop.saveAutomation("frost", { recipes: [], source: null, animation: null });
    frost = creations().frost;
    expect(frost.source).toBeUndefined();
    expect(frost.animation).toBeUndefined();
  });

  it("throws for a creation that does not exist", async () => {
    await expect(workshop.saveAutomation("nothing", {})).rejects.toThrow(/no creation/);
  });
});

describe("identityProblems", () => {
  it("name, identifier form, a live creation, an identifier the engine already automates (unless overridden)", async () => {
    world({ items: { a: "Frost" }, creations: { frost: { uuid: uuid("a"), name: "Frost" }, gone: { uuid: uuid("b"), name: "Gone" } } });
    expect(workshop.identityProblems({ name: " ", identifier: "x" })).toEqual([["Identite.NomRequis"]]);
    expect(workshop.identityProblems({ name: "X", identifier: "Not An Id" })).toEqual([["Identite.IdentifiantFaux"]]);
    expect(workshop.identityProblems({ name: "X", identifier: "frost" })).toEqual([["Identite.DejaCree", { id: "frost" }]]);
    // Taken by an orphan creation: not a problem, a notice (the new creation replaces it).
    expect(workshop.identityProblems({ name: "X", identifier: "gone" })).toEqual([]);
    expect(workshop.identityNotices({ identifier: "gone" })).toEqual([["Identite.Orphelin", { id: "gone", name: "Gone" }]]);
    engine.shipped["fireball"] = {};
    expect(workshop.identityProblems({ name: "X", identifier: "fireball" })).toEqual([["Identite.DejaAutomatise", { id: "fireball" }]]);
    expect(workshop.identityProblems({ name: "X", identifier: "fireball", override: true })).toEqual([]);
    await tick();
  });
});
