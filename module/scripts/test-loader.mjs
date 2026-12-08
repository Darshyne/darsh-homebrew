/**
 * The connector's test functions (`api.mcp`), without shipping their code to every client at world start (wave C, 2026-12-08;
 * same model as DAS · Core's `runtime/test-loader.mjs`).
 *
 * `testing.mjs` is test code: only the scenario runner calls it, through the connector's `call-module-api`, on the GM client.
 * The entry point no longer holds it; `api.mcp` holds one small stand-in per test function, and the first call loads the test
 * code with a dynamic `import()`, once per client. The connector awaits the result, so a stand-in that answers with a promise
 * is transparent to it. Once loaded, a stand-in calls the real function directly and returns what it returns.
 *
 * The connector reads `Object.keys(api.mcp)` before any call, so the names are listed here without loading the code;
 * `tests/test-loader.test.mjs` keeps this list equal to the keys of `testApi` in `testing.mjs`.
 */

/** The keys of `testApi` (testing.mjs), in its order. */
export const TEST_NAMES = Object.freeze(["etat", "creer", "automatiser", "apercu", "animation", "animationChoisir",
  "animationApercu", "retirer", "nettoyer", "supprimerDocument", "existe", "identite", "moteur", "verdict", "verdictFenetre",
  "sansDas", "sansDasFenetre", "sansDasCarte", "sansDasObjet", "verdictCherche", "lire", "brouillonEnregistrer", "texteChange",
  "collerLire", "collerCreer", "rappel", "rappelCarte", "rappelVue", "rappelBasculer", "rappelOption", "rappelReglages",
  "rappelCreateur", "creatureBientot", "collerFenetre", "brouillonFenetre", "collerRegle", "demande", "demandeFenetre", "ouvrir",
  "chercher", "saisies", "fenetres", "fermer", "bibliotheque", "bibliothequeFenetre", "bibliothequeAction", "reconnaitre",
  "identiteFenetre", "icones", "dupliquer", "paquetApercu", "paquetImporter", "paquets", "paquetActiver", "paquetRetirer", "etats",
  "etatProblemes", "etatEnregistrer", "etatRetirer", "etatPorteurs", "etatFenetre", "etatAction", "paquetExporter",
  "exporterCreations", "sources", "creatureLire", "creatureCreer", "creatures", "creatureTexte", "creatureRetirer",
  "creatureAutomatiser", "creaturePack", "creatureFenetre", "paquetFenetre"]);

let loaded = null;
let loading = null;

/**
 * Loads the test code once in this client (dynamic import of testing.mjs) → its `testApi`. A failed load is not kept: the next
 * call tries again.
 * @returns {Promise<object>}
 */
export function loadTestApi() {
  if ( loaded ) return Promise.resolve(loaded);
  loading ??= import("./testing.mjs").then(module => (loaded = module.testApi), err => { loading = null; throw err; });
  return loading;
}

/** Whether the test code is already loaded in this client. */
export const testApiLoaded = () => loaded !== null;

/** The stand-in of one test function: loads the test code on first use, then calls the real function. */
const standIn = name => (...args) => (loaded ? loaded[name](...args) : loadTestApi().then(api => api[name](...args)));

/** `api.mcp`: one stand-in per test function. */
export const lazyTestApi = Object.freeze(Object.fromEntries(TEST_NAMES.map(name => [name, standIn(name)])));
