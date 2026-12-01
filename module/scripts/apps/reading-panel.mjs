/**
 * The draft of a text, shown: the recipes the reader proposes (each with the fragment it came from, ticked when it was read
 * word for word, unticked with the reason otherwise), then everything the text asks for that no recipe writes. Used by the
 * creator's automation step and by the verdict window. Display only: the logic is in core/draft.mjs.
 */
import { loc, engineLoc, escape } from "../shared.mjs";
import { STATUS_VIEWS, WARNING_CODES, LANGUAGES, MARKUPS, TEXT_SOURCES } from "../core/draft.mjs";

/** The engine's name for a mechanic, or its code when this engine has no label for it. */
function mechanicLabel(kind) {
  const key = `DND5ECOMBAT.Lecture.Mecanique.${kind}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : kind;
}

const quote = fragment => fragment ? `<blockquote class="dhb-fragment">${escape(fragment)}</blockquote>` : "";
const known = (list, value, fallback) => list.includes(value) ? value : fallback;

/**
 * One line: which text was read, in which language — and that rules are read in English only. The markup (HTML, Markdown…) only
 * where the GM pasted the text (`markup`): elsewhere it says nothing to a GM.
 */
export function readingFacts(draft, { source=null, markup=false }={}) {
  const language = loc(`Lecture.Langue.${known(LANGUAGES, draft.language.read, "unknown")}`);
  const kinds = markup ? draft.markup.map(m => loc(`Lecture.Balisage.${known(MARKUPS, m, "plain")}`)).join(", ") : "";
  const from = source ? `${loc(`Lecture.Texte.${known(TEXT_SOURCES, source, "description")}`)} · ` : "";
  return `<p class="dhb-hint dhb-reading-facts"><i class="fa-solid fa-language"></i> ${escape(from)}${escape(loc("Lecture.Faits", { language }))}${kinds ? ` ${escape(loc("Lecture.FaitsBalisage", { markup: kinds }))}` : ""}
    ${escape(loc("Lecture.AnglaisSeul"))}</p>`;
}

/** The warnings of a reading (a damaged copy, French not read for rules, metres converted…). */
export function readingWarnings(draft) {
  return draft.warnings.filter(w => WARNING_CODES.includes(w.code)).map(w => `<p class="dhb-warn"><i class="fa-solid fa-triangle-exclamation"></i>
    ${escape(loc(`Lecture.Avis.${w.code}`, { count: w.count ?? 0 }))}${w.fragment ? ` <span class="dhb-hint">« ${escape(w.fragment)} »</span>` : ""}</p>`).join("");
}

/**
 * @param {object} draft                       core/draft.mjs `draftFrom`
 * @param {object} [options]
 * @param {string|null} [options.status]       the engine's derived reading, shown as a status line
 * @param {string|null} [options.source]       which text was read
 * @param {boolean} [options.interactive]      tick boxes (the creator); otherwise marks only (the verdict window)
 * @returns {string} HTML
 */
export function draftPanel(draft, { status=null, source=null, interactive=false }={}) {
  const proposals = draft.proposals.map(p => {
    const box = interactive
      ? `<input type="checkbox" data-action="toggleProposal" data-proposal="${p.id}" ${p.checked ? "checked" : ""}>`
      : `<i class="fa-solid ${p.state === "read" ? "fa-check" : (p.state === "covered" ? "fa-equals" : "fa-question")}"></i>`;
    const reason = p.reason ? ` — ${loc(`Lecture.Raison.${p.reason}`)}` : "";
    const missing = p.missing.length ? ` — ${loc("Lecture.Manque", { fields: p.missing.map(f => engineLoc(`Recette.Champ.${f}`)).join(", ") })}` : "";
    return `<li class="dhb-proposal dhb-proposal-${p.state}">
        <label>${box} <strong>${escape(engineLoc(`Recette.${p.type}.Nom`))}</strong>
          <span class="dhb-proposal-state">${escape(loc(`Lecture.Etat.${p.state}`))}${escape(reason)}${escape(missing)}</span></label>
        ${p.fragments.map(quote).join("")}
      </li>`;
  }).join("");
  const gapList = gap => draft.gaps.filter(g => g.gap === gap).map(g => `<li><strong>${escape(mechanicLabel(g.kind))}</strong>${quote(g.fragment)}</li>`).join("");
  const engineOnly = gapList("engineOnly");
  const noBrick = gapList("noBrick");
  const native = draft.native.filter(n => !n.onItem).map(n => `<li><strong>${escape(mechanicLabel(n.kind))}</strong>${quote(n.fragment)}</li>`).join("");
  const unread = draft.unread.map(u => `<li>${quote(u)}</li>`).join("");
  const nothing = !proposals && !engineOnly && !noBrick && !native && !unread;
  return `<section class="dhb-reading">
      <h4><i class="fa-solid fa-book-open-reader"></i> ${escape(loc("Lecture.Titre"))}</h4>
      ${status ? `<p class="dhb-verdict-status dhb-reading-${known(STATUS_VIEWS, status, "nothingRead")}">${escape(loc(`Lecture.Statut.${known(STATUS_VIEWS, status, "nothingRead")}`))}</p>` : ""}
      ${readingFacts(draft, { source })}
      ${readingWarnings(draft)}
      ${nothing ? `<p class="dhb-hint">${escape(loc("Lecture.Rien"))}</p>` : ""}
      ${proposals ? `<h5>${escape(loc("Lecture.Propositions"))}</h5><p class="dhb-hint">${escape(loc(interactive ? "Lecture.PropositionsAide" : "Lecture.PropositionsLues"))}</p><ul class="dhb-proposals">${proposals}</ul>` : ""}
      ${engineOnly ? `<h5>${escape(loc("Lecture.MoteurSeul"))}</h5><p class="dhb-hint">${escape(loc("Lecture.MoteurSeulAide"))}</p><ul class="dhb-gaps">${engineOnly}</ul>` : ""}
      ${noBrick ? `<h5>${escape(loc("Lecture.SansBrique"))}</h5><p class="dhb-hint">${escape(loc("Lecture.SansBriqueAide"))}</p><ul class="dhb-gaps">${noBrick}</ul>` : ""}
      ${native ? `<h5>${escape(loc("Lecture.Natif"))}</h5><p class="dhb-hint">${escape(loc("Lecture.NatifAide"))}</p><ul class="dhb-gaps">${native}</ul>` : ""}
      ${unread ? `<h5>${escape(loc("Lecture.NonCompris"))}</h5><p class="dhb-hint">${escape(loc("Lecture.NonComprisAide"))}</p><ul class="dhb-gaps">${unread}</ul>` : ""}
    </section>`;
}
