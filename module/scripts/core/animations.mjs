/**
 * Animation and sound of the workshop's objects (SPEC « Animations et sons »), pure. DAS · Animations plays them; this module only
 * keeps a GM's choice and hands it over (`register(source, { items })` of DAS · Animations, by runtime/registry.mjs), the way it hands
 * DAS · Core its rules. Neither module needs the other: without DAS · Animations the choices are kept and wait.
 *
 * A choice (the shape DAS · Animations reads, its `core/items.mjs`; checked here only for its form):
 *   { as: "<identifier>" }   plays as that object (a spell, a weapon, an area…)
 *   { none: true }           nothing
 *   { play: { kind, animation, sound?, volume?, scale? } }   a look of installed names or files (Advanced)
 * plus an optional `bearer: { animation, sound?, volume?, scale? }` (what plays on the bearer of the object's effect later).
 *
 * Where a choice comes from, for an object of the workshop:
 *   1. the GM's choice saved with the creation (`animation`);
 *   2. else, for a creation made from a model, the model's look: `{ as: from }` — a variant plays as the object it copies, with
 *      nothing to do (`from`: the model's identifier, kept at creation);
 *   3. else nothing is registered: DAS · Animations plays what it plays for any object of that kind (by damage type, attack…).
 * A pack carries the same choices under `animations` (format 2: the key was reserved and is now read).
 */

export const PLAY_KINDS = Object.freeze(["shot", "onTarget", "heal", "self"]);
const IDENTIFIER = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MEDIA = /^([\w-]+(\.[\w-]+)+|.+\.(webm|webp|png|gif|jpg|jpeg|mp4|ogg|oga|mp3|wav|flac|m4a|opus))$/i;
const isObject = v => (typeof v === "object") && (v !== null) && !Array.isArray(v);
export const isIdentifierKey = id => (typeof id === "string") && IDENTIFIER.test(id);

function partErrors(part, at, { kind }) {
  if ( !isObject(part) ) return [`${at}: object expected`];
  const out = [];
  if ( kind && !PLAY_KINDS.includes(part.kind) ) out.push(`${at}.kind: one of ${PLAY_KINDS.join(", ")}`);
  if ( !MEDIA.test(String(part.animation ?? "")) ) out.push(`${at}.animation: a Sequencer name or a file path`);
  if ( (part.sound !== undefined) && (part.sound !== null) && !MEDIA.test(String(part.sound)) ) out.push(`${at}.sound: a Sequencer name or a file path`);
  if ( (part.volume !== undefined) && !(Number.isFinite(part.volume) && (part.volume >= 0) && (part.volume <= 1)) ) out.push(`${at}.volume: 0 to 1`);
  if ( (part.scale !== undefined) && !(Number.isFinite(part.scale) && (part.scale >= 0.1) && (part.scale <= 5)) ) out.push(`${at}.scale: 0.1 to 5`);
  return out;
}

/** The form errors of one choice (DAS · Animations, when active, checks it again: `api.checkItems`). */
export function choiceErrors(choice, at="animation") {
  if ( !isObject(choice) ) return [`${at}: object expected`];
  const modes = ["as", "none", "play"].filter(k => (choice[k] !== undefined) && (choice[k] !== false));
  if ( modes.length !== 1 ) return [`${at}: exactly one of as, none, play`];
  const out = [];
  if ( (modes[0] === "as") && !((typeof choice.as === "string") && choice.as.trim()) ) out.push(`${at}.as: an identifier`);
  if ( (modes[0] === "none") && (choice.none !== true) ) out.push(`${at}.none: true expected`);
  if ( modes[0] === "play" ) out.push(...partErrors(choice.play, `${at}.play`, { kind: true }));
  if ( choice.bearer !== undefined ) {
    if ( choice.none ) out.push(`${at}.bearer: not with none`);
    else out.push(...partErrors(choice.bearer, `${at}.bearer`, { kind: false }));
  }
  const unknown = Object.keys(choice).filter(k => !["as", "none", "play", "bearer"].includes(k));
  if ( unknown.length ) out.push(`${at}: unknown key(s) ${unknown.join(", ")}`);
  return out;
}

