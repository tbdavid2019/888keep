// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, expect, it } from "vitest";
import { Schema } from "@tiptap/pm/model";
import { buildMarkdownDecorations, handleInvalidLinkClick } from "./editor-extensions";
import { setMarkdownDisplayEnabled } from "./markdown-display-setting";

const testSchema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*" },
    hardBreak: { inline: true, group: "inline", selectable: false },
    text: { group: "inline" },
  },
});

describe("buildMarkdownDecorations", () => {
  it("hides # and --- syntax when cursor is not actively editing that line, and reveals active line", () => {
    setMarkdownDisplayEnabled(true);
    const doc = testSchema.node("doc", null, [
      testSchema.node("paragraph", null, [
        testSchema.text("# Heading"),
        testSchema.node("hardBreak"),
        testSchema.text("---"),
        testSchema.node("hardBreak"),
        testSchema.text("**bold**"),
      ]),
    ]);

    const getClasses = (set: ReturnType<typeof buildMarkdownDecorations>) =>
      set.find().map((d) => String(((d as unknown as { type?: { attrs?: { class?: string } } }).type)?.attrs?.class || ""));

    const idle = buildMarkdownDecorations(doc, null);
    const idleClasses = getClasses(idle);
    expect(idleClasses.some((c) => c.includes("md-live-syntax-hide"))).toBe(true);
    expect(idleClasses.some((c) => c.includes("md-live-hr"))).toBe(true);
    expect(idleClasses.some((c) => c.includes("font-bold"))).toBe(true);

    // Cursor inside "# Heading" (pos 2) reveals muted marker only on line 1 while --- stays md-live-hr
    const active = buildMarkdownDecorations(doc, 2);
    const activeClasses = getClasses(active);
    expect(activeClasses.some((c) => c.includes("text-muted-foreground/50"))).toBe(true);
    expect(activeClasses.some((c) => c.includes("md-live-hr"))).toBe(true);
  });
});

const click = (href: string | null) =>
  handleInvalidLinkClick(null, 0, {
    target: { closest: () => (href === null ? null : { href }) },
  } as unknown as MouseEvent);

describe("handleInvalidLinkClick", () => {
  it("claims clicks on links window.open would throw on (OPENKEEP-1M)", () => {
    expect(click("http://a.sattar](http//A.Sattar?utm_source=chatgpt.com)")).toBe(true);
    expect(click("http://")).toBe(true);
  });

  it("leaves links that can be opened to the Link extension", () => {
    expect(click("https://openkeep.net/")).toBe(false);
    expect(click("mailto:someone@example.com")).toBe(false);
    expect(click("tel:+441234567890")).toBe(false);
  });

  it("ignores clicks outside a link", () => {
    expect(click(null)).toBe(false);
  });
});
