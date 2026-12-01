/**
 * The "request this automation" issue: what the GM may send to the Core's public tracker about an item, built from facts only.
 * Pure: no Foundry, no translation, no network. The text sent is English (the tracker's language), Markdown.
 *
 * Privacy rules this file holds (the tracker is public):
 *  - the item's description, or any other text of the item, is never read: `itemFacts` copies a short list of fields by name;
 *  - nothing about the world is taken (world name, users, actors): the caller passes versions and titles of packages only;
 *  - a compendium source is kept only when it belongs to a module or the system, never to the world.
 */

/** The tracker. */
export const REPOSITORY = "Darshyne/dnd5e-combat";

/** The issue form of the tracker (`.github/ISSUE_TEMPLATE/`), for requests written by hand. */
export const ISSUE_FORM = "automation-request.yml";

/**
 * Longest URL the window opens. GitHub answers "414 URI Too Long" past its server limit (not documented as a number; about
 * 8 000 characters in practice): stay well under it.
 */
export const URL_LIMIT = 7000;

/** What the GM asks for: an automation for an item with no rule, or a problem with an item that has rules. */
export const REQUEST_KINDS = Object.freeze(["request", "problem"]);

/** Keys of an item's flags that mark a document an importer created (a module-id-keyed scope carrying one of them). */
export const IMPORT_MARKS = Object.freeze(["page", "hash", "source", "importId", "importedFrom", "imported"]);

/** Importers whose flag scope is not their module id. */
export const KNOWN_IMPORTERS = Object.freeze([{ flag: "ddbimporter", module: "ddb-importer" }]);

/** Flag scopes that never mark an import: Foundry, the system, translations, the DAS suite. */
export const IGNORED_SCOPES = Object.freeze(["core", "dnd5e", "babele", "exportSource", "dnd5e-combat", "darsh-homebrew",
  "darsh-dnd-ui", "darsh-loot", "dnd5e-lumiere", "darsh-animations", "darsh-npc", "darsh-controller", "das-relief"]);

/** Form field ids of `ISSUE_FORM`, in the order of the body's sections (a form issue renders as `### Label` + value). */
export const FORM_FIELDS = Object.freeze(["item", "identifier", "book", "importer", "verdict", "versions", "details"]);

const MAX_NAME = 120;

