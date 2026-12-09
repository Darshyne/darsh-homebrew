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
const { readText } = await core("text/spell-text.mjs");
const { recipesFor, FIELD_KINDS } = await core("content/recipes.mjs");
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

describe("family 8: choice modes", () => {
  it("keeps each option's proposals apart and lists the choice by hand", async () => {
    const { summaryOf } = await import("../module/scripts/core/summary.mjs");
    const { reading, fields, draft } = built(`${H("Twin Hex", "Level 2 Enchantment")}\nWhen you cast the spell, choose one of the following effects.\nAshen Veil. Each creature in a 20-foot-radius Sphere must succeed on a Wisdom saving throw or have the Blinded condition until the end of your next turn.\nIron Weight. Each creature in the Sphere must succeed on a Wisdom saving throw or have the Prone condition.`);
    const statuses = draft.proposals.filter(p => p.type === "outcomeStatus");
    expect(statuses.map(p => p.option?.label)).toEqual(["Ashen Veil", "Iron Weight"]);
    const summary = summaryOf(reading, draft, fields, { catalogue });
    expect(summary.manual.find(m => m.kind === "choice")).toMatchObject({ reason: "noRecipe" });
    expect(summary.automated.filter(a => a.option).length).toBe(2);
  });
});

describe("DAS · Core §620: every clause in a group, bench pastes (invented texts)", async () => {
  const { summaryOf } = await import("../module/scripts/core/summary.mjs");
  const SELF = (name, radius, body) => [name, "Evocation cantrip", "Casting Time: Action", `Range: Self (${radius}-foot radius)`, "Components: V", "Duration: Instantaneous", body].join("\n");
  const groups = ({ reading, fields, draft }) => summaryOf(reading, draft, fields, { catalogue });

  it("a pull toward the caster: a 15-foot range (no area), the pull proposed, the close-range damage by hand", () => {
    const b = built(SELF("Static Hook", 15, "A crackling hook lashes out at one creature of your choice that you can see within 15 feet of you. The target must succeed on a Strength saving throw or be pulled up to 10 feet in a straight line toward you and then take 1d8 thunder damage if it is within 5 feet of you."));
    expect(b.fields.area).toBeNull();
    expect(b.fields.range).toEqual({ units: "ft", value: 15 });
    expect(b.item.system.range).toMatchObject({ value: "15", units: "ft" });
    expect(b.draft.proposals.find(p => p.type === "forcedMove")?.values).toMatchObject({ mode: "pull", distance: 10 });
    const s = groups(b);
    expect(s.manual.map(m => m.kind)).toContain("conditionalDamage");
    expect(s.sheet.map(m => m.kind)).toContain("target");
    expect(s.unread).toEqual([]);
  });

  it("a ward of Resistance and Advantage on saves: no save activity, both built as one effect", () => {
    const b = built(`${H("Thunder Ward", "Level 3 Abjuration")}\nFor the duration, you or one willing creature you can see within range has Resistance to Thunder damage, as well as Advantage on Strength, Dexterity, and Constitution saving throws.`);
    expect(b.fields.activity.kind).toBe("none");
    expect(b.fields.buffs.map(x => [x.what, x.apply])).toEqual([["resistance", true], ["saveMode", true]]);
  });

  it("a conjured orb: a melee spell attack with its critical threshold and critical damage, the rest by hand", () => {
    const b = built(`${H("Shard Orb", "Level 9 Conjuration")}\nYou conjure a spinning orb of shards in an unoccupied space you can see within range. When you cast this spell, you can make up to two melee spell attacks with the orb against creatures within 5 feet of it. On a hit, the target takes 3d10 piercing damage. This attack scores a critical hit if the number on the d20 is 19 or higher. On a critical hit, the orb deals an extra 6d10 piercing damage (for a total of 9d10 piercing damage).\nAs a Bonus Action on your turn, you can move the orb up to 20 feet and make the attacks again.\nThe orb can pass through any barrier.`);
    expect(b.fields.activity).toMatchObject({ kind: "attack", range: "melee", spell: true, critical: { threshold: 19, bonus: "6d10" } });
    expect(b.fields.activity.damage).toEqual([{ formula: "3d10", type: "piercing" }]);
    const a = activity(b.item);
    expect(a.attack.critical.threshold).toBe(19);
    expect(a.damage.critical.bonus).toBe("6d10");
    expect(b.draft.proposals.some(p => p.type === "bonusDamage")).toBe(false);
    const s = groups(b);
    expect(s.sheet.map(m => m.kind)).toEqual(expect.arrayContaining(["attack", "critThreshold", "critExtra"]));
    expect(s.manual.map(m => m.kind)).toEqual(expect.arrayContaining(["conjured", "movesConjured", "passesBarriers"]));
    expect(s.unread).toEqual([]);
  });

  it("a weapon cantrip whose sparks leap: no area, the second creature by hand, the whole scaling paragraph on the sheet", () => {
    const b = built(SELF("Spark Edge", 5, "You swing the weapon used in the spell's casting and make a melee attack with it against one creature within 5 feet of you. On a hit, the target suffers the attack's normal effects, and you can cause sparks to leap from the target to a different creature of your choice within 5 feet of it. The second creature takes lightning damage equal to your spellcasting ability modifier.\nThis spell's damage increases when you reach certain levels. At 5th level, the melee attack deals an extra 1d8 lightning damage to the target on a hit. Both damage rolls increase by 1d8 at 11th level and 17th level."));
    expect(b.fields.area).toBeNull();
    const s = groups(b);
    expect(s.manual.filter(m => m.kind === "secondaryTarget").length).toBe(2);
    expect(s.spans.some(sp => (sp.group === "sheet") && (sp.start === b.reading.scaling.start) && (sp.end === b.reading.scaling.end))).toBe(true);
    expect(s.unread).toEqual([]);
  });
});