/** A clean copy of a choice, or null when it is not well formed. */
export function normalizeChoice(raw) {
  if ( choiceErrors(raw).length ) return null;
  const out = {};
  for ( const k of ["as", "none", "play", "bearer"] ) if ( (raw[k] !== undefined) && (raw[k] !== false) ) out[k] = structuredClone(raw[k]);
  if ( out.as ) out.as = out.as.trim();
  return out;
}

/** The choice in force for one creation (`identifier` → its stored creation), or null (DAS · Animations' own default). */
export function choiceOf(identifier, creation) {
  if ( creation?.animation ) return creation.animation;
  const from = creation?.from;
  if ( isIdentifierKey(from) && (from !== identifier) ) return { as: from };
  return null;
}

/** The choices of every creation: `{ identifier: choice }` (only the creations that have one, chosen or inherited). */
export function creationAnimations(store) {
  const out = {};
  for ( const [id, c] of Object.entries(store?.entries ?? {}) ) {
    const choice = choiceOf(id, c);
    if ( choice ) out[id] = choice;
  }
  return out;
}

/**
 * A pack's `animations`: the good choices kept, the others said (`{ animations, errors }`). `check` (DAS · Animations' `checkItems`,
 * when active) may add its own errors; it rends `{ identifiers, errors }`.
 */
export function readAnimations(raw, check=null) {
  const animations = {};
  const errors = [];
  if ( raw === undefined ) return { animations, errors };
  if ( !isObject(raw) ) return { animations, errors: ["animations: { identifier: choice } expected"] };
  for ( const [id, choice] of Object.entries(raw) ) {
    if ( !isIdentifierKey(id) ) { errors.push(`animations."${id}": kebab-case identifier expected`); continue; }
    const bad = choiceErrors(choice, `animations.${id}`);
    if ( bad.length ) { errors.push(...bad); continue; }
    Object.defineProperty(animations, id, { value: normalizeChoice(choice), enumerable: true, writable: true, configurable: true });
  }
  if ( check && Object.keys(animations).length ) {
    const result = check(animations);
    for ( const e of result?.errors ?? [] ) errors.push(e);
    if ( Array.isArray(result?.identifiers) ) for ( const id of Object.keys(animations) ) if ( !result.identifiers.includes(id) ) delete animations[id];
  }
  return { animations, errors };
}

/**
 * The proposal shown first in the panel, from what is known of the object without DAS · Animations' look-up: `{ key, data }`, a
 * translation key suffix (`DHB.Animation.Proposition.<key>`) and its data. The panel shows DAS · Animations' own description when
 * it is there (`describe`); this is the words for its `by` / `kind`.
 * @param {{ by?: string|null, kind?: string, action?: string, family?: string, playsAs?: string|null }} described
 */
export function proposalOf(described) {
  if ( !described || described.error ) return { key: "Inconnue", data: {} };
  if ( described.by === "none" ) return { key: "Aucune", data: {} };
  if ( described.by === "blfx" ) return { key: "Blfx", data: {} };
  if ( described.by === "aa" ) return { key: "Aa", data: {} };
  if ( described.by === "wall" ) return { key: "Mur", data: {} };
  if ( described.by === "area" ) return { key: "Zone", data: {} };
  if ( described.by === "consumable" ) return { key: "Consommable", data: {} };
  if ( described.by !== "jb2a" ) return { key: described.missing ? "SansBibliotheque" : "Rien", data: {} };
  if ( described.action === "weapon" ) return { key: "Arme", data: {} };
  const kind = { shot: "Projectile", onTarget: "SurCible", heal: "Soin", teleport: "Teleportation" }[described.kind] ?? "Sort";
  return { key: kind, data: {} };
}
