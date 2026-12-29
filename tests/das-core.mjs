import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Where the engine is, for the tests that follow its real recipes: the `DAS_CORE` variable (a folder; CI puts its clone there,
 * `core/`), otherwise the sibling repository — under its workstation name (`Foundry dnd5e moteur de combat`) or its GitHub name
 * (`dnd5e-combat`, what a `git clone` next to this one gives) —, otherwise `core/` in this repository.
 */
const here = import.meta.dirname;
const candidates = [process.env.DAS_CORE, resolve(here, "../../Foundry dnd5e moteur de combat"), resolve(here, "../../dnd5e-combat"),
  resolve(here, "../core")].filter(Boolean);

export const CORE = candidates.find(dir => existsSync(resolve(dir, "module/scripts/core/content/content.mjs")));

if ( !CORE ) {
  throw new Error("moteur introuvable : clonez Darshyne/dnd5e-combat à côté de ce dépôt, ou donnez son dossier dans DAS_CORE "
    + `(cherché : ${candidates.join(", ")})`);
}
