// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, expect, it, vi } from "vitest";

vi.mock("../../worker/auth.js", () => ({
    getAuthenticatedUser: async () => ({ id: "user-1", role: "admin" }),
}));

const { handleVaultApi } = await import("../../worker/vault.js");

function createMockR2() {
    const store = new Map<string, { body: string; httpEtag: string; customMetadata?: Record<string, string> }>();
    let seq = 0;

    return {
        async get(key: string) {
            const entry = store.get(key);
            if (!entry) return null;
            return {
                httpEtag: entry.httpEtag,
                customMetadata: entry.customMetadata,
                body: entry.body,
            };
        },
        async head(key: string) {
            const entry = store.get(key);
            if (!entry) return null;
            return {
                httpEtag: entry.httpEtag,
                customMetadata: entry.customMetadata,
            };
        },
        async put(
            key: string,
            value: ArrayBuffer | string,
            opts?: {
                onlyIf?: Headers | { etagMatches?: string };
                customMetadata?: Record<string, string>;
            },
        ) {
            const existing = store.get(key);
            const cond = opts?.onlyIf;
            if (cond instanceof Headers) {
                const ifMatch = cond.get("if-match");
                const ifNoneMatch = cond.get("if-none-match");
                if (ifMatch !== null) {
                    // Simulate R2 strong comparison: weak ETag `W/"..."` MUST fail R2's check.
                    if (!existing || ifMatch.startsWith("W/") || ifMatch !== existing.httpEtag) {
                        return null;
                    }
                }
                if (ifNoneMatch === "*" && existing) {
                    return null;
                }
            } else if (cond && "etagMatches" in cond && cond.etagMatches) {
                if (!existing || cond.etagMatches !== existing.httpEtag) {
                    return null;
                }
            }
            seq += 1;
            const body = typeof value === "string" ? value : new TextDecoder().decode(value);
            const httpEtag = `"etag-${seq}"`;
            store.set(key, { body, httpEtag, customMetadata: opts?.customMetadata });
            return { httpEtag };
        },
    };
}

describe("worker/vault.js ETag handling", () => {
    it("normalizes weak W/ If-Match ETags from Cloudflare edge compression on PUT and DELETE", async () => {
        const env = { VAULT: createMockR2() };
        const fileUrl = new URL("https://keep.david888.com/api/vault/personal/files/notes.json");

        // Initial create with If-None-Match: *
        const put1 = await handleVaultApi(
            new Request(fileUrl, {
                method: "PUT",
                headers: {
                    origin: "https://keep.david888.com",
                    "if-none-match": "*",
                    "x-vault-user-id": "user-1",
                    "x-vault-space": "personal",
                },
                body: JSON.stringify({ formatVersion: 4, notes: [], customTags: [], tombstones: [], tagChanges: [] }),
            }),
            env,
            fileUrl,
        );
        expect(put1.status).toBe(204);
        const strongEtag = put1.headers.get("x-vault-etag");
        expect(strongEtag).toBe('"etag-1"');

        // Client receives weak ETag W/"etag-1" from Cloudflare edge compression and sends it back in If-Match
        const weakEtag = `W/${strongEtag}`;
        const put2 = await handleVaultApi(
            new Request(fileUrl, {
                method: "PUT",
                headers: {
                    origin: "https://keep.david888.com",
                    "if-match": weakEtag,
                    "x-vault-user-id": "user-1",
                    "x-vault-space": "personal",
                },
                body: JSON.stringify({ formatVersion: 4, notes: [], customTags: ["PW"], tombstones: [], tagChanges: [] }),
            }),
            env,
            fileUrl,
        );
        expect(put2.status).toBe(204);
        const nextEtag = put2.headers.get("x-vault-etag");
        expect(nextEtag).toBe('"etag-2"');

        // DELETE with weak ETag W/"etag-2" also succeeds cleanly instead of 412
        const del = await handleVaultApi(
            new Request(fileUrl, {
                method: "DELETE",
                headers: {
                    origin: "https://keep.david888.com",
                    "if-match": `W/${nextEtag}`,
                    "x-vault-user-id": "user-1",
                    "x-vault-space": "personal",
                },
            }),
            env,
            fileUrl,
        );
        expect(del.status).toBe(204);
    });
});
