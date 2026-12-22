// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, expect, it } from "vitest";
import { findMarkdownInlineSpans, isSafeMarkdownHref } from "./note-markdown-display";
import { getMarkdownDisplayEnabled, setMarkdownDisplayEnabled } from "./markdown-display-setting";

describe("findMarkdownInlineSpans", () => {
  it("matches inline code, links, bold, italic, and strikethrough without touching snake_case identifiers", () => {
    const line = "Run `npm test` for **888keep** *notes* ~~old~~ [Docs](https://keep.david888.com) key=re_YY5zMnMh_6m1wke";
    const spans = findMarkdownInlineSpans(line);

    expect(spans.map((s) => [s.kind, line.slice(s.innerStart, s.innerEnd)])).toEqual([
      ["code", "npm test"],
      ["bold", "888keep"],
      ["italic", "notes"],
      ["strike", "old"],
      ["link", "Docs"],
    ]);
    expect(spans.find((s) => s.kind === "link")?.href).toBe("https://keep.david888.com/");
  });

  it("ignores formatting syntax inside inline code and rejects unsafe link protocols", () => {
    const line = "Use `**not_bold**` and [bad](javascript:alert(1))";
    const spans = findMarkdownInlineSpans(line);
    expect(spans).toHaveLength(1);
    expect(spans[0].kind).toBe("code");
    expect(isSafeMarkdownHref("javascript:alert(1)")).toBeNull();
    expect(isSafeMarkdownHref("https://david888.com")).toBe("https://david888.com/");
  });
});

describe("markdown-display-setting", () => {
  it("defaults to true and persists toggles to localStorage", () => {
    const store = new Map<string, string>();
    const prev = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
      },
    });
    try {
      expect(getMarkdownDisplayEnabled()).toBe(true);
      setMarkdownDisplayEnabled(false);
      expect(getMarkdownDisplayEnabled()).toBe(false);
      setMarkdownDisplayEnabled(true);
      expect(getMarkdownDisplayEnabled()).toBe(true);
    } finally {
      Object.defineProperty(globalThis, "localStorage", { configurable: true, value: prev });
    }
  });
});
