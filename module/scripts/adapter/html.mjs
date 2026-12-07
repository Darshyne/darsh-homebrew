/**
 * Reading the text of HTML the module did not write itself (a biography, a pasted description), without ever putting it into
 * the page. The HTML is parsed into an inert document (`DOMParser`, "text/html"): no script runs, no image loads, no
 * `onerror` fires — the technique of the Core's journal (§471, rule « texte-inerte »). A `div.innerHTML` would load the
 * images of that HTML and run their handlers; the `texte-inerte` guard (tests/das-tests.json) forbids it in runtime/ and adapter/.
 */

/**
 * The text of an HTML, one paragraph per line: a line break goes between two paragraphs that follow each other, other
 * whitespace stays as it is.
 * @param {string} html
 * @param {{ parseFromString(text: string, type: string): Document }} [parser]  given by the tests; the browser's by default
 * @returns {string}
 */
export function htmlLines(html, parser = new DOMParser()) {
  const marked = String(html ?? "").replace(/<\/p>\s*<p>/g, "</p>\n<p>");
  return parser.parseFromString(marked, "text/html")?.body?.textContent ?? "";
}
