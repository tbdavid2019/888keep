// Copyright (c) 2026. Licensed under AGPLv3.
// Hook connecting the built-in Cloudflare R2 vault (personal / family spaces) to Open Keep's CloudSyncRunner.

import { useCallback } from "react";
import { t } from "@/i18n";
import type { SyncResult } from "@/lib/note-storage";
import { runCloudSync, type ForceResolution } from "@/lib/cloud-sync-runner";
import { useCloudSyncState, useLastSynced } from "@/lib/cloud-sync-state";
import { spaceScopedKey } from "@/lib/space-storage";
import {
    CF_VAULT_LAST_SYNCED_KEY,
    CfVaultHttpError,
    checkCfVaultMasterKey,
    checkCfVaultMasterKeyV2,
    syncNotesWithCfVault,
    type VaultSpace,
} from "@/lib/cf-vault";
import { useVaultAuth } from "@/context/vault-auth-provider";

export const useCfVault = () => {
    const { isAuthenticated, cloudVaultEnabled, activeSpace, user, handleSessionExpired } = useVaultAuth();
    const isSyncing = useCloudSyncState("cloudflare");
    const lastSyncedKey = spaceScopedKey(CF_VAULT_LAST_SYNCED_KEY, activeSpace);
    const [lastSynced, setLastSynced] = useLastSynced(lastSyncedKey);

    const isConnected = Boolean(cloudVaultEnabled && isAuthenticated && user);

    const syncForSpace = useCallback(
        (
            space: VaultSpace,
            forceResolution?: ForceResolution,
            cloudPayload?: string,
            providedPin?: string,
            silent: boolean = false,
        ): Promise<SyncResult> => {
            if (!user) {
                return Promise.resolve({ status: "error", message: "Not authenticated" });
            }
            const expectedUserId = user.id;
            const label = space === "family" ? "888keep 家庭共享" : "888keep 雲端";
            const spaceLastSyncedKey = spaceScopedKey(CF_VAULT_LAST_SYNCED_KEY, space);
            return runCloudSync(
                {
                    provider: "cloudflare",
                    label,
                    lastSyncedKey: spaceLastSyncedKey,
                    successMessage: space === "family" ? "家庭共享筆記已同步！" : "個人筆記已同步！",
                    failureMessage: t("{{provider}} sync failed.", { provider: label }),
                    permissionMessage: "沒有權限存取此雲端筆記空間，請重新登入。",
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
                        handleSessionExpired();
                        return { status: "error", message: "Session expired" };
                    },
                    onSynced: setLastSynced,
                },
                { forceResolution, cloudPayload, providedPin, silent },
            );
        },
        [handleSessionExpired, setLastSynced, user],
    );

    const sync = useCallback(
        (
            forceResolution?: ForceResolution,
            cloudPayload?: string,
            providedPin?: string,
            silent: boolean = false,
        ): Promise<SyncResult> => {
            if (!isConnected) {
                return Promise.resolve({ status: "error", message: "Not authenticated" });
            }
            return syncForSpace(activeSpace, forceResolution, cloudPayload, providedPin, silent);
        },
        [isConnected, activeSpace, syncForSpace],
    );

    const syncId = "cfvault";
    return {
        isConnected,
        isSyncing,
        lastSynced,
        activeSpace,
        id: syncId,
        userName: user ? `${user.displayName} (${activeSpace === "family" ? "Family" : "Personal"})` : null,
        sync,
        syncForSpace,
    };
};
