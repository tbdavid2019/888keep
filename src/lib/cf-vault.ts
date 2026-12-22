// Copyright (c) 2026. Licensed under AGPLv3.
// Built-in Cloudflare R2 cloud vault sync client supporting two isolated spaces:
//   - "personal": strictly per-user private notes
//   - "family":   shared emergency / family vault accessible to all invited family members

import { encryptData, decryptData, clearAllData, prepareWebSpaceSwitch } from "@/lib/note-storage";
import {
    blobIdFromImagePath,
    deleteAllImages,
    readImageBase64,
    registerCloudImageFetcher,
} from "@/lib/image-storage";
import { clearSanitizeHtmlCache } from "@/lib/note-html-sanitizer";
import { normalizeCloudMasterKeyPayload } from "@/lib/cloud-master-key";
import { V2_KEY_FILE_NAME, clearV2State, getOwnV2File } from "@/lib/cloud-key-v2";
import { clearKeepLocalPending, clearUnrestoredNotes } from "@/lib/cloud-sync-runner";
import {
    getSyncSessionEpoch,
    getSyncSessionSignal,
    invalidateSyncSessions,
    resetLocalVaultDirty,
} from "@/lib/cloud-sync-state";
import { awaitPendingWrites } from "@/lib/pending-writes";
import { clearWebCryptoKeys } from "@/lib/web-crypto";
import { CUSTOM_TAGS_BASE_KEY } from "@/lib/custom-tags";
import { getCloudKeyCache, isEncryptionEnabled, setCloudKeyCache, setCloudKeyPushPending } from "@/lib/pin";
import { clearTombstones } from "@/lib/tombstones";
import {
    ALL_VAULT_SPACES,
    getStoredVaultSpace,
    setStoredVaultSpace,
    spaceScopedKey,
    type VaultSpace,
} from "@/lib/space-storage";
import { isCloudCopyCurrent, parseSyncData, type CloudNotes } from "@/lib/sync-data";
import { emptySyncData, mergeSyncData, takeSide, type SyncData, type SyncMergeResult, type SyncNotesOptions } from "@/lib/sync-merge";
import type { Note } from "@/types/note";
import {
    MANIFEST_FILE_NAME,
    SHARD_BUCKETS,
    SHARD_NOTE_THRESHOLD,
    type ShardMeta,
    buildManifestPayload,
    computeChangedShardBuckets,
    parseManifestPayload,
    parseShardPayload,
    partitionNotesByShard,
    serializeLeanSyncData,
    shardFileName,
    verifyShardIntegrity,
} from "@/lib/cf-vault-sharding";
import { idbGetMeta, idbSetMeta } from "@/lib/web-notes-idb";

export type { VaultSpace };

const NOTES_FILE_NAME = "notes.json";
const ENCRYPTED_KEY_FILE_NAME = "encrypted_master_key.json";
const MAX_SYNC_ATTEMPTS = 5;
const REQUEST_TIMEOUT_MS = 90000;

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
    sharded?: boolean;
    remoteShards?: Record<string, ShardMeta>;
    /** True when any fetched shard or the manifest was stored as ciphertext (not plaintext JSON). */
    hasEncryptedShards?: boolean;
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

export const getStoredActiveSpace = (): VaultSpace => getStoredVaultSpace();

export const setStoredActiveSpace = (space: VaultSpace): void => {
    setStoredVaultSpace(space);
};

export const getStoredActiveUserId = (): string | null => safeGetStorage(ACTIVE_USER_KEY);

export const setStoredActiveUserId = (userId: string | null): void => {
    if (userId) safeSetStorage(ACTIVE_USER_KEY, userId);
    else safeRemoveStorage(ACTIVE_USER_KEY);
};

const etagFileCache = new Map<string, { etag: string; text: string }>();

/**
 * Prepare transient memory state when switching between Personal and Family spaces
 * without deleting either space's persisted IndexedDB notes or images.
 */
export const prepareWarmSpaceSwitch = (): void => {
    invalidateSyncSessions();
    clearSanitizeHtmlCache();
    clearUnrestoredNotes();
    prepareWebSpaceSwitch();
};

