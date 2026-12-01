/**
 * Icons for a created object: a short row of fitting images, ranked from what is known of the object — its nature, item type and
 * subtype, base item, spell school, damage types, and the words of its name (English and French) — over Foundry's own icon
 * library (`icons/…`, served by Foundry, never copied) and dnd5e's spell-school icons (by path).
 * Pure: runtime/icons.mjs lists the folders this file names (the file picker's browse API) and hands the listings back.
 *
 * Every folder named here exists in Foundry V14's `public/icons` (and dnd5e 6's `icons/svg/schools`): tests/icons.test.mjs
 * checks it against the installed Foundry when it finds one. How to check again after a Foundry update: prive/ICONES.md.
 */
import { searchKey } from "./creations.mjs";

/** The dnd5e school icons, by school key (`CONFIG.DND5E.spellSchools`). */
export const SCHOOL_ICONS = Object.freeze({
  abj: "systems/dnd5e/icons/svg/schools/abjuration.svg", con: "systems/dnd5e/icons/svg/schools/conjuration.svg",
  div: "systems/dnd5e/icons/svg/schools/divination.svg", enc: "systems/dnd5e/icons/svg/schools/enchantment.svg",
  evo: "systems/dnd5e/icons/svg/schools/evocation.svg", ill: "systems/dnd5e/icons/svg/schools/illusion.svg",
  nec: "systems/dnd5e/icons/svg/schools/necromancy.svg", trs: "systems/dnd5e/icons/svg/schools/transmutation.svg"
});

const F = folder => `icons/${folder}`;

/** Damage types → folders (weight) and fragments of file names that suit them. */
const DAMAGE = {
  fire: { folders: [["magic/fire", 8]], hints: ["fire", "flame", "ember", "orange", "red"] },
  cold: { folders: [["magic/water", 8]], hints: ["ice", "frost", "snow", "crystal", "blue"] },
  lightning: { folders: [["magic/lightning", 8]], hints: ["lightning", "bolt", "yellow", "blue"] },
  thunder: { folders: [["magic/sonic", 8], ["magic/lightning", 3]], hints: ["sonic", "wave", "blast"] },
  acid: { folders: [["magic/acid", 8]], hints: ["acid", "green", "splash"] },
  poison: { folders: [["skills/toxins", 7], ["magic/acid", 4]], hints: ["poison", "green", "skull"] },
  necrotic: { folders: [["magic/death", 7], ["magic/unholy", 6]], hints: ["skull", "undead", "purple", "green"] },
  radiant: { folders: [["magic/holy", 7], ["magic/light", 7]], hints: ["glowing", "light", "yellow", "beam"] },
  force: { folders: [["magic/symbols", 5], ["magic/control", 4]], hints: ["energy", "blue", "star"] },
  psychic: { folders: [["magic/control", 6], ["magic/perception", 5]], hints: ["purple", "pink", "eye", "debuff"] },
  healing: { folders: [["magic/life", 8]], hints: ["heart", "cross", "green", "heal"] },
  temphp: { folders: [["magic/life", 5], ["magic/defensive", 5]], hints: ["heart", "shield"] },
  bludgeoning: { folders: [["skills/melee", 4], ["skills/wounds", 3]], hints: ["strike", "blood"] },
  piercing: { folders: [["skills/melee", 4], ["skills/wounds", 3]], hints: ["strike", "blood"] },
  slashing: { folders: [["skills/melee", 4], ["skills/wounds", 3]], hints: ["slash", "blade", "blood"] }
};

/** Spell schools → folders. */
const SCHOOLS = {
  abj: { folders: [["magic/defensive", 6]], hints: ["shield", "barrier"] },
  con: { folders: [["magic/symbols", 4], ["magic/air", 2]], hints: ["sigil", "rune"] },
  div: { folders: [["magic/perception", 6]], hints: ["eye", "orb", "scrying"] },
  enc: { folders: [["magic/control", 6]], hints: ["buff", "debuff", "hold", "chains"] },
  evo: { folders: [["magic/fire", 3], ["magic/lightning", 3]], hints: ["projectile", "explosion"] },
  ill: { folders: [["magic/control", 3], ["magic/perception", 3]], hints: ["purple", "pink"] },
  nec: { folders: [["magic/death", 6], ["magic/unholy", 5]], hints: ["skull", "undead"] },
  trs: { folders: [["magic/earth", 3], ["magic/nature", 3], ["magic/movement", 3]], hints: ["stone", "vine", "trail"] }
};

