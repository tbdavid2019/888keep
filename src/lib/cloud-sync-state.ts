// Copyright (c) 2026. Licensed under AGPLv3.
import { useEffect, useState } from "react";
import { getStoredVaultSpace, spaceScopedKey, type VaultSpace } from "@/lib/space-storage";

export type CloudSyncProvider = "google-drive" | "onedrive" | "dropbox" | "webdav" | "cloudflare";

const SYNC_STATE_EVENT = "cloud-sync-state-changed";

const syncStateByProvider: Record<CloudSyncProvider, boolean> = {
    "google-drive": false,
    onedrive: false,
    dropbox: false,
    webdav: false,
    cloudflare: false,
};

/**
 * Fired on window when something other than a note edit needs the cloud copy updated
 * now. Index.tsx runs the sync, once any sync already under way has finished.
 */
export const CLOUD_SYNC_REQUESTED_EVENT = "open-keep-cloud-sync-requested";

export const requestCloudSync = (): void => {
    window.dispatchEvent(new Event(CLOUD_SYNC_REQUESTED_EVENT));
};

/** Update syncing state for a provider; broadcast to every hook instance. */
export const setCloudSyncState = (provider: CloudSyncProvider, isSyncing: boolean): void => {
    if (syncStateByProvider[provider] === isSyncing) return;
    syncStateByProvider[provider] = isSyncing;
    window.dispatchEvent(
        new CustomEvent(SYNC_STATE_EVENT, { detail: { provider, isSyncing } })
    );
};

export const getCloudSyncState = (provider: CloudSyncProvider): boolean => {
    return syncStateByProvider[provider];
};

const LOCAL_DIRTY_STORAGE_KEY = "888keep-has-local-edits";
const LOCAL_DIRTY_CHANGED_EVENT = "888keep-local-dirty-changed";
const dirtyStorageKey = (space?: VaultSpace) => spaceScopedKey(LOCAL_DIRTY_STORAGE_KEY, space);

const emitLocalDirtyChanged = (space: VaultSpace): void => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent(LOCAL_DIRTY_CHANGED_EVENT, { detail: { space } }));
};
let syncSessionEpoch = 0;
let syncSessionAbortController = new AbortController();
let postSwitchCompletedEpoch: number | null = null;
const inMemoryDirtyBySpace = new Map<VaultSpace, string | null>();
const dirtyStorageFailedBySpace = new Map<VaultSpace, boolean>();
let dirtyTokenSeq = 0;

const newDirtyToken = (): string => {
    dirtyTokenSeq += 1;
    const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
    return `${Date.now()}:${dirtyTokenSeq}:${rand}`;
};

/** Read the shared cross-tab dirty token for `space` (`null` when clean, `undefined` when storage is inaccessible). */
export const getLocalDirtyToken = (space: VaultSpace = getStoredVaultSpace()): string | null | undefined => {
    try {
        return localStorage.getItem(dirtyStorageKey(space));
    } catch {
        dirtyStorageFailedBySpace.set(space, true);
        return undefined;
    }
};

/** Record that a local note, label, or deletion was modified in `space` since the last completed cloud sync. */
export const markLocalVaultDirty = (space: VaultSpace = getStoredVaultSpace()): string => {
    const token = newDirtyToken();
    inMemoryDirtyBySpace.set(space, token);
    try {
        localStorage.setItem(dirtyStorageKey(space), token);
    } catch {
        dirtyStorageFailedBySpace.set(space, true);
    }
    emitLocalDirtyChanged(space);
    return token;
};

/** True when `space` holds local note/label/delete edits not yet confirmed in cloud sync (fails closed on storage errors). */
export const hasLocalVaultDirty = (space: VaultSpace = getStoredVaultSpace()): boolean => {
    if (inMemoryDirtyBySpace.get(space) != null || dirtyStorageFailedBySpace.get(space)) return true;
    try {
        return localStorage.getItem(dirtyStorageKey(space)) !== null;
    } catch {
        dirtyStorageFailedBySpace.set(space, true);
        return true;
    }
};

/** Unconditionally reset local dirty state for `space` during an explicit cache teardown. */
export const resetLocalVaultDirty = (space: VaultSpace = getStoredVaultSpace()): void => {
    inMemoryDirtyBySpace.delete(space);
    dirtyStorageFailedBySpace.delete(space);
    try {
        localStorage.removeItem(dirtyStorageKey(space));
    } catch {
        // Ignored during barriered cache teardown
    }
    emitLocalDirtyChanged(space);
};

