/**
 * DAS · Homebrew (darsh-homebrew) — entry point: it only registers. Hooks and API: hooks.mjs (settings window tab:
 * settings-window.mjs, API object: api.mjs); sheet header buttons and the Items directory button: header-controls.mjs.
 *
 * Requires the engine `dnd5e-combat` and only goes through its public API (adapter/engine.mjs); the engine does not know this
 * module and runs without it.
 */
import { listenForStatuses } from "./runtime/registry.mjs";
import { registerHooks } from "./hooks.mjs";
import { registerHeaderControls } from "./header-controls.mjs";

// Custom conditions: DAS · Core asks for them at its own `init`, which may run before this module's.
listenForStatuses();
// Same order as before the split (journal §54): lifecycle and document hooks, then the header buttons.
registerHooks();
registerHeaderControls();