/**
 * Wipe local browser notes, images, tags, tombstones, and sync markers across ALL
 * spaces when switching users or signing out so data never leaks on shared devices.
 */
export const clearLocalVaultCache = async (): Promise<void> => {
    invalidateSyncSessions();
    await awaitPendingWrites();
    etagFileCache.clear();
    await clearAllData({ allSpaces: true });
    await deleteAllImages();
    clearSanitizeHtmlCache();
    const prevSpace = getStoredVaultSpace();
    for (const space of ALL_VAULT_SPACES) {
        setStoredVaultSpace(space);
        safeRemoveStorage(spaceScopedKey(CUSTOM_TAGS_BASE_KEY, space));
        safeRemoveStorage(spaceScopedKey(CF_VAULT_LAST_SYNCED_KEY, space));
        safeRemoveStorage(spaceScopedKey("cloudflare-last-sync-started-ms", space));
        safeRemoveStorage(spaceScopedKey("cloudflare-cloud-format-current", space));
        safeRemoveStorage(spaceScopedKey("cloud-old-writer-seen-at", space));
        clearTombstones();
        clearKeepLocalPending("cloudflare");
        clearV2State();
        clearWebCryptoKeys();
        resetLocalVaultDirty(space);
        setCloudKeyCache(null);
        setCloudKeyPushPending(false);
    }
    setStoredVaultSpace(prevSpace);
    clearUnrestoredNotes();
};

const assertSameSession = (space: VaultSpace, expectedUserId: string, expectedEpoch?: number): void => {
    const currentStored = getStoredActiveUserId();
    if (currentStored !== expectedUserId) {
        throw new CfVaultHttpError(409, "Active account changed during sync");
    }
    if (getStoredActiveSpace() !== space) {
        throw new CfVaultHttpError(409, "Active vault space changed during sync");
    }
    if (expectedEpoch !== undefined && getSyncSessionEpoch() !== expectedEpoch) {
        throw new CfVaultHttpError(409, "Active vault session changed during sync");
    }
};

const buildRequestSignal = (timeoutMs: number, sessionSignal?: AbortSignal): AbortSignal => {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    if (!sessionSignal) return timeoutSignal;
    if (typeof AbortSignal.any === "function") {
        return AbortSignal.any([timeoutSignal, sessionSignal]);
    }
    const controller = new AbortController();
    const forwardAbort = (source: AbortSignal) => {
        if (!controller.signal.aborted) controller.abort(source.reason);
    };
    if (timeoutSignal.aborted) forwardAbort(timeoutSignal);
    else if (sessionSignal.aborted) forwardAbort(sessionSignal);
    else {
        timeoutSignal.addEventListener("abort", () => forwardAbort(timeoutSignal), { once: true });
        sessionSignal.addEventListener("abort", () => forwardAbort(sessionSignal), { once: true });
    }
    return controller.signal;
};

const readHttpError = async (res: Response): Promise<CfVaultHttpError> => {
    let detail = "";
    try {
        const raw = (await res.text()).trim();
        if (raw) {
            const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown };
            if (typeof parsed.error === "string") detail = parsed.error.slice(0, 200);
            else if (typeof parsed.message === "string") detail = parsed.message.slice(0, 200);
        }
    } catch {
        // Ignore non-JSON/HTML proxy bodies or body read failures
    }
    const suffix = detail ? `: ${detail}` : "";
    return new CfVaultHttpError(res.status, `Cloud vault request failed (${res.status})${suffix}`);
};

const fileEndpoint = (space: VaultSpace, fileName: string) =>
    `/api/vault/${encodeURIComponent(space)}/files/${encodeURIComponent(fileName)}`;

const blobEndpoint = (space: VaultSpace, blobId: string) =>
    `/api/vault/${encodeURIComponent(space)}/blobs/${encodeURIComponent(blobId)}`;

const mapLimit = async <T, R>(
    items: readonly T[],
    limit: number,
    fn: (item: T) => Promise<R>,
): Promise<R[]> => {
    const results = new Array<R>(items.length);
    let nextIdx = 0;
    const workerCount = Math.min(limit, items.length);
    await Promise.all(
        Array.from({ length: workerCount }, async () => {
            while (nextIdx < items.length) {
                const idx = nextIdx++;
                results[idx] = await fn(items[idx]);
            }
        }),
    );
    return results;
};

