import { describe, it, expect } from "vitest";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { fieldsFrom, itemDataFrom, scalingLine } from "../module/scripts/core/import.mjs";
import { WARNING_CODES } from "../module/scripts/core/draft.mjs";

/**
 * Paste hygiene (DAS · Core §614): several items pasted together, two-track cantrip scaling, untyped damage. The reader is DAS · Core's
 * (DAS_CORE); every text here is INVENTED.
 */
const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { readText } = await core("text/spell-text.mjs");

const H = (name, level="Level 1 Evocation") => [name, level, "Casting Time: Action", "Range: 60 feet", "Components: V, S", "Duration: Instantaneous"].join("\n");
let n = 0;
const randomId = () => `id${String(++n).padStart(14, "0")}`;
const built = text => {
  const reading = readText({ text, language: "en" });
  const { fields } = fieldsFrom(reading, {});
  return { reading, fields, item: itemDataFrom(fields, { description: "", randomId }) };
};
const parts = item => Object.values(item.system.activities)[0].damage.parts;

describe("family 6: paste hygiene", () => {
  it("knows the « several items » warning, and builds only the first item", () => {
    const { reading, fields } = built(`${H("Ash Bolt")}\nMake a ranged spell attack. On a hit, the target takes 2d8 Fire damage.\n\n${H("Cinder Spray", "Level 2 Evocation")}\nEach creature in a 15-foot Cone makes a Dexterity saving throw, taking 3d6 Fire damage on a failed save.`);
    expect(reading.warnings.map(w => w.code)).toContain("severalItems");
    expect(WARNING_CODES).toContain("severalItems");
    expect(fields.activity.kind).toBe("attack");
    expect(fields.activity.damage.map(d => d.formula)).toEqual(["2d8"]);
  });
  it("scales each damage part of a cantrip by one die of its own", () => {
    const { fields, item } = built(`${H("Ash Lash", "Evocation Cantrip")}\nMake a melee spell attack. On a hit, the target takes 1d8 Fire damage and 1d6 Cold damage.\nCantrip Upgrade. The damage increases by one die when you reach levels 5 (2d8 and 2d6), 11 (3d8 and 3d6), and 17 (4d8 and 4d6).`);
    expect(scalingLine(fields.scaling)).toEqual(["cantripDie", {}]);
    expect(parts(item).map(p => p.scaling)).toEqual([{ mode: "whole", number: 1, formula: "" }, { mode: "whole", number: 1, formula: "" }]);
  });
  it("scales two damage parts of a cantrip by their own formulas", () => {
    const { item } = built(`${H("Ash Lash", "Evocation Cantrip")}\nMake a melee spell attack. On a hit, the target takes 1d8 Fire damage and 1d4 Cold damage.\nCantrip Upgrade. The damage increases by 1d8 and the cold damage by 1d4 when you reach levels 5, 11, and 17.`);
    expect(parts(item).map(p => p.scaling.number)).toEqual([1, 1]);
  });
  it("builds untyped damage as a part with no type", () => {
    const { item } = built(`${H("Ash Push")}\nThe target makes a Strength saving throw, taking 2d6 damage on a failed save.`);
    expect(parts(item)).toEqual([expect.objectContaining({ number: 2, denomination: 6, types: [] })]);
  });
});
