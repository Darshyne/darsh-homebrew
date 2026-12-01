/**
 * The "request this automation" part of the verdict window (apps/verdict.mjs): the button, the preview of exactly what will be
 * sent, the search for an open issue about the same identifier, and the links to GitHub and the DAS Discord.
 * Nothing leaves Foundry without a click of the GM: the search goes out on "Request…" (identifier and repository only), the issue
 * opens in a new tab on "Open…", prefilled — the GM still submits it on GitHub, or not.
 */
import { MODULE_ID, loc, escape } from "../shared.mjs";
import { requestOffer } from "../core/request.mjs";
import { requestFor, findExisting, readingForRequest } from "../runtime/request.mjs";
import { verdictOf } from "../adapter/engine.mjs";
import { describeVerdict, assessItem } from "../core/verdict.mjs";

/** The DAS Discord's public invite (the one the site and the READMEs give). */
export const DISCORD_URL = "https://discord.gg/PDSq8dYdTP";

/** Opens a URL in a new tab, with no referrer: GitHub never learns the address of the Foundry server. */
function openTab(url) {
  window.open(url, "_blank", "noopener,noreferrer");
}

/** The state of the request for the item shown, kept on the window; reset when another item is shown. */
function stateOf(app, item) {
  if ( app.dhbRequest?.uuid !== item.uuid ) app.dhbRequest = { uuid: item.uuid, kind: null, request: null, check: null };
  return app.dhbRequest;
}

/** The block under the item's verdict: the offer, or the preview and what the search found. */
export function requestBlock(app, item) {
  const verdict = verdictOf(item);
  // The reading of the text the verdict window made (on opening, for an item with no rule): never read here.
  const read = app.readings?.get(item.uuid) ?? null;
  const view = describeVerdict(verdict, { ownSource: MODULE_ID });
  const offer = requestOffer(view, readingForRequest(read), assessItem(view, read));
  if ( !offer ) return "";
  const state = stateOf(app, item);
  const discord = `<a class="dhb-request-discord" href="${DISCORD_URL}" target="_blank" rel="noopener noreferrer">
    <i class="fa-brands fa-discord"></i> ${escape(loc("Demande.Discord"))}</a>`;
  if ( !state.request ) {
    const button = (offer === "request")
      ? `<button type="button" data-action="requestPreview" data-kind="request"><i class="fa-brands fa-github"></i> ${escape(loc("Demande.Bouton"))}</button>`
      : `<a class="dhb-request-small" data-action="requestPreview" data-kind="problem"><i class="fa-solid fa-bug"></i> ${escape(loc("Demande.Probleme"))}</a>`;
    return `<div class="dhb-request">${button} ${discord}</div>`;
  }
  const { request, check } = state;
  let found = "";
  let primary = `<button type="button" data-action="requestOpen"><i class="fa-brands fa-github"></i> ${escape(loc("Demande.Ouvrir"))}</button>`;
  if ( !check ) found = `<p class="dhb-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${escape(loc("Demande.Recherche"))}</p>`;
  else if ( check.state === "found" ) {
    found = `<div class="dhb-request-found"><p>${escape(loc("Demande.Existe"))}</p>
      <p><strong>#${check.issue.number}</strong> ${escape(check.issue.title)}</p>
      <p class="dhb-hint">${escape(loc("Demande.Pouce"))}</p></div>`;
    primary = `<button type="button" data-action="requestExisting"><i class="fa-solid fa-thumbs-up"></i> ${escape(loc("Demande.OuvrirExistante", { number: check.issue.number }))}</button>
      <a class="dhb-request-small" data-action="requestOpen">${escape(loc("Demande.NouvelleQuandMeme"))}</a>`;
  }
  else if ( check.state === "failed" ) found = `<p class="dhb-warn">${escape(loc("Demande.RechercheEchec"))}</p>`;
  else if ( request.search ) found = `<p class="dhb-hint">${escape(loc("Demande.AucuneExistante"))}</p>`;
  return `<div class="dhb-request dhb-request-preview">
      <h4>${escape(request.kind === "problem" ? loc("Demande.TitreProbleme") : loc("Demande.TitreDemande"))}</h4>
      <p class="dhb-hint">${escape(loc("Demande.Apercu"))}</p>
      <p class="dhb-request-private"><i class="fa-solid fa-user-shield"></i> ${escape(loc("Demande.JamaisDescription"))}</p>
      <pre class="dhb-request-text">${escape(`${request.title}\n\n${request.body}`)}</pre>
      ${request.truncated ? `<p class="dhb-hint">${escape(loc("Demande.Tronque"))}</p>` : ""}
      ${found}
      <p class="dhb-hint">${escape(loc("Demande.Compte"))}</p>
      <div class="dhb-request-actions">${primary}
        <a class="dhb-request-small" data-action="requestCancel">${escape(loc("Demande.Annuler"))}</a> ${discord}</div>
    </div>`;
}

/** The actions the verdict window registers. `this` is the window; `#item` is read through `app.requestItem()`. */
export const REQUEST_ACTIONS = Object.freeze({
  /** Builds the request, shows it, and looks for an open issue about the identifier. */
  async requestPreview(event, target) {
    const item = this.requestItem();
    if ( !item ) return;
    const state = stateOf(this, item);
    state.request = requestFor(item, { kind: target.dataset.kind, read: this.readings?.get(item.uuid) ?? null });
    state.check = null;
    await this.render();
    state.check = await findExisting(state.request);
    if ( this.dhbRequest === state ) this.render();
  },
  requestOpen() {
    const url = this.dhbRequest?.request?.url;
    if ( url ) openTab(url);
  },
  requestExisting() {
    const url = this.dhbRequest?.check?.issue?.url;
    if ( url?.startsWith("https://github.com/") ) openTab(url);
  },
  requestCancel() {
    this.dhbRequest = null;
    this.render();
  }
});
