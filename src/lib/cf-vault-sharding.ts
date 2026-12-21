// Copyright (c) 2026. Licensed under AGPLv3.
// Deterministic 16-way sharding and incremental manifest helpers for large
// Cloudflare R2 vaults (200+ to 50,000+ notes) so single-note edits only upload
// one ~1/16 shard + manifest instead of rewriting the whole vault.

import type { Note, TagChange, Tombstone } from "@/types/note";
import { isValidImagePath } from "@/lib/image-storage";
import { sanitizePosition } from "@/lib/note-order";
import { normalizeTagChanges, normalizeTombstones } from "@/lib/tombstones";
import type { SyncData } from "@/lib/sync-merge";

export const SHARD_COUNT = 16;
export const SHARD_BUCKETS = Array.from({ length: SHARD_COUNT }, (_, i) => i.toString(16));
export const SHARD_NOTE_THRESHOLD = 200;
export const MANIFEST_FILE_NAME = "notes_manifest.json";
export const MANIFEST_FORMAT_VERSION = 4;

export const shardFileName = (bucket: string, hash?: string): string =>
    hash ? `notes_chunk_${bucket}_${hash}.json` : `notes_chunk_${bucket}.json`;

export interface ShardMeta {
    count: number;
    hash: string;
}

export interface NotesManifestPayload {
    formatVersion: number;
    sharded: true;
    noteCount: number;
    customTags: string[];
    tombstones: Tombstone[];
    tombstonesPrunedBefore?: number;
    tagChanges: TagChange[];
    shards: Record<string, ShardMeta>;
}

/** Deterministic FNV-1a 32-bit hash returning hex digest. */
export const fnv1aHex = (input: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
};

/** Dual-pass fast hash to minimize collision probability across note shards cleanly. */
export const hashStringPair = (input: string): string => {
    const h1 = fnv1aHex(input);
    const h2 = fnv1aHex(`${input.length}:${input}`);
    return `${h1}${h2}`;
};

/** Map any note id deterministically to bucket "0".."f". */
export const shardBucketForNoteId = (noteId: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < noteId.length; i++) {
        h ^= noteId.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return ((h >>> 0) % SHARD_COUNT).toString(16);
};

export const sanitizeSyncedNote = (raw: Note): Note => {
    const copy: Note = { ...raw };
    sanitizePosition(copy);
    if (copy.images !== undefined) {
        copy.images = Array.isArray(copy.images)
            ? (copy.images as unknown[]).filter(
                  (p): p is string => isValidImagePath(p) || (typeof p === "string" && p.startsWith("data:image/")),
              )
            : [];
    }
    return copy;
};

export interface PartitionedShard {
    bucket: string;
    notes: Note[];
    hash: string;
    serializedPlain: string;
}

/** Partition `notes` across 16 deterministic shards, canonically ordered per shard. */
export const partitionNotesByShard = (notes: Note[]): Map<string, PartitionedShard> => {
    const grouped = new Map<string, Note[]>();
    for (const bucket of SHARD_BUCKETS) {
        grouped.set(bucket, []);
    }
    for (const note of notes) {
        const bucket = shardBucketForNoteId(note.id);
        grouped.get(bucket)!.push(sanitizeSyncedNote(note));
    }

    const result = new Map<string, PartitionedShard>();
    for (const bucket of SHARD_BUCKETS) {
        const bucketNotes = grouped.get(bucket)!;
        bucketNotes.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        const serializedPlain = JSON.stringify({ notes: bucketNotes });
        result.set(bucket, {
            bucket,
            notes: bucketNotes,
            hash: bucketNotes.length === 0 ? "empty" : hashStringPair(serializedPlain),
            serializedPlain,
        });
    }
    return result;
};

/** Verify that a downloaded shard's note count and canonical content hash match the manifest metadata. */
export const verifyShardIntegrity = (notes: Note[], meta: ShardMeta): boolean => {
    if (notes.length !== meta.count) return false;
    if (notes.length === 0) return meta.hash === "empty";
    const sorted = notes.map(sanitizeSyncedNote).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const serializedPlain = JSON.stringify({ notes: sorted });
    return hashStringPair(serializedPlain) === meta.hash;
};