const clip = (value, max) => {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
/** Inline code that survives any content (no backtick can close it). */
const code = value => `\`${String(value).replaceAll("`", "'")}\``;

/**
 * The facts of an item the request may carry — a fixed list read by name, so that no other field (description, chat flavor,
 * notes) can ever reach the request.
 * @param {object} item  An Item, or its data.
 * @returns {{name: string, type: string, book: string, page: string, rules: string, custom: string, compendiumSource: string|null}}
 */
export function itemFacts(item) {
  const source = item?.system?.source ?? {};
  const compendium = item?._stats?.compendiumSource ?? null;
  const fromPackage = (typeof compendium === "string") && compendium.startsWith("Compendium.") && !compendium.startsWith("Compendium.world.");
  return {
    name: clip(item?.name, MAX_NAME),
    type: clip(item?.type, 40),
    book: clip(source.book, 80),
    page: clip(source.page, 20),
    rules: clip(source.rules, 10),
    custom: clip(source.custom, 80),
    compendiumSource: fromPackage ? clip(compendium, 200) : null
  };
}

/**
 * Which importer created a document, from its flags: a known importer first, then any module-id-keyed scope carrying an import
 * mark. Reported by module id and title only.
 * @param {object|null|undefined} flags
 * @param {(id: string) => ({title?: string}|null|undefined)} moduleOf  The installed module of that id, or nothing.
 * @returns {{id: string, title: string}|null}
 */
export function importerOf(flags, moduleOf) {
  if ( !flags || (typeof flags !== "object") ) return null;
  const named = id => ({ id, title: clip(moduleOf(id)?.title ?? id, 80) });
  for ( const { flag, module } of KNOWN_IMPORTERS ) if ( flags[flag] ) return named(module);
  for ( const [scope, value] of Object.entries(flags) ) {
    if ( IGNORED_SCOPES.includes(scope) || !value || (typeof value !== "object") ) continue;
    if ( !moduleOf(scope) ) continue;
    if ( IMPORT_MARKS.some(key => value[key] !== undefined && value[key] !== null && value[key] !== "") ) return named(scope);
  }
  return null;
}

/** The book line: "Book, p. 12 · rules 2024", or the custom label, or "". */
function bookLine({ book, page, rules, custom }) {
  const main = book ? `${book}${page ? `, p. ${page}` : ""}` : custom;
  return [main, rules ? `rules ${rules}` : ""].filter(Boolean).join(" · ");
}

/** A list capped to `max` lines, with the count of the rest. */
function capped(lines, max) {
  if ( lines.length <= max ) return lines;
  return [...lines.slice(0, max), `- … and ${lines.length - max} more`];
}

const STATUS_TEXT = {
  rules: "rules — DAS reads rules for this item",
  engine: "engine — no rule, DAS · Core handles the item in its own code",
  data: "data only — no rule; its dnd5e activities are resolved by the general rules",
  none: "nothing — no rule and no activity"
};

const GAP_TEXT = { engineOnly: "the engine has a key for it, no recipe writes it", noBrick: "nothing does it yet" };

const IDENTIFIER_TEXT = {
  scroll: "the spell of the scroll", source: "recognized by its source document", item: "written on the item",
  compendium: "from its compendium source", name: "derived from its name", alias: "through an alias"
};

/** Who brings a layer, in the request's words. */
function originText({ kind, id }, titles) {
  switch ( kind ) {
    case "engine": return "DAS · Core";
    case "pack": return `pack "${clip(titles.packs?.[id] ?? id, 80)}" (${code(id)})`;
    case "creations": return "a DAS · Homebrew creation";
    case "module": return `module "${clip(titles.modules?.[id] ?? id, 80)}" (${code(id)})`;
    case "text": return "the feature's text";
    case "enchant": return "an enchantment";
    case "world": return "a world override";
    case "item": return "the item's own flags";
    default: return String(kind);
  }
}

/**
 * The issue: title, Markdown body, the URL of a prefilled new issue, the search for an existing one.
 * @param {object} input
 * @param {"request"|"problem"} [input.kind]       Default: "problem" when the verdict has rules, "request" otherwise.
 * @param {object} input.item                      The Item (or its data): only `itemFacts` is read from it.
 * @param {object} input.view                      `describeVerdict` of the engine's verdict (core/verdict.mjs).
 * @param {{id: string, title: string}|null} [input.importer]
 * @param {{creation?: string|null, pack?: {id: string, title: string}|null}} [input.homebrew]  The Homebrew creation or the imported
 *   pack the item belongs to.
 * @param {{packs?: Record<string, string>, modules?: Record<string, string>}} [input.titles]  Titles of the packs and modules the
 *   verdict names.
 * @param {Record<string, string>} input.versions  `{ core, homebrew, dnd5e, foundry }`.
 * @param {{missing?: Array<{gap: string, kind: string, key: string|null}>, unread?: number}|null} [input.reading]  What the item's
 *   text asks for that no recipe writes — core/draft.mjs `requestOf` of a reading the GM asked for (lot 4): mechanic codes and engine
 *   keys only, never a word of the text. Absent: the text was not read.
 * @param {number} [input.limit]  Longest URL (default `URL_LIMIT`).
 * @returns {{kind: string, title: string, body: string, url: string, formUrl: string, truncated: boolean,
 *   identifier: string|null, search: {query: string, url: string}|null}}
 */
export function buildRequest({ kind, item, view, importer=null, homebrew={}, titles={}, versions={}, reading=null, limit=URL_LIMIT }) {
  const facts = itemFacts(item);
  const status = view?.status ?? "none";
  kind = REQUEST_KINDS.includes(kind) ? kind : (status === "rules" ? "problem" : "request");
  const identifier = view?.identifier ?? null;
  const label = identifier ? `${facts.name || "?"} (${identifier})` : (facts.name || "?");
  const title = `${kind === "problem" ? "Automation problem" : "Automation request"}: ${label}`;

  const ruleLines = (view?.origins ?? []).map(o => `- ${originText(o, titles)}: ${o.keys.map(k => code(k.key)).join(", ") || "—"}`);
  const mechanics = (Array.isArray(reading?.missing) ? reading.missing : []).filter(m => m?.kind).map(m => `- ${clip(m.kind, 60)}${
    m.key ? ` (engine key ${code(clip(m.key, 60))})` : ""} — ${GAP_TEXT[m.gap] ?? clip(m.gap, 40)}`);
  const unread = Number.isInteger(reading?.unread) && (reading.unread > 0) ? reading.unread : 0;
  const unresolved = (view?.unresolved ?? []).map(u => `- ${code(u.key)}: the selector ${code(u.selector)} found nothing on the item (${originText(u, titles)})`);
  const activities = (view?.activities ?? []).map(a => `${a.type} × ${a.count}`).join(", ") || "none";

  const origin = [];
  if ( homebrew?.creation ) origin.push(`- DAS · Homebrew creation ${code(homebrew.creation)}`);
  if ( homebrew?.pack?.id ) origin.push(`- imported with the automation pack "${clip(homebrew.pack.title ?? homebrew.pack.id, 80)}" (${code(homebrew.pack.id)})`);

  const versionLine = [["DAS · Core", versions.core], ["DAS · Homebrew", versions.homebrew], ["dnd5e", versions.dnd5e],
    ["Foundry", versions.foundry]].map(([n, v]) => `${n} ${clip(v ?? "?", 20)}`).join(" · ");

  const fields = {
    item: `${facts.name || "?"} (${facts.type || "?"})`,
    identifier: identifier
      ? `${identifier}${(view?.identifierFrom === "alias") && view.alias
        ? ` (through an alias: the item's own identifier is ${code(clip(view.alias, 80))})`
        : view?.identifierFrom ? ` (${IDENTIFIER_TEXT[view.identifierFrom] ?? view.identifierFrom})` : ""}`
      : "none — the item has no identifier",
    book: [bookLine(facts), facts.compendiumSource ? `compendium source ${facts.compendiumSource}` : ""].filter(Boolean).join("\n") || "unknown",
    importer: importer ? `${importer.title} (${importer.id})` : "none detected",
    versions: versionLine
  };

  const make = cap => {
    const verdict = [`Status: ${STATUS_TEXT[status] ?? status}`];
    if ( ruleLines.length ) verdict.push("", "Rules read:", ...capped(ruleLines, cap));
    if ( unresolved.length ) verdict.push("", "Role selectors that found nothing (their keys are dropped):", ...capped(unresolved, cap));
    verdict.push("", `Activities: ${activities}${view?.effects ? ` · effects: ${view.effects}` : ""}`);
    if ( origin.length ) verdict.push("", "Origin:", ...origin);
    if ( mechanics.length ) verdict.push("", "Mechanics the text asks for and no recipe writes (read by DAS · Homebrew):", ...capped(mechanics, cap));
    if ( unread ) verdict.push("", `Sentences of the text DAS did not understand: ${unread} (not quoted).`);
    const all = { ...fields, verdict: verdict.join("\n"),
      details: kind === "problem"
        ? "_What happens in play, and what you expected (your own words — please do not paste the book's text)._"
        : "_What the item should do that DAS does not (your own words — please do not paste the book's text)._" };
    const section = (heading, value) => `### ${heading}\n\n${value}`;
    const body = [
      section("Item", all.item),
      section("Identifier", identifier ? `${code(identifier)}${all.identifier.slice(identifier.length)}` : all.identifier),
      section("Book", all.book),
      section("Importer", all.importer),
      section("What DAS reads today", all.verdict),
      section("Versions", all.versions),
      section("What happens / what is expected", all.details),
      "---\n_Sent from the DAS · Homebrew verdict window. The item's description is never included._"
    ].join("\n\n");
    return { body, all };
  };

  const base = `https://github.com/${REPOSITORY}/issues/new`;
  const urlOf = body => `${base}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  let truncated = false;
  let built = make(Infinity);
  for ( const cap of [20, 8, 3, 0] ) {
    if ( urlOf(built.body).length <= limit ) break;
    truncated = true;
    built = make(cap);
  }
  let body = built.body;
  if ( urlOf(body).length > limit ) {
    // Last resort: cut the end of the body (the identifier stays in the title and the first sections).
    truncated = true;
    const note = "\n\n_(truncated)_";
    while ( body.length && (urlOf(body + note).length > limit) ) body = body.slice(0, Math.floor(body.length * 0.9));
    body += note;
  }
  // The same request as the issue form's fields: kept for the day the button opens the form (`template=`) instead of a prefilled
  // body. Not used by the window today (SPEC, lot 5: a form absent from the Core's `main` would lose everything).
  const formUrl = `${base}?template=${encodeURIComponent(ISSUE_FORM)}&title=${encodeURIComponent(title)}`
    + FORM_FIELDS.map(id => `&${id}=${encodeURIComponent(built.all[id] ?? "")}`).join("");
  return { kind, title, body, url: urlOf(body), formUrl, truncated, identifier, search: searchFor(identifier) };
}

/**
 * The search for an open issue about an identifier: only the repository and the identifier go to GitHub.
 * @param {string|null} identifier
 * @returns {{query: string, url: string}|null}
 */
export function searchFor(identifier) {
  if ( !identifier ) return null;
  const query = `repo:${REPOSITORY} is:issue is:open "${String(identifier).replaceAll("\"", "")}"`;
  return { query, url: `https://api.github.com/search/issues?q=${encodeURIComponent(query)}&per_page=20` };
}

