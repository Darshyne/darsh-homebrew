import { describe, it, expect } from "vitest";
import { knownState, KNOWN_STATES } from "../module/scripts/core/known.mjs";

/** The first line of the paste review (core/known.mjs): already automated, already here, or new. */
describe("is the pasted spell already known?", () => {
  it("automated: a match DAS automates, or rules DAS ships under the name's identifier — even with no compendium match", () => {
    expect(knownState({ hits: [{ name: "Ember Lash", status: "rules" }, { name: "Ember Lash", status: "data" }] }))
      .toEqual({ state: "automated", automated: ["Ember Lash"], identifier: null });
    expect(knownState({ hits: [], coreRules: { identifier: "ember-lash", keys: ["triggers"] } }))
      .toEqual({ state: "automated", automated: [], identifier: "ember-lash" });
  });

  it("checking while a verdict is being read; exists when it is here and nothing automates it; new otherwise", () => {
    expect(knownState({ hits: [{ name: "Ember Lash" }] }).state).toBe("checking");
    expect(knownState({ hits: [{ name: "Ember Lash", status: "data" }, { name: "Ember Lash", status: null }] }).state).toBe("exists");
    expect(knownState({ hits: [], coreRules: null }).state).toBe("new");
    expect(knownState().state).toBe("new");
    expect(knownState({ coreRules: { identifier: "x", keys: [] } }).state).toBe("new");
  });

  it("its states are the ones the lang files name", () => {
    expect(KNOWN_STATES).toEqual(["automated", "checking", "exists", "new"]);
  });
});