/** Parse raw decrypted manifest JSON safely into a `NotesManifestPayload`. */
export const parseManifestPayload = (raw: unknown): NotesManifestPayload => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("Invalid cloud manifest payload");
    }
    const obj = raw as Record<string, unknown>;
    const rawShards = obj.shards && typeof obj.shards === "object" && !Array.isArray(obj.shards)
        ? (obj.shards as Record<string, unknown>)
        : {};
    const shards: Record<string, ShardMeta> = {};
    for (const bucket of SHARD_BUCKETS) {
        const entry = rawShards[bucket];
        if (entry && typeof entry === "object" && !Array.isArray(entry)) {
            const e = entry as Record<string, unknown>;
            const count = typeof e.count === "number" && Number.isFinite(e.count) ? Math.max(0, Math.floor(e.count)) : 0;
            const hash = typeof e.hash === "string" && e.hash ? e.hash : "empty";
            if (count > 0) {
                shards[bucket] = { count, hash };
            }
        }
    }
    return {
        formatVersion: typeof obj.formatVersion === "number" && Number.isFinite(obj.formatVersion)
            ? obj.formatVersion
            : MANIFEST_FORMAT_VERSION,
        sharded: true,
        noteCount: typeof obj.noteCount === "number" && Number.isFinite(obj.noteCount) ? obj.noteCount : 0,
        customTags: Array.isArray(obj.customTags) ? obj.customTags.filter((t): t is string => typeof t === "string") : [],
        tombstones: normalizeTombstones(obj.tombstones),
        ...(typeof obj.tombstonesPrunedBefore === "number" && Number.isFinite(obj.tombstonesPrunedBefore)
            ? { tombstonesPrunedBefore: obj.tombstonesPrunedBefore }
            : {}),
        tagChanges: normalizeTagChanges(obj.tagChanges),
        shards,
    };
};

/** Parse raw decrypted shard chunk JSON cleanly into sanitized `Note[]`. */
export const parseShardPayload = (raw: unknown): Note[] => {
    if (Array.isArray(raw)) {
        return raw.map((n) => sanitizeSyncedNote(n as Note));
    }
    if (raw && typeof raw === "object" && "notes" in raw && Array.isArray((raw as { notes?: unknown }).notes)) {
        return ((raw as { notes: Note[] }).notes).map(sanitizeSyncedNote);
    }
    throw new Error("Invalid cloud shard payload");
};

/** Build a manifest object from SyncData + partitioned shards (omits empty shards cleanly). */
export const buildManifestPayload = (
    data: SyncData,
    partitioned: Map<string, PartitionedShard>,
): NotesManifestPayload => {
    const shards: Record<string, ShardMeta> = {};
    for (const [bucket, shard] of partitioned) {
        if (shard.notes.length > 0) {
            shards[bucket] = { count: shard.notes.length, hash: shard.hash };
        }
    }
    return {
        formatVersion: MANIFEST_FORMAT_VERSION,
        sharded: true,
        noteCount: data.notes.length,
        customTags: data.customTags,
        tombstones: data.tombstones,
        ...(data.tombstonesPrunedBefore !== undefined ? { tombstonesPrunedBefore: data.tombstonesPrunedBefore } : {}),
        tagChanges: data.tagChanges,
        shards,
    };
};

/** Return buckets whose serialized content changed compared against `remoteShards`. */
export const computeChangedShardBuckets = (
    partitioned: Map<string, PartitionedShard>,
    remoteShards?: Record<string, ShardMeta>,
): string[] => {
    const changed: string[] = [];
    for (const [bucket, shard] of partitioned) {
        const remote = remoteShards?.[bucket];
        if (shard.notes.length === 0) {
            // Empty shards don't need an upload; removing them from `shards` in manifest drops them logically.
            continue;
        }
        if (!remote || remote.hash !== shard.hash || remote.count !== shard.notes.length) {
            changed.push(bucket);
        }
    }
    return changed;
};

/** Serialize lean single-file `notes.json` (used for small R2 vaults with images already offloaded to blobs). */
export const serializeLeanSyncData = (data: SyncData): string =>
    JSON.stringify({
        formatVersion: MANIFEST_FORMAT_VERSION,
        notes: data.notes,
        customTags: data.customTags,
        tombstones: data.tombstones,
        tagChanges: data.tagChanges,
        ...(data.tombstonesPrunedBefore !== undefined ? { tombstonesPrunedBefore: data.tombstonesPrunedBefore } : {}),
    });