/**
 * The open issue that names the identifier, from GitHub's search answer — the identifier as a whole word (GitHub's search also
 * matches "thunderous smite" for "thunderous-smite").
 * @param {object} answer   The JSON of `search/issues`.
 * @param {string} identifier
 * @returns {{number: number, title: string, url: string}|null}
 */
export function existingIssue(answer, identifier) {
  if ( !identifier || !Array.isArray(answer?.items) ) return null;
  const escaped = String(identifier).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = new RegExp(`(^|[^a-z0-9-])${escaped}($|[^a-z0-9-])`);
  const hit = answer.items.find(i => !i.pull_request && (i.state ?? "open") === "open"
    && (word.test(String(i.title ?? "").toLowerCase()) || word.test(String(i.body ?? "").toLowerCase())));
  return hit ? { number: hit.number, title: clip(hit.title, 200), url: String(hit.html_url ?? "") } : null;
}

/**
 * Which link the verdict shows: `request` (the button) when something is left to do or DAS cannot tell, `problem` (the smaller
 * "report" link) when the item is automated or dnd5e's data is enough. With the item's assessment (core/verdict.mjs
 * `assessItem`) when there is one; without it, from the status and the reading (`requestOf`).
 */
export function requestOffer(view, reading=null, assessment=null) {
  if ( !view ) return null;
  if ( assessment?.state ) return ["automated", "dnd5eEnough"].includes(assessment.state) && !(reading?.missing?.length) ? "problem" : "request";
  if ( !["rules", "engine"].includes(view.status) || (Array.isArray(reading?.missing) && reading.missing.length) ) return "request";
  return "problem";
}
