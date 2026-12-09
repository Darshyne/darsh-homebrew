# DAS · Homebrew (`darsh-homebrew`)

[![Tests](https://github.com/Darshyne/darsh-homebrew/actions/workflows/tests.yml/badge.svg)](https://github.com/Darshyne/darsh-homebrew/actions/workflows/tests.yml)

**[Website](https://darshyne.github.io)** · **[Discord](https://discord.gg/PDSq8dYdTP)** (questions, bugs, ideas)

> **Beta — 0.5.0.** This version is a beta of a much larger Homebrew: the text reader, its review window, the reminders in
> chat and the condition creator are new. They were tested by automated scenarios, little by people: expect rough edges,
> read every proposal before saving, and keep a backup of your world. Creating creatures from a stat block is not there yet
> (marked **Soon**). It requires **DAS · Core 0.299.0** or later. Darshyne's Automation Suite as a whole is still in beta too.
> If something doesn't behave as it should, tell us on [Discord](https://discord.gg/PDSq8dYdTP) or
> [open an issue](https://github.com/Darshyne/darsh-homebrew/issues).

Part of **Darshyne's Automation Suite (DAS)**, for **Foundry VTT V14** and **dnd5e 6.x**, for GMs who don't write code. It
answers three questions about any item in your world — a spell, a class feature, a species trait, a feat, a weapon, a piece
of equipment, a consumable or a monster feature, whether it comes from the SRD, a book module, an importer such as
DDB Importer, a third-party compendium or your own hands:

- **What does DAS automate for this item?** The **Homebrew** entry of its sheet.
- **How do I automate it?** The **creator**, step by step, from scratch, from an existing item, or from a pasted text.
- **And if DAS cannot do it?** A **request**, prefilled, on DAS · Core's public tracker.

It **requires [DAS · Core](https://github.com/Darshyne/dnd5e-combat)** (`dnd5e-combat`), whose automation catalogue
(`api.content.recipes`) defines what the creator can offer: what DAS · Core cannot do, the creator cannot offer.
DAS · Core does not depend on this module and runs without it.

## The Homebrew window of an item

GM only. **Homebrew** in the header of an item sheet (or **Homebrew (items)** on an actor sheet, for all its items,
the least covered first). For one item it says:

- whether DAS · Core reads **rules** for it, only its **dnd5e data** (attack, save, damage and healing are resolved, what only
  its text says is not), or **nothing**;
- where each rule comes from (DAS · Core itself, an automation pack, your creations, the GM's world overlay, the item's own
  flags) and which ones repeat a lower layer;
- under which identifier the item is recognised, including through an **alias** (an item imported under another name).

It lists what is declared, not what was tested in play.

## The creator

GM only. In the Items sidebar, **Create (Homebrew)**. To edit a creation later, open its sheet (in the compendium or on an
actor) and use **Homebrew** in the window header, then **Edit the automation**.

- **Start from scratch, or from any existing item**: drop a spell or a feature into the creator and it keeps its
  activities, effects and current automation — you only change what differs ("like Thunderwave, but cold").
- **dnd5e does what dnd5e does**: activities (attack, save, damage, healing, summon…), range, area and effects are set
  on the item's own sheet.
- **DAS · Core does the rest**: pick automations from a catalogue (with a search box) and fill in simple forms —
  bonus damage, advantage or disadvantage, a condition on a hit or a failed save, push or pull, repeated save, damage at
  the start or end of a turn, an effect that ends on damage or breaks on an attack, lasting zone, aura, reaction,
  retaliation, teleport, summon, usage limits, a hit point cost on use, ignoring cover or resistance, lifesteal, curing
  conditions, advantage on saves, a reminder for the GM… Conditions are built from plain choices ("the target has the Prone
  condition", "the target is within 10 ft"). Every automation is checked before it is saved, and you see exactly what
  DAS · Core will receive.
- Creations live in a compendium **created in your world** on first launch ("Homebrew (DAS)"), so they stay yours and
  editable. Their rules are recognised by identifier on every sheet the item is placed on, PCs and NPCs alike, and
  editing a creation updates all of them at once, for every connected player.

## Reading a text: a first draft

**Read the text** (in the Homebrew window and in the creator's last step) reads the item's description and proposes
automations, each with the words it was read from: **read word for word** (ticked), **guessed** (unticked, to check), or
**already done** by the item's data or by a rule DAS · Core already reads. It also lists what DAS · Core can play but the
creator cannot write yet, what nothing in DAS does, and the sentences it did not understand. Nothing is applied until you
save.

**Create from a pasted text** (creator's first step, or the Workshop tab of the DAS settings) does the same for a text you
paste — a spell, a feature or a magic item you own. A review window in three tabs shows the result: **Summary** (what DAS
will automate, what is left to handle by hand, what was not understood), **Text** (your text, with what was read in it) and
**Fields** (level, school, range, save, damage, area, rarity, charges… to correct). The item is then created in the Homebrew
compendium with its draft. The pasted text becomes the item's description and never leaves your world.

When DAS already has a rule for the identifier read from the text, the window offers two choices instead of refusing:
**create the item and let DAS automate it** (recommended: the existing rule applies, nothing is added), or **replace DAS's
rule with yours in this world**.

A creature's stat block is recognised and declined for now: creating creatures is marked **Soon**.

When the item is used, its chat card can list what is **left to handle by hand** (what DAS does not automate, with its
sentence): one discreet line under the card, folded, that a click opens. Each item has its own switch (review screen, then the creator); the world option **Reminders in chat** (DAS
settings window, Workshop tab, on by default) turns every such list off at once, for everyone, without erasing them.

This is a **first draft, not a translator**: rules are read in English only (item data in English and French), a
pasted text gives one activity, and a measure on 405 spells found about nine proposals right in ten when read word for word, about one
in two when guessed. Always check before saving.

## Custom conditions

**Condition creator** (Workshop tab of the DAS settings, or the "Condition (custom)" choice of the creator) makes a condition of your
own in four steps: a start (from scratch, or "like Restrained, but…"), its name and icon, whether it is a true condition or a simple marker, what it does (no movement, halved
speed, Disadvantage on attacks or saves… — what dnd5e itself applies — and numeric changes through dnd5e's own effect
sheet), then a summary. It then shows in the token HUD and in every list of conditions an automation offers, so an
automation can inflict it or test it. The library lists your conditions, who carries them and which creations name them;
deleting one that is still carried tells you so first.

## Requesting an automation

In the Homebrew window of an item DAS does not cover (or covers only in part), **Request this automation** shows the exact
text of a request for DAS · Core's public GitHub tracker — the item's name, identifier, book and page, importer, what DAS
reads today, versions — then looks for an open request about the same identifier. **The item's description is never
included, nor anything else from your world**; only the identifier is sent to GitHub's search. Nothing is posted: the
prefilled page opens on GitHub and you submit it yourself (a GitHub account is needed). For an item DAS already automates,
**Report a problem with this automation** does the same.

## Automation packs

An automation pack is a `.json` file that holds **rules only**, keyed by dnd5e item identifier: no text, no image, no
item sheet. It automates items your world already has — from the SRD, from a module you own, or imported by another
tool — without shipping any of their content. DAS · Homebrew ships **no pack**: it only provides the tool.

GM only. **Packs (Homebrew)** in the Items sidebar, or the **Workshop** tab of the DAS settings window:

- **Import a pack** (button, or drop the file into the window): DAS · Core checks every rule first, and you see a summary
  before accepting — identifier, title, version, authors, number of rules, targeted identifiers, aliases, required modules
  present or missing, identifiers already automated elsewhere, rules DAS · Core already ships itself, errors. A pack with
  any invalid rule is refused.
- Each imported pack can be **enabled or disabled**, **updated** (import a newer version: your on/off choice is kept),
  **exported** again, or **removed**. A pack whose required module is missing, or written for another version of DAS · Core's
  schema, stays inactive and the GM is told why.
- **Export my creations** turns some of your creations into a pack (optionally with their items), to import in another
  world. Do not share items created from another module's item: they keep its text and image.

Priority, last wins key by key: DAS · Core content < packs (alphabetical by identifier) < your creations < the GM's world
overlay.

```jsonc
{
  "format": "das-pack", "formatVersion": 3,
  "id": "my-pack", "title": "My pack", "version": "1.0.0", "authors": ["Me"], "license": "MIT",
  "contentVersion": 1,                                        // DAS · Core's content schema version (api.content.version)
  "requires": { "dnd5e-combat": ">=0.299.0", "modules": [] }, // modules whose items the pack automates
  "sources": { "<16-character document id>": "my-strike" },   // items without a usable identifier
  "aliases": { "my-strike-imported": "my-strike" },           // other identifiers of the same item
  "conditions": { "wolfMark": { /* a custom condition */ } }, // custom conditions the rules inflict or read (optional)
  "rules": { "my-strike": { /* an entry of DAS · Core's content schema */ } }
}
```

- `rules` is exactly what DAS · Core's `api.content.register(source, table)` accepts. Where an entry names an activity or an
  effect, it can name it **by its role** instead of its id: `@save`, `@attack:2` (the second attack), `@any:3`, `@effect:1`,
  `@effect:<name>`. A rule written that way works on every copy of the item, whatever ids an importer gave its activities.
- `sources` maps the id of an item (its compendium source, or the item itself) to the identifier its rule is filed under,
  for items whose identifier dnd5e derived from their (possibly translated) name.
- `aliases` maps another identifier of the same spell or feature (as an importer or a third-party compendium named it) to
  the one the rules are filed under.
- `conditions` holds the custom conditions the pack's rules use; **Export my creations** adds the ones your creations
  name. A pack may hold conditions only. Format 1 and format 2 packs are still read.

## Reporting a bug

DAS · Core has a built-in bug report. Right after the problem, before reloading: *Game Settings* tab → **DAS Settings** →
*General* → **DAS bug report** → *Open the report* (or right-click a token → **Bug report…**). It gathers your Foundry,
dnd5e and DAS versions, your active modules, the errors DAS recorded (on the active GM, the players' too) and the engine's
latest actions. Player names become roles and the world name is hidden; nothing leaves your computer until you click.

Then [open a bug report](https://github.com/Darshyne/darsh-homebrew/issues/new?template=bug-report.yml): say what happens, what you
expected and how to make it happen again, and paste the report (**Copy** in its window). The window's **Open on GitHub**
button also opens a new issue with the report already in it. Never paste text from a book: this tracker is public.

Questions are welcome on [Discord](https://discord.gg/PDSq8dYdTP); a bug reported there is copied here, so GitHub stays the
one list to follow.

## Installation

In Foundry (or on The Forge), *Install Module* → paste the manifest URL:

```
https://github.com/Darshyne/darsh-homebrew/releases/latest/download/module.json
```

From source: the Foundry module is the `module/` subfolder, to copy or link into `Data/modules/darsh-homebrew`.
Tests: `npm install` then `npm test` (they read DAS · Core's catalogue from a `dnd5e-combat` clone, set `DAS_CORE` to its
path). In-game scenarios: `tools/scenarios/`, played with DAS · Core's scenario runner.

Planned next: exporting a pack as a ready-to-publish module (`.zip`).

## Translations

The module ships full translations in English, French and Brazilian Portuguese (pt-BR translation by Henrique, [@henriquebot](https://github.com/henriquebot)). Simplified Chinese (cn) misses a few of the newest strings, and Italian covers the earlier windows; both fall back to English for the rest. The automations' labels come from DAS · Core's own language files. To add a
language, copy `module/lang/en.json` to `module/lang/<code>.json`, translate the values, and add an entry to `languages` in
`module/module.json`; missing keys fall back to English.

## License

MIT. No book text or premium content is shipped.
