/**
 * The row of proposed icons under an image field (creator's identity step, paste review): one click picks an icon, "More…" opens
 * the file picker in the best-matching folder. Buttons carry `data-dhb-icon`; `bindIconRow` listens once per window.
 */
import { loc, escape } from "../shared.mjs";
import { openPicker } from "../runtime/icons.mjs";

/**
 * @param {{icons: string[], folder: string}|null} proposal   what runtime/icons.mjs proposed (null: still looking)
 * @param {string} current                                     the image chosen now
 */
export function iconRow(proposal, current) {
  const icons = proposal?.icons ?? [];
  const buttons = icons.map(path => `<button type="button" class="dhb-icon-choice ${path === current ? "active" : ""}" data-dhb-icon="pick"
      data-path="${escape(path)}" data-tooltip="${escape(path.split("/").pop())}" aria-label="${escape(path.split("/").pop())}" aria-pressed="${path === current}">
      <img src="${escape(path)}" alt="" loading="lazy"></button>`).join("");
  const waiting = proposal ? "" : `<span class="dhb-hint"><i class="fa-solid fa-spinner fa-spin" inert></i></span>`;
  return `<div class="dhb-icon-row" role="group" aria-label="${escape(loc("Icones.Titre"))}">
      <span class="dhb-hint dhb-icon-label">${escape(loc("Icones.Titre"))}</span>${buttons}${waiting}
      <button type="button" class="dhb-icon-more" data-dhb-icon="more" data-folder="${escape(proposal?.folder ?? "icons")}">
        <i class="fa-solid fa-folder-open" inert></i> ${escape(loc("Icones.Plus"))}</button>
    </div>`;
}

/**
 * Listens to the row's buttons in a window.
 * @param {HTMLElement} element
 * @param {{current: () => string, onPick: (path: string) => any}} handlers
 */
export function bindIconRow(element, { current, onPick }) {
  element.addEventListener("click", event => {
    const button = event.target.closest?.("[data-dhb-icon]");
    if ( !button ) return;
    event.preventDefault();
    if ( button.dataset.dhbIcon === "pick" ) return onPick(button.dataset.path);
    return openPicker(button.dataset.folder || "icons", current(), path => onPick(path));
  });
}
