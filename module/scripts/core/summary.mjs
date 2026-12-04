/**
 * What a reading of a pasted text means for the GM, in four groups that answer "what will DAS do, and what is left to me?":
 *  - `automated`: a recipe DAS · Core proposes (the draft's proposals, ticked when read word for word);
 *  - `sheet`: what the created item's dnd5e data holds (save, damage, area, duration, concentration…) — set on the item sheet;
 *  - `manual`: understood, and not automated — with the reason (`noRecipe`: DAS · Core plays it, no automation writes it yet;
 *    `engineCannot`: nothing in DAS does it; `notOnSheet`: dnd5e could hold it, this window does not write it);
 *  - `unread`: sentences with rule words that the reader did not understand.
 * Each line keeps the sentence it comes from. The pasted text is then painted with the same four groups.
 *
 * Built from the reading's mechanics (their `status`, DAS · Core 0.299+) and, for an older DAS · Core, from their `support`.
 * Pure: no Foundry, no translation — codes that apps/ translate.
 */

/** The four groups, in the order the window shows them. */
export const SUMMARY_GROUPS = Object.freeze(["automated", "sheet", "manual", "unread"]);

/** Why a line is in `manual`. */
export const MANUAL_REASONS = Object.freeze(["noRecipe", "engineCannot", "notOnSheet"]);

/**
 * The native statements the created item's data writes (core/import.mjs `itemDataFrom`), as a test of the fields: a statement the
 * fields do not hold (scaling kept as text, an area the GM removed) is not on the sheet.
 */
const ON_SHEET = {
  save: f => f.activity?.kind === "save",
  attack: f => ["attack", "enchant"].includes(f.activity?.kind),
  damage: f => ["save", "attack"].includes(f.activity?.kind) && (f.activity?.damage ?? []).length > 0,
  healing: f => f.activity?.kind === "heal",
  saveHalf: f => (f.activity?.kind === "save") && (f.activity?.onSave === "half"),
  area: f => !!f.area,
  duration: f => f.nature === "spell",
  concentration: f => !!f.concentration,
  upcast: f => ["slot", "cantrip"].includes(f.scaling?.mode),
  cantripScaling: f => f.scaling?.mode === "cantrip",
  // DAS · Core §620: who the spell picks and how far (range, target count); the attack's critical threshold and damage.
  target: f => f.nature === "spell",
  critThreshold: f => (f.activity?.kind === "attack") && !!f.activity?.critical?.threshold,
  critExtra: f => (f.activity?.kind === "attack") && !!f.activity?.critical?.bonus,
  // A summoning spell's creature growth: the summon activity's bonuses, when the creature is kept.
  summonScaling: f => !!f.summon?.apply
};

const list = v => [v ?? []].flat();

/** A mechanic's status, from DAS · Core's own word when it gives one. */
function statusOf(m) {
  if ( ["recipe", "native", "manual"].includes(m.status) ) return { status: m.status, reason: m.reason ?? null };
  if ( m.support === "recipe" ) return { status: "recipe", reason: null };
  if ( m.support === "native" ) return { status: "native", reason: null };
  return { status: "manual", reason: (m.support === "engine") ? "noRecipe" : "engineCannot" };
}

/**
 * The summary of a pasted text.
 * @param {object} reading    what DAS · Core's reader returned
 * @param {object} draft      core/draft.mjs `draftFrom(reading)`
 * @param {object} fields     the fields of the review screen (core/import.mjs `fieldsFrom`, corrected by the GM)
 * @param {{catalogue?: Record<string, object>}} [context]
 * @returns {{
 *   automated: Array<{proposal: number, type: string, values: object, state: string, checked: boolean, fragments: string[]}>,
 *   sheet: Array<{kind: string, values: object, fragment: string}>,
 *   manual: Array<{kind: string|null, reason: string, fragment: string}>,
 *   unread: Array<{fragment: string}>,
 *   counts: Record<string, number>,
 *   spans: Array<{start: number, end: number, group: string}>
 * }}
 *   `counts.automated` counts the TICKED proposals: what will be automated if the GM creates now.
 *   `spans`: where each group sits in the reading's text, for the painted copy (`paintedText`).
 */
