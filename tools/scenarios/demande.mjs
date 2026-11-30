/**
 * "Request this automation" (apps/request.mjs, core/request.mjs) — never calls GitHub: the window's search is replaced by the answer
 * the scenario gives (`demandeFenetre`, `reponse`).
 *
 *  - An item with no rule (a copy of Fire Bolt under an unknown identifier, a made-up description, a book, an importer's flag): the
 *    request carries its identifier, book, importer, versions and verdict, and not one word of its description.
 *  - The window offers "Request this automation", shows exactly the text that will be sent, with the privacy sentence; GitHub's
 *    answer decides what follows: no open issue, an open issue about the identifier (its number, thumbs-up advice), a failed search.
 *  - An item with rules: "Report a problem" instead, an "Automation problem" title.
 *
 * Run with the engine's runner: `node tools/scenario.mjs "../Foundry dnd5e homebrew/tools/scenarios/demande.mjs"` (engine repository).
 */
const ID = "request-scenario-bolt";
const NAME = "Request scenario bolt";
// Made-up words: none may reach the request.
const DESCRIPTION = "Quuxwibble frombotzer glimmerquank snorfelbast vintrapoxy";

export default {
  name: "homebrew — request this automation (prefilled issue, never the description; existing issue; problem report)",

  async run(ctx) {
    const hb = async (fn, args={}) => {
      const r = await ctx.call("call-module-api", { moduleId: "darsh-homebrew", fn, args, waitMs: 8000 });
      if ( !r.settled ) throw new Error(`darsh-homebrew.${fn}: no answer`);
      return r.result;
    };
    const sorc = await ctx.token("Ensorceleur");
    const { data: tok } = await ctx.call("get-scene-object", { type: "Token", objectId: sorc.id });
    const actorUuid = `Actor.${tok.actorId}`;
    const first = await hb("verdict", { uuid: actorUuid });
    if ( !first.supported ) { ctx.log("this engine has no api.content.verdict: not applicable"); return; }
    ctx.restore(() => hb("fermer"));

    // --- An item with no rule ----------------------------------------------------------------------------------------
    const actor = await ctx.call("get-actor", { actorId: tok.actorId });
    const bolt = (actor.items ?? []).find(i => i.system?.identifier === "fire-bolt");
    if ( !bolt ) { ctx.expect(false, "the Sorcerer has no Fire Bolt"); return; }
    const { _id, folder, ownership, _stats, ...boltData } = bolt;
    const itemData = { ...boltData, name: NAME, flags: { ...(boltData.flags ?? {}), ddbimporter: { id: 4242 } },
      system: { ...boltData.system, identifier: ID, description: { value: `<p>${DESCRIPTION}</p>`, chat: "" },
        source: { ...(boltData.system?.source ?? {}), book: "Scenario Almanac", page: "7", rules: "2024", custom: "" } } };
    await ctx.call("upsert-actor-item", { actorId: tok.actorId, itemData, match: { path: "system.identifier", value: ID } });
    const itemId = await ctx.itemId(sorc.id, ID);
    ctx.restore(() => ctx.call("remove-embedded-item", { documentType: "Actor", id: tok.actorId, itemId }).catch(() => {}));
    const uuid = `${actorUuid}.Item.${itemId}`;

    const request = await hb("demande", { uuid });
    ctx.expect(request?.kind === "request", `an item with no rule gives a request (${request?.kind})`);
    // The engine may recognize the copy by its source document (Fire Bolt): the identifier is the one the verdict gives.
    const id = request.identifier;
    ctx.expect(!!id && request.title === `Automation request: ${NAME} (${id})`, `title: ${request.title}`);
    const sent = `${request.title}\n${request.body}\n${decodeURIComponent(request.url)}\n${decodeURIComponent(request.formUrl)}`;
    const leaked = DESCRIPTION.split(" ").filter(w => sent.includes(w));
    ctx.expect(!leaked.length, `not one word of the description is sent (${leaked.join(", ") || "none"})`);
    ctx.expect(request.body.includes(`\`${id}\``), "the body carries the identifier");
    ctx.expect(request.body.includes("Scenario Almanac, p. 7 · rules 2024"), "the body carries the book");
    ctx.expect(/\(ddb-importer\)/.test(request.body), "the body names the importer by its module id");
    ctx.expect(/Status: (data only|nothing)/.test(request.body), "the body gives the verdict's status");
    ctx.expect(/DAS · Core \d+\.\d+\.\d+ · DAS · Homebrew \d+\.\d+\.\d+ · dnd5e \d+\.\d+\.\d+ · Foundry \d+/.test(request.body),
      "the body carries the versions");
    ctx.expect(!/dnd-6|Ensorceleur|claude/i.test(sent), "nothing about the world (its name, actors, users)");
    ctx.expect(request.url.startsWith("https://github.com/Darshyne/dnd5e-combat/issues/new?title=") && request.url.length <= 7000,
      `a prefilled issue URL (${request.url.length} characters)`);
    ctx.expect(decodeURIComponent(request.search?.url ?? "").includes(`"${id}"`) && !decodeURIComponent(request.search.url).includes(NAME),
      "the search sends the identifier, not the item's name");

    // --- The window: preview, then what GitHub answered --------------------------------------------------------------
    const none = await hb("demandeFenetre", { uuid, reponse: { items: [] } });
    ctx.expect(none?.offer === "request", `the window offers "Request this automation" (${none?.offer})`);
    ctx.expect(none.apercu === `${request.title}\n\n${request.body}`, "the preview shows exactly the text that will be sent");
    ctx.expect(/never included|jamais inclus/.test(none.texte), "the window says the description is never included");
    ctx.expect(none.check?.state === "none" && /No open request|Aucune demande ouverte/.test(none.texte), "no open issue: said so");
    ctx.expect(/Discord/.test(none.texte), "the DAS Discord link is beside it");

    const issue = { number: 4242, title: `Automation request: ${NAME} (${id})`, body: "", state: "open",
      html_url: "https://github.com/Darshyne/dnd5e-combat/issues/4242" };
    const found = await hb("demandeFenetre", { uuid, reponse: { items: [issue] } });
    ctx.expect(found.check?.state === "found" && found.check.issue.number === 4242, "an open issue about the identifier is found");
    ctx.expect(found.texte.includes("#4242") && /thumbs-up|pouce levé/.test(found.texte), "its number, and the advice to add a reaction");
    ctx.expect(/new request anyway|nouvelle demande/.test(found.texte), "a new request stays possible");

    const failed = await hb("demandeFenetre", { uuid, reponse: "error" });
    ctx.expect(failed.check?.state === "failed" && /could not be searched|a échoué/.test(failed.texte), "a failed search is said");
    ctx.expect(/prefilled request|demande préremplie/i.test(failed.texte), "and the prefilled request is offered anyway");
    await hb("fermer");

    // --- An item with rules: a problem report ------------------------------------------------------------------------
    const ruled = first.items.find(i => (i.verdict?.status === "rules") && i.verdict.identifier && !(i.verdict.uncovered ?? []).length);
    if ( !ruled ) { ctx.log("no item with rules on the Sorcerer: problem report skipped"); return; }
    const problem = await hb("demande", { uuid: `${actorUuid}.Item.${ruled.id}` });
    ctx.expect(problem.kind === "problem" && problem.title.startsWith("Automation problem:") && problem.title.includes(ruled.verdict.identifier),
      `an item with rules (${ruled.name}): ${problem.title}`);
    ctx.expect(problem.body.includes("Rules read:"), "the problem report lists the rules DAS reads");
    const view = await hb("demandeFenetre", { uuid: `${actorUuid}.Item.${ruled.id}`, reponse: { items: [] } });
    ctx.expect(view.offer === "problem", `the window offers "Report a problem" instead (${view.offer})`);
    ctx.expect(view.apercu === `${problem.title}\n\n${problem.body}`, "its preview matches");
    await hb("fermer");
  }
};
