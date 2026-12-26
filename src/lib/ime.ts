// Copyright (c) 2026. Licensed under AGPLv3.
import { useCallback, useRef } from "react";
import type React from "react";

const IME_END_GRACE_MS = 80;

/**
 * 檢查鍵盤事件是否仍處於中文/日韓輸入法（IME）組字或剛確認選字的緩衝期內。
 * 包含 WebKit/Safari 上 compositionend 先於 keydown(Enter) 觸發的 80ms 緩衝。
 */
export function isImeEventComposing(
    nativeEvent: { isComposing?: boolean; keyCode?: number } | undefined,
    isComposingFlag: boolean,
    lastCompositionEndAt: number,
): boolean {
    if (!nativeEvent) return isComposingFlag;
    return Boolean(
        nativeEvent.isComposing ||
            isComposingFlag ||
            nativeEvent.keyCode === 229 ||
            Date.now() - lastCompositionEndAt < IME_END_GRACE_MS,
    );
}

/**
 * 為受控 React <input> / <textarea> 提供統一的 IME 組字狀態追蹤 hook。
 */
export function useImeGuard() {
    const isComposingRef = useRef(false);
    const lastCompositionEndAtRef = useRef(0);

    const onCompositionStart = useCallback(() => {
        isComposingRef.current = true;
    }, []);

    const onCompositionEnd = useCallback(() => {
        isComposingRef.current = false;
        lastCompositionEndAtRef.current = Date.now();
    }, []);

    const onBlur = useCallback(() => {
        isComposingRef.current = false;
    }, []);

    const isComposing = useCallback(
        (event?: React.KeyboardEvent<HTMLElement> | KeyboardEvent) => {
            const nativeEvent =
                event && "nativeEvent" in event ? event.nativeEvent : event;
            return isImeEventComposing(
                nativeEvent,
                isComposingRef.current,
                lastCompositionEndAtRef.current,
            );
        },
        [],
    );

    return {
        imeProps: {
            onCompositionStart,
            onCompositionEnd,
            onBlur,
        },
        isComposing,
    };
}
