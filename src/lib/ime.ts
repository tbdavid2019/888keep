// Copyright (c) 2026. Licensed under AGPLv3.
import { useCallback, useMemo, useRef, type MutableRefObject } from "react";

/**
 * Safari (macOS/iOS WebKit) dispatches `compositionend` right before the
 * `keydown` for the `Enter` or `Escape` key that ended the composition, with
 * `event.isComposing === false` and `keyCode !== 229`. A short window after
 * `compositionend` catches that trailing `Enter`/`Escape` and clears once
 * consumed so an intentional second press works immediately.
 */
export const SAFARI_COMPOSITION_END_WINDOW_MS = 100;

export interface ImeNativeEventLike {
  key?: string;
  keyCode?: number;
  which?: number;
  isComposing?: boolean;
  target?: EventTarget | null;
  eventPhase?: number;
}

export interface ImeKeyboardEventLike {
  key?: string;
  keyCode?: number;
  which?: number;
  isComposing?: boolean;
  target?: EventTarget | null;
  preventDefault?: () => void;
  nativeEvent?: ImeNativeEventLike;
}

export interface ImeGuard {
  isComposingRef: MutableRefObject<boolean>;
  onCompositionStart: () => void;
  onCompositionEnd: () => void;
  shouldIgnoreKeyEvent: (e: ImeKeyboardEventLike) => boolean;
}

let installedDocument: Document | null = null;
let globalIsComposing = false;
let globalLastCompositionEndAt = 0;
let globalComposingTarget: EventTarget | null = null;
const safariPropagatingEvents = new WeakSet<object>();

const MODIFIER_OR_DEAD_KEYS = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "NumLock",
  "ScrollLock",
  "Dead",
  "Unidentified",
]);

function getNativeEvent(e: ImeKeyboardEventLike): ImeNativeEventLike {
  return e.nativeEvent ?? e;
}

function getEventKey(e: ImeKeyboardEventLike): string {
  return e.key ?? e.nativeEvent?.key ?? "";
}

function hasIntrinsicComposingFlag(e: ImeKeyboardEventLike): boolean {
  const native = e.nativeEvent;
  const isComposing = e.isComposing === true || native?.isComposing === true;
  const keyCode = e.keyCode ?? native?.keyCode;
  const which = e.which ?? native?.which;
  const key = getEventKey(e);
  return isComposing || keyCode === 229 || which === 229 || key === "Process";
}

function isSafariPostCompositionKey(key: string): boolean {
  return key === "Enter" || key === "Escape";
}

function isCurrentlyPropagatingDomEvent(native: unknown): native is object {
  if (typeof native !== "object" || native === null) return false;
  const phase = (native as { eventPhase?: unknown }).eventPhase;
  return typeof phase === "number" && phase > 0;
}

function consumeSafariWindow(
  lastEndAt: number,
  key: string,
  native: unknown,
): { matched: boolean; nextLastEndAt: number } {
  if (lastEndAt <= 0) {
    return { matched: false, nextLastEndAt: 0 };
  }
  if (isSafariPostCompositionKey(key)) {
    const elapsed = Date.now() - lastEndAt;
    if (elapsed >= 0 && elapsed <= SAFARI_COMPOSITION_END_WINDOW_MS) {
      if (isCurrentlyPropagatingDomEvent(native)) {
        safariPropagatingEvents.add(native);
      }
      return { matched: true, nextLastEndAt: 0 };
    }
    return { matched: false, nextLastEndAt: 0 };
  }
  if (key && !MODIFIER_OR_DEAD_KEYS.has(key)) {
    return { matched: false, nextLastEndAt: 0 };
  }
  return { matched: false, nextLastEndAt: lastEndAt };
}

function isEditableElement(node: unknown): boolean {
  if (typeof HTMLElement === "undefined" || !(node instanceof HTMLElement)) {
    return false;
  }
  const tag = node.tagName.toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || node.isContentEditable;
}

function isGlobalComposingActive(e: ImeKeyboardEventLike): boolean {
  if (!globalIsComposing) return false;
  if (
    globalComposingTarget &&
    typeof Node !== "undefined" &&
    globalComposingTarget instanceof Node
  ) {
    if (!globalComposingTarget.isConnected) {
      globalIsComposing = false;
      globalComposingTarget = null;
      return false;
    }
    const target = e.target ?? e.nativeEvent?.target;
    if (
      target &&
      target !== globalComposingTarget &&
      isEditableElement(target) &&
      typeof document !== "undefined" &&
      document.activeElement instanceof Node &&
      document.activeElement !== document.body &&
      !document.activeElement.contains(globalComposingTarget) &&
      !globalComposingTarget.contains(document.activeElement)
    ) {
      globalIsComposing = false;
      globalComposingTarget = null;
      return false;
    }
  }
  return true;
}

function handleGlobalCompositionStart(e: Event) {
  globalIsComposing = true;
  globalLastCompositionEndAt = 0;
  globalComposingTarget = e.target;
}

