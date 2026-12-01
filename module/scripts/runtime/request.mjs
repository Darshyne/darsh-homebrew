/**
 * The "request this automation" flow outside any window: gather the facts of an item (versions, importer, pack or creation, the
 * engine's verdict), build the issue (core/request.mjs), and look for an open one about the same identifier.
 * Nothing about the world is read: no world name, user, actor or folder — package versions and titles only.
 */
import { MODULE_ID } from "../shared.mjs";
import * as engine from "../adapter/engine.mjs";
import { searchIssues } from "../adapter/github.mjs";
import { readStore } from "../adapter/store.mjs";
import { describeVerdict } from "../core/verdict.mjs";
import { buildRequest, importerOf, existingIssue } from "../core/request.mjs";
import { requestOf } from "../core/draft.mjs";
import { listPacks } from "./packs.mjs";

const CONTEXT = Object.freeze({ ownSource: MODULE_ID });

/**
 * What a reading the GM asked for (runtime/reader.mjs `draftOfItem`) gives the request: mechanic codes and engine keys, never the
 * text (core/draft.mjs `requestOf`). No reading: null — the request never reads the text by itself.
 */
export function readingForRequest(read) {
  return read?.draft ? requestOf(read.draft) : null;
}

/** Package versions, nothing else. */
function versions() {
  return { core: engine.environment().engineVersion, homebrew: game.modules.get(MODULE_ID)?.version ?? "?",
    dnd5e: game.system?.version ?? "?", foundry: game.version ?? "?" };
}

/**
 * The issue for an item.
 * @param {Item} item
 * @param {{kind?: "request"|"problem", read?: object|null}} [options]  `read`: the reading of the item's text, if the GM asked for one.
 * @returns {ReturnType<typeof buildRequest>|null}  null when the engine gives no verdict.
 */
export function requestFor(item, { kind, read=null }={}) {
  const verdict = engine.verdictOf(item);
  const view = describeVerdict(verdict, CONTEXT);
  if ( !view ) return null;
  const packs = listPacks();
  const titles = { packs: {}, modules: {} };
  for ( const origin of view.origins ) {
    if ( origin.kind === "pack" ) titles.packs[origin.id] = packs.find(p => p.id === origin.id)?.title ?? origin.id;
    if ( (origin.kind === "module") && origin.id ) titles.modules[origin.id] = game.modules.get(origin.id)?.title ?? origin.id;
  }
  const packId = item.flags?.[MODULE_ID]?.pack ?? null;
  const homebrew = {
    creation: (view.identifier && readStore().entries[view.identifier]) ? view.identifier : null,
    pack: packId ? { id: packId, title: packs.find(p => p.id === packId)?.title ?? packId } : null
  };
  return buildRequest({ kind, item, view, homebrew, titles, versions: versions(), reading: readingForRequest(read),
    importer: importerOf(item.flags, id => game.modules.get(id) ?? null) });
}

/**
 * Looks for an open issue about the request's identifier.
 * @returns {Promise<{state: "found", issue: {number: number, title: string, url: string}}|{state: "none"}|{state: "failed", error: string}>}
 */
export async function findExisting(request) {
  if ( !request?.search ) return { state: "none" };
  try {
    const issue = existingIssue(await searchIssues(request.search.url), request.identifier);
    return issue ? { state: "found", issue } : { state: "none" };
  } catch ( err ) {
    return { state: "failed", error: String(err?.message ?? err) };
  }
}