const currentEncryptionTag = (): string =>
    !isEncryptionEnabled() ? "plain" : getOwnV2File() || getCloudKeyCache() || "enc";

const decodeVaultJson = async (rawText: string): Promise<{ value: unknown; readable: boolean }> => {
    const text = rawText.trim();
    if (!text) return { value: null, readable: true };
    if (text.startsWith('"')) {
        const decryptedText = await decryptData(JSON.parse(text));
        try {
            return { value: JSON.parse(decryptedText), readable: false };
        } catch (parseError) {
            throw new Error(
                "Cannot parse synced data. Your vault might be locked or the master key does not match.",
                { cause: parseError },
            );
        }
    }
    return { value: JSON.parse(text), readable: true };
};

const encodeVaultJson = async (plainJson: string): Promise<string> => {
    const encrypted = await encryptData(plainJson);
    return encrypted && encrypted !== plainJson ? JSON.stringify(encrypted) : plainJson;
};

/**
 * Configure lazy on-demand R2 image blob fetching whenever an active cloud space
 * note displays an image that is not yet cached locally.
 */
export const configureCfVaultImageFetcher = (space: VaultSpace | null): void => {
    if (!space) {
        registerCloudImageFetcher(null);
        return;
    }
    registerCloudImageFetcher(async (path: string): Promise<string | null> => {
        const blobId = blobIdFromImagePath(path);
        if (!blobId || getStoredActiveSpace() !== space) return null;
        const res = await fetch(blobEndpoint(space, blobId), {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "X-Vault-Space": space },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (res.status === 404) {
            // If an R2 blob was deleted/missing remotely, invalidate any stale local upload marker
            // so a device holding the local image can re-upload it on the next sync.
            const metaKey = uploadedBlobsMetaKey(space);
            void idbGetMeta<Record<string, string>>(metaKey).then((map) => {
                if (map && path in map) {
                    const updated = { ...map };
                    delete updated[path];
                    return idbSetMeta(metaKey, updated);
                }
            }).catch(() => {});
            return null;
        }
        if (!res.ok) throw await readHttpError(res);
        const rawText = await res.text();
        if (!rawText) return null;
        const parsed = JSON.parse(rawText) as { enc?: unknown; data?: unknown } | string;
        if (typeof parsed === "string") {
            const plain = await decryptData(parsed);
            if (isEncryptionEnabled() && plain === parsed) {
                throw new Error("Image blob could not be decrypted");
            }
            return plain;
        }
        if (!parsed || typeof parsed !== "object" || typeof parsed.data !== "string") {
            return null;
        }
        if (parsed.enc) {
            const plain = await decryptData(parsed.data);
            if (plain === parsed.data) {
                throw new Error("Image blob could not be decrypted");
            }
            return plain;
        }
        return parsed.data;
    });
};

const normalizeStrongEtag = (raw: string | null): string | null => {
    if (!raw) return null;
    const stripped = raw.trim().replace(/^W\//i, "");
    return stripped || null;
};

const readResponseEtag = (res: Response): string | null =>
    normalizeStrongEtag(res.headers.get("x-vault-etag") ?? res.headers.get("etag"));

const getFile = async (
    space: VaultSpace,
    fileName: string,
    sessionSignal?: AbortSignal,
): Promise<{ text: string; etag: string | null } | null> => {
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
        signal: buildRequestSignal(REQUEST_TIMEOUT_MS, sessionSignal),
    });
    if (res.status === 304 && cached) {
        return { text: cached.text, etag: cached.etag };
    }
    if (res.status === 404) {
        etagFileCache.delete(cacheKey);
        return null;
    }
    if (!res.ok) throw await readHttpError(res);
    const text = await res.text();
    if (sessionSignal?.aborted) {
        throw new CfVaultHttpError(409, "Active vault session changed during sync");
    }
    const etag = readResponseEtag(res);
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
    expectedEpoch?: number,
    sessionSignal?: AbortSignal,
): Promise<void> => {
    // Verify the browser's active user and space haven't changed since this sync started
    assertSameSession(space, expectedUserId, expectedEpoch);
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
        signal: buildRequestSignal(REQUEST_TIMEOUT_MS, sessionSignal),
    });
    if (res.status === 412) {
        etagFileCache.delete(`${space}:${fileName}`);
        throw new CfVaultPreconditionError();
    }
    if (!res.ok) throw await readHttpError(res);
    const newEtag = readResponseEtag(res);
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
    expectedEpoch?: number,
    sessionSignal?: AbortSignal,
): Promise<void> => {
    assertSameSession(space, expectedUserId, expectedEpoch);
    const headers: Record<string, string> = {
        "X-Vault-User-Id": expectedUserId,
        "X-Vault-Space": space,
        ...(existingEtag ? { "If-Match": existingEtag } : {}),
    };
    const res = await fetch(fileEndpoint(space, fileName), {
        method: "DELETE",
        credentials: "same-origin",
        headers,
        signal: buildRequestSignal(REQUEST_TIMEOUT_MS, sessionSignal),
    });
    if (res.status === 404) {
        etagFileCache.delete(`${space}:${fileName}`);
        return;
    }
    if (res.status === 412) {
        etagFileCache.delete(`${space}:${fileName}`);
        throw new CfVaultPreconditionError();
    }
    if (!res.ok) throw await readHttpError(res);
    etagFileCache.delete(`${space}:${fileName}`);
};

