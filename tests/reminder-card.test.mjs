/**
 * The reminder block under a usage card (apps/reminder-card.mjs): folded by default, opened by the user, and the opening kept when
 * the card is drawn again. Only the HTML and the per-client memory are tested here (no Foundry: `game` and `foundry` are stubbed);
 * the card in a real chat log is played by tools/scenarios/rappel-discret.mjs.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";

let card;
beforeAll(async () => {
  globalThis.game = { i18n: { localize: key => key, format: key => key, has: () => false }, user: { isGM: true } };
  globalThis.foundry = { utils: { escapeHTML: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;") } };
  card = await import("../module/scripts/apps/reminder-card.mjs");
});

const REMINDER = { lines: [{ kind: "unread", fragment: "Dim light becomes darkness" }, { kind: "manual", fragment: "It sheds no light" }] };
const isOpen = html => /<details class="dhb-reminder" open/.test(html);

describe("the reminder block under a usage card", () => {
  it("is folded by default: one line with the hand, the title and the count; the lines wait inside", () => {
    const html = card.reminderHtml(REMINDER, { id: "m1" });
    expect(isOpen(html)).toBe(false);
    expect(html).toMatch(/<summary><i class="fa-solid fa-hand" inert><\/i> <span class="dhb-reminder-title">DHB\.Rappel\.Titre<\/span>\s*<span class="dhb-reminder-count">2<\/span><\/summary>/);
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).toContain("<q>Dim light becomes darkness</q>");
  });

  it("stays folded with no message id (the creator's preview), and obeys a forced state", () => {
    expect(isOpen(card.reminderHtml(REMINDER))).toBe(false);
    expect(isOpen(card.reminderHtml(REMINDER, { id: "m2", open: true }))).toBe(true);
    card.rememberReminder("m2", true);
    expect(isOpen(card.reminderHtml(REMINDER, { id: "m2", open: false }))).toBe(false);
  });

  it("remembers the cards this client opened, card by card: drawn again, an opened one is open, the others folded", () => {
    card.rememberReminder("m3", true);
    expect(card.reminderOpen("m3")).toBe(true);
    expect(isOpen(card.reminderHtml(REMINDER, { id: "m3" }))).toBe(true);
    expect(isOpen(card.reminderHtml(REMINDER, { id: "m4" }))).toBe(false);
    card.rememberReminder("m3", false);
    expect(isOpen(card.reminderHtml(REMINDER, { id: "m3" }))).toBe(false);
    card.rememberReminder(null, true);
    expect(card.reminderOpen(null)).toBe(false);
  });

  it("is shown to the audience the constant names", () => {
    expect(card.REMINDER_AUDIENCE).toBe("everyone");
    const player = { isGM: false }, gm = { isGM: true };
    const item = { testUserPermission: (user, level) => (level === "OWNER") && !!user.owner };
    expect(card.audienceSees(item, { user: player })).toBe(true);
    expect(card.audienceSees(item, { audience: "gm", user: player })).toBe(false);
    expect(card.audienceSees(item, { audience: "gm", user: gm })).toBe(true);
    expect(card.audienceSees(item, { audience: "owner", user: player })).toBe(false);
    expect(card.audienceSees(item, { audience: "owner", user: { isGM: false, owner: true } })).toBe(true);
  });
});

describe("the reminder's look in chat is quiet", () => {
  const css = readFileSync(new URL("../module/styles/darsh-homebrew.css", import.meta.url), "utf8");
  const rules = css.split("\n").join(" ").match(/\.dhb-reminder(?:[ >:.[][^{,]*)?\{[^}]*\}/g) ?? [];
  const block = rules.find(rule => /^\.dhb-reminder \{/.test(rule)) ?? "";
  const summary = rules.find(rule => /^\.dhb-reminder > summary \{/.test(rule)) ?? "";

  it("no frame, no side bar, no background, dimmed while folded", () => {
    expect(block).toMatch(/border: none/);
    expect(block).toMatch(/background: none/);
    expect(block).not.toMatch(/border-left/);
    expect(block).toMatch(/opacity: 0\.\d+/);
    expect(css).toMatch(/\.dhb-reminder:hover, \.dhb-reminder:focus-within, \.dhb-reminder\[open\] \{ opacity: 1; \}/);
  });

  it("a chevron ends its line (the Font Awesome glyph, written as a CSS escape)", () => {
    expect(css).toContain(String.raw`.dhb-reminder > summary::after { content: "\f078";`);
  });

  it("no capitals, no bold on its line", () => {
    expect(summary).not.toMatch(/uppercase/);
    expect(summary).toMatch(/font-weight: normal/);
  });
});
