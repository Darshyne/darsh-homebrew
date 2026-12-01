import { describe, it, expect } from "vitest";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { iconFacts, rankFolders, proposeIcons, bestFolder, allFolders, SCHOOL_ICONS } from "../module/scripts/core/icons.mjs";

// The installed Foundry, when this machine has one (the maintainer's PC): every folder the table names must exist there.
// FOUNDRY_PUBLIC: Foundry's `resources/app/public`; FOUNDRY_DATA: its data folder (for dnd5e's icons).
const PUBLIC = process.env.FOUNDRY_PUBLIC ?? "F:/Foundry V14/App/resources/app/public";
const DATA = process.env.FOUNDRY_DATA ?? "F:/Foundry V14/Data";

const folders = facts => rankFolders(iconFacts(facts)).map(f => f.folder);

describe("icon proposals: which folders", () => {
  it("reads the damage type of a spell before its school", () => {
    expect(folders({ type: "spell", school: "evo", damageTypes: ["cold"], name: "Frost wave" })[0]).toBe("icons/magic/water");
    expect(folders({ type: "spell", school: "evo", damageTypes: ["fire"] })[0]).toBe("icons/magic/fire");
    expect(folders({ type: "spell", school: "nec" })[0]).toBe("icons/magic/death");
    expect(folders({ type: "spell", school: "div" })[0]).toBe("icons/magic/perception");
  });

  it("reads the words of a name, in English and in French", () => {
    expect(folders({ type: "equipment", name: "Anneau de feu" })[0]).toBe("icons/equipment/finger");
    expect(folders({ type: "equipment", name: "Ring of warmth" })[0]).toBe("icons/equipment/finger");
    expect(folders({ type: "weapon", name: "Épée glaciale" })[0]).toBe("icons/weapons/swords");
    expect(folders({ type: "weapon", name: "Arbalète lourde" })[0]).toBe("icons/weapons/crossbows");
    expect(folders({ type: "consumable", name: "Potion de soins" })[0]).toBe("icons/consumables/potions");
    expect(folders({ type: "spell", name: "Vague glaciale" })[0]).toBe("icons/magic/water");
    expect(folders({ type: "feat", subtype: "monster", name: "Morsure" })[0]).toBe("icons/creatures/claws");
  });

  it("falls back on the item type, its subtype and base item", () => {
    expect(folders({ type: "consumable", subtype: "scroll", name: "X" })[0]).toBe("icons/sundries/scrolls");
    expect(folders({ type: "equipment", subtype: "shield", name: "X" })[0]).toBe("icons/equipment/shield");
    expect(folders({ type: "weapon", baseItem: "longbow", name: "Gift of the elves" })[0]).toBe("icons/weapons/bows");
    expect(folders({ type: "feat", subtype: "monster", name: "X" })[0]).toBe("icons/creatures/abilities");
    expect(folders({ name: "" })).toEqual(["icons/magic/symbols", "icons/sundries/misc"]);
    expect(bestFolder(iconFacts({ type: "spell", damageTypes: ["fire"] }))).toBe("icons/magic/fire");
  });
});

describe("icon proposals: which files", () => {
  const listings = {
    "icons/magic/water": ["icons/magic/water/projectile-ice-faceted-blue.webp", "icons/magic/water/water-wave-blue.webp", "icons/magic/water/barrier-ice-crystal-wall.webp",
      "icons/magic/water/orb-ice-white.webp"],
    "icons/magic/fire": ["icons/magic/fire/projectile-fireball-orange.webp"],
    "icons/magic/symbols": ["icons/magic/symbols/rune-sigil-blue.webp"]
  };

  it("puts the model's image first, the best files next, a few per folder, then the school's icon", () => {
    const facts = iconFacts({ type: "spell", school: "evo", damageTypes: ["cold"], name: "Ice wave" });
    const out = proposeIcons({ facts, listings, model: "icons/model.webp", limit: 6, perFolder: 3 });
    expect(out[0]).toBe("icons/model.webp");
    expect(out.filter(p => p.startsWith("icons/magic/water/"))).toHaveLength(3);
    // "wave" and "ice" are words of the name: the wave of ice before the plain orb.
    expect(out.indexOf("icons/magic/water/water-wave-blue.webp")).toBeLessThan(out.indexOf("icons/magic/water/orb-ice-white.webp") === -1 ? 99 : out.indexOf("icons/magic/water/orb-ice-white.webp"));
    expect(out.at(-1)).toBe(SCHOOL_ICONS.evo);
    expect(out.length).toBeLessThanOrEqual(6);
  });

  it("still proposes something when no folder could be listed (The Forge, permissions)", () => {
    expect(proposeIcons({ facts: iconFacts({ type: "spell", school: "abj" }), listings: {} })).toEqual([SCHOOL_ICONS.abj]);
    expect(proposeIcons({ facts: iconFacts({ type: "weapon" }), listings: {}, model: "a.webp" })).toEqual(["a.webp"]);
    expect(proposeIcons({ facts: iconFacts({ type: "weapon" }), listings: {} })).toEqual([]);
  });
});

describe.skipIf(!existsSync(join(PUBLIC, "icons")))("icon proposals: the installed Foundry", () => {
  it("has every folder the table names, each with images", () => {
    const missing = allFolders().filter(f => !existsSync(join(PUBLIC, f)) || !readdirSync(join(PUBLIC, f)).some(n => /\.(webp|png|svg|jpg)$/i.test(n)));
    expect(missing).toEqual([]);
  });

  it.skipIf(!existsSync(join(DATA, "systems/dnd5e")))("has dnd5e's school icons", () => {
    expect(Object.values(SCHOOL_ICONS).filter(p => !existsSync(join(DATA, p)))).toEqual([]);
  });
});
