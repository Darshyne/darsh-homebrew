/**
 * Measure of the creature reading against creatures whose right answer is known: the NPC actors of a compendium (the dnd5e system's
 * SRD 5.2 monsters, `packs/actors24`; or, LOCALLY ONLY, an installed premium bestiary). Each actor is rendered as a 2024 stat block
 * text from its own data, read back by DAS · Core's stat-block reader, built into dnd5e data by core/creature.mjs, and compared:
 *  - header: name, size, type, AC, HP, CR, the six abilities, walking speed — exact or not;
 *  - features: found by name, and the activity the builder gives (attack, save, utility, none) against the actor's own item;
 *  - the text layer: how many features DAS · Core reads in play (its NPC text layer or its code), on the rendered text.
 *
 *   node tools/mesure-creatures.mjs <LevelDB packs folder of Actors> <output.md> [--limit N]
 *
 * The folder is COPIED to a temporary folder first (Foundry locks an open base). The output quotes nothing but names and numbers;
 * for a premium bestiary it still goes OUTSIDE the public repository (the private notes), never into it.
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { CORE } from "../tests/das-core.mjs";
import { creatureFieldsFrom, featureItemFrom } from "../module/scripts/core/creature.mjs";

const core = file => import(pathToFileURL(resolve(CORE, file)).href);
const { readStatBlock } = await core("module/scripts/core/text/statblock.mjs");
const { readsText } = await core("module/scripts/core/text/npc-feature.mjs");
const { ClassicLevel } = await import(pathToFileURL(resolve(CORE, "node_modules/classic-level/index.js")).href);

const args = process.argv.slice(2);
const limitAt = args.indexOf("--limit");
const limit = (limitAt >= 0) ? Number(args.splice(limitAt, 2)[1]) : Infinity;
const [src, out] = args;
if ( !src || !out ) { console.error("usage: node tools/mesure-creatures.mjs <Actor packs folder> <output.md> [--limit N]"); process.exit(1); }

/* ---- reading the pack ---- */
const tmp = mkdtempSync(join(tmpdir(), "mesure-creatures-"));
cpSync(src, tmp, { recursive: true });
const db = new ClassicLevel(tmp, { valueEncoding: "json" });
const actors = {}, items = {};
for await ( const [k, v] of db.iterator() ) {
  if ( k.startsWith("!actors!") ) actors[v._id] = v;
  else if ( k.startsWith("!actors.items!") ) (items[k.slice(14).split(".")[0]] ??= []).push(v);
}
await db.close();
rmSync(tmp, { recursive: true, force: true });
const npcs = Object.values(actors).filter(a => a.type === "npc" && a.system?.abilities)
  .map(a => ({ ...a, items: (a.items ?? []).map(id => items[a._id]?.find(i => i._id === id)).filter(Boolean) })).slice(0, limit);

/* ---- rendering an actor as a 2024 stat block ---- */
const SIZES = { tiny: "Tiny", sm: "Small", med: "Medium", lg: "Large", huge: "Huge", grg: "Gargantuan" };
const cap = s => String(s ?? "").replace(/(^|\s)\p{Ll}/gu, m => m.toUpperCase());
const mod = v => Math.floor((Number(v) - 10) / 2);
const sign = n => (n >= 0 ? `+${n}` : `−${-n}`);
const PB = cr => (cr >= 29 ? 9 : cr >= 25 ? 8 : cr >= 21 ? 7 : cr >= 17 ? 6 : cr >= 13 ? 5 : cr >= 9 ? 4 : cr >= 5 ? 3 : 2);
const crText = cr => (cr === 0.125 ? "1/8" : cr === 0.25 ? "1/4" : cr === 0.5 ? "1/2" : String(cr));
const avg = (n, d, b=0) => Math.floor(n * (d + 1) / 2) + b;
const SECTION = { action: "actions", bonus: "bonus", reaction: "reactions", legendary: "legendary", lair: "lair" };

function acOf(a) {
  const ac = a.system.attributes.ac ?? {};
  if ( Number.isFinite(ac.flat) ) return ac.flat;
  const dex = mod(a.system.abilities.dex.value);
  const armor = a.items.find(i => i.type === "equipment" && ["light", "medium", "heavy"].includes(i.system.type?.value) && i.system.equipped !== false);
  const shield = a.items.some(i => i.type === "equipment" && i.system.type?.value === "shield") ? 2 : 0;
  if ( armor ) {
    const base = armor.system.armor?.value ?? 10;
    const type = armor.system.type.value;
    return base + (type === "light" ? dex : type === "medium" ? Math.min(dex, 2) : 0) + shield;
  }
  return 10 + dex + shield;
}

