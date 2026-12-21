// Copyright (c) 2026. Licensed under AGPLv3.
// Built-in Cloudflare R2 cloud vault sync client supporting two isolated spaces:
//   - "personal": strictly per-user private notes
//   - "family":   shared emergency / family vault accessible to all invited family members

import { encryptData, decryptData, clearAllData } from "@/lib/note-storage";
import { deleteAllImages } from "@/lib/image-storage";
import { clearSanitizeHtmlCache } from "@/lib/note-html-sanitizer";
import { normalizeCloudMasterKeyPayload } from "@/lib/cloud-master-key";
import { V2_KEY_FILE_NAME, clearV2State } from "@/lib/cloud-key-v2";
import { clearKeepLocalPending, clearUnrestoredNotes } from "@/lib/cloud-sync-runner";
import { setCloudKeyCache, setCloudKeyPushPending } from "@/lib/pin";
import { clearTombstones } from "@/lib/tombstones";
import { isCloudCopyCurrent, parseSyncData, serializeSyncData, type CloudNotes } from "@/lib/sync-data";
import { emptySyncData, mergeSyncData, takeSide, type SyncData, type SyncMergeResult, type SyncNotesOptions } from "@/lib/sync-merge";

export type VaultSpace = "personal" | "family";

const NOTES_FILE_NAME = "notes.json";
const ENCRYPTED_KEY_FILE_NAME = "encrypted_master_key.json";
const MAX_SYNC_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 30000;

const backoffDelay = (attempt: number) =>
    new Promise((resolve) => setTimeout(resolve, Math.min(150 * 2 ** (attempt - 1), 1500) + Math.random() * 120));

const ACTIVE_SPACE_KEY = "888keep-active-space";
const ACTIVE_USER_KEY = "888keep-active-user-id";
export const CF_VAULT_LAST_SYNCED_KEY = "cf-vault-last-synced";

export class CfVaultHttpError extends Error {
    status: number;
    constructor(status: number, message?: string) {
        super(message || `Cloud vault request failed (${status})`);
        this.name = "CfVaultHttpError";
        this.status = status;
    }
}

class CfVaultPreconditionError extends Error {
    constructor() {
        super("The notes file changed on the server during sync");
        this.name = "CfVaultPreconditionError";
    }
}

interface RemoteNotes extends CloudNotes {
    exists: boolean;
    etag: string | null;
}

const safeGetStorage = (key: string): string | null => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};

const safeSetStorage = (key: string, value: string): void => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Ignore SecurityError / QuotaExceededError
    }
};

const safeRemoveStorage = (key: string): void => {
    try {
        localStorage.removeItem(key);
    } catch {
        // Ignore SecurityError
    }
};

export const getStoredActiveSpace = (): VaultSpace => {
    const val = safeGetStorage(ACTIVE_SPACE_KEY);
    return val === "family" ? "family" : "personal";
};

export const setStoredActiveSpace = (space: VaultSpace): void => {
    safeSetStorage(ACTIVE_SPACE_KEY, space);
};

export const getStoredActiveUserId = (): string | null => safeGetStorage(ACTIVE_USER_KEY);

export const setStoredActiveUserId = (userId: string | null): void => {
    if (userId) safeSetStorage(ACTIVE_USER_KEY, userId);
    else safeRemoveStorage(ACTIVE_USER_KEY);
};

const etagFileCache = new Map<string, { etag: string; text: string }>();

/**
 * Wipe local browser notes, images, tags, tombstones, and sync markers when
 * switching between users or between personal/family spaces so data never leaks
 * across spaces or shared devices.
 */
export const clearLocalVaultCache = async (): Promise<void> => {
    etagFileCache.clear();
    await clearAllData();
    await deleteAllImages();
    clearSanitizeHtmlCache();
    safeRemoveStorage("custom-tags");
    safeRemoveStorage(CF_VAULT_LAST_SYNCED_KEY);
    safeRemoveStorage("cloudflare-last-sync-started-ms");
    safeRemoveStorage("cloudflare-cloud-format-current");
    safeRemoveStorage("cloud-old-writer-seen-at");
    clearTombstones();
    clearUnrestoredNotes();
    clearKeepLocalPending("cloudflare");
    clearV2State();
    setCloudKeyCache(null);
    setCloudKeyPushPending(false);
};

const fileEndpoint = (space: VaultSpace, fileName: string) =>
    `/api/vault/${encodeURIComponent(space)}/files/${encodeURIComponent(fileName)}`;

