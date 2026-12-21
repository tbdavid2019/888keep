// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, it, expect } from "vitest";
import type { Note } from "@/types/note";
import {
    buildManifestPayload,
    computeChangedShardBuckets,
    parseManifestPayload,
    parseShardPayload,
    partitionNotesByShard,
    shardBucketForNoteId,
    shardFileName,
    verifyShardIntegrity,
} from "@/lib/cf-vault-sharding";

const makeNote = (id: string, content = "body", updatedAt = 1000): Note => ({
    id,
    title: `Title ${id}`,
    content,
    tags: ["work"],
    isPinned: false,
    isArchived: false,
    createdAt: 1000,
    updatedAt,
});

describe("cf-vault-sharding", () => {
    it("partitions notes deterministically across 16 hex buckets regardless of input order", () => {
        const notes = Array.from({ length: 120 }, (_, i) => makeNote(`note-${i}`));
        const forward = partitionNotesByShard(notes);
        const reversed = partitionNotesByShard([...notes].reverse());

        for (const [bucket, shard] of forward) {
            expect(shard.hash).toBe(reversed.get(bucket)?.hash);
            expect(shard.notes.map((n) => n.id)).toEqual(reversed.get(bucket)?.notes.map((n) => n.id));
        }
    });

    it("detects only the single changed shard when one note out of many is edited", () => {
        const notes = Array.from({ length: 300 }, (_, i) => makeNote(`id-${i}`));
        const initial = partitionNotesByShard(notes);
        const manifest = buildManifestPayload(
            { notes, customTags: ["work"], tombstones: [], tagChanges: [] },
            initial,
        );

        const edited = notes.map((n, i) => (i === 42 ? { ...n, content: "edited body", updatedAt: 2000 } : n));
        const next = partitionNotesByShard(edited);
        const changed = computeChangedShardBuckets(next, manifest.shards);

        expect(changed).toEqual([shardBucketForNoteId("id-42")]);
    });

    it("round-trips manifest and shard payloads and filters invalid image paths", () => {
        const notes = [
            { ...makeNote("a"), images: ["images/img_valid-1.jpg", "/etc/passwd"] },
        ];
        const partitioned = partitionNotesByShard(notes);
        const manifest = buildManifestPayload(
            { notes, customTags: ["work"], tombstones: [{ id: "old", deletedAt: 500 }], tagChanges: [] },
            partitioned,
        );

        const parsedManifest = parseManifestPayload(JSON.parse(JSON.stringify(manifest)));
        expect(parsedManifest.sharded).toBe(true);
        expect(parsedManifest.customTags).toEqual(["work"]);
        expect(parsedManifest.tombstones).toEqual([{ id: "old", deletedAt: 500 }]);

        const bucket = shardBucketForNoteId("a");
        const parsedChunk = parseShardPayload(JSON.parse(partitioned.get(bucket)!.serializedPlain));
        expect(parsedChunk).toHaveLength(1);
        expect(parsedChunk[0].images).toEqual(["images/img_valid-1.jpg"]);
        expect(shardFileName(bucket, parsedManifest.shards[bucket].hash)).toBe(
            `notes_chunk_${bucket}_${parsedManifest.shards[bucket].hash}.json`,
        );
        expect(verifyShardIntegrity(parsedChunk, parsedManifest.shards[bucket])).toBe(true);
        expect(verifyShardIntegrity([], parsedManifest.shards[bucket])).toBe(false);
        expect(
            verifyShardIntegrity(
                [{ ...parsedChunk[0], content: "tampered" }],
                parsedManifest.shards[bucket],
            ),
        ).toBe(false);
    });
});
