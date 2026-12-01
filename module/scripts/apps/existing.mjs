/**
 * "This already exists": the block the creator's identity step, the paste window's review and the verdict window's reading
 * show when the name is already in an installed compendium (runtime/recognize.mjs). Each match says where it lives, whether
 * DAS · Core already automates it, and offers to open it or to use it as the model of a creation. Creating anyway stays possible:
 * the create button asks first (`confirmDespiteExisting`), as every refusal in DAS can be forced.
 *
 * Buttons carry `data-dhb-existing` (not the window's actions): `bindExisting` listens once per window.
 */
import { loc, escape, log } from "../shared.mjs";

const { DialogV2 } = foundry.applications.api;

/** The verdict statuses a match can show, and their icons; `undefined`: not read yet. */
const STATUS_ICONS = { rules: "fa-circle-check", data: "fa-circle-half-stroke", none: "fa-circle-minus" };

function hitLine(hit, { model=true }={}) {
  const status = (hit.status === undefined)
    ? `<span class="dhb-existing-status dhb-hint"><i class="fa-solid fa-spinner fa-spin" inert></i></span>`
    : `<span class="dhb-existing-status dhb-existing-${hit.status ?? "none"}"><i class="fa-solid ${STATUS_ICONS[hit.status] ?? "fa-circle-question"}" inert></i>
        ${escape(loc(`Existant.Statut.${hit.status ?? "unknown"}`))}</span>`;
  const original = (hit.matchedOn === "original") && hit.originalName ? ` <span class="dhb-hint">(${escape(hit.originalName)})</span>` : "";
  const where = [hit.packageTitle, hit.packLabel].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).map(escape).join(" · ");
  return `<li class="dhb-existing-hit dhb-existing-rank-${hit.rank}">
    <img class="gold-icon" src="${escape(hit.img || "icons/svg/item-bag.svg")}" alt="" loading="lazy">
    <div class="dhb-existing-what"><span class="dhb-existing-name">${escape(hit.name)}${original}</span>
      <span class="dhb-hint"><i class="fa-solid ${hit.rank === "official" ? "fa-crown" : (hit.rank === "world" ? "fa-earth-europe" : "fa-book")}" inert></i> ${where}</span></div>
    ${status}
    <span class="dhb-existing-buttons">
      <button type="button" data-dhb-existing="open" data-uuid="${escape(hit.uuid)}"><i class="fa-solid fa-up-right-from-square" inert></i> ${escape(loc("Existant.Ouvrir"))}</button>
      ${model ? `<button type="button" data-dhb-existing="model" data-uuid="${escape(hit.uuid)}"><i class="fa-solid fa-copy" inert></i> ${escape(loc("Existant.Modele"))}</button>` : ""}
    </span></li>`;
}

/**
 * The block, or "" when nothing matches.
 * @param {object[]} hits
 * @param {{creating?: boolean, model?: boolean}} [options]  `creating`: a create button follows (say it asks first)
 */
export function existingBlock(hits, { creating=true, model=true }={}) {
  if ( !hits?.length ) return "";
  return `<section class="dhb-existing">
    <header><i class="fa-solid fa-clone" inert></i> <strong>${escape(loc("Existant.Titre"))}</strong>
      <span class="dhb-hint">${escape(loc("Existant.Aide", { n: hits.length }))}</span></header>
    <ul>${hits.map(h => hitLine(h, { model })).join("")}</ul>
    ${creating ? `<p class="dhb-hint"><i class="fa-solid fa-triangle-exclamation" inert></i> ${escape(loc("Existant.Forcer"))}</p>` : ""}
  </section>`;
}

/**
 * Listens to the block's buttons in a window (once, from `_onFirstRender`).
 * @param {HTMLElement} element
 * @param {{onModel: (doc: foundry.abstract.Document) => any}} handlers
 */
export function bindExisting(element, { onModel }) {
  element.addEventListener("click", async event => {
    const button = event.target.closest?.("[data-dhb-existing]");
    if ( !button ) return;
    event.preventDefault();
    const doc = await fromUuid(button.dataset.uuid).catch(err => { log.warn(err); return null; });
    if ( !doc ) return ui.notifications.warn(loc("Existant.Introuvable"));
    if ( button.dataset.dhbExisting === "open" ) return doc.sheet?.render({ force: true });
    if ( button.dataset.dhbExisting === "model" ) return onModel?.(doc);
  });
}

/**
 * Before creating although the name already exists: a warning that names what exists, with "create anyway". @returns {Promise<boolean>}
 */
export async function confirmDespiteExisting(name, hits) {
  if ( !hits?.length ) return true;
  const list = hits.slice(0, 6).map(h => `<li><strong>${escape(h.name)}</strong> — ${escape([h.packageTitle, h.packLabel].filter(Boolean).join(" · "))}</li>`).join("");
  const ok = await DialogV2.confirm({
    classes: ["das-themed"],
    window: { title: loc("Existant.Titre"), icon: "fa-solid fa-clone" },
    content: `<p>${escape(loc("Existant.Confirmer", { name, n: hits.length }))}</p><ul>${list}</ul>`,
    yes: { label: loc("Existant.CreerQuandMeme"), icon: "fa-solid fa-triangle-exclamation" },
    no: { label: loc("Supprimer.Annuler") }
  });
  if ( ok ) log.info(`created although it already exists: ${name} (${hits.map(h => h.uuid).join(", ")})`);
  return !!ok;
}
