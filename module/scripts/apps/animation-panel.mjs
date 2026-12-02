/**
 * The « Animation and sound » panel (creator, automation step). Simple first: what DAS · Animations will play, said in plain words;
 * three choices — automatic (the proposal: the model's look, or the one DAS · Animations picks for an object of this kind), « same as »
 * another spell, weapon or area (searched among what is installed), none —, and a preview on the canvas. The finer settings (a file
 * or name of any installed library, a sound, its volume, a size, what plays on the bearer later) fold under Advanced.
 *
 * The panel never plays or decides anything itself: it asks DAS · Animations (adapter/animations.mjs). Without it, one line says so
 * and the choice still saves (it plays once DAS · Animations is active).
 *
 * State (`state` is the creator's draft): `animation` (the choice, or null = automatic), `animMode` ("auto" | "as" | "none" |
 * "play"), `animQuery` (the « same as » search), `animMedia` ({ animation, sound, bearer, bearerSound } searches and their results).
 */
import { loc, escape } from "../shared.mjs";
import { choiceOf, proposalOf, PLAY_KINDS } from "../core/animations.mjs";
import * as anim from "../adapter/animations.mjs";

/** The choice the panel shows for a draft: the GM's, else the inherited one, else « plays as itself » (DAS · Animations' default). */
export function effectiveChoice(state) {
  if ( state.animation ) return state.animation;
  return choiceOf(state.identifier, { from: state.from }) ?? (state.identifier ? { as: state.identifier } : null);
}

/** The mode a stored choice shows in. */
export function modeOf(choice) {
  if ( !choice ) return "auto";
  if ( choice.none ) return "none";
  if ( choice.play ) return "play";
  return "as";
}

/**
 * What the panel needs before it is drawn (async): DAS · Animations there or not, the models (once per window), what plays with the
 * automatic choice and with the current one.
 */
export async function animationContext(state, item, cache) {
  if ( !anim.supported() ) return { supported: false };
  // A failure on DAS · Animations' side never breaks the creator: the panel then shows as if it were absent.
  try { return await readContext(state, item, cache); }
  catch(err) {
    console.error("darsh-homebrew | animation panel", err);
    return { supported: false };
  }
}

async function readContext(state, item, cache) {
  cache.models ??= await anim.catalogue("");
  const auto = state.from && (state.from !== state.identifier) ? { as: state.from } : (state.identifier ? { as: state.identifier } : null);
  const [proposal, current] = item ? await Promise.all([anim.describe(item, auto), anim.describe(item, effectiveChoice(state))]) : [null, null];
  return { supported: true, models: cache.models, proposal, current };
}

const labelOf = (models, key) => models?.find(m => m.key === key)?.label ?? key;

/** One sentence: what plays. */
function sentence(described, models) {
  const { key } = proposalOf(described);
  const text = loc(`Animation.Proposition.${key}`);
  const as = described?.playsAs ? ` ${loc("Animation.CommeModele", { name: labelOf(models, described.playsAs) })}` : "";
  return `${text}${as}`;
}

const radio = (mode, current, label) => `<label class="dhb-anim-mode"><input type="radio" name="dhb-anim-mode" data-anim="mode" value="${mode}"
  ${mode === current ? "checked" : ""}> ${escape(label)}</label>`;

/** The « same as » list: every installed model, filtered as the GM types (no redraw). */
function modelList(state, models) {
  const chosen = state.animation?.as ?? null;
  const groups = ["spell", "feature", "weapon", "area", "wall"];
  const rows = groups.map(g => {
    const list = models.filter(m => m.group === g);
    if ( !list.length ) return "";
    return `<div class="dhb-anim-group" data-group="${g}"><h5>${escape(loc(`Animation.Groupe.${g}`))}</h5>${list.map(m =>
      `<button type="button" class="dhb-anim-model ${m.key === chosen ? "active" : ""}" data-action="animPick" data-key="${escape(m.key)}"
        data-search="${escape(`${m.label} ${m.key}`.toLowerCase())}">${escape(m.label)}</button>`).join("")}</div>`;
  }).join("");
  return `<input type="search" class="dhb-anim-search" placeholder="${escape(loc("Animation.Chercher"))}" value="${escape(state.animQuery ?? "")}">
    <div class="dhb-anim-models">${rows}</div>`;
}