function handleGlobalCompositionEnd() {
  globalIsComposing = false;
  globalComposingTarget = null;
  globalLastCompositionEndAt = Date.now();
}

function handleGlobalBlurOrHide() {
  if (typeof document !== "undefined" && document.visibilityState === "visible") {
    return;
  }
  globalIsComposing = false;
  globalComposingTarget = null;
}

function handleWindowBlur() {
  globalIsComposing = false;
  globalComposingTarget = null;
}

export function ensureGlobalImeTracker(): void {
  if (typeof document === "undefined" || installedDocument === document) return;
  installedDocument = document;
  document.addEventListener("compositionstart", handleGlobalCompositionStart, true);
  document.addEventListener("compositionend", handleGlobalCompositionEnd, true);
  document.addEventListener("visibilitychange", handleGlobalBlurOrHide);
  if (typeof window !== "undefined") {
    window.addEventListener("blur", handleWindowBlur);
  }
}

ensureGlobalImeTracker();

/** Resets module-level IME state (for unit tests only). */
export function resetGlobalImeStateForTests(): void {
  globalIsComposing = false;
  globalLastCompositionEndAt = 0;
  globalComposingTarget = null;
  installedDocument = null;
}

function isGlobalImeComposingEvent(e: ImeKeyboardEventLike): boolean {
  ensureGlobalImeTracker();
  if (hasIntrinsicComposingFlag(e)) {
    return true;
  }
  if (isGlobalComposingActive(e)) {
    return true;
  }
  const native = getNativeEvent(e);
  if (isCurrentlyPropagatingDomEvent(native) && safariPropagatingEvents.has(native)) {
    return true;
  }
  if (globalLastCompositionEndAt > 0) {
    const key = getEventKey(e);
    const { matched, nextLastEndAt } = consumeSafariWindow(
      globalLastCompositionEndAt,
      key,
      native,
    );
    globalLastCompositionEndAt = nextLastEndAt;
    if (matched) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether a keyboard event belongs to an active IME composition or
 * Safari's post-`compositionend` Enter/Escape event.
 */
export function isImeComposingEvent(
  e: ImeKeyboardEventLike,
  guard?: Pick<ImeGuard, "shouldIgnoreKeyEvent">,
): boolean {
  if (guard) {
    return guard.shouldIgnoreKeyEvent(e);
  }
  return isGlobalImeComposingEvent(e);
}

/**
 * Hook returning per-input composition handlers and a keydown guard that handles
 * `isComposing`, `keyCode === 229`, `compositionstart`/`compositionend`, and the
 * Safari post-`compositionend` Enter/Escape window.
 */
export function useImeGuard(): ImeGuard {
  const isComposingRef = useRef(false);
  const lastCompositionEndRef = useRef(0);

  const onCompositionStart = useCallback(() => {
    isComposingRef.current = true;
    lastCompositionEndRef.current = 0;
  }, []);

  const onCompositionEnd = useCallback(() => {
    isComposingRef.current = false;
    lastCompositionEndRef.current = Date.now();
  }, []);

  const shouldIgnoreKeyEvent = useCallback((e: ImeKeyboardEventLike): boolean => {
    if (hasIntrinsicComposingFlag(e)) {
      return true;
    }
    if (isComposingRef.current) {
      return true;
    }
    const native = getNativeEvent(e);
    const key = getEventKey(e);
    if (lastCompositionEndRef.current > 0) {
      const { matched, nextLastEndAt } = consumeSafariWindow(
        lastCompositionEndRef.current,
        key,
        native,
      );
      lastCompositionEndRef.current = nextLastEndAt;
      if (matched) {
        globalLastCompositionEndAt = 0;
        return true;
      }
    }
    return isGlobalImeComposingEvent(e);
  }, []);

  return useMemo(
    () => ({
      isComposingRef,
      onCompositionStart,
      onCompositionEnd,
      shouldIgnoreKeyEvent,
    }),
    [onCompositionStart, onCompositionEnd, shouldIgnoreKeyEvent],
  );
}

/**
 * Guards `<form>` `onKeyDown` against implicit Enter submission on single-line
 * inputs during IME composition (including Safari post-`compositionend`).
 */
export function guardFormKeyDown(
  e: ImeKeyboardEventLike,
  guard?: Pick<ImeGuard, "shouldIgnoreKeyEvent">,
): boolean {
  const target = (e.target ?? e.nativeEvent?.target) as { tagName?: string } | null | undefined;
  if (target?.tagName?.toUpperCase() === "TEXTAREA") {
    return false;
  }
  const key = getEventKey(e);
  const keyCode = e.keyCode ?? e.nativeEvent?.keyCode;
  const isEnter = key === "Enter" || keyCode === 13;
  if (!isEnter) {
    return false;
  }
  if (isImeComposingEvent(e, guard)) {
    e.preventDefault?.();
    return true;
  }
  return false;
}