describe("family 9: teleportation and forced movement", () => {
  it("proposes the teleport recipe ticked for a teleport anywhere within range, the pull of a weapon-like whip unticked", () => {
    const hop = built(["Rift Hop", "Level 3 Conjuration", "Casting Time: Bonus Action", "Range: 120 feet", "Components: V", "Duration: Instantaneous",
      "With a crack of thunder, you teleport yourself to an unoccupied space you can see within range. You can also teleport one willing creature."].join("\n"));
    expect(hop.draft.proposals.find(p => p.type === "teleport")).toMatchObject({ state: "read", checked: true, values: { distance: 120 } });
    const whip = built(["Bramble Lash", "Transmutation cantrip", "Casting Time: Action", "Range: 30 feet", "Components: V, S", "Duration: Instantaneous",
      "Make a melee spell attack against the target. On a hit, the target takes 1d6 piercing damage, and if it is Large or smaller, you can pull it up to 10 feet closer to you."].join("\n"));
    expect(whip.draft.proposals.find(p => p.type === "forcedMove")).toMatchObject({ checked: false, values: { mode: "pull", distance: 10 } });
  });
});

describe("family 10: walls and mind control", () => {
  it("lists the wall and the Charmed behaviour by hand, with their reasons", async () => {
    const { summaryOf } = await import("../module/scripts/core/summary.mjs");
    const b = built(`${H("Wall of Embers", "Level 4 Evocation")}\nA glowing wall of embers springs into existence at a point you choose within range. The wall provides Three-Quarters Cover.`);
    const s = summaryOf(b.reading, b.draft, b.fields, { catalogue });
    expect(s.manual.filter(m => m.kind === "wall").map(m => m.reason)).toEqual(["noRecipe", "noRecipe"]);
    const c = built(`${H("Velvet Bond", "Level 2 Enchantment")}\nA creature you can see within range must succeed on a Wisdom saving throw or have the Charmed condition for the duration. While Charmed in this way, the target regards you as a friendly acquaintance.`);
    const t = summaryOf(c.reading, c.draft, c.fields, { catalogue });
    expect(t.manual.find(m => m.kind === "conditionBehaviour")).toMatchObject({ reason: "engineCannot" });
    expect(t.unread).toEqual([]);
  });
});
