/**
 * A creature's stat block read back from its biography ("Read again" in the creature window, `creatureText`), through an inert
 * document (adapter/html.mjs `htmlLines`) — an INVENTED creature, the "Reed Lurker":
 *  - created from a pasted stat block (`api.mcp.creatureCreer`), its biography read back gives one paragraph per line, and that
 *    text reads again as the same creature (name, identifier, the same features in the same order);
 *  - a biography holding `<img src=… onerror=…>` is read without the handler ever running (`probe` stays empty) and its two
 *    paragraphs stay two lines;
 *  - removed after (`api.mcp.creatureRetirer`).
 *
 * Needs an engine with `api.content.readStatBlock`: skipped otherwise.
 */
const ID = "reed-lurker";
const TEXT = `Reed Lurker
Small Monstrosity, Unaligned
AC 12 Initiative +2 (12)
HP 13 (3d6 + 3)
Speed 20 ft., Swim 30 ft.
MOD SAVE MOD SAVE MOD SAVE
Str 10 +0 +0 Dex 14 +2 +2 Con 12 +1 +1
Int 2 −4 −4 Wis 12 +1 +1 Cha 4 −3 −3
Senses Darkvision 60 ft.; Passive Perception 11
Languages None
CR 1/4 (XP 50; PB +2)
Traits
Amphibious. The lurker can breathe air and water.
Actions
Bite. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage.`;

export default {
  name: "homebrew — a creature read back from its biography (one paragraph per line, inert HTML)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const read = await hb("creatureLire", { text: TEXT }).catch(() => undefined);
    if ( !read ) { ctx.log("no stat-block reader (this Homebrew, or this engine): not applicable"); return; }
    const names = read.features.map(f => f.name).join();
    ctx.expect(read.fields.identifier === ID && names === "Amphibious,Bite", `pasted text read: ${read.fields.identifier}, ${names}`);
    await hb("creatureRetirer", { identifier: ID, deleteActor: true });
    ctx.restore(() => hb("creatureRetirer", { identifier: ID, deleteActor: true }));

    const created = await hb("creatureCreer", { text: TEXT });
    ctx.expect(!!created?.uuid && created.identifier === ID, `creature created (${created?.uuid})`);

    // --- Read back from the biography the creation wrote ----------------------------------------------------------------------
    const back = await hb("creatureTexte", { identifier: ID });
    const lines = back.text.split("\n").map(l => l.trim()).filter(Boolean);
    ctx.expect(lines[0] === "Reed Lurker", `first line is the name (${JSON.stringify(lines[0])})`);
    ctx.expect(lines.some(l => l.startsWith("Bite.")) && lines.some(l => l.startsWith("Amphibious.")),
      `each feature on its own line (${lines.length} lines)`);
    ctx.expect(back.probe === null, `nothing ran while reading (${back.probe})`);
    const again = await hb("creatureLire", { text: back.text });
    ctx.expect(again?.fields?.identifier === ID && again.features.map(f => f.name).join() === names,
      `the text read back reads as the same creature (${again?.fields?.identifier}: ${again?.features?.map(f => f.name).join()})`);

    // --- A biography with an <img onerror>: read as text, the handler never runs ----------------------------------------------
    const hostile = "<p>First line</p>\n<p>Second line<img src=\"modules/darsh-homebrew/missing-probe.png\" "
      + "onerror=\"globalThis.__dhbInertProbe = 'ran'\"></p>";
    const probe = await hb("creatureTexte", { identifier: ID, biography: hostile, waitMs: 1500 });
    ctx.expect(probe.probe === null, `the <img onerror> of the biography never ran (probe: ${JSON.stringify(probe.probe)})`);
    ctx.expect(probe.text.split("\n").map(l => l.trim()).filter(Boolean).join("|") === "First line|Second line",
      `two paragraphs, two lines (${JSON.stringify(probe.text)})`);

    const removed = await hb("creatureRetirer", { identifier: ID, deleteActor: true });
    ctx.expect(!(await hb("creatures")).some(c => c.identifier === ID), `creature removed (${JSON.stringify(removed)?.slice(0, 80)})`);
  }
};
