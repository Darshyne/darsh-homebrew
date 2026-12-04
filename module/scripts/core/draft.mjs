/**
 * A draft: what the engine's text reader (`api.content.readText`, `api.content.reading`) proposed for an item, put in the
 * workshop's shape — recipes the GM can tick, and beside them everything the text asks for that no recipe writes.
 *
 * The reader proposes, the GM decides: a draft is never applied by itself. A proposal starts ticked only when it was read word
 * for word, has every value its recipe needs, and nothing already does the same; the others start unticked with the reason.
 *
 * Pure: no Foundry, no translation — codes that apps/ translate.
 */

export const DRAFT_VERSION = 1;

/**
 * Where a proposal stands when the draft opens:
 *  - `read`: read word for word — ticked;
 *  - `toCheck`: guessed, or a value its recipe needs was not in the text — unticked;
 *  - `covered`: the item's own dnd5e data, or a rule the engine already reads, gives the same result — unticked, with `reason`.
 */
export const PROPOSAL_STATES = Object.freeze(["read", "toCheck", "covered"]);

/** Why a proposal is `covered`: `data` (the item's dnd5e data resolves it), `rules` (a rule the engine already reads). */
export const COVER_REASONS = Object.freeze(["data", "rules"]);

/** The engine's derived reading of an item (`api.content.reading(item).view.status`). */
export const STATUS_VIEWS = Object.freeze(["automated", "partial", "notAutomated", "nothingRead"]);

/** The warnings a reading can carry. */
export const WARNING_CODES = Object.freeze(["duplicateLabels", "labelInSentence", "brokenSentences", "unfinished", "rulesEnglishOnly", "creatureNotRead",
  "repaired", "metresConverted", "severalItems"]);

/** The languages a reading names, the markups it can find, and which text of an item was read. */
export const LANGUAGES = Object.freeze(["en", "fr", "unknown"]);
export const MARKUPS = Object.freeze(["html", "enrichers", "curlyTags", "markdown", "plain"]);
export const TEXT_SOURCES = Object.freeze(["original", "description"]);

/** Why a mechanic is listed and not proposed. */
export const GAP_KINDS = Object.freeze(["engineOnly", "noBrick"]);

const isObject = v => (typeof v === "object") && (v !== null) && !Array.isArray(v);
const list = v => [v ?? []].flat();

/** A recipe's starting values (the defaults of its fields), as core/creations.mjs `defaultValues` gives them. */
function defaults(recipe) {
  const values = {};
  for ( const f of recipe?.fields ?? [] ) {
    if ( f.default !== undefined ) values[f.key] = structuredClone(f.default);
    else if ( (f.kind === "condition") || (f.kind === "multi") ) values[f.key] = [];
  }
  return values;
}

/**
 * The draft of a reading.
 * @param {object|null} reading     what the engine's reader returned
 * @param {{catalogue?: Record<string, object>}} [context]   the recipe catalogue (`api.content.recipes.list`)
 * @returns {{
 *   version: number, fingerprint: string, language: {read: string, sure: boolean, rules: string|null, rulesRead: boolean},
 *   markup: string[], warnings: Array<{code: string, count?: number, fragment?: string}>,
 *   proposals: Array<{id: number, type: string, values: object, state: string, checked: boolean, reason: string|null,
 *     kinds: string[], fragments: string[], missing: string[]}>,
 *   gaps: Array<{gap: string, kind: string, key: string|null, fragment: string}>,
 *   native: Array<{kind: string, values: object, fragment: string, onItem: boolean}>,
 *   unread: string[], hasText: boolean
 * }}
 *   `gaps`: mechanics understood that no recipe writes — `engineOnly` (the engine has a key for it), `noBrick` (nothing does it).
 *   `native`: statements dnd5e's data holds (save, damage, area, duration…); `onItem`: the item already carries one.
 */
