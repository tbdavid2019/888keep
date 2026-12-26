// Copyright (c) 2026. Licensed under AGPLv3.
import React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SAFARI_COMPOSITION_END_WINDOW_MS,
  ensureGlobalImeTracker,
  guardFormKeyDown,
  isImeComposingEvent,
  resetGlobalImeStateForTests,
  useImeGuard,
  type ImeGuard,
} from "./ime";

function mountUseImeGuard(): ImeGuard {
  let captured: ImeGuard | null = null;
  const Harness: React.FC = () => {
    captured = useImeGuard();
    return null;
  };
  renderToString(React.createElement(Harness));
  if (!captured) {
    throw new Error("Failed to capture useImeGuard return value");
  }
  return captured;
}

describe("IME guard utilities (src/lib/ime)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T12:00:00.000Z"));
    resetGlobalImeStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    resetGlobalImeStateForTests();
  });

  describe("isImeComposingEvent", () => {
    it("detects event.isComposing and nativeEvent.isComposing", () => {
      expect(isImeComposingEvent({ key: "Enter", isComposing: true })).toBe(true);
      expect(
        isImeComposingEvent({
          key: "Escape",
          isComposing: false,
          nativeEvent: { isComposing: true },
        }),
      ).toBe(true);
      expect(isImeComposingEvent({ key: "Enter", isComposing: false })).toBe(false);
    });

    it("detects legacy keyCode 229, which 229, and key Process", () => {
      expect(isImeComposingEvent({ key: "Enter", keyCode: 229 })).toBe(true);
      expect(isImeComposingEvent({ key: "Enter", which: 229 })).toBe(true);
      expect(
        isImeComposingEvent({
          key: "Enter",
          nativeEvent: { keyCode: 229 },
        }),
      ).toBe(true);
      expect(isImeComposingEvent({ key: "Process" })).toBe(true);
    });

    it("tracks global document compositionstart/compositionend and Safari Enter/Escape window", () => {
      const fakeDoc = new EventTarget();
      vi.stubGlobal("document", fakeDoc);
      resetGlobalImeStateForTests();
      ensureGlobalImeTracker();

      expect(isImeComposingEvent({ key: "Enter" })).toBe(false);

      fakeDoc.dispatchEvent(new Event("compositionstart"));
      expect(isImeComposingEvent({ key: "Enter" })).toBe(true);
      expect(isImeComposingEvent({ key: "Escape" })).toBe(true);
      expect(isImeComposingEvent({ key: "a" })).toBe(true);

      fakeDoc.dispatchEvent(new Event("compositionend"));
      vi.advanceTimersByTime(5);
      // First trailing Safari Enter is blocked and consumes the window
      expect(isImeComposingEvent({ key: "Enter", isComposing: false })).toBe(true);
      expect(isImeComposingEvent({ key: "Enter", isComposing: false })).toBe(false);

      // Repeat for Escape
      fakeDoc.dispatchEvent(new Event("compositionstart"));
      fakeDoc.dispatchEvent(new Event("compositionend"));
      vi.advanceTimersByTime(5);
      expect(isImeComposingEvent({ key: "Escape", isComposing: false })).toBe(true);
      expect(isImeComposingEvent({ key: "Escape", isComposing: false })).toBe(false);
    });
  });

  describe("useImeGuard", () => {
    it("tracks compositionstart/compositionend via isComposingRef", () => {
      const guard = mountUseImeGuard();
      expect(guard.isComposingRef.current).toBe(false);

      guard.onCompositionStart();
      expect(guard.isComposingRef.current).toBe(true);
      expect(guard.shouldIgnoreKeyEvent({ key: "Enter" })).toBe(true);
      expect(guard.shouldIgnoreKeyEvent({ key: "Escape" })).toBe(true);
      expect(guard.shouldIgnoreKeyEvent({ key: "a" })).toBe(true);

      guard.onCompositionEnd();
      expect(guard.isComposingRef.current).toBe(false);
    });

    it("blocks Safari post-compositionend Enter within window and clears after first consumption", () => {
      const guard = mountUseImeGuard();

      guard.onCompositionStart();
      guard.onCompositionEnd();

      // Safari dispatches keydown(Enter) ~5ms after compositionend with isComposing=false
      vi.advanceTimersByTime(5);
      expect(
        guard.shouldIgnoreKeyEvent({ key: "Enter", keyCode: 13, isComposing: false }),
      ).toBe(true);

      // Immediately pressing Enter a second time within 100ms must succeed because window was consumed
      vi.advanceTimersByTime(10);
      expect(
        guard.shouldIgnoreKeyEvent({ key: "Enter", keyCode: 13, isComposing: false }),
      ).toBe(false);
    });

    it("blocks Safari post-compositionend Escape within window and clears after first consumption", () => {
      const guard = mountUseImeGuard();

      guard.onCompositionStart();
      guard.onCompositionEnd();

      vi.advanceTimersByTime(10);
      expect(
        guard.shouldIgnoreKeyEvent({ key: "Escape", keyCode: 27, isComposing: false }),
      ).toBe(true);

      // Second Escape clears search / closes dialog as intended
      vi.advanceTimersByTime(10);
      expect(
        guard.shouldIgnoreKeyEvent({ key: "Escape", keyCode: 27, isComposing: false }),
      ).toBe(false);
    });

    it("does not block Enter or Escape after Safari compositionend window expires", () => {
      const guard = mountUseImeGuard();

      guard.onCompositionStart();
      guard.onCompositionEnd();

      vi.advanceTimersByTime(SAFARI_COMPOSITION_END_WINDOW_MS + 1);
      expect(guard.shouldIgnoreKeyEvent({ key: "Enter", isComposing: false })).toBe(false);

      guard.onCompositionStart();
      guard.onCompositionEnd();
      vi.advanceTimersByTime(SAFARI_COMPOSITION_END_WINDOW_MS + 1);
      expect(guard.shouldIgnoreKeyEvent({ key: "Escape", isComposing: false })).toBe(false);
    });

    it("clears Safari post-compositionend window if user types another regular key first", () => {
      const guard = mountUseImeGuard();

      guard.onCompositionStart();
      guard.onCompositionEnd();

      vi.advanceTimersByTime(10);
      expect(guard.shouldIgnoreKeyEvent({ key: "a", isComposing: false })).toBe(false);

      vi.advanceTimersByTime(10);
      expect(guard.shouldIgnoreKeyEvent({ key: "Enter", isComposing: false })).toBe(false);
    });

    it("keeps a single propagating DOM event guarded across child and ancestor listeners", () => {
      const guard = mountUseImeGuard();
      guard.onCompositionStart();
      guard.onCompositionEnd();

      vi.advanceTimersByTime(5);
      // Simulate a DOM KeyboardEvent mid-dispatch (eventPhase = 3 / bubbling)
      const propagatingEscape = {
        key: "Escape",
        keyCode: 27,
        isComposing: false,
        eventPhase: 3,
      };
      // Child input consumes the guard window
      expect(guard.shouldIgnoreKeyEvent(propagatingEscape)).toBe(true);
      // Ancestor (e.g. Index.tsx / Dialog) inspecting the exact same propagating event still sees it
      expect(isImeComposingEvent(propagatingEscape)).toBe(true);

      // A brand-new Escape press immediately after is NOT blocked
      const nextEscape = {
        key: "Escape",
        keyCode: 27,
        isComposing: false,
        eventPhase: 3,
      };
      expect(guard.shouldIgnoreKeyEvent(nextEscape)).toBe(false);
      expect(isImeComposingEvent(nextEscape)).toBe(false);
    });
  });

  describe("guardFormKeyDown", () => {
    it("calls preventDefault on Enter during active composition or keyCode 229", () => {
      const guard = mountUseImeGuard();

      const p1 = vi.fn();
      expect(guardFormKeyDown({ key: "Enter", isComposing: true, preventDefault: p1 }, guard)).toBe(
        true,
      );
      expect(p1).toHaveBeenCalledTimes(1);

      const p2 = vi.fn();
      expect(guardFormKeyDown({ key: "Enter", keyCode: 229, preventDefault: p2 }, guard)).toBe(true);
      expect(p2).toHaveBeenCalledTimes(1);

      guard.onCompositionStart();
      const p3 = vi.fn();
      expect(guardFormKeyDown({ key: "Enter", preventDefault: p3 }, guard)).toBe(true);
      expect(p3).toHaveBeenCalledTimes(1);
      guard.onCompositionEnd();
    });

    it("prevents Safari post-compositionend Enter from submitting a form, then allows next Enter", () => {
      const guard = mountUseImeGuard();
      guard.onCompositionStart();
      guard.onCompositionEnd();

      vi.advanceTimersByTime(5);
      const p1 = vi.fn();
      expect(guardFormKeyDown({ key: "Enter", isComposing: false, preventDefault: p1 }, guard)).toBe(
        true,
      );
      expect(p1).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5);
      const p2 = vi.fn();
      expect(guardFormKeyDown({ key: "Enter", isComposing: false, preventDefault: p2 }, guard)).toBe(
        false,
      );
      expect(p2).not.toHaveBeenCalled();
    });

    it("does not preventDefault on non-Enter keys or inside textareas", () => {
      const guard = mountUseImeGuard();
      guard.onCompositionStart();

      const pLetter = vi.fn();
      expect(guardFormKeyDown({ key: "a", isComposing: true, preventDefault: pLetter }, guard)).toBe(
        false,
      );
      expect(pLetter).not.toHaveBeenCalled();

      const pTextarea = vi.fn();
      expect(
        guardFormKeyDown(
          {
            key: "Enter",
            isComposing: true,
            target: { tagName: "TEXTAREA" } as unknown as EventTarget,
            preventDefault: pTextarea,
          },
          guard,
        ),
      ).toBe(false);
      expect(pTextarea).not.toHaveBeenCalled();
    });
  });

  describe("controlled search input IME workflow", () => {
    it("defers filtering during composition while preserving draft text and ignoring IME Escape", () => {
      const guard = mountUseImeGuard();
      let searchTerm = "note";
      let composingSearch: string | null = null;
      const onSearchChange = vi.fn((next: string) => {
        searchTerm = next;
      });
      const getDisplayValue = () => composingSearch ?? searchTerm;

      // 1. User begins Chinese IME composition after "note"
      guard.onCompositionStart();
      composingSearch = getDisplayValue();

      // 2. Intermediate phonetic input updates draft locally without triggering search filter
      const nextInput = "noteni";
      if (guard.isComposingRef.current) {
        composingSearch = nextInput;
      } else {
        composingSearch = null;
        onSearchChange(nextInput);
      }
      expect(getDisplayValue()).toBe("noteni");
      expect(onSearchChange).not.toHaveBeenCalled();

      // 3. Pressing Escape while composing (Chrome) does not clear searchTerm
      if (!guard.shouldIgnoreKeyEvent({ key: "Escape", isComposing: true })) {
        composingSearch = null;
        onSearchChange("");
      }
      expect(searchTerm).toBe("note");
      expect(onSearchChange).not.toHaveBeenCalled();

      // 4. Confirming composition commits final value and Safari trailing Escape is ignored
      guard.onCompositionEnd();
      composingSearch = null;
      onSearchChange("note你");
      expect(getDisplayValue()).toBe("note你");
      expect(onSearchChange).toHaveBeenCalledWith("note你");

      vi.advanceTimersByTime(5);
      if (!guard.shouldIgnoreKeyEvent({ key: "Escape", isComposing: false })) {
        composingSearch = null;
        onSearchChange("");
      }
      expect(searchTerm).toBe("note你");

      // 5. Intentional Escape afterwards clears the search input
      vi.advanceTimersByTime(5);
      if (!guard.shouldIgnoreKeyEvent({ key: "Escape", isComposing: false })) {
        composingSearch = null;
        onSearchChange("");
      }
      expect(searchTerm).toBe("");
      expect(getDisplayValue()).toBe("");
    });
  });

  describe("ensureGlobalImeTracker", () => {
    it("is idempotent when called without document", () => {
      expect(() => ensureGlobalImeTracker()).not.toThrow();
    });
  });
});