const getFile = async (space: VaultSpace, fileName: string): Promise<{ text: string; etag: string | null } | null> => {
    const cacheKey = `${space}:${fileName}`;
    const cached = etagFileCache.get(cacheKey);
    const headers: Record<string, string> = { "X-Vault-Space": space };
    if (cached?.etag) {
        headers["If-None-Match"] = cached.etag;
    }
    const res = await fetch(fileEndpoint(space, fileName), {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 304 && cached) {
        return { text: cached.text, etag: cached.etag };
    }
    if (res.status === 404) {
        etagFileCache.delete(cacheKey);
        return null;
    }
    if (!res.ok) throw new CfVaultHttpError(res.status);
    const text = await res.text();
    const etag = res.headers.get("etag");
    if (etag) {
        etagFileCache.set(cacheKey, { etag, text });
    } else {
        etagFileCache.delete(cacheKey);
    }
    return { text, etag };
};

const putFile = async (
    space: VaultSpace,
    fileName: string,
    body: string,
    expectedUserId: string,
    extraHeaders?: Record<string, string>,
): Promise<void> => {
    // Verify the browser's active user and space haven't changed since this sync started
    const currentStored = getStoredActiveUserId();
    if (currentStored !== expectedUserId) {
        throw new CfVaultHttpError(409, "Active account changed during sync");
    }
    if (getStoredActiveSpace() !== space) {
        throw new CfVaultHttpError(409, "Active vault space changed during sync");
    }
    const headers: Record<string, string> = {
        "Content-Type": "application/json; charset=utf-8",
        "X-Vault-User-Id": expectedUserId,
        "X-Vault-Space": space,
        ...extraHeaders,
    };

    const res = await fetch(fileEndpoint(space, fileName), {
        method: "PUT",
        credentials: "same-origin",
        headers,
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 412) {
        etagFileCache.delete(`${space}:${fileName}`);
        throw new CfVaultPreconditionError();
    }
    if (!res.ok) throw new CfVaultHttpError(res.status);
    const newEtag = res.headers.get("etag");
    const cacheKey = `${space}:${fileName}`;
    if (newEtag) {
        etagFileCache.set(cacheKey, { etag: newEtag, text: body });
    } else {
        etagFileCache.delete(cacheKey);
    }
};

const deleteFile = async (
    space: VaultSpace,
    fileName: string,
    expectedUserId: string,
    existingEtag?: string | null,
): Promise<void> => {
    const currentStored = getStoredActiveUserId();
    if (currentStored !== expectedUserId) {
        throw new CfVaultHttpError(409, "Active account changed during sync");
    }
    if (getStoredActiveSpace() !== space) {
        throw new CfVaultHttpError(409, "Active vault space changed during sync");
    }
    const headers: Record<string, string> = {
        "X-Vault-User-Id": expectedUserId,
        "X-Vault-Space": space,
        ...(existingEtag ? { "If-Match": existingEtag } : {}),
    };
    const res = await fetch(fileEndpoint(space, fileName), {
        method: "DELETE",
        credentials: "same-origin",
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (res.status === 404) {
        etagFileCache.delete(`${space}:${fileName}`);
        return;
    }
    if (res.status === 412) {
        etagFileCache.delete(`${space}:${fileName}`);
        throw new CfVaultPreconditionError();
    }
    if (!res.ok) throw new CfVaultHttpError(res.status);
    etagFileCache.delete(`${space}:${fileName}`);
};

const downloadNotes = async (space: VaultSpace): Promise<RemoteNotes> => {
    const file = await getFile(space, NOTES_FILE_NAME);
    if (!file) {
        return { data: emptySyncData(), readable: false, exists: false, etag: null };
    }
    const text = file.text.trim();
    if (!text) {
        return { data: emptySyncData(), readable: true, exists: true, etag: file.etag };
    }
    let result: unknown;
    let readable = false;
    if (text.startsWith('"')) {
        const decryptedText = await decryptData(JSON.parse(text));
        try {
            result = JSON.parse(decryptedText);
        } catch (parseError) {
            throw new Error(
                "Cannot parse synced data. Your vault might be locked or the master key does not match.",
                { cause: parseError },
            );
        }
    } else {
        result = JSON.parse(text);
        readable = true;
    }
    return {
        data: await parseSyncData(result),
        readable,
        exists: true,
        etag: file.etag,
    };
};

const uploadNotes = async (
    space: VaultSpace,
    data: SyncData,
    expectedUserId: string,
    basedOn?: RemoteNotes,
): Promise<void> => {
    let fileContent = await serializeSyncData(data);
    const encrypted = await encryptData(fileContent);
    if (encrypted && encrypted !== fileContent) {
        fileContent = JSON.stringify(encrypted);
    }

    const headers: Record<string, string> = {};
    if (basedOn?.exists && basedOn.etag) headers["If-Match"] = basedOn.etag;
    else if (basedOn && !basedOn.exists) headers["If-None-Match"] = "*";

    await putFile(space, NOTES_FILE_NAME, fileContent, expectedUserId, headers);
};

const uploadMasterKey = async (
    space: VaultSpace,
    payload: string,
    expectedUserId: string,
    existingEtag: string | null,
): Promise<void> => {
    const headers: Record<string, string> = existingEtag
        ? { "If-Match": existingEtag }
        : { "If-None-Match": "*" };
    await putFile(space, ENCRYPTED_KEY_FILE_NAME, JSON.stringify(payload), expectedUserId, headers);
};

const writeMasterKeyV2 = async (
    space: VaultSpace,
    payload: string | null,
    expectedUserId: string,
    existingEtag: string | null,
): Promise<void> => {
    if (payload === null) {
        // Never issue an unconditional DELETE; only delete when we hold the observed ETag.
        if (!existingEtag) return;
        await deleteFile(space, V2_KEY_FILE_NAME, expectedUserId, existingEtag);
    } else {
        const headers: Record<string, string> = existingEtag
            ? { "If-Match": existingEtag }
            : { "If-None-Match": "*" };
        await putFile(space, V2_KEY_FILE_NAME, payload, expectedUserId, headers);
    }
};

export const checkCfVaultMasterKey = async (
    space: VaultSpace,
): Promise<{ exists: boolean; payload: string | null }> => {
    const file = await getFile(space, ENCRYPTED_KEY_FILE_NAME);
    if (!file) return { exists: false, payload: null };
    return { exists: true, payload: normalizeCloudMasterKeyPayload(file.text) };
};

export const checkCfVaultMasterKeyV2 = async (space: VaultSpace): Promise<string | null> => {
    const file = await getFile(space, V2_KEY_FILE_NAME);
    return file ? file.text : null;
};

export const syncNotesWithCfVault = async (
    space: VaultSpace,
    local: SyncData,
    { masterKeyPayload, masterKeyV2, forceResolution, lastSyncStartedAt }: SyncNotesOptions,
    expectedUserId: string,
): Promise<SyncMergeResult> => {
    if (forceResolution === "local") {
        if (local.notes.length === 0) {
            throw new Error("Refusing to overwrite cloud with an empty local set");
        }
        for (let attempt = 1; ; attempt++) {
            const [remote, existingKey, existingV2] = await Promise.all([
                downloadNotes(space),
                masterKeyPayload ? getFile(space, ENCRYPTED_KEY_FILE_NAME) : Promise.resolve(null),
                masterKeyV2 !== undefined ? getFile(space, V2_KEY_FILE_NAME) : Promise.resolve(null),
            ]);
            try {
                await uploadNotes(space, local, expectedUserId, remote);
                if (masterKeyPayload) {
                    await uploadMasterKey(space, masterKeyPayload, expectedUserId, existingKey?.etag ?? null);
                }
                if (masterKeyV2 !== undefined) {
                    await writeMasterKeyV2(space, masterKeyV2, expectedUserId, existingV2?.etag ?? null);
                }
                return takeSide(local);
            } catch (e) {
                if (e instanceof CfVaultPreconditionError && attempt < MAX_SYNC_ATTEMPTS) {
                    await backoffDelay(attempt);
                    continue;
                }
                throw e;
            }
        }
    }

    if (forceResolution === "cloud") {
        return takeSide((await downloadNotes(space)).data);
    }

    for (let attempt = 1; ; attempt++) {
        const [remote, existingKey, existingV2] = await Promise.all([
            downloadNotes(space),
            masterKeyPayload ? getFile(space, ENCRYPTED_KEY_FILE_NAME) : Promise.resolve(null),
            masterKeyV2 !== undefined ? getFile(space, V2_KEY_FILE_NAME) : Promise.resolve(null),
        ]);
        const merged = mergeSyncData({
            local,
            remote: remote.data,
            lastSyncStartedAt,
            now: Date.now(),
            logTag: `[CF Vault ${space}]`,
        });

        try {
            if (!isCloudCopyCurrent(merged, remote)) {
                await uploadNotes(space, merged, expectedUserId, remote);
            }
            // Write master-key files only AFTER notes upload succeeds, using conditional ETag guards
            if (masterKeyPayload) {
                await uploadMasterKey(space, masterKeyPayload, expectedUserId, existingKey?.etag ?? null);
            }
            if (masterKeyV2 !== undefined) {
                await writeMasterKeyV2(space, masterKeyV2, expectedUserId, existingV2?.etag ?? null);
            }
            return { ...merged, remoteFormatVersion: remote.data.formatVersion };
        } catch (e) {
            if (e instanceof CfVaultPreconditionError && attempt < MAX_SYNC_ATTEMPTS) {
                await backoffDelay(attempt);
                continue;
            }
            throw e;
        }
    }
};
