import { describe, it, expect } from "vitest";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { CORE } from "./das-core.mjs";
import { fieldsFrom, itemDataFrom } from "../module/scripts/core/import.mjs";
import { draftFrom } from "../module/scripts/core/draft.mjs";

/**
 * The reader's fix loop, families 7 onwards (DAS · Core journal §618 onwards): what the paste window builds from them. The reader is
 * DAS · Core's (DAS_CORE); every text here is INVENTED.
 */
const core = file => import(pathToFileURL(resolve(CORE, "module/scripts/core", file)).href);
const { readText } = await core("spell-text.mjs");
const { recipesFor, FIELD_KINDS } = await core("recipes.mjs");
const catalogue = recipesFor(FIELD_KINDS);

const H = (name, level="Level 1 Conjuration") => [name, level, "Casting Time: Action", "Range: 90 feet", "Components: V, S", "Duration: Concentration, up to 1 minute"].join("\n");
let n = 0;
const randomId = () => `id${String(++n).padStart(14, "0")}`;
const built = text => {
  const reading = readText({ text, language: "en" });
  const { fields } = fieldsFrom(reading, {});
  return { reading, fields, draft: draftFrom(reading, { catalogue }), item: itemDataFrom(fields, { description: "", randomId }) };
};
const activity = item => Object.values(item.system.activities)[0];

describe("family 7: area wordings", () => {
  it("builds a square area and ticks the difficult terrain said of it", () => {
    const { fields, draft, item } = built(`${H("Briar Patch")}\nThorny vines sprout in a 15-foot square within range. For the duration, they turn the ground in the area into Difficult Terrain. Each creature in the square makes a Strength saving throw. On a failed save, it has the Restrained condition until the spell ends.`);
    expect(fields.area).toMatchObject({ shape: "square", size: 15 });
    expect(item.system.target.template).toMatchObject({ type: "square", size: "15" });
    expect(draft.proposals.find(p => p.type === "difficultTerrain")?.state).toBe("read");
  });
});
