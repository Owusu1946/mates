import { describe, expect, it } from "vitest";
import { appStyleWarnings, buildAppDocument, KIT_CSS, KIT_ICON_NAMES, KIT_SPRITE } from "./index.js";

const accent = { accent: { light: "#2f7d4f", dark: "#5fbf86" } };

describe("the design kit", () => {
  it("comes after the theme and before the page's own styles, with the icons first in the body", () => {
    const doc = buildAppDocument('<!doctype html><html><head><style>.mine{}</style></head><body><main class="m-screen">Hi</main></body></html>', accent);
    const theme = doc.indexOf("--mates-accent");
    const kit = doc.indexOf("--m-tint");
    expect(theme).toBeGreaterThan(-1);
    expect(kit).toBeGreaterThan(theme);
    expect(doc.indexOf(".mine{}")).toBeGreaterThan(kit);
    expect(doc.indexOf(KIT_SPRITE)).toBeGreaterThan(doc.indexOf("<body>"));
    expect(doc.indexOf(KIT_SPRITE)).toBeLessThan(doc.indexOf('<main class="m-screen">'));
  });

  it("wraps a fragment with the kit and icons too", () => {
    const doc = buildAppDocument('<div class="m-card">x</div>', accent);
    expect(doc).toContain(KIT_CSS);
    expect(doc).toMatch(new RegExp(`<body>${KIT_SPRITE.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });

  it("stays small, with an icon for the common jobs", () => {
    expect(KIT_CSS.length + KIT_SPRITE.length).toBeLessThan(14_000);
    for (const name of ["plus", "trash", "check", "chevron-right", "calendar", "wallet", "search"]) expect(KIT_ICON_NAMES).toContain(name);
  });
});

describe("the slop check", () => {
  const clean = `<main class="m-screen"><header class="m-nav"><h1 class="m-large-title">Tips</h1></header>
    <section class="m-section"><ul class="m-list"><li class="m-row"><span class="m-row-main">Bill</span><span class="m-row-value">GH¢120</span></li></ul></section>
    <button class="m-btn m-btn-lg"><svg class="m-icon"><use href="#i-check"/></svg>Split</button></main>`;

  it("passes a page built from the kit", () => {
    expect(appStyleWarnings(clean)).toEqual([]);
  });

  it("flags each tell with what to do instead", () => {
    const flagged = (html: string) => appStyleWarnings(`${clean}${html}`);
    expect(flagged("<style>body{background:linear-gradient(135deg,#667eea 0%,#764ba2 100%)}</style>")[0]).toContain("gradient");
    expect(flagged("<style>h1{background-clip:text;-webkit-background-clip:text}</style>")[0]).toContain("Gradient text");
    expect(flagged("<style>body{font-family:'Inter',sans-serif}</style>")[0]).toContain("system font");
    expect(flagged("<style>.a{backdrop-filter:blur(8px)}.b{backdrop-filter:blur(8px)}</style>")[0]).toContain("Frosted");
    expect(flagged("<p>John Doe paid</p>")[0]).toContain("Placeholder");
    expect(flagged("<style>.c{border-left:4px solid red;border-radius:12px}</style>")[0]).toContain("border down one side");
    expect(flagged("<h2>💰 Savings</h2>")[0]).toContain("Emoji");
    expect(flagged("<ul><li>🔥 Hot</li></ul>")[0]).toContain("Emoji");
    expect(appStyleWarnings("<div style='padding:8px'>Plain</div>")[0]).toContain("doesn't use the kit");
  });
});