function damageText(parts, extraMod=0) {
  return parts.map((p, i) => {
    const b = (i === 0 ? extraMod : 0) + (Number(p.bonus) || 0);
    const type = cap(p.types?.[0] ?? "");
    if ( !p.number ) return `${b} ${type} damage`;
    return `${avg(p.number, p.denomination, b)} (${p.number}d${p.denomination}${b ? ` ${b > 0 ? "+" : "−"} ${Math.abs(b)}` : ""}) ${type} damage`;
  }).join(" plus ");
}

/** The visible words of a description, its enrichers resolved from the item's own data. */
function plainOf(html, item, actor) {
  const acts = item.system.activities ?? {};
  const act = id => acts[id] ?? Object.values(acts)[0];
  const pb = PB(actor.system.details.cr ?? 0);
  const dcOf = a => {
    const dc = a?.save?.dc;
    if ( !dc ) return "?";
    if ( dc.calculation && dc.calculation !== "spellcasting" && actor.system.abilities[dc.calculation] ) return 8 + mod(actor.system.abilities[dc.calculation].value) + pb;
    if ( dc.calculation === "spellcasting" ) return 8 + mod(actor.system.abilities[actor.system.attributes.spellcasting || "int"]?.value ?? 10) + pb;
    return Number(dc.formula) || "?";
  };
  return String(html ?? "")
    .replace(/\[\[lookup @name(?: lowercase)?\]\](?:\{[^}]*\})?/g, `the ${actor.name.toLowerCase()}`)
    .replace(/\[\[lookup @save\.dc\.value(?: activity=(\w+))?\]\]/g, (_, id) => dcOf(act(id)))
    .replace(/\[\[lookup @target\.template\.size(?: activity=(\w+))?\]\]/g, (_, id) => act(id)?.target?.template?.size ?? "")
    .replace(/\[\[lookup @target\.affects\.type(?: activity=(\w+))?\]\]/g, (_, id) => act(id)?.target?.affects?.type || "creature")
    .replace(/\[\[lookup @target\.affects\.special(?: activity=(\w+))?\]\]/g, (_, id) => act(id)?.target?.affects?.special ?? "")
    .replace(/\[\[lookup @range\.value(?: activity=(\w+))?\]\]/g, (_, id) => act(id)?.range?.value ?? "")
    .replace(/\[\[lookup @activation\.condition(?: activity=(\w+))?\]\]/g, (_, id) => act(id)?.activation?.condition ?? "")
    .replace(/\[\[\/damage average(?: extended)?(?: activity=(\w+))?\]\]/g, (_, id) => damageText(act(id)?.damage?.parts ?? []).replace(/ damage$/, ""))
    .replace(/\[\[\/item [^\]]*?([A-Z][\w' ]+)\]\]/g, "$1")
    .replace(/\[\[\/item \.(\w+)\]\]/g, (_, id) => actor.items.find(i => i._id === id)?.name ?? "")
    .replace(/&(?:amp;)?Reference\[([A-Za-z]+)[^\]]*\](?:\{([^}]*)\})?/g, (_, id, label) => label || cap(id))
    .replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, "$1")
    .replace(/\[\[[^\]]*\]\](?:\{([^}]*)\})?/g, (_, label) => label || "")
    .replace(/<\/p>\s*<p[^>]*>/g, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

/** The attack line of a weapon, from its data: what `[[/attack extended]]. [[/damage average extended]]` shows on the sheet. */
function attackLine(item, actor) {
  const act = Object.values(item.system.activities ?? {}).find(a => a.type === "attack");
  if ( !act ) return null;
  const pb = PB(actor.system.details.cr ?? 0);
  const s = mod(actor.system.abilities.str.value), d = mod(actor.system.abilities.dex.value);
  const ranged = (act.attack?.type?.value === "ranged") || (["simpleR", "martialR"].includes(item.system.type?.value));
  const finesse = (item.system.properties ?? []).includes("fin") || (item.system.type?.value === "natural");
  const m = act.attack?.ability && actor.system.abilities[act.attack.ability] ? mod(actor.system.abilities[act.attack.ability].value)
    : (finesse ? Math.max(s, d) : (ranged ? d : s));
  const bonus = m + pb + (Number(act.attack?.bonus) || 0);
  const r = item.system.range ?? {};
  const reach = `reach ${r.reach ?? 5} ft.`;
  const range = r.value ? `range ${r.value}${r.long ? `/${r.long}` : ""} ft.` : "";
  const thrown = (item.system.properties ?? []).includes("thr");
  const kind = ranged ? "Ranged" : (thrown ? "Melee or Ranged" : "Melee");
  const where = ranged ? range : (thrown ? `${reach} or ${range}` : reach);
  const base = item.system.damage?.base;
  const parts = [...(base?.number ? [{ ...base, bonus: "" }] : []), ...(act.damage?.parts ?? [])];
  return `${kind} Attack Roll: ${sign(bonus)}, ${where} Hit: ${damageText(parts, m)}.`;
}

export function render(a) {
  const s = a.system;
  const lines = [a.name, `${SIZES[s.traits.size] ?? "Medium"} ${cap(s.details.type?.value)}${s.details.type?.subtype ? ` (${s.details.type.subtype})` : ""}, ${cap(s.details.alignment || "Unaligned")}`];
  const pb = PB(s.details.cr ?? 0);
  const dex = mod(s.abilities.dex.value);
  lines.push(`AC ${acOf(a)} Initiative ${sign(dex)} (${10 + dex})`);
  lines.push(`HP ${s.attributes.hp.max ?? s.attributes.hp.value} (${s.attributes.hp.formula})`);
  const mv = s.attributes.movement ?? {};
  const speeds = [`${mv.walk || 0} ft.`, ...["burrow", "climb", "fly", "swim"].filter(k => Number(mv[k])).map(k => `${cap(k)} ${mv[k]} ft.${(k === "fly" && mv.hover) ? " (hover)" : ""}`)];
  lines.push(`Speed ${speeds.join(", ")}`);
  lines.push("MOD SAVE MOD SAVE MOD SAVE");
  const triplet = k => `${cap(k)} ${s.abilities[k].value} ${sign(mod(s.abilities[k].value))} ${sign(mod(s.abilities[k].value) + (s.abilities[k].proficient ? pb : 0))}`;
  lines.push(["str", "dex", "con"].map(triplet).join(" "), ["int", "wis", "cha"].map(triplet).join(" "));
  const di = s.traits.di?.value ?? [], ci = s.traits.ci?.value ?? [];
  if ( (s.traits.dv?.value ?? []).length ) lines.push(`Vulnerabilities ${s.traits.dv.value.map(cap).join(", ")}`);
  if ( (s.traits.dr?.value ?? []).length ) lines.push(`Resistances ${s.traits.dr.value.map(cap).join(", ")}`);
  if ( di.length || ci.length ) lines.push(`Immunities ${[di.map(cap).join(", "), ci.map(cap).join(", ")].filter(Boolean).join("; ")}`);
  const senses = Object.entries(s.attributes.senses?.ranges ?? {}).filter(([, v]) => v).map(([k, v]) => `${cap(k)} ${v} ft.`);
  lines.push(`Senses ${[senses.join(", "), `Passive Perception ${10 + mod(s.abilities.wis.value) + ((s.skills?.prc?.value ?? 0) * pb)}`].filter(Boolean).join("; ")}`);
  lines.push(`Languages ${[...(s.traits.languages?.value ?? [])].map(cap).join(", ") || "None"}`);
  lines.push(`CR ${crText(s.details.cr ?? 0)} (XP 0; PB +${pb})`);
  const groups = { traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  for ( const i of a.items ) {
    if ( !["weapon", "feat"].includes(i.type) ) continue;
    const act = Object.values(i.system.activities ?? {})[0];
    const section = act ? (SECTION[act.activation?.type] ?? "traits") : "traits";
    const uses = i.system.uses?.recovery?.[0];
    const note = (uses?.period === "recharge") ? ` (Recharge ${uses.formula || 6}–6)` : ((uses?.period === "day" && i.system.uses.max) ? ` (${i.system.uses.max}/Day)` : "");
    const atk = Object.values(i.system.activities ?? {}).some(x => x.type === "attack") ? attackLine(i, a) : null;
    const rest = plainOf(i.system.description?.value ?? "", i, a).replace(/^\.\s*\.?\s*/, "").replace(/^\s*Melee[^.]*\.\s*/, "");
    const body = atk ? `${atk} ${rest.replace(/^[^A-Za-z]*\.?\s*/, "")}`.trim() : rest;
    if ( !body ) continue;
    groups[section]?.push(`${i.name}${note}. ${/[.!?)]$/.test(body) ? body : `${body}.`}`);
  }
  const titles = { traits: "Traits", actions: "Actions", bonus: "Bonus Actions", reactions: "Reactions", legendary: "Legendary Actions" };
  for ( const [k, list] of Object.entries(groups) ) if ( list.length ) {
    lines.push(titles[k]);
    if ( k === "legendary" ) lines.push(`Legendary Action Uses: ${s.resources?.legact?.max ?? 3}. Immediately after another creature's turn, the ${a.name.toLowerCase()} can expend a use to take one of the following actions.`);
    lines.push(...list);
  }
  return lines.join("\n");
}

/* ---- measuring ---- */
const kindOf = item => {
  const types = Object.values(item.system.activities ?? {}).map(x => x.type);
  if ( types.includes("attack") ) return "attack";
  if ( types.includes("save") ) return "save";
  if ( types.includes("cast") ) return "cast";
  return types.length ? "utility" : "none";
};
let n = 0;
const randomId = () => `id${String(++n).padStart(14, "0")}`;
const totals = { creatures: 0, headerExact: 0, fields: {}, features: 0, found: 0, activityRight: 0, engine: 0, layer: 0, handled: 0, failures: [] };
const FIELDS = ["name", "size", "type", "ac", "hp", "cr", "abilities", "walk"];
for ( const k of FIELDS ) totals.fields[k] = 0;
for ( const a of npcs ) {
  let text, reading;
  try { text = render(a); reading = readStatBlock(text); }
  catch(err) { totals.failures.push(`${a.name}: ${err.message}`); continue; }
  totals.creatures++;
  const { fields } = creatureFieldsFrom(reading);
  const s = a.system;
  const ok = {
    name: fields.name === a.name, size: fields.size === s.traits.size, type: fields.type.value === (s.details.type?.value ?? ""),
    ac: fields.ac.value === acOf(a), hp: fields.hp.value === (s.attributes.hp.max ?? s.attributes.hp.value), cr: fields.cr === (s.details.cr ?? 0),
    abilities: ["str", "dex", "con", "int", "wis", "cha"].every(k => fields.abilities[k] === s.abilities[k].value),
    walk: Number(fields.speed.walk ?? 0) === Number(s.attributes.movement?.walk ?? 0)
  };
  for ( const k of FIELDS ) if ( ok[k] ) totals.fields[k]++;
  if ( FIELDS.every(k => ok[k]) ) totals.headerExact++;
  else totals.failures.push(`${a.name}: header ${FIELDS.filter(k => !ok[k]).join(", ")}`);
  for ( const item of a.items.filter(i => ["weapon", "feat"].includes(i.type)) ) {
    totals.features++;
    const feature = fields.features.find(f => f.name === item.name);
    if ( !feature ) { totals.failures.push(`${a.name}: feature "${item.name}" not found`); continue; }
    totals.found++;
    const built = featureItemFrom(feature, { randomId });
    const want = kindOf(item);
    const got = kindOf(built);
    // A trait with no roll: an empty utility activity or none at all is the same for the table.
    if ( (want === got) || (want === "cast" && got !== "attack") || (["none", "utility"].includes(want) && ["none", "utility"].includes(got)) ) totals.activityRight++;
    else totals.failures.push(`${a.name}: "${item.name}" ${got} instead of ${want}`);
    const activities = Object.values(built.system.activities).map(x => ({ id: x._id, type: x.type, activation: x.activation, effects: (x.effects ?? []).map(e => e._id), onSave: x.damage?.onSave ?? null }));
    const r = readsText({ html: built.system.description.value, identifier: feature.identifier, name: feature.name, activities,
      effects: built.effects.map(e => ({ id: e._id, statuses: e.statuses })) });
    if ( r.entry || r.handled.length ) totals.engine++;
    if ( r.entry ) totals.layer++;
    if ( r.handled.length ) totals.handled++;
  }
}
const pct = (x, y) => `${x}/${y} (${y ? Math.round(100 * x / y) : 0} %)`;
const report = [
  `# Measure of the creature reading — ${new Date().toISOString().slice(0, 10)}`, "",
  `Source: \`${src}\` (${npcs.length} NPC actors). Each one rendered as a 2024 stat block from its own data, read back, built.`, "",
  `- Creatures read: ${totals.creatures}`,
  `- Header exact (name, size, type, AC, HP, CR, six abilities, walking speed): ${pct(totals.headerExact, totals.creatures)}`,
  ...FIELDS.map(k => `  - ${k}: ${pct(totals.fields[k], totals.creatures)}`),
  `- Features (weapons and feats): ${totals.features}; found by name: ${pct(totals.found, totals.features)}`,
  `- Right activity (attack / save / roll-less; a spellcasting cast counts as right when not an attack): ${pct(totals.activityRight, totals.found)}`,
  `- Read by DAS · Core in play: ${pct(totals.engine, totals.found)} (text layer ${totals.layer}, in its code ${totals.handled})`, "",
  "## What went wrong (names only)", "", ...totals.failures.slice(0, 400).map(f => `- ${f}`)
].join("\n");
writeFileSync(out, `${report}\n`);
console.log(report.split("\n").slice(0, 16).join("\n"));