/** A name of an installed library, searched then picked (Advanced). */
function mediaField(state, field, type, label) {
  const search = state.animMedia?.[field] ?? { query: "", results: [] };
  const value = field.startsWith("bearer") ? state.animation?.bearer?.[field === "bearer" ? "animation" : "sound"] : state.animation?.play?.[field];
  const results = (search.results ?? []).map(r => `<button type="button" class="dhb-anim-media" data-action="animMedia" data-field="${field}"
    data-name="${escape(r.name)}">${escape(r.name)}</button>`).join("");
  return `<div class="dhb-field"><span class="dhb-label">${escape(label)}</span>
    <div class="dhb-anim-picked">${value ? `<code>${escape(value)}</code>` : `<em>${escape(loc("Animation.Avance.Aucun"))}</em>`}</div>
    <input type="search" data-anim-media="${field}" data-type="${type}" placeholder="${escape(loc("Animation.Avance.ChercherNom"))}" value="${escape(search.query ?? "")}">
    ${results ? `<div class="dhb-anim-results">${results}</div>` : ""}</div>`;
}

/** The panel's HTML. `ctx` from `animationContext`. */
export function animationSection(state, ctx) {
  const title = `<h4><i class="fa-solid fa-wand-sparkles"></i> ${escape(loc("Animation.Titre"))}</h4>`;
  if ( !ctx?.supported ) {
    const kept = state.animation ? ` ${escape(loc("Animation.Garde"))}` : "";
    return `<section class="dhb-animation">${title}<p class="dhb-hint">${escape(loc("Animation.Absent"))}${kept}</p></section>`;
  }
  const mode = state.animMode ?? modeOf(state.animation);
  const proposal = ctx.proposal ? sentence(ctx.proposal, ctx.models) : loc("Animation.Proposition.Inconnue");
  const now = (mode !== "auto") && ctx.current ? `<p class="dhb-anim-now"><i class="fa-solid fa-eye"></i> ${escape(sentence(ctx.current, ctx.models))}</p>` : "";
  const play = state.animation?.play ?? {};
  const bearer = state.animation?.bearer ?? {};
  const advanced = `<details class="dhb-anim-advanced" ${mode === "play" ? "open" : ""}><summary>${escape(loc("Animation.Avance.Titre"))}</summary>
      <p class="dhb-hint">${escape(loc("Animation.Avance.Aide"))}</p>
      <label class="dhb-field"><span class="dhb-label">${escape(loc("Animation.Avance.Forme"))}</span>
        <select data-anim="kind">${PLAY_KINDS.map(k => `<option value="${k}" ${(play.kind ?? "onTarget") === k ? "selected" : ""}>${escape(loc(`Animation.Forme.${k}`))}</option>`).join("")}</select></label>
      ${mediaField(state, "animation", "animation", loc("Animation.Avance.Animation"))}
      ${mediaField(state, "sound", "sound", loc("Animation.Avance.Son"))}
      <div class="dhb-anim-row">
        <label class="dhb-field"><span class="dhb-label">${escape(loc("Animation.Avance.Volume"))}</span>
          <input type="range" min="0" max="1" step="0.05" data-anim="volume" value="${play.volume ?? 0.8}"></label>
        <label class="dhb-field"><span class="dhb-label">${escape(loc("Animation.Avance.Taille"))}</span>
          <input type="range" min="0.5" max="3" step="0.1" data-anim="scale" value="${play.scale ?? 1}"></label>
      </div>
      <h5>${escape(loc("Animation.Avance.Porteur"))}</h5>
      <p class="dhb-hint">${escape(loc("Animation.Avance.PorteurAide"))}</p>
      ${mediaField(state, "bearer", "animation", loc("Animation.Avance.Animation"))}
      ${mediaField(state, "bearerSound", "sound", loc("Animation.Avance.Son"))}
      <div class="dhb-anim-actions">
        ${bearer.animation ? `<button type="button" data-action="animPreview" data-part="bearer"><i class="fa-solid fa-play"></i> ${escape(loc("Animation.ApercuPorteur"))}</button>
        <button type="button" data-action="animBearerClear"><i class="fa-solid fa-xmark"></i> ${escape(loc("Animation.Avance.PorteurRetirer"))}</button>` : ""}
      </div>
    </details>`;
  return `<section class="dhb-animation">${title}
    <p class="dhb-anim-proposal"><i class="fa-solid fa-lightbulb"></i> ${escape(loc("Animation.Proposition.Titre"))} ${escape(proposal)}</p>
    <div class="dhb-anim-modes">
      ${radio("auto", mode, loc("Animation.Mode.auto"))}
      ${radio("as", mode, loc("Animation.Mode.as"))}
      ${radio("none", mode, loc("Animation.Mode.none"))}
    </div>
    ${(mode === "as") ? modelList(state, ctx.models) : ""}
    ${now}
    <div class="dhb-anim-actions">
      <button type="button" data-action="animPreview" data-part="use" ${mode === "none" ? "disabled" : ""}><i class="fa-solid fa-play"></i> ${escape(loc("Animation.Apercu"))}</button>
      <span class="dhb-hint">${escape(loc("Animation.ApercuAide"))}</span>
    </div>
    ${advanced}
  </section>`;
}