interface CachedShard {
    hash: string;
    encTag: string;
    notes: Note[];
}

const uploadedBlobsMetaKey = (space: VaultSpace): string => `uploadedBlobs:${space}`;
const shardCacheMetaKey = (space: VaultSpace, bucket: string): string => `shard:${space}:${bucket}`;

const uploadMissingSpaceImages = async (
    space: VaultSpace,
    data: SyncData,
    expectedUserId: string,
    expectedEpoch?: number,
    sessionSignal?: AbortSignal,
): Promise<void> => {
    const uniquePaths = new Set<string>();
    for (const note of data.notes) {
        if (!note.images) continue;
        for (const p of note.images) {
            if (blobIdFromImagePath(p)) uniquePaths.add(p);
        }
    }
    if (uniquePaths.size === 0) return;

    const encTag = currentEncryptionTag();
    const uploadedMap = (await idbGetMeta<Record<string, string>>(uploadedBlobsMetaKey(space))) ?? {};
    const missingPaths = Array.from(uniquePaths).filter((p) => uploadedMap[p] !== encTag);
    if (missingPaths.length === 0) return;

    let changed = false;
    await mapLimit(missingPaths, 4, async (path) => {
        assertSameSession(space, expectedUserId, expectedEpoch);
        const blobId = blobIdFromImagePath(path);
        if (!blobId) return;
        let plainBase64: string;
        try {
            plainBase64 = await readImageBase64(path);
        } catch {
            // Image may belong to another device and hasn't been lazily fetched locally yet;
            // keep its path untouched so we never clear remote image references.
            return;
        }
        const encryptedMode = isEncryptionEnabled();
        const body = encryptedMode
            ? JSON.stringify({ v: 1, enc: true, data: await encryptData(plainBase64) })
            : JSON.stringify({ v: 1, enc: false, data: plainBase64 });
        assertSameSession(space, expectedUserId, expectedEpoch);
        const res = await fetch(blobEndpoint(space, blobId), {
            method: "PUT",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json; charset=utf-8",
                "X-Vault-User-Id": expectedUserId,
                "X-Vault-Space": space,
            },
            body,
            signal: buildRequestSignal(REQUEST_TIMEOUT_MS, sessionSignal),
        });
        if (!res.ok) throw await readHttpError(res);
        uploadedMap[path] = encTag;
        changed = true;
    });

    if (changed) {
        await idbSetMeta(uploadedBlobsMetaKey(space), uploadedMap);
    }
};

