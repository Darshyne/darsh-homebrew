import { describe, it, expect } from "vitest";
import { nameKey, originalNameOf, buildNameIndex, findExisting, rankOf, indexSignature, SOURCE_RANKS } from "../module/scripts/core/recognize.mjs";

// Invented and SRD names only: no premium content in this public repo.
const collections = [
  { documentName: "Item", rank: "module", packId: "other.spells", packLabel: "Fan spells", packageId: "other", packageTitle: "Fan module",
    entries: [{ uuid: "Compendium.other.spells.Item.f1", name: "Fireball", type: "spell" }] },
  { documentName: "Item", rank: "official", packId: "dnd-book.spells", packLabel: "Spells", packageId: "dnd-book", packageTitle: "Official book",
    entries: [
      { uuid: "Compendium.dnd-book.spells.Item.b1", name: "Boule de feu", originalName: "Fireball", type: "spell" },
      { uuid: "Compendium.dnd-book.spells.Item.b2", name: "Bouclier", flags: { babele: { originalName: "Shield" } }, type: "spell" }
    ] },
  { documentName: "Item", rank: "system", packId: "dnd5e.spells", packLabel: "SRD Spells", packageId: "dnd5e", packageTitle: "D&D 5e",
    entries: [{ uuid: "Compendium.dnd5e.spells.Item.s1", name: "Fireball", type: "spell" }, { uuid: "Compendium.dnd5e.items.Item.s2", name: "Shield", type: "equipment" }] },
  { documentName: "Item", rank: "world", packId: null, packLabel: "Items", packageId: null, packageTitle: "World",
    entries: [{ uuid: "Item.w1", name: "Fireball!", type: "spell" }, { uuid: "Item.w2", name: "", type: "spell" }] },
  { documentName: "Actor", rank: "system", packId: "dnd5e.monsters", packLabel: "SRD Monsters", packageId: "dnd5e", packageTitle: "D&D 5e",
    entries: [{ uuid: "Compendium.dnd5e.monsters.Actor.m1", name: "Goblin", type: "npc" }] }
];

describe("recognizing what already exists", () => {
  it("compares names without case, accents or punctuation", () => {
    expect(nameKey("  Boule-de-Feu ! ")).toBe("boule de feu");
    expect(nameKey("Tasha’s Hideous Laughter")).toBe(nameKey("Tasha's hideous laughter"));
    expect(nameKey("Éclair")).toBe("eclair");
    expect(nameKey("")).toBe("");
  });

  it("reads Babele's original name, at the top of the entry or in its flag", () => {
    expect(originalNameOf({ name: "Bouclier", originalName: "Shield" })).toBe("Shield");
    expect(originalNameOf({ name: "Bouclier", flags: { babele: { originalName: "Shield" } } })).toBe("Shield");
    expect(originalNameOf({ name: "Shield", originalName: "Shield" })).toBe(null);
    expect(originalNameOf({ name: "Shield" })).toBe(null);
  });

  const index = buildNameIndex(collections);

  it("finds a name and its translation, official modules first, then the system, the world, other modules", () => {
    const hits = findExisting(index, { name: "fireball" });
    expect(hits.map(h => h.uuid)).toEqual(["Compendium.dnd-book.spells.Item.b1", "Compendium.dnd5e.spells.Item.s1", "Item.w1", "Compendium.other.spells.Item.f1"]);
    expect(hits[0]).toMatchObject({ matchedOn: "original", originalName: "Fireball", rank: "official", packageTitle: "Official book" });
    expect(findExisting(index, { name: "Boule de feu" }).map(h => h.matchedOn)).toEqual(["name"]);
  });

  it("keeps to the document type, and to the item types when known", () => {
    expect(findExisting(index, { name: "Shield" }).map(h => h.type)).toEqual(["spell", "equipment"]);
    expect(findExisting(index, { name: "Shield", types: ["spell"] }).map(h => h.uuid)).toEqual(["Compendium.dnd-book.spells.Item.b2"]);
    expect(findExisting(index, { name: "Goblin" })).toEqual([]);
    expect(findExisting(index, { name: "Goblin", documentName: "Actor" })).toHaveLength(1);
  });

  it("leaves out the document looked at, empty names and unknown names", () => {
    expect(findExisting(index, { name: "Fireball", exclude: ["Item.w1"] }).map(h => h.uuid)).not.toContain("Item.w1");
    expect(findExisting(index, { name: "" })).toEqual([]);
    expect(findExisting(index, { name: "Nothing like it" })).toEqual([]);
    expect(index.entries).toBe(7);
  });

  it("ranks packages, and signs what an index was built from", () => {
    expect(rankOf({ packageType: "system" })).toBe("system");
    expect(rankOf({ packageType: "world" })).toBe("world");
    expect(rankOf({ packageType: "module", protected: true })).toBe("official");
    expect(rankOf({ packageType: "module" })).toBe("module");
    for ( const r of ["official", "system", "world", "module"] ) expect(SOURCE_RANKS).toContain(r);
    expect(indexSignature([{ packId: "a", size: 2 }, { documentName: "Item", size: 3 }])).toBe("a:2|Item:3");
  });

  it("answers in well under a millisecond on tens of thousands of entries", () => {
    const big = [{ documentName: "Item", rank: "official", packId: "x", entries: Array.from({ length: 40000 }, (_, i) => ({ uuid: `U${i}`, name: `Objet ${i}`, type: "loot" })) }];
    let t = performance.now();
    const idx = buildNameIndex(big);
    const build = performance.now() - t;
    t = performance.now();
    for ( let i = 0; i < 100; i++ ) findExisting(idx, { name: `objet ${i * 7}` });
    expect((performance.now() - t) / 100).toBeLessThan(1);
    expect(build).toBeLessThan(1000);
  });
});