/** Item types and subtypes (dnd5e `system.type.value`) → folders. */
const TYPES = {
  spell: { folders: [["magic/symbols", 2]], hints: ["rune", "sigil"] },
  feat: { folders: [["skills/melee", 1]], hints: [] },
  "feat:monster": { folders: [["creatures/abilities", 4], ["creatures/claws", 3]], hints: ["teeth", "claw", "paw"] },
  "feat:race": { folders: [["creatures/abilities", 1]], hints: [] },
  weapon: { folders: [["weapons/swords", 1]], hints: [] },
  "weapon:simpleR": { folders: [["weapons/bows", 2], ["weapons/thrown", 2]], hints: [] },
  "weapon:martialR": { folders: [["weapons/bows", 2], ["weapons/crossbows", 2]], hints: [] },
  equipment: { folders: [["equipment/chest", 1]], hints: [] },
  "equipment:light": { folders: [["equipment/chest", 4]], hints: ["leather"] },
  "equipment:medium": { folders: [["equipment/chest", 4]], hints: ["scale", "mail"] },
  "equipment:heavy": { folders: [["equipment/chest", 4]], hints: ["plate", "steel"] },
  "equipment:shield": { folders: [["equipment/shield", 8]], hints: [] },
  "equipment:ring": { folders: [["equipment/finger", 8]], hints: [] },
  "equipment:clothing": { folders: [["equipment/back", 3], ["equipment/chest", 2]], hints: ["cloak", "robe"] },
  "equipment:wondrous": { folders: [["equipment/neck", 2], ["sundries/misc", 1]], hints: [] },
  consumable: { folders: [["consumables/potions", 2]], hints: [] },
  "consumable:potion": { folders: [["consumables/potions", 8]], hints: ["potion", "bottle"] },
  "consumable:scroll": { folders: [["sundries/scrolls", 8]], hints: ["scroll"] },
  "consumable:wand": { folders: [["weapons/wands", 8]], hints: ["wand"] },
  "consumable:rod": { folders: [["weapons/wands", 6]], hints: [] },
  "consumable:ammo": { folders: [["weapons/ammunition", 8]], hints: ["arrow"] },
  "consumable:food": { folders: [["consumables/food", 8]], hints: [] },
  "consumable:poison": { folders: [["skills/toxins", 8]], hints: ["poison"] },
  "consumable:trinket": { folders: [["sundries/misc", 4]], hints: [] },
  loot: { folders: [["commodities/treasure", 3], ["sundries/misc", 2]], hints: [] },
  tool: { folders: [["tools/hand", 3]], hints: [] }
};

/**
 * Words of a name or a base item (English and French; compared without case or accents) → folders. A word rule weighs more
 * than a nature: "Anneau de feu" is a ring before it is fire. Order matters only for the hints given.
 */