/** Narrows the « same as » list as the GM types, without redrawing. */
export function filterModels(root, query) {
  const words = String(query ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/\s+/).filter(Boolean);
  for ( const b of root.querySelectorAll(".dhb-anim-model") ) {
    const text = b.dataset.search.normalize("NFD").replace(/[̀-ͯ]/g, "");
    b.hidden = !words.every(w => text.includes(w));
  }
  for ( const g of root.querySelectorAll(".dhb-anim-group") ) g.hidden = !g.querySelector(".dhb-anim-model:not([hidden])");
}

/* -------------------------------------------- */
/*  Changes (the creator calls these)            */
/* -------------------------------------------- */

const clean = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => (v !== undefined) && (v !== null) && (v !== "")));

/** The draft's `play` part with one field changed; switches to the Advanced mode. */
function withPlay(state, field, value) {
  const play = { kind: "onTarget", ...(state.animation?.play ?? state.animPending ?? {}), [field]: value };
  const bearer = state.animation?.bearer;
  state.animMode = "play";
  // A play choice needs an animation; until one is picked the choice stays what it was.
  state.animation = play.animation ? clean({ play: clean(play), bearer }) : state.animation;
  state.animPending = play.animation ? null : clean(play);
}

/** A change in the panel (`data-anim`, or a media search): true when the window must redraw. */
export function onAnimationChange(state, el) {
  const d = el.dataset;
  if ( d.animMedia ) {
    state.animMedia ??= {};
    state.animMedia[d.animMedia] = { query: el.value, results: anim.media(el.value, d.type) };
    return true;
  }
  switch ( d.anim ) {
    case "mode":
      state.animMode = el.value;
      if ( el.value === "auto" ) state.animation = null;
      else if ( el.value === "none" ) state.animation = { none: true };
      else if ( el.value === "as" ) state.animation = state.animation?.as ? state.animation : null;
      return true;
    case "kind": withPlay(state, "kind", el.value); return true;
    case "volume": withPlay(state, "volume", Number(el.value)); return true;
    case "scale": withPlay(state, "scale", Number(el.value)); return true;
  }
  return false;
}

/** « Same as » this model. */
export function pickModel(state, key) {
  state.animMode = "as";
  const bearer = state.animation?.bearer;
  state.animation = clean({ as: key, bearer });
}

/** A name picked under Advanced: the use's animation or sound, or the bearer's. */
export function pickMedia(state, field, name) {
  if ( (field === "bearer") || (field === "bearerSound") ) {
    const bearer = { ...(state.animation?.bearer ?? {}), [field === "bearer" ? "animation" : "sound"]: name };
    // A bearer look goes with the current choice (automatic: the inherited or own identifier).
    const base = (state.animation && !state.animation.none) ? state.animation : (effectiveChoice(state) ?? { as: state.identifier });
    state.animation = bearer.animation ? { ...base, bearer: clean(bearer) } : base;
    if ( !bearer.animation ) state.animBearerPending = bearer;
  }
  else withPlay(state, field, name);
  if ( state.animMedia?.[field] ) state.animMedia[field].results = [];
}

export function clearBearer(state) {
  if ( !state.animation?.bearer ) return;
  const { bearer, ...rest } = state.animation;
  state.animation = Object.keys(rest).length ? rest : null;
}