/** Clear local dirty state for `space` only when the shared dirty token still matches `expectedToken`. */
export const clearLocalVaultDirtyIfClean = (
    expectedToken: string | null | undefined,
    space: VaultSpace = getStoredVaultSpace(),
): void => {
    if (expectedToken === undefined) return;
    const mem = inMemoryDirtyBySpace.get(space) ?? null;
    if (mem !== null && mem !== expectedToken) {
        return;
    }
    try {
        const current = localStorage.getItem(dirtyStorageKey(space));
        if (current !== null && current !== expectedToken) {
            return;
        }
        localStorage.removeItem(dirtyStorageKey(space));
        inMemoryDirtyBySpace.set(space, null);
        dirtyStorageFailedBySpace.set(space, false);
    } catch {
        dirtyStorageFailedBySpace.set(space, true);
    }
    emitLocalDirtyChanged(space);
};

/** Mark that a space switch just pulled the target cloud vault so only that remount skips duplicate startup sync. */
export const markPostSwitchCloudSyncComplete = (epoch: number): void => {
    postSwitchCompletedEpoch = epoch;
};

/** Consume the one-shot post-switch skip marker; matches only the session epoch that completed the pull. */
export const consumePostSwitchCloudSyncComplete = (): boolean => {
    const targetEpoch = postSwitchCompletedEpoch;
    postSwitchCompletedEpoch = null;
    return targetEpoch !== null && targetEpoch === syncSessionEpoch;
};

/** Monotonic generation counter incremented whenever the active user or vault space changes. */
export const getSyncSessionEpoch = (): number => syncSessionEpoch;

/** AbortSignal that aborts as soon as `epoch` is invalidated by a space/account switch. */
export const getSyncSessionSignal = (epoch: number): AbortSignal => {
    if (epoch !== syncSessionEpoch) {
        const aborted = new AbortController();
        aborted.abort(new DOMException("Vault session changed", "AbortError"));
        return aborted.signal;
    }
    return syncSessionAbortController.signal;
};

/** Advance the sync generation and abort any in-flight cloud vault requests from earlier epochs. */
export const invalidateSyncSessions = (): number => {
    syncSessionEpoch += 1;
    postSwitchCompletedEpoch = null;
    syncSessionAbortController.abort(new DOMException("Vault session changed", "AbortError"));
    syncSessionAbortController = new AbortController();
    return syncSessionEpoch;
};

export const isAnyCloudSyncing = (): boolean => {
    return Object.values(syncStateByProvider).some(Boolean);
};

/**
 * A provider's last-synced time, read from `storageKey` and re-read whenever any
 * sync fires "notes-updated" (another hook instance, or a sync from elsewhere).
 */
export const useLastSynced = (storageKey: string) => {
    const [lastSynced, setLastSynced] = useState<string | null>(() => localStorage.getItem(storageKey));

    useEffect(() => {
        const handleNotesUpdated = () => {
            setLastSynced(localStorage.getItem(storageKey));
        };
        window.addEventListener("notes-updated", handleNotesUpdated);
        return () => window.removeEventListener("notes-updated", handleNotesUpdated);
    }, [storageKey]);

    return [lastSynced, setLastSynced] as const;
};

/** Shared syncing flag — all use*Drive/Dropbox hooks subscribe to the same state. */
export const useCloudSyncState = (provider: CloudSyncProvider): boolean => {
    const [isSyncing, setIsSyncing] = useState(() => syncStateByProvider[provider]);

    useEffect(() => {
        const handler = (event: Event) => {
            const { provider: p, isSyncing: syncing } = (event as CustomEvent<{
                provider: CloudSyncProvider;
                isSyncing: boolean;
            }>).detail;
            if (p === provider) {
                setIsSyncing(syncing);
            }
        };

        window.addEventListener(SYNC_STATE_EVENT, handler);
        return () => window.removeEventListener(SYNC_STATE_EVENT, handler);
    }, [provider]);

    return isSyncing;
};

/** Reactive indicator of whether `space` holds local edits waiting to sync to cloud. */
export const useLocalVaultDirty = (space: VaultSpace = getStoredVaultSpace()): boolean => {
    const [isDirty, setIsDirty] = useState<boolean>(() => hasLocalVaultDirty(space));

    useEffect(() => {
        const refresh = () => setIsDirty(hasLocalVaultDirty(space));
        refresh();
        const key = dirtyStorageKey(space);
        const onStorage = (event: StorageEvent) => {
            if (event.key === null || event.key === key) {
                refresh();
            }
        };
        window.addEventListener(LOCAL_DIRTY_CHANGED_EVENT, refresh);
        window.addEventListener("storage", onStorage);
        return () => {
            window.removeEventListener(LOCAL_DIRTY_CHANGED_EVENT, refresh);
            window.removeEventListener("storage", onStorage);
        };
    }, [space]);

    return isDirty;
};
