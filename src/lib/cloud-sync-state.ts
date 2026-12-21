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

let syncSessionEpoch = 0;
let syncSessionAbortController = new AbortController();
let postSwitchCompletedEpoch: number | null = null;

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