const WORDS = [
  [/crossbow|arbalete/, [["weapons/crossbows", 9]], ["crossbow"]],
  [/\b(bow|longbow|shortbow|arc|arc long|arc court)\b/, [["weapons/bows", 9]], ["bow"]],
  [/sword|epee|blade|lame|scimitar|cimeterre|rapier|rapiere|sabre|saber/, [["weapons/swords", 9]], ["sword"]],
  [/dagger|dague|poignard|knife|couteau/, [["weapons/daggers", 9]], ["dagger"]],
  [/\baxe|hache|handaxe|greataxe/, [["weapons/axes", 9]], ["axe"]],
  [/mace|\bmasse\b|morningstar|morgenstern|etoile du matin|flail|fleau/, [["weapons/maces", 9]], ["mace"]],
  [/hammer|marteau|maul|maillet/, [["weapons/hammers", 9]], ["hammer"]],
  [/\bclub\b|gourdin|massue|greatclub/, [["weapons/clubs", 9]], ["club"]],
  [/spear|\blance\b|halberd|hallebarde|glaive|trident|\bpike\b|pique|coutille|guisarme/, [["weapons/polearms", 9]], ["spear"]],
  [/\bstaff|baton|quarterstaff/, [["weapons/staves", 9]], ["staff"]],
  [/\bwand\b|baguette|\brod\b|sceptre|scepter/, [["weapons/wands", 9]], ["wand"]],
  [/\bsling|fronde/, [["weapons/slings", 9]], ["sling"]],
  [/sickle|faucille|scythe|\bfaux\b/, [["weapons/sickles", 9]], ["sickle"]],
  [/javelin|javeline|\bdart|flechette/, [["weapons/thrown", 9]], ["javelin", "dart"]],
  [/\bwhip|fouet/, [["weapons/misc", 9]], ["whip"]],
  [/arrow|fleche|\bbolt\b|carreau|bullet|bille/, [["weapons/ammunition", 9]], ["arrow"]],
  [/\bring\b|anneau|\bbague/, [["equipment/finger", 10]], ["ring"]],
  [/amulet|amulette|necklace|collier|pendant|pendentif|talisman|medaillon|periapt/, [["equipment/neck", 10]], ["amulet", "necklace"]],
  [/boots|bottes|chaussures|sandal|sandale|slippers|pantoufles/, [["equipment/feet", 10]], ["boot"]],
  [/cloak|\bcape\b|manteau|mantle|robe/, [["equipment/back", 9]], ["cloak", "cape"]],
  [/\bhelm|casque|crown|couronne|circlet|diademe|\bhat\b|chapeau|heaume/, [["equipment/head", 10]], ["helmet", "crown"]],
  [/gloves|\bgants?\b|gauntlets?|gantelets?/, [["equipment/hand", 10]], ["glove", "gauntlet"]],
  [/\bbelt|ceinture/, [["equipment/waist", 10]], ["belt"]],
  [/bracers|brassards|bracelet/, [["equipment/wrist", 10]], ["bracer"]],
  [/armor|armour|armure|\bplate\b|harnois|chain mail|cotte|cuirass|cuirasse|breastplate|plastron/, [["equipment/chest", 9]], ["armor", "plate"]],
  [/potion|philtre|elixir|draught|breuvage|fiole|vial/, [["consumables/potions", 10]], ["potion", "bottle"]],
  [/scroll|parchemin/, [["sundries/scrolls", 10]], ["scroll"]],
  [/\bbook|livre|\btome|grimoire|manual|manuel/, [["sundries/books", 9]], ["book"]],
  [/heal|\bsoin|\bsoigne|cure|guerison|restoration|restauration|regenerat|vitalit/, [["magic/life", 9]], ["heart", "cross", "heal"]],
  [/shield|bouclier|ward|protection|barrier|barriere|aegis|egide/, [["magic/defensive", 7], ["equipment/shield", 4]], ["shield", "barrier"]],
  [/teleport|misty|brumeux|blink|clignotement|dimension|portal|portail/, [["magic/movement", 8], ["magic/control", 3]], ["vortex", "trail"]],
  [/\blight\b|lumiere|daylight|\bsun\b|soleil|radian|dawn|aube/, [["magic/light", 9], ["magic/holy", 4]], ["light", "glow", "beam"]],
  [/shadow|ombre|\bdark|tenebre|obscur|night|nuit/, [["magic/unholy", 7], ["magic/perception", 2]], ["purple", "dark", "shadow"]],
  [/\btime\b|\btemps\b|haste|\bhate\b|\bslow\b|lenteur|hourglass|sablier/, [["magic/time", 9]], ["hourglass", "clock"]],
  [/earth|\bterre|stone|pierre|\brock|roche|quake|seisme|tremor/, [["magic/earth", 9]], ["stone", "rock", "explosion"]],
  [/frost|\bice\b|glace|givre|froid|\bcold|snow|neige|glacia|freez|gel\b/, [["magic/water", 9]], ["ice", "frost", "snow", "blue"]],
  [/water|\beau\b|wave|vague|tide|maree|\bsea\b|\bmer\b/, [["magic/water", 8]], ["water", "wave"]],
  [/\bwind|\bvent\b|\bair\b|gust|bourrasque|storm|tempete|tornado|cyclone/, [["magic/air", 9]], ["wind", "tornado", "smoke"]],
  [/vine|liane|plant|plante|thorn|epine|ronce|entangl|enchevetr|nature|\btree|arbre|\bleaf|feuille|root|racine/, [["magic/nature", 9]], ["vine", "leaf", "root"]],
  [/fear|\bpeur|terreur|terror|fright|effroi|charm|charme|\bhold\b|immobilis|dominat|command|suggest/, [["magic/control", 9]], ["fear", "fright", "hold", "chains"]],
  [/\beye|\boeil|\byeux|\bsee\b|vision|sight|detect|scry|scrut|clairvoy/, [["magic/perception", 9]], ["eye"]],
  [/fire|\bfeu\b|flame|flamm|burn|brul|ember|braise|inferno|incendi|blaze/, [["magic/fire", 9]], ["fire", "flame"]],
  [/lightning|foudre|eclair|shock|\bchoc|electri|spark|etincel/, [["magic/lightning", 9]], ["lightning", "bolt"]],
  [/thunder|tonnerre|sonic|sonore|\bboom|shatter|fracas/, [["magic/sonic", 9]], ["sonic", "wave"]],
  [/\bacid|acide|corros/, [["magic/acid", 9]], ["acid"]],
  [/poison|venin|venom|toxi/, [["skills/toxins", 9], ["magic/acid", 3]], ["poison"]],
  [/holy|sacre|divin|smite|chatiment|bless|benedict|celest|angel|ange\b/, [["magic/holy", 9]], ["glowing", "winged", "prayer"]],
  [/death|\bmort|necro|undead|skull|crane|\bgrave\b|tombe|wither|fletri|drain/, [["magic/death", 9]], ["skull", "undead"]],
  [/\bbite|morsure|\bclaw|griffe|\bfang|\bcroc|\btalon|serre/, [["creatures/claws", 9], ["creatures/abilities", 6]], ["claw", "teeth", "mouth"]],
  [/tentac/, [["creatures/tentacles", 10]], ["tentacle"]],
  [/\bweb\b|toile|spider|araignee/, [["creatures/webs", 10]], ["web"]],
  [/breath|souffle|roar|rugiss/, [["creatures/abilities", 7]], ["mouth", "roar"]],
  [/song|\bchant|music|musique|\blute\b|\bluth\b|\bharp|harpe|\bflute/, [["tools/instruments", 9]], ["lute", "harp"]],
  [/rage|fury|furie|frenzy|frenesie|berserk/, [["skills/melee", 7], ["skills/wounds", 4]], ["strike", "red"]],
  [/strike|frappe|attack|attaque|\bblow\b|\bcoup\b|smash/, [["skills/melee", 6]], ["strike"]],
  [/aim|\bvisee|sniper|precision|marksman|tireur/, [["skills/targeting", 8]], ["crosshair", "target"]],
  [/\bgem|gemme|jewel|joyau|crystal|cristal|diamond|diamant/, [["commodities/gems", 8]], ["gem"]],
  [/\bcoin|piece d.or|treasure|tresor|\bgold\b|\bor\b/, [["commodities/currency", 6], ["commodities/treasure", 5]], ["coin"]],
  [/\bbag\b|\bsac\b|sacoche|pouch|bourse|haversack|havresac|backpack/, [["containers/bags", 9]], ["bag", "pouch"]],
  [/\bchest\b|coffre|\bbox\b|boite|coffret/, [["containers/chest", 9]], ["chest"]],
  [/\brune|\bsigil|sceau|glyph|glyphe|symbol|symbole/, [["magic/symbols", 9]], ["rune", "sigil"]]
];