const downloadNotes = async (space: VaultSpace, sessionSignal?: AbortSignal): Promise<RemoteNotes> => {
    const manifestFile = await getFile(space, MANIFEST_FILE_NAME, sessionSignal);
    if (manifestFile) {
        const { value: manifestRaw, readable } = await decodeVaultJson(manifestFile.text);
        if (!manifestRaw) {
            return { data: emptySyncData(), readable, exists: true, etag: manifestFile.etag, sharded: true };
        }
        const manifest = parseManifestPayload(manifestRaw);
        const encTag = readable ? "plain" : currentEncryptionTag();
        const nonEmptyBuckets = SHARD_BUCKETS.filter((b) => (manifest.shards[b]?.count ?? 0) > 0);
        const cachedShards = await Promise.all(
            nonEmptyBuckets.map((b) => idbGetMeta<CachedShard>(shardCacheMetaKey(space, b))),
        );

        const bucketsToFetch: string[] = [];
        const notesByBucket = new Map<string, Note[]>();
        let anyEncryptedShard = !readable;
        nonEmptyBuckets.forEach((b, idx) => {
            const remoteMeta = manifest.shards[b];
            const cached = cachedShards[idx];
            if (
                cached &&
                cached.hash === remoteMeta.hash &&
                cached.encTag === encTag &&
                verifyShardIntegrity(cached.notes, remoteMeta)
            ) {
                notesByBucket.set(b, cached.notes);
                if (cached.encTag !== "plain") {
                    anyEncryptedShard = true;
                }
            } else {
                bucketsToFetch.push(b);
            }
        });

        await mapLimit(bucketsToFetch, 4, async (bucket) => {
            const remoteMeta = manifest.shards[bucket];
            const hashedName = shardFileName(bucket, remoteMeta.hash);
            const chunkFile =
                (await getFile(space, hashedName, sessionSignal)) ??
                (await getFile(space, shardFileName(bucket), sessionSignal));
            if (!chunkFile) {
                throw new Error(`Missing cloud vault shard ${hashedName}`);
            }
            const { value: chunkRaw, readable: chunkReadable } = await decodeVaultJson(chunkFile.text);
            if (!chunkReadable) {
                anyEncryptedShard = true;
            }
            const shardNotes = parseShardPayload(chunkRaw);
            if (!verifyShardIntegrity(shardNotes, remoteMeta)) {
                throw new Error(`Cloud vault shard ${bucket} failed integrity verification`);
            }
            notesByBucket.set(bucket, shardNotes);
            await idbSetMeta<CachedShard>(shardCacheMetaKey(space, bucket), {
                hash: remoteMeta.hash,
                encTag: chunkReadable ? "plain" : currentEncryptionTag(),
                notes: shardNotes,
            });
        });

        const allNotes: Note[] = [];
        for (const bucket of nonEmptyBuckets) {
            const chunkNotes = notesByBucket.get(bucket);
            if (chunkNotes) allNotes.push(...chunkNotes);
        }
        if (allNotes.length !== manifest.noteCount) {
            throw new Error(
                `Cloud vault manifest count mismatch (${allNotes.length} vs ${manifest.noteCount})`,
            );
        }

        return {
            data: {
                notes: allNotes,
                customTags: manifest.customTags,
                tombstones: manifest.tombstones,
                ...(manifest.tombstonesPrunedBefore !== undefined
                    ? { tombstonesPrunedBefore: manifest.tombstonesPrunedBefore }
                    : {}),
                tagChanges: manifest.tagChanges,
                formatVersion: manifest.formatVersion,
            },
            readable,
            exists: true,
            etag: manifestFile.etag,
            sharded: true,
            remoteShards: manifest.shards,
            hasEncryptedShards: anyEncryptedShard,
        };
    }

    const file = await getFile(space, NOTES_FILE_NAME, sessionSignal);
    if (!file) {
        return { data: emptySyncData(), readable: false, exists: false, etag: null, sharded: false };
    }
    const { value: result, readable } = await decodeVaultJson(file.text);
    if (!result) {
        return { data: emptySyncData(), readable, exists: true, etag: file.etag, sharded: false };
    }
    return {
        data: await parseSyncData(result),
        readable,
        exists: true,
        etag: file.etag,
        sharded: false,
    };
};

