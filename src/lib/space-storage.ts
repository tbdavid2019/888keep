// Copyright (c) 2026. Licensed under AGPLv3.
// Per-space browser storage isolation for "personal" vs "family" vaults so
// switching spaces preserves each space's local cache instead of wiping it.

export type VaultSpace = "personal" | "family";

export const ALL_VAULT_SPACES: readonly VaultSpace[] = ["personal", "family"];
export const ACTIVE_SPACE_STORAGE_KEY = "888keep-active-space";

/** Read the currently active vault space safely (defaults to "personal"). */
export const getStoredVaultSpace = (): VaultSpace => {
    try {
        return localStorage.getItem(ACTIVE_SPACE_STORAGE_KEY) === "family" ? "family" : "personal";
    } catch {
        return "personal";
    }
};

/** Persist the currently active vault space cleanly. */
export const setStoredVaultSpace = (space: VaultSpace): void => {
    try {
        localStorage.setItem(ACTIVE_SPACE_STORAGE_KEY, space);
    } catch {
        // Ignore SecurityError / QuotaExceededError
    }
};

/**
 * Scope a localStorage key to `space`. Keeps "personal" on the original unprefixed
 * key so existing single-vault browsers and unit tests upgrade with zero migration.
 */
export const spaceScopedKey = (baseKey: string, space: VaultSpace = getStoredVaultSpace()): string =>
    space === "personal" ? baseKey : `888keep:family:${baseKey}`;
