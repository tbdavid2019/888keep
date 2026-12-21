// Copyright (c) 2026. Licensed under AGPLv3.
// Authentication and personal/family vault space state provider for 888keep on Cloudflare Workers.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { getRuntimeConfig } from "@/lib/runtime-config";
import {
    fetchAuthMe,
    logoutSession,
    type VaultUser,
} from "@/lib/passkey-client";
import {
    CF_VAULT_LAST_SYNCED_KEY,
    CfVaultHttpError,
    checkCfVaultMasterKey,
    checkCfVaultMasterKeyV2,
    clearLocalVaultCache,
    configureCfVaultImageFetcher,
    getStoredActiveSpace,
    getStoredActiveUserId,
    prepareWarmSpaceSwitch,
    setStoredActiveSpace,
    setStoredActiveUserId,
    syncNotesWithCfVault,
    type VaultSpace,
} from "@/lib/cf-vault";
import { awaitActiveCloudSyncs, runCloudSync } from "@/lib/cloud-sync-runner";
import { initializeDatabase } from "@/lib/note-storage";
import { getSessionPin, isPinKeyEnabled } from "@/lib/pin";
import {
    getSyncSessionEpoch,
    hasLocalVaultDirty,
    invalidateSyncSessions,
    isAnyCloudSyncing,
    markPostSwitchCloudSyncComplete,
} from "@/lib/cloud-sync-state";
import { awaitPendingWrites, hasPendingWrites } from "@/lib/pending-writes";
import { spaceScopedKey } from "@/lib/space-storage";
import { vt } from "@/lib/vault-i18n";
import { showError, showSuccess } from "@/utils/toast";

const SPACE_CHANNEL_NAME = "888keep-vault-coord";
const SWITCH_BARRIER_KEY = "888keep-space-switching";
const SIBLING_BARRIER_TIMEOUT_MS = 15000;
const STALE_BARRIER_MAX_AGE_MS = 60000;

const getBarrierTimestamp = (): number | null => {
    try {
        const raw = localStorage.getItem(SWITCH_BARRIER_KEY);
        if (!raw) return null;
        const ts = Number(raw);
        return Number.isFinite(ts) ? ts : null;
    } catch {
        return null;
    }
};

const setBarrierStorage = (active: boolean) => {
    try {
        if (active) localStorage.setItem(SWITCH_BARRIER_KEY, String(Date.now()));
        else localStorage.removeItem(SWITCH_BARRIER_KEY);
    } catch {
        // Ignore SecurityError
    }
};

export interface VaultAuthContextValue {
    authEnabled: boolean;
    cloudVaultEnabled: boolean;
    isLoading: boolean;
    isAuthenticated: boolean;
    rpId: string | null;
    user: VaultUser | null;
    passkeyCount: number;
    activeSpace: VaultSpace;
    vaultEpoch: number;
    isSwitchingSpace: boolean;
    refreshAuth: () => Promise<void>;
    onLoginSuccess: (user: VaultUser, passkeyCount: number, rpId?: string) => Promise<void>;
    switchSpace: (nextSpace: VaultSpace, options?: { force?: boolean }) => Promise<void>;
    logout: (options?: { force?: boolean }) => Promise<void>;
    handleSessionExpired: () => void;
    setPasskeyCount: (count: number) => void;
    setUser: (user: VaultUser) => void;
}

const VaultAuthContext = createContext<VaultAuthContextValue | null>(null);