const uploadNotes = async (
    space: VaultSpace,
    data: SyncData,
    expectedUserId: string,
    basedOn?: RemoteNotes,
    expectedEpoch?: number,
    sessionSignal?: AbortSignal,
): Promise<void> => {
    await uploadMissingSpaceImages(space, data, expectedUserId, expectedEpoch, sessionSignal);

    const useSharded = Boolean(basedOn?.sharded) || data.notes.length >= SHARD_NOTE_THRESHOLD;
    if (!useSharded) {
        const fileContent = await encodeVaultJson(serializeLeanSyncData(data));
        const headers: Record<string, string> = {};
        if (basedOn?.exists && basedOn.etag) headers["If-Match"] = basedOn.etag;
        else if (basedOn && !basedOn.exists) headers["If-None-Match"] = "*";
        await putFile(space, NOTES_FILE_NAME, fileContent, expectedUserId, headers, expectedEpoch, sessionSignal);
        return;
    }

    const partitioned = partitionNotesByShard(data.notes);
    // `basedOn.readable` is true only when `notes_manifest.json` was unencrypted plaintext JSON.
    // Force full shard re-upload on either encryption-on OR encryption-off transition.
    const remoteEncrypted = basedOn?.exists ? (!basedOn.readable || Boolean(basedOn.hasEncryptedShards)) : false;
    const forceAllShards =
        !basedOn?.sharded ||
        Boolean(basedOn.exists && remoteEncrypted !== isEncryptionEnabled());
    const changedBuckets = forceAllShards
        ? SHARD_BUCKETS.filter((b) => (partitioned.get(b)?.notes.length ?? 0) > 0)
        : computeChangedShardBuckets(partitioned, basedOn?.remoteShards);

    const encTag = currentEncryptionTag();
    await mapLimit(changedBuckets, 4, async (bucket) => {
        const shard = partitioned.get(bucket)!;
        const encoded = await encodeVaultJson(shard.serializedPlain);
        // Content-addressed immutable shard file prevents concurrent syncs from
        // corrupting another writer's already-published manifest hash reference.
        await putFile(
            space,
            shardFileName(bucket, shard.hash),
            encoded,
            expectedUserId,
            undefined,
            expectedEpoch,
            sessionSignal,
        );
        await idbSetMeta<CachedShard>(shardCacheMetaKey(space, bucket), {
            hash: shard.hash,
            encTag,
            notes: shard.notes,
        });
    });

    const manifest = buildManifestPayload(data, partitioned);
    const manifestContent = await encodeVaultJson(JSON.stringify(manifest));
    const manifestHeaders: Record<string, string> = basedOn?.sharded && basedOn.etag
        ? { "If-Match": basedOn.etag }
        : { "If-None-Match": "*" };
    await putFile(space, MANIFEST_FILE_NAME, manifestContent, expectedUserId, manifestHeaders, expectedEpoch, sessionSignal);
};

const uploadMasterKey = async (
    space: VaultSpace,
    payload: string,
    expectedUserId: string,
    existingEtag: string | null,
    expectedEpoch?: number,
    sessionSignal?: AbortSignal,
): Promise<void> => {
    const headers: Record<string, string> = existingEtag
        ? { "If-Match": existingEtag }
        : { "If-None-Match": "*" };
    await putFile(space, ENCRYPTED_KEY_FILE_NAME, JSON.stringify(payload), expectedUserId, headers, expectedEpoch, sessionSignal);
};

