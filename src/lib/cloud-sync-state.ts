// Copyright (c) 2026. Licensed under AGPLv3.
import { useEffect, useState } from "react";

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
let syncSessionEpoch = 0;
let syncSessionAbortController = new AbortController();
let postSwitchCompletedEpoch: number | null = null;
let inMemoryDirtyToken: string | null = null;
let dirtyStorageFailed = false;
let dirtyTokenSeq = 0;

const newDirtyToken = (): string => {
    dirtyTokenSeq += 1;
    const rand = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2);
    return `${Date.now()}:${dirtyTokenSeq}:${rand}`;
};

/** Read the shared cross-tab dirty token (`null` when clean, `undefined` when storage is inaccessible). */
export const getLocalDirtyToken = (): string | null | undefined => {
    try {
        return localStorage.getItem(LOCAL_DIRTY_STORAGE_KEY);
    } catch {
        dirtyStorageFailed = true;
        return undefined;
    }
};

/** Record that a local note, label, or deletion was modified since the last completed cloud sync. */
export const markLocalVaultDirty = (): string => {
    const token = newDirtyToken();
    inMemoryDirtyToken = token;
    try {
        localStorage.setItem(LOCAL_DIRTY_STORAGE_KEY, token);
    } catch {
        dirtyStorageFailed = true;
    }
    return token;
};

/** True when this browser holds local note/label/delete edits not yet confirmed in cloud sync (fails closed on storage errors). */
export const hasLocalVaultDirty = (): boolean => {
    if (inMemoryDirtyToken !== null || dirtyStorageFailed) return true;
    try {
        return localStorage.getItem(LOCAL_DIRTY_STORAGE_KEY) !== null;
    } catch {
        dirtyStorageFailed = true;
        return true;
    }
};

/** Unconditionally reset local dirty state during an explicit cache teardown (`clearLocalVaultCache`). */
export const resetLocalVaultDirty = (): void => {
    inMemoryDirtyToken = null;
    dirtyStorageFailed = false;
    try {
        localStorage.removeItem(LOCAL_DIRTY_STORAGE_KEY);
    } catch {
        // Ignored during barriered cache teardown
    }
};

/** Clear local dirty state only when the shared dirty token still matches `expectedToken` (preserving sibling-tab or newer edits). */
export const clearLocalVaultDirtyIfClean = (expectedToken: string | null | undefined): void => {
    if (expectedToken === undefined) return;
    if (inMemoryDirtyToken !== null && inMemoryDirtyToken !== expectedToken) {
        return;
    }
    try {
        const current = localStorage.getItem(LOCAL_DIRTY_STORAGE_KEY);
        if (current !== null && current !== expectedToken) {
            return;
        }
        localStorage.removeItem(LOCAL_DIRTY_STORAGE_KEY);
        inMemoryDirtyToken = null;
        dirtyStorageFailed = false;
    } catch {
        dirtyStorageFailed = true;
    }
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
