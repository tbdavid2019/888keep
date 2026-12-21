// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, expect, it, vi, afterEach } from "vitest";
import { findDetectedUrlsInText } from "./url-detect";
import { getDetectUrlsEnabled, setDetectUrlsEnabled } from "./url-detection-setting";
import { handleEditorLinkClick } from "./editor-extensions";

describe("findDetectedUrlsInText", () => {
  it("detects plain https URLs and preserves full path", () => {
    const text = "備份總覽:\nhttps://wiki.david888.com/share/0bb015f3ecc7e14ddd7eb59d45153802";
    const found = findDetectedUrlsInText(text);
    expect(found).toHaveLength(1);
    expect(found[0].rawUrl).toBe("https://wiki.david888.com/share/0bb015f3ecc7e14ddd7eb59d45153802");
    expect(found[0].href).toBe("https://wiki.david888.com/share/0bb015f3ecc7e14ddd7eb59d45153802");
  });

  it("strips trailing CJK/ASCII punctuation while preserving balanced parentheses", () => {
    const text = "(see https://en.wikipedia.org/wiki/Foo_(bar)), and https://wiki.david888.com。";
    const found = findDetectedUrlsInText(text);
    expect(found.map((m) => m.rawUrl)).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar)",
      "https://wiki.david888.com",
    ]);
  });

  it("supports www links by prefixing https:// and rejects non-http schemes", () => {
    const found = findDetectedUrlsInText("visit www.example.com/docs or ftp://files.example.com");
    expect(found).toHaveLength(1);
    expect(found[0].href).toBe("https://www.example.com/docs");
  });
});

describe("url-detection-setting & click handler", () => {
  const createMemoryStorage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, val: string) => {
        map.set(key, val);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
      clear: () => {
        map.clear();
      },
    };
  };

  afterEach(() => {
    setDetectUrlsEnabled(true);
    vi.unstubAllGlobals();
  });

  it("defaults to true and persists toggle cleanly", () => {
    const storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    expect(getDetectUrlsEnabled()).toBe(true);
    setDetectUrlsEnabled(false);
    expect(getDetectUrlsEnabled()).toBe(false);
    expect(storage.getItem("openkeep-detect-urls")).toBe("false");
    setDetectUrlsEnabled(true);
    expect(getDetectUrlsEnabled()).toBe(true);
    expect(storage.getItem("openkeep-detect-urls")).toBe("true");
  });

  it("opens detected http/https links when enabled and ignores clicks when disabled", () => {
    const storage = createMemoryStorage();
    const openSpy = vi.fn();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", { open: openSpy });

    const fakeEvent = (url: string) =>
      ({
        button: 0,
        preventDefault: vi.fn(),
        target: {
          closest: (sel: string) =>
            sel === "[data-detected-url]" ? { getAttribute: () => url } : null,
        },
      }) as unknown as MouseEvent;

    setDetectUrlsEnabled(true);
    expect(handleEditorLinkClick(null, 0, fakeEvent("https://wiki.david888.com/share/abc"))).toBe(true);
    expect(openSpy).toHaveBeenCalledWith("https://wiki.david888.com/share/abc", "_blank", "noopener,noreferrer");

    openSpy.mockClear();
    setDetectUrlsEnabled(false);
    expect(handleEditorLinkClick(null, 0, fakeEvent("https://wiki.david888.com/share/abc"))).toBe(false);
    expect(openSpy).not.toHaveBeenCalled();

    setDetectUrlsEnabled(true);
    expect(handleEditorLinkClick(null, 0, fakeEvent("javascript:alert(1)"))).toBe(false);
    expect(openSpy).not.toHaveBeenCalled();
  });
});