const writeMasterKeyV2 = async (
    space: VaultSpace,
    payload: string | null,
    expectedUserId: string,
    existingEtag: string | null,
    expectedEpoch?: number,
    sessionSignal?: AbortSignal,
): Promise<void> => {
    if (payload === null) {
        // Never issue an unconditional DELETE; only delete when we hold the observed ETag.
        if (!existingEtag) return;
        await deleteFile(space, V2_KEY_FILE_NAME, expectedUserId, existingEtag, expectedEpoch, sessionSignal);
    } else {
        const headers: Record<string, string> = existingEtag
            ? { "If-Match": existingEtag }
            : { "If-None-Match": "*" };
        await putFile(space, V2_KEY_FILE_NAME, payload, expectedUserId, headers, expectedEpoch, sessionSignal);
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
    { masterKeyPayload, masterKeyV2, forceResolution, lastSyncStartedAt, sessionEpoch }: SyncNotesOptions,
    expectedUserId: string,
): Promise<SyncMergeResult> => {
    const expectedEpoch = sessionEpoch ?? getSyncSessionEpoch();
    const sessionSignal = getSyncSessionSignal(expectedEpoch);
    assertSameSession(space, expectedUserId, expectedEpoch);

    if (forceResolution === "local") {
        if (local.notes.length === 0) {
            throw new Error("Refusing to overwrite cloud with an empty local set");
        }
        for (let attempt = 1; ; attempt++) {
            const [remote, existingKey, existingV2] = await Promise.all([
                downloadNotes(space, sessionSignal),
                masterKeyPayload ? getFile(space, ENCRYPTED_KEY_FILE_NAME, sessionSignal) : Promise.resolve(null),
                masterKeyV2 !== undefined ? getFile(space, V2_KEY_FILE_NAME, sessionSignal) : Promise.resolve(null),
            ]);
            try {
                await uploadNotes(space, local, expectedUserId, remote, expectedEpoch, sessionSignal);
                if (masterKeyPayload) {
                    await uploadMasterKey(space, masterKeyPayload, expectedUserId, existingKey?.etag ?? null, expectedEpoch, sessionSignal);
                }
                if (masterKeyV2 !== undefined) {
                    await writeMasterKeyV2(space, masterKeyV2, expectedUserId, existingV2?.etag ?? null, expectedEpoch, sessionSignal);
                }
                assertSameSession(space, expectedUserId, expectedEpoch);
                return takeSide(local);
            } catch (e) {
                if (e instanceof CfVaultPreconditionError && attempt < MAX_SYNC_ATTEMPTS) {
                    assertSameSession(space, expectedUserId, expectedEpoch);
                    await backoffDelay(attempt);
                    assertSameSession(space, expectedUserId, expectedEpoch);
                    continue;
                }
                throw e;
            }
        }
    }

    if (forceResolution === "cloud") {
        const downloaded = await downloadNotes(space, sessionSignal);
        assertSameSession(space, expectedUserId, expectedEpoch);
        return takeSide(downloaded.data);
    }

    for (let attempt = 1; ; attempt++) {
        const [remote, existingKey, existingV2] = await Promise.all([
            downloadNotes(space, sessionSignal),
            masterKeyPayload ? getFile(space, ENCRYPTED_KEY_FILE_NAME, sessionSignal) : Promise.resolve(null),
            masterKeyV2 !== undefined ? getFile(space, V2_KEY_FILE_NAME, sessionSignal) : Promise.resolve(null),
        ]);
        const merged = mergeSyncData({
            local,
            remote: remote.data,
            lastSyncStartedAt,
            now: Date.now(),
            logTag: `[CF Vault ${space}]`,
        });

        try {
            assertSameSession(space, expectedUserId, expectedEpoch);
            if (!isCloudCopyCurrent(merged, remote) || (!remote.sharded && merged.notes.length >= SHARD_NOTE_THRESHOLD)) {
                await uploadNotes(space, merged, expectedUserId, remote, expectedEpoch, sessionSignal);
            }
            // Write master-key files only AFTER notes upload succeeds, using conditional ETag guards
            if (masterKeyPayload) {
                await uploadMasterKey(space, masterKeyPayload, expectedUserId, existingKey?.etag ?? null, expectedEpoch, sessionSignal);
            }
            if (masterKeyV2 !== undefined) {
                await writeMasterKeyV2(space, masterKeyV2, expectedUserId, existingV2?.etag ?? null, expectedEpoch, sessionSignal);
            }
            assertSameSession(space, expectedUserId, expectedEpoch);
            return { ...merged, remoteFormatVersion: remote.data.formatVersion };
        } catch (e) {
            if (e instanceof CfVaultPreconditionError && attempt < MAX_SYNC_ATTEMPTS) {
                assertSameSession(space, expectedUserId, expectedEpoch);
                await backoffDelay(attempt);
                assertSameSession(space, expectedUserId, expectedEpoch);
                continue;
            }
            throw e;
        }
    }
};