export function summaryOf(reading, draft, fields, { catalogue={} }={}) {
  const out = { automated: [], sheet: [], manual: [], unread: [], spans: [] };
  const f = fields ?? {};
  const span = (m, group) => {
    if ( Number.isInteger(m?.start) && Number.isInteger(m?.end) && (m.end > m.start) ) out.spans.push({ start: m.start, end: m.end, group });
  };
  for ( const p of draft?.proposals ?? [] ) {
    out.automated.push({ proposal: p.id, type: p.type, values: p.values, state: p.state, checked: !!p.checked, reason: p.reason ?? null, fragments: [...p.fragments], option: p.option ?? null });
  }
  for ( const m of reading?.mechanics ?? [] ) {
    const { status, reason } = statusOf(m);
    if ( (status === "recipe") && catalogue[m.recipe] ) { span(m, "automated"); continue; }
    if ( status === "native" ) {
      // An effect statement is on the sheet when the GM kept it as a built effect (core/import.mjs `buffsOf`).
      const holds = (m.kind === "activeEffect") ? (x => (x.buffs ?? []).some(b => b.apply && (b.start === m.start) && (b.fragment === m.fragment))) : ON_SHEET[m.kind];
      if ( holds?.(f) ) {
        out.sheet.push({ kind: m.kind, values: m.values ?? {}, fragment: m.fragment ?? "" });
        span(m, "sheet");
      } else {
        out.manual.push({ kind: m.kind, reason: "notOnSheet", fragment: m.fragment ?? "" });
        span(m, "manual");
      }
      continue;
    }
    // A recipe this DAS · Core lists but the catalogue handed here does not: DAS · Core plays it, nothing here writes it.
    const why = (status === "recipe") ? "noRecipe" : (MANUAL_REASONS.includes(reason) ? reason : "engineCannot");
    // Already done by the item's data or a rule DAS · Core reads: nothing left to do.
    if ( m.covered ) continue;
    out.manual.push({ kind: m.kind, reason: why, fragment: m.fragment ?? "", option: m.option ?? null });
    span(m, "manual");
  }
  for ( const u of reading?.unread ?? [] ) {
    out.unread.push({ fragment: u.fragment ?? String(u) });
    span(u, "unread");
  }
  // DAS · Core §620: the whole scaling part is the item's scaling when the sheet holds it (its later sentences too).
  if ( reading?.scaling && ["slot", "cantrip"].includes(f.scaling?.mode) ) span(reading.scaling, "sheet");
  // The header fields a spell or an item states are on the sheet too (level, school, range…): painted, not listed.
  for ( const h of Object.values(reading?.header ?? {}) ) span(h, "sheet");
  if ( reading?.name ) span(reading.name, "sheet");
  out.counts = { automated: out.automated.filter(a => a.checked).length, proposed: out.automated.length, sheet: out.sheet.length,
    manual: out.manual.length, unread: out.unread.length };
  return out;
}

/**
 * The pasted text cut into pieces painted by group. Where groups overlap the narrower span wins (the damage inside a sentence
 * whose condition is automated stays "on the sheet"); what no group covers is kept in the description only (`group: null`).
 * @param {string} text   the reading's cleaned text
 * @param {Array<{start: number, end: number, group: string}>} spans   `summaryOf(...).spans`
 * @param {{from?: number, to?: number}} [range]   the part of the text to show
 * @returns {Array<{text: string, group: string|null}>}
 */
export function paintedText(text, spans, { from=0, to=null }={}) {
  const s = String(text ?? "");
  const groups = new Array(s.length).fill(null);
  for ( const sp of [...list(spans)].sort((a, b) => (b.end - b.start) - (a.end - a.start)) ) {
    groups.fill(sp.group, Math.max(0, sp.start), Math.min(sp.end, s.length));
  }
  const out = [];
  const end = (to === null) ? s.length : Math.min(to, s.length);
  for ( let i = Math.max(0, from); i < end; i++ ) {
    const last = out.at(-1);
    if ( last && (last.group === groups[i]) ) last.text += s[i];
    else out.push({ text: s[i], group: groups[i] });
  }
  return out;
}

/**
 * Why the Create button waits, as codes: the faulty field is named so the window can mark it.
 * @param {Array<[string, object?]>} problems   runtime/workshop.mjs `identityProblems` (keys `Identite.*`)
 * @param {{pack: boolean, creature: boolean}} context
 * @returns {Array<{key: string, field: string|null, data: object}>}  `key`: the message (under `DHB.`); `field`: the field to mark.
 */
export function blockersOf(problems, { pack=true, creature=false }={}) {
  const out = (problems ?? []).map(([key, data={}]) => ({ key, field: (key === "Identite.NomRequis") ? "name" : "identifier", data }));
  if ( !pack ) out.push({ key: "Pack.Absent", field: null, data: {} });
  if ( creature ) out.push({ key: "Coller.Note.creature", field: null, data: {} });
  return out;
}

/**
 * The GM's ticks of a paste window, carried to the creator that reads the created item's text again: a proposal is known by its
 * recipe and values, which the second reading gives back the same.
 * @returns {{ticked: string[], unticked: string[]}}
 */
export function choicesOf(draft) {
  const key = p => proposalKey(p);
  return { ticked: (draft?.proposals ?? []).filter(p => p.checked).map(key), unticked: (draft?.proposals ?? []).filter(p => !p.checked).map(key) };
}

/** A proposal's key: its recipe and its values, keys sorted. */
export function proposalKey(p) {
  const sorted = v => (Array.isArray(v) ? v.map(sorted) : ((v && (typeof v === "object")) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v));
  return `${p?.type}:${JSON.stringify(sorted(p?.values ?? {}))}`;
}