/**
 * The facts about an object the ranking reads.
 * @param {object} raw
 * @param {string} [raw.type]          dnd5e item type (spell, feat, weapon, equipment, consumable…)
 * @param {string} [raw.subtype]       `system.type.value` (monster, potion, shield, simpleR…)
 * @param {string} [raw.baseItem]      `system.type.baseItem` (longsword…)
 * @param {string} [raw.school]        spell school key
 * @param {string[]} [raw.damageTypes]
 * @param {string} [raw.name]
 */
export function iconFacts({ type=null, subtype=null, baseItem=null, school=null, damageTypes=[], name="" }={}) {
  return { type, subtype, baseItem, school, damageTypes: [...new Set((damageTypes ?? []).filter(Boolean))], name: String(name ?? "") };
}

/**
 * The folders to look in, best first, each with its weight and the fragments of file names that suit the object.
 * @returns {Array<{folder: string, score: number, hints: string[]}>}
 */
export function rankFolders(facts) {
  const folders = new Map();
  const add = (list, hints=[]) => {
    for ( const [folder, weight] of list ) {
      const f = folders.get(folder) ?? { folder: F(folder), score: 0, hints: [] };
      f.score = Math.max(f.score, weight) + (folders.has(folder) ? 1 : 0);
      for ( const h of hints ) if ( !f.hints.includes(h) ) f.hints.push(h);
      folders.set(folder, f);
    }
  };
  const text = searchKey(`${facts.name ?? ""} ${facts.baseItem ?? ""}`);
  for ( const [pattern, list, hints] of WORDS ) if ( pattern.test(text) ) add(list, hints);
  for ( const d of facts.damageTypes ?? [] ) if ( DAMAGE[d] ) add(DAMAGE[d].folders, DAMAGE[d].hints);
  if ( (facts.type === "spell") && SCHOOLS[facts.school] ) add(SCHOOLS[facts.school].folders, SCHOOLS[facts.school].hints);
  const sub = facts.subtype ? TYPES[`${facts.type}:${facts.subtype}`] : null;
  if ( sub ) add(sub.folders, sub.hints);
  if ( TYPES[facts.type] ) add(TYPES[facts.type].folders, TYPES[facts.type].hints);
  if ( !folders.size ) add([["magic/symbols", 1], ["sundries/misc", 1]]);
  // Hints of every rule that fired also help in the other folders (a fire hint in a sword folder picks the flaming sword).
  const all = [...new Set([...folders.values()].flatMap(f => f.hints))];
  return [...folders.values()].map(f => ({ ...f, hints: [...f.hints, ...all.filter(h => !f.hints.includes(h))] }))
    .sort((a, b) => (b.score - a.score) || a.folder.localeCompare(b.folder));
}