export function draftFrom(reading, { catalogue={} }={}) {
  const mechanics = Array.isArray(reading?.mechanics) ? reading.mechanics : [];
  const proposals = [];
  const gaps = [];
  const native = [];
  for ( const m of mechanics ) {
    if ( m.support === "native" ) { native.push({ kind: m.kind, values: m.values ?? {}, fragment: m.fragment ?? "", onItem: !!m.covered }); continue; }
    // Already resolved and no recipe to show for it: nothing to tell.
    if ( (m.support !== "recipe") || !catalogue[m.recipe] ) {
      if ( m.covered ) continue;
      gaps.push({ gap: (m.support === "none") ? "noBrick" : "engineOnly", kind: m.kind, key: list(m.key)[0] ?? null, fragment: m.fragment ?? "" });
      continue;
    }
    const recipe = catalogue[m.recipe];
    const reason = COVER_REASONS.includes(m.covered?.by) ? m.covered.by : null;
    const missing = list(m.missing);
    const state = reason ? "covered" : (((m.confidence === "exact") && !missing.length) ? "read" : "toCheck");
    const values = { ...defaults(recipe), ...(isObject(m.recipeValues) ? structuredClone(m.recipeValues) : {}) };
    // Two readings of one rule that differ by their moments only (a save repeated at the end of each turn AND on damage) are
    // one recipe; a recipe that can only be set once per item keeps its first reading.
    // §619 of DAS · Core: a rule read inside one option of a choice stays that option's (never merged with another option's).
    const option = m.option ? { index: m.option.index, label: m.option.label ?? null } : null;
    const twin = proposals.find(p => (p.type === m.recipe) && (p.state === state) && (p.reason === reason) && ((p.option?.index ?? -1) === (option?.index ?? -1))
      && (recipe.unique || (Array.isArray(p.values.moments) && Array.isArray(values.moments))));
    if ( twin ) {
      if ( Array.isArray(twin.values.moments) && Array.isArray(values.moments) ) twin.values.moments = [...new Set([...twin.values.moments, ...values.moments])];
      twin.kinds.push(m.kind);
      if ( m.fragment && !twin.fragments.includes(m.fragment) ) twin.fragments.push(m.fragment);
      continue;
    }
    proposals.push({ id: proposals.length, type: m.recipe, values, state, checked: state === "read", reason, kinds: [m.kind],
      fragments: m.fragment ? [m.fragment] : [], missing, option });
  }
  return {
    version: DRAFT_VERSION, fingerprint: (typeof reading?.fingerprint === "string") ? reading.fingerprint : "",
    language: { read: reading?.language?.language ?? "unknown", sure: !!reading?.language?.sure, rules: reading?.language?.rules ?? null,
      rulesRead: !!reading?.language?.rulesRead },
    markup: list(reading?.markup), warnings: list(reading?.warnings),
    proposals, gaps, native, unread: list(reading?.unread).map(u => u.fragment ?? String(u)),
    hasText: (typeof reading?.text === "string") && !!reading.text.trim()
  };
}

/** The recipes of the ticked proposals, as a creation stores them. */
export function recipesOf(draft) {
  return (draft?.proposals ?? []).filter(p => p.checked).map(p => ({ type: p.type, values: structuredClone(p.values) }));
}

/** What a creation keeps of the text its draft was read from (core/creations.mjs `normalizeSource`). null without a fingerprint. */
export function sourceOf(draft) {
  if ( !draft?.fingerprint ) return null;
  return { fingerprint: draft.fingerprint, language: (draft.language?.read && (draft.language.read !== "unknown")) ? draft.language.read : null };
}

/**
 * What a request for automation would carry (the request itself is another lot's work): the item, the text's fingerprint and
 * language, and what the text asks for that the workshop could not write — as mechanic codes and engine keys, NEVER a word of
 * the text: a request leaves the GM's world, the text of a book the GM owns must not. Sentences not understood are counted,
 * not quoted.
 * @returns {{identifier: string|null, name: string|null, fingerprint: string, language: string, missing: Array<{gap: string,
 *   kind: string, key: string|null}>, unread: number}}
 */
export function requestOf(draft, { identifier=null, name=null }={}) {
  const seen = new Set();
  const missing = [];
  for ( const g of draft?.gaps ?? [] ) {
    if ( seen.has(g.kind) ) continue;
    seen.add(g.kind);
    missing.push({ gap: g.gap, kind: g.kind, key: g.key });
  }
  return { identifier, name, fingerprint: draft?.fingerprint ?? "", language: draft?.language?.read ?? "unknown", missing, unread: (draft?.unread ?? []).length };
}