const runDirectSpaceSync = async (
    space: VaultSpace,
    expectedUserId: string,
    onSessionExpired: () => void,
) => {
    const label = space === "family" ? vt("space.familyBannerTitle") : vt("space.personal");
    return runCloudSync(
        {
            provider: "cloudflare",
            label,
            lastSyncedKey: spaceScopedKey(CF_VAULT_LAST_SYNCED_KEY, space),
            successMessage: space === "family" ? vt("sync.familyDone") : vt("sync.personalDone"),
            failureMessage: vt("sync.failed", { label }),
            permissionMessage: vt("sync.noPermission"),
            checkMasterKey: () => checkCfVaultMasterKey(space),
            checkMasterKeyV2: () => checkCfVaultMasterKeyV2(space),
            syncNotes: (local, options) => syncNotesWithCfVault(space, local, options, expectedUserId),
            classifyError: (error) => {
                if (!(error instanceof CfVaultHttpError)) return null;
                if (error.status === 401) return "auth";
                if (error.status === 403) return "permission";
                return null;
            },
            onAuthError: () => {
                onSessionExpired();
                return { status: "error", message: "Session expired" };
            },
            onSynced: () => {},
        },
        { silent: true },
    );
};

export const VaultAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const isWeb = Capacitor.getPlatform() === "web";
    const runtime = getRuntimeConfig();
    const authEnabled = Boolean(isWeb && runtime.authEnabled);
    const cloudVaultEnabled = Boolean(isWeb && runtime.cloudVaultEnabled);

    const [isLoading, setIsLoading] = useState<boolean>(authEnabled);
    const [user, setUserState] = useState<VaultUser | null>(null);
    const [rpId, setRpId] = useState<string | null>(null);
    const [passkeyCount, setPasskeyCount] = useState<number>(0);
    const [activeSpace, setActiveSpace] = useState<VaultSpace>(getStoredActiveSpace);
    const [vaultEpoch, setVaultEpoch] = useState<number>(0);
    const [isSwitchingSpace, setIsSwitchingSpace] = useState<boolean>(false);
    const switchingRef = useRef(false);
    const switchSpaceRef = useRef<((nextSpace: VaultSpace, options?: { force?: boolean }) => Promise<void>) | null>(null);
    const channelRef = useRef<BroadcastChannel | null>(null);
    const siblingBarrierTimerRef = useRef<number | null>(null);

    const clearSiblingBarrierTimer = useCallback(() => {
        if (siblingBarrierTimerRef.current !== null) {
            window.clearTimeout(siblingBarrierTimerRef.current);
            siblingBarrierTimerRef.current = null;
        }
    }, []);

    const enterSiblingBarrier = useCallback(() => {
        setIsSwitchingSpace(true);
        setVaultEpoch((v) => v + 1);
        clearSiblingBarrierTimer();
        // Poll the barrier timestamp before releasing so a slow active wipe isn't
        // cut short, while a crashed/closed tab's stale barrier still recovers cleanly.
        const scheduleCheck = () => {
            siblingBarrierTimerRef.current = window.setTimeout(() => {
                const ts = getBarrierTimestamp();
                const age = ts === null ? Infinity : Date.now() - ts;
                if (age >= 0 && age < STALE_BARRIER_MAX_AGE_MS) {
                    scheduleCheck();
                    return;
                }
                setBarrierStorage(false);
                setIsSwitchingSpace(false);
                setVaultEpoch((v) => v + 1);
                siblingBarrierTimerRef.current = null;
            }, SIBLING_BARRIER_TIMEOUT_MS);
        };
        scheduleCheck();
    }, [clearSiblingBarrierTimer]);

    const exitSiblingBarrier = useCallback(() => {
        clearSiblingBarrierTimer();
        setIsSwitchingSpace(false);
    }, [clearSiblingBarrierTimer]);

    const handleSessionExpired = useCallback(() => {
        setUserState(null);
        setPasskeyCount(0);
        showError(vt("sync.sessionExpired"));
    }, []);

    const ensureUserIsolation = useCallback(async (loggedInUser: VaultUser): Promise<boolean> => {
        const prevUserId = getStoredActiveUserId();
        if (prevUserId !== loggedInUser.id) {
            // Barrier sibling tabs BEFORE wiping shared cache when switching accounts
            setBarrierStorage(true);
            channelRef.current?.postMessage({ type: "space-switching" });
            try {
                await clearLocalVaultCache();
            } catch (err) {
                console.error("Failed to isolate local cache for new user:", err);
                channelRef.current?.postMessage({ type: "space-switch-aborted" });
                setBarrierStorage(false);
                setUserState(null);
                setPasskeyCount(0);
                setVaultEpoch((v) => v + 1);
                showError(vt("sync.switchError"));
                return false;
            }
            setStoredActiveSpace("personal");
            setStoredActiveUserId(loggedInUser.id);
            setActiveSpace("personal");
            setVaultEpoch((v) => v + 1);
            setBarrierStorage(false);
            channelRef.current?.postMessage({ type: "user-changed" });
            return true;
        }
        setStoredActiveUserId(loggedInUser.id);
        return true;
    }, []);

    const refreshAuth = useCallback(async () => {
        if (!authEnabled) {
            setIsLoading(false);
            return;
        }
        try {
            const me = await fetchAuthMe();
            setRpId(me.rpId || null);
            if (me.authenticated && me.user) {
                const isolated = await ensureUserIsolation(me.user);
                if (!isolated) return;
                setUserState(me.user);
                setPasskeyCount(me.passkeyCount || 0);
            } else {
                setUserState(null);
                setPasskeyCount(0);
            }
        } catch (err) {
            console.error("Failed to check authentication state:", err);
            setUserState(null);
        } finally {
            setIsLoading(false);
        }
    }, [authEnabled, ensureUserIsolation]);

    useEffect(() => {
        void refreshAuth();
    }, [refreshAuth]);

    // Synchronize user and space changes across browser tabs synchronously via both
    // BroadcastChannel (immediate unmount before IndexedDB wipe) and localStorage events.
    useEffect(() => {
        if (!authEnabled) return;
        const onSpaceChanged = (next?: VaultSpace) => {
            setActiveSpace(next || getStoredActiveSpace());
            setVaultEpoch((v) => v + 1);
            window.dispatchEvent(new Event("notes-updated"));
        };
        const onUserChanged = () => {
            setUserState(null);
            setIsLoading(true);
            setVaultEpoch((v) => v + 1);
            void refreshAuth();
        };

        // Respect any barrier already active when this tab opens
        const existingBarrierTs = getBarrierTimestamp();
        const existingAge = existingBarrierTs === null ? Infinity : Date.now() - existingBarrierTs;
        if (existingAge >= 0 && existingAge < STALE_BARRIER_MAX_AGE_MS) {
            enterSiblingBarrier();
        }

        let bc: BroadcastChannel | null = null;
        if (typeof BroadcastChannel !== "undefined") {
            bc = new BroadcastChannel(SPACE_CHANNEL_NAME);
            channelRef.current = bc;
            bc.onmessage = (event) => {
                const msg = event.data as { type?: string; space?: VaultSpace } | null;
                if (msg?.type === "space-switching") {
                    enterSiblingBarrier();
                } else if (msg?.type === "space-switch-aborted") {
                    exitSiblingBarrier();
                    setVaultEpoch((v) => v + 1);
                } else if (msg?.type === "space-switched") {
                    exitSiblingBarrier();
                    onSpaceChanged(msg.space);
                } else if (msg?.type === "user-changed") {
                    exitSiblingBarrier();
                    onUserChanged();
                }
            };
        }

        const handleStorageChange = (event: StorageEvent) => {
            // localStorage barrier fallback for browsers without BroadcastChannel
            if (event.key === SWITCH_BARRIER_KEY) {
                if (event.newValue) enterSiblingBarrier();
                else exitSiblingBarrier();
            } else if (event.key === "888keep-active-user-id") {
                exitSiblingBarrier();
                onUserChanged();
            } else if (event.key === "888keep-active-space") {
                exitSiblingBarrier();
                onSpaceChanged();
            }
        };
        window.addEventListener("storage", handleStorageChange);
        return () => {
            clearSiblingBarrierTimer();
            window.removeEventListener("storage", handleStorageChange);
            bc?.close();
            channelRef.current = null;
        };
    }, [authEnabled, refreshAuth, enterSiblingBarrier, exitSiblingBarrier, clearSiblingBarrierTimer]);

    const onLoginSuccess = useCallback(
        async (loggedInUser: VaultUser, count: number, serverRpId?: string) => {
            const isolated = await ensureUserIsolation(loggedInUser);
            if (!isolated) return;
            if (serverRpId) setRpId(serverRpId);
            setUserState(loggedInUser);
            setPasskeyCount(count);
            setIsLoading(false);

            // Strip invite query parameters from URL once logged in
            if (typeof window !== "undefined" && window.location.search.includes("invite=")) {
                const cleanUrl = new URL(window.location.href);
                cleanUrl.searchParams.delete("invite");
                cleanUrl.searchParams.delete("email");
                window.history.replaceState({}, "", cleanUrl.pathname + cleanUrl.search);
            }
        },
        [ensureUserIsolation],
    );

    const switchSpace = useCallback(
        async (nextSpace: VaultSpace, options?: { force?: boolean }) => {
            if (nextSpace === activeSpace || switchingRef.current || !user) return;
            const forceSwitchToast = {
                duration: 12000,
                action: {
                    label: vt("space.forceSwitchBtn"),
                    onClick: () => {
                        void switchSpaceRef.current?.(nextSpace, { force: true });
                    },
                },
            };
            switchingRef.current = true;
            setIsSwitchingSpace(true);
            try {
                const needsFlush = !options?.force && (hasLocalVaultDirty() || hasPendingWrites());
                if (needsFlush) {
                    if (isAnyCloudSyncing()) {
                        const settled = await awaitActiveCloudSyncs(12000);
                        if (!settled || isAnyCloudSyncing()) {
                            showError(vt("sync.busySwitch"), forceSwitchToast);
                            return;
                        }
                    }
                    // Ensure any in-flight local note writes settle before flushing or wiping local cache.
                    await awaitPendingWrites();
                    // Flush only if local edits are still dirty after awaiting any in-flight sync.
                    if (cloudVaultEnabled && (hasLocalVaultDirty() || hasPendingWrites())) {
                        const flush = await runDirectSpaceSync(activeSpace, user.id, handleSessionExpired);
                        if (flush.status !== "success") {
                            const title =
                                flush.status === "conflict"
                                    ? vt("sync.conflictSwitch")
                                    : vt("sync.abortedSwitch");
                            const detail =
                                flush.status === "error" && flush.message ? flush.message : undefined;
                            showError(title, {
                                ...forceSwitchToast,
                                ...(detail ? { description: detail } : {}),
                            });
                            return;
                        }
                    }
                }
                // 2. Abort any stale requests, drain writes, and keep both spaces' IndexedDB caches warm during switch.
                invalidateSyncSessions();
                await awaitPendingWrites();
                prepareWarmSpaceSwitch();

                // 3. Commit target space while sibling tabs unmount cleanly on barrier.
                setBarrierStorage(true);
                channelRef.current?.postMessage({ type: "space-switching" });
                setStoredActiveSpace(nextSpace);
                setActiveSpace(nextSpace);
                if (!isPinKeyEnabled()) {
                    await initializeDatabase("");
                } else {
                    const pin = getSessionPin();
                    if (pin) {
                        // Target space may use a different PIN; clear/leave session key null so sync prompts instead of failing.
                        await initializeDatabase(pin).catch(() => {});
                    }
                }
                setBarrierStorage(false);
                channelRef.current?.postMessage({ type: "space-switched", space: nextSpace });

                if (cloudVaultEnabled) {
                    const pull = await runDirectSpaceSync(nextSpace, user.id, handleSessionExpired);
                    window.dispatchEvent(new Event("notes-updated"));
                    if (pull.status === "success") {
                        // Stamp exact session epoch only after the pull succeeds and before remounting Index.
                        markPostSwitchCloudSyncComplete(getSyncSessionEpoch());
                    }
                    setVaultEpoch((v) => v + 1);
                    if (pull.status !== "success") {
                        showError(vt("sync.switchedPullFailed"));
                        return;
                    }
                } else {
                    setVaultEpoch((v) => v + 1);
                    window.dispatchEvent(new Event("notes-updated"));
                }

                showSuccess(
                    nextSpace === "family" ? vt("sync.switchedFamily") : vt("sync.switchedPersonal"),
                );
            } catch (err) {
                console.error("Failed to switch vault space:", err);
                showError(vt("sync.switchError"));
            } finally {
                switchingRef.current = false;
                setIsSwitchingSpace(false);
            }
        },
        [activeSpace, cloudVaultEnabled, handleSessionExpired, user],
    );

    useEffect(() => {
        if (cloudVaultEnabled && user) {
            configureCfVaultImageFetcher(activeSpace);
        } else {
            configureCfVaultImageFetcher(null);
        }
        return () => configureCfVaultImageFetcher(null);
    }, [cloudVaultEnabled, user, activeSpace]);

    useEffect(() => {
        switchSpaceRef.current = switchSpace;
    }, [switchSpace]);

    const logout = useCallback(
        async (options?: { force?: boolean }) => {
            const needsFlush = !options?.force && (hasLocalVaultDirty() || hasPendingWrites());
            if (needsFlush && isAnyCloudSyncing()) {
                showError(vt("sync.busyLogout"));
                return;
            }
            if (!needsFlush) {
                invalidateSyncSessions();
            }
            // Wait for any in-flight local note writes before flushing or wiping storage.
            await awaitPendingWrites();
            if (needsFlush && cloudVaultEnabled && user) {
                try {
                    const flush = await runDirectSpaceSync(activeSpace, user.id, handleSessionExpired);
                    if (flush.status !== "success") {
                        showError(vt("sync.abortedLogout"));
                        return;
                    }
                    invalidateSyncSessions();
                    await awaitPendingWrites();
                } catch {
                    showError(vt("sync.abortedLogoutNetwork"));
                    return;
                }
            }
            let wipeFailed = false;
            setBarrierStorage(true);
            channelRef.current?.postMessage({ type: "space-switching" });
            setIsSwitchingSpace(true);
            try {
                await logoutSession().catch(() => {});
                try {
                    await clearLocalVaultCache();
                } catch (err) {
                    wipeFailed = true;
                    console.error("Failed to clear local cache on logout:", err);
                }
            } finally {
                setStoredActiveUserId(null);
                setStoredActiveSpace("personal");
                setActiveSpace("personal");
                setUserState(null);
                setPasskeyCount(0);
                setVaultEpoch((v) => v + 1);
                setBarrierStorage(false);
                setIsSwitchingSpace(false);
                channelRef.current?.postMessage({ type: "user-changed" });
                if (wipeFailed) {
                    showError(vt("sync.switchError"));
                } else {
                    showSuccess(vt("sync.loggedOut"));
                }
            }
        },
        [activeSpace, cloudVaultEnabled, handleSessionExpired, user],
    );

    const value = useMemo<VaultAuthContextValue>(
        () => ({
            authEnabled,
            cloudVaultEnabled,
            isLoading,
            isAuthenticated: Boolean(user),
            rpId,
            user,
            passkeyCount,
            activeSpace,
            vaultEpoch,
            isSwitchingSpace,
            refreshAuth,
            onLoginSuccess,
            switchSpace,
            logout,
            handleSessionExpired,
            setPasskeyCount,
            setUser: setUserState,
        }),
        [
            authEnabled,
            cloudVaultEnabled,
            isLoading,
            user,
            rpId,
            passkeyCount,
            activeSpace,
            vaultEpoch,
            isSwitchingSpace,
            refreshAuth,
            onLoginSuccess,
            switchSpace,
            logout,
            handleSessionExpired,
        ],
    );

    return <VaultAuthContext.Provider value={value}>{children}</VaultAuthContext.Provider>;
};

export const useVaultAuth = (): VaultAuthContextValue => {
    const ctx = useContext(VaultAuthContext);
    if (!ctx) {
        throw new Error("useVaultAuth must be used inside VaultAuthProvider");
    }
    return ctx;
};