/** The words of a name worth finding in a file name (English words of three letters or more). */
function nameWords(name) {
  return searchKey(name).split(/[^a-z0-9]+/).filter(w => w.length >= 3);
}

/**
 * The proposed icons, best first: the model's image (when the creation starts from one), then the best files of the best
 * folders — a file scores its folder's weight, plus each hint and each word of the name found in its file name. At most
 * `perFolder` files from one folder, so that the row offers a choice. Then the school's dnd5e icon for a spell.
 * @param {object} args
 * @param {object} args.facts                       `iconFacts(...)`
 * @param {Record<string, string[]>} args.listings  folder → the image paths the file picker listed in it (a folder it could
 *                                                  not list is simply missing)
 * @param {string|null} [args.model]                the model item's image
 * @param {number} [args.limit]
 * @param {number} [args.perFolder]
 * @returns {string[]}
 */
export function proposeIcons({ facts, listings={}, model=null, limit=8, perFolder=3 }) {
  const out = [];
  const push = path => { if ( path && !out.includes(path) && (out.length < limit) ) out.push(path); };
  push(model);
  const words = nameWords(facts.name);
  const scored = [];
  for ( const { folder, score, hints } of rankFolders(facts) ) {
    const files = listings[folder] ?? [];
    for ( const path of files ) {
      const file = searchKey(path.split("/").pop());
      let s = score;
      for ( const h of hints ) if ( file.includes(h) ) s += 2;
      for ( const w of words ) if ( file.includes(w) ) s += 3;
      scored.push({ path, folder, s });
    }
  }
  scored.sort((a, b) => (b.s - a.s) || a.path.localeCompare(b.path));
  const taken = {};
  for ( const { path, folder } of scored ) {
    if ( out.length >= limit - ((facts.type === "spell") && SCHOOL_ICONS[facts.school] ? 1 : 0) ) break;
    if ( (taken[folder] ?? 0) >= perFolder ) continue;
    if ( out.includes(path) ) continue;
    taken[folder] = (taken[folder] ?? 0) + 1;
    push(path);
  }
  if ( facts.type === "spell" ) push(SCHOOL_ICONS[facts.school]);
  return out;
}

/** The folder "More…" opens the file picker in: the best one. */
export function bestFolder(facts) {
  return rankFolders(facts)[0]?.folder ?? "icons";
}

/** Every folder this table can name (tests check they exist in the installed Foundry). */
export function allFolders() {
  const set = new Set();
  const take = list => list.forEach(([f]) => set.add(F(f)));
  Object.values(DAMAGE).forEach(d => take(d.folders));
  Object.values(SCHOOLS).forEach(d => take(d.folders));
  Object.values(TYPES).forEach(d => take(d.folders));
  WORDS.forEach(([, list]) => take(list));
  take([["magic/symbols", 1], ["sundries/misc", 1]]);
  return [...set].sort();
}
