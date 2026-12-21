// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, it, expect } from "vitest";
import { getStoredVaultSpace, setStoredVaultSpace, spaceScopedKey, ACTIVE_SPACE_STORAGE_KEY } from "@/lib/space-storage";

describe("space-storage", () => {
    it("keeps personal space keys unprefixed for seamless backward compatibility", () => {
        expect(spaceScopedKey("custom-tags", "personal")).toBe("custom-tags");
        expect(spaceScopedKey("open-keep-tombstones", "personal")).toBe("open-keep-tombstones");
    });

    it("namespaces family space keys to isolate caches across Personal and Family", () => {
        expect(spaceScopedKey("custom-tags", "family")).toBe("888keep:family:custom-tags");
        expect(spaceScopedKey("open-keep-tombstones", "family")).toBe("888keep:family:open-keep-tombstones");
    });

    it("reads and persists active vault space safely", () => {
        const store = new Map<string, string>();
        const origLocalStorage = globalThis.localStorage;
        Object.defineProperty(globalThis, "localStorage", {
            configurable: true,
            value: {
                getItem: (k: string) => store.get(k) ?? null,
                setItem: (k: string, v: string) => { store.set(k, v); },
            },
        });
        try {
            expect(getStoredVaultSpace()).toBe("personal");
            setStoredVaultSpace("family");
            expect(store.get(ACTIVE_SPACE_STORAGE_KEY)).toBe("family");
            expect(getStoredVaultSpace()).toBe("family");
        } finally {
            Object.defineProperty(globalThis, "localStorage", {
                configurable: true,
                value: origLocalStorage,
            });
        }
    });
});
