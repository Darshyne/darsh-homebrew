/**
 * A fake Foundry, just enough to play the workshop's world writes under Node (runtime/, adapter/): world settings, compendiums
 * with their index, documents found by uuid, the engine's content API. Modelled on DAS · Loot & Trade's tests/fake-foundry.mjs:
 * **every write lands after a delay**, like a round trip to the server, so two writes started together both read before either
 * has written — the crossings a single-threaded test would never show. No permission is checked: this is not a server model.
 */

/** Duration of a write, in ms. */
const LATENCY = 2;
export const tick = (ms=LATENCY) => new Promise(resolve => setTimeout(resolve, ms));

/** Every `game.settings.set` of the module, in order: `{ key, value }`. */
export const writes = [];
/** Notifications shown, in order: `{ level, text }`. */
export const notices = [];
/** Documents `fromUuid` / `fromUuidSync` find; a test adds its own. */
export const documents = new Map();

/** A compendium: its `collection` id and an index of the ids it holds. Recognized as such by `itemExists` (adapter/compendium.mjs). */
export class FakePack {
  constructor(collection, ids=[]) {
    this.collection = collection;
    this.metadata = { label: collection };
    this.index = new Map(ids.map(id => [id, { _id: id }]));
  }
}

/** An item of a compendium: its deletion empties the index entry, then fires `deleteItem` like the core does on every client. */
export class FakeItem {
  constructor(pack, id, name) {
    Object.assign(this, { id, name, pack: pack.collection, uuid: `Compendium.${pack.collection}.Item.${id}` });
    this.packRef = pack;
    pack.index.set(id, { _id: id, name });
    documents.set(this.uuid, this);
  }

  async delete() {
    await tick();
    this.packRef.index.delete(this.id);
    documents.delete(this.uuid);
    for ( const fn of hooks.deleteItem ?? [] ) fn(this);
    return this;
  }
}

/** Uuid parsing, reduced to what `itemExists` reads: compendium items and world documents. */
function parseUuid(uuid) {
  const parts = String(uuid).split(".");
  if ( parts[0] === "Compendium" ) {
    const [, scope, name, , id] = parts;
    return { collection: game.packs.get(`${scope}.${name}`) ?? undefined, id, documentId: id, embedded: [] };
  }
  return { collection: {}, id: parts[1], documentId: parts[1], embedded: [] };
}

/**
 * The engine's content API (`api.content`), reduced to the workshop's calls. A recipe `{ type: "bad" }` fails to build; any
 * other gives an entry field. `shipped` / `registered`: what `takenElsewhere` reads.
 */
export const engine = {
  version: 7,
  shipped: {},
  registered: {},
  content() {
    return {
      recipes: {
        version: this.version,
        list: [],
        build: (list, { base }={}) => {
          const errors = list.filter(r => r.type === "bad").map(r => `cannot build ${r.type}`);
          const entry = { ...(base ?? {}) };
          for ( const r of list ) if ( r.type !== "bad" ) entry[r.type] = r.values ?? true;
          return { entry: errors.length ? {} : entry, errors, issues: [] };
        }
      },
      validate: () => [],
      shipped: this.shipped,
      registered: () => this.registered
    };
  }
};

const hooks = {};

/** Sets Foundry's globals. Call it before importing a module file, and again before each test (it resets everything). */
export function installFakeFoundry({ isGM=true, isActiveGM=isGM, settings={}, packs=[] }={}) {
  writes.length = 0;
  notices.length = 0;
  documents.clear();
  for ( const key of Object.keys(hooks) ) delete hooks[key];
  engine.shipped = {};
  engine.registered = {};
  const stored = structuredClone(settings);
  const packMap = new Map(packs.map(p => [p.collection, p]));
  Object.assign(globalThis, {
    Hooks: {
      on(name, fn) { (hooks[name] ??= []).push(fn); },
      once(name, fn) { (hooks[name] ??= []).push(fn); },
      callAll(name, ...args) { for ( const fn of hooks[name] ?? [] ) fn(...args); return true; }
    },
    ui: { notifications: Object.fromEntries(["info", "warn", "error"].map(level => [level, text => notices.push({ level, text })])) },
    fromUuid: async uuid => documents.get(uuid) ?? null,
    fromUuidSync: uuid => documents.get(uuid) ?? null,
    foundry: {
      utils: {
        parseUuid,
        escapeHTML: text => text,
        setProperty(object, path, value) {
          const keys = path.split(".");
          let o = object;
          for ( const k of keys.slice(0, -1) ) o = (o[k] ??= {});
          o[keys.at(-1)] = value;
        }
      },
      documents: { collections: { CompendiumCollection: FakePack } }
    },
    game: {
      settings: {
        get: (_module, key) => (key in stored ? structuredClone(stored[key]) : undefined),
        set: async (_module, key, value) => {
          await tick();
          stored[key] = structuredClone(value);
          writes.push({ key, value: structuredClone(value) });
          return value;
        }
      },
      i18n: { localize: key => key, format: (key, data) => `${key} ${JSON.stringify(data)}` },
      packs: { get: id => packMap.get(id) ?? null },
      modules: { get: id => (id === "dnd5e-combat" ? { active: true, version: "0.300.0", api: { get content() { return engine.content(); } } } : null) },
      user: { id: "gm", isGM, isActiveGM }
    }
  });
}

/** A `creations` store (core/creations.mjs, version 1) holding these creations, `{ identifier: { uuid, name, … } }`. */
export const store = entries => ({ v: 1, entries });
