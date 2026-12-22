// Copyright (c) 2026. Licensed under AGPLv3.
// Multi-user isolated & family-shared vault sync API backed by Cloudflare R2.
//
// Spaces:
//   - "personal": strictly isolated per authenticated user -> users/{userId}/{file}
//   - "family":   shared emergency / family vault -> shared/family/{file}
//
// Security & Concurrency:
//   - Uses R2 native atomic conditional writes (`onlyIf: Headers`) for If-Match / If-None-Match (412).
//   - Always stores and serves fixed `application/json; charset=utf-8` (never echoes client Content-Type)
//     to prevent same-origin stored XSS.
//   - Enforces maximum upload body size (25 MiB).

import { getAuthenticatedUser } from "./auth.js";
import { isSameOriginRequest, jsonResponse, safeDecodeURIComponent, setSecurityHeaders } from "./crypto-utils.js";

export const ALLOWED_SPACES = new Set(["personal", "family"]);
const ALLOWED_FILES = new Set([
    "notes.json",
    "notes_manifest.json",
    "encrypted_master_key.json",
    "encrypted_master_key_v2.json",
]);
const CHUNK_FILE_RE = /^notes_chunk_[0-9a-f]{1,2}(?:_[0-9a-f]{8,32})?\.json$/;
const BLOB_ID_RE = /^img_[a-zA-Z0-9-]{4,80}$/;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MiB
const sharedDecoder = new TextDecoder();

/**
 * Cloudflare's edge compression (gzip/br on application/json) weakens strong R2
 * ETags to `W/"..."` on GET responses. Strip the weak prefix so R2's strong
 * `If-Match` precondition on PUT/DELETE succeeds without 412 loops.
 */
const normalizeStrongIfMatch = (headerValue) =>
    headerValue
        .split(",")
        .map((part) => {
            const stripped = part.trim().replace(/^W\//i, "");
            if (!stripped || stripped === "*") return stripped;
            const bare = stripped.replace(/^"+|"+$/g, "");
            return `"${bare}"`;
        })
        .filter(Boolean)
        .join(", ");

export const vaultKeyFor = (space, userId, fileName = "notes.json") =>
    space === "personal" ? `users/${userId}/${fileName}` : `shared/family/${fileName}`;

const vaultBlobKeyFor = (space, userId, blobId) =>
    space === "personal" ? `users/${userId}/blobs/${blobId}` : `shared/family/blobs/${blobId}`;

const isAllowedFile = (fileName) => ALLOWED_FILES.has(fileName) || CHUNK_FILE_RE.test(fileName);

const isKeyFile = (fileName) =>
    fileName === "encrypted_master_key.json" || fileName === "encrypted_master_key_v2.json";

const isValidNotesPayload = (parsed) => {
    if (typeof parsed === "string") return parsed.length > 0; // encrypted base64/JSON blob
    if (Array.isArray(parsed)) return true; // legacy array format
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.notes)) return true; // current formatVersion 1-4 or chunk
    return false;
};

const isValidManifestPayload = (parsed) => {
    if (typeof parsed === "string") return parsed.length > 0; // encrypted manifest blob
    return (
        parsed !== null &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        parsed.sharded === true &&
        parsed.shards !== null &&
        typeof parsed.shards === "object" &&
        !Array.isArray(parsed.shards)
    );
};

const isValidBlobPayload = (parsed) => {
    if (typeof parsed === "string") return parsed.length > 0;
    return (
        parsed !== null &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        typeof parsed.data === "string" &&
        parsed.data.length > 0
    );
};

const isValidKeyPayload = (parsed) => {
    if (typeof parsed === "string") return parsed.length > 0;
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
};

const isValidFilePayload = (fileName, parsed) => {
    if (isKeyFile(fileName)) return isValidKeyPayload(parsed);
    if (fileName === "notes_manifest.json") return isValidManifestPayload(parsed);
    return isValidNotesPayload(parsed);
};

export const handleVaultApi = async (request, env, url) => {
    if (!env.VAULT) {
        return jsonResponse({ error: "Vault storage (R2) is not configured." }, 503);
    }

    const method = request.method;
    if (method !== "GET" && method !== "HEAD" && !isSameOriginRequest(request, url)) {
        return jsonResponse({ error: "Cross-origin request rejected." }, 403);
    }

    const user = await getAuthenticatedUser(request, env, url);
    if (!user) {
        return jsonResponse({ error: "Authentication required." }, 401);
    }

    // Defense-in-depth against stale browser tabs writing after another tab switched users
    const expectedUserId = request.headers.get("x-vault-user-id");
    if (expectedUserId && expectedUserId !== user.id) {
        return jsonResponse({ error: "Active account changed in another tab. Please reload." }, 409);
    }

    // Expected path: /api/vault/:space/(files|blobs)/:target
    const match = url.pathname.match(/^\/api\/vault\/([^/]+)\/(files|blobs)\/([^/]+)$/);
    if (!match) {
        return jsonResponse({ error: "Not found." }, 404);
    }

    const space = safeDecodeURIComponent(match[1]);
    const resourceKind = match[2];
    const targetName = safeDecodeURIComponent(match[3]);

    const isBlobRoute = resourceKind === "blobs";
    if (
        !space ||
        !targetName ||
        !ALLOWED_SPACES.has(space) ||
        (isBlobRoute ? !BLOB_ID_RE.test(targetName) : !isAllowedFile(targetName))
    ) {
        return jsonResponse({ error: "Invalid vault space or file name." }, 400);
    }

    // Single-family invite-only vault: only active invited members/admins can access family space
    if (space === "family" && user.role !== "admin" && user.role !== "member") {
        return jsonResponse({ error: "Family vault access denied." }, 403);
    }

    // Defense-in-depth against stale browser tabs writing to the wrong space after a switch
    const expectedSpace = request.headers.get("x-vault-space");
    if (expectedSpace && expectedSpace !== space) {
        return jsonResponse({ error: "Active vault space changed in another tab. Please reload." }, 409);
    }

    const fileName = targetName;
    const key = isBlobRoute ? vaultBlobKeyFor(space, user.id, targetName) : vaultKeyFor(space, user.id, fileName);

    if (method === "GET" || method === "HEAD") {
        const obj = await env.VAULT.get(key);
        if (!obj || obj.customMetadata?.tombstone === "1") {
            if (obj?.body) await obj.body.cancel().catch(() => {});
            const headers = new Headers({ "Cache-Control": "no-store" });
            setSecurityHeaders(headers);
            return new Response(null, { status: 404, headers });
        }

        const normalizeEtag = (val) => (val ? val.replace(/^W\//i, "").replace(/^"+|"+$/g, "") : "");
        const ifNoneMatch = request.headers.get("if-none-match");
        if (
            ifNoneMatch &&
            obj.httpEtag &&
            normalizeEtag(ifNoneMatch) === normalizeEtag(obj.httpEtag)
        ) {
            if (obj.body) await obj.body.cancel().catch(() => {});
            const headers = new Headers({
                ETag: obj.httpEtag,
                ...(obj.httpEtag ? { "X-Vault-Etag": obj.httpEtag } : {}),
                "Cache-Control": "no-store",
            });
            setSecurityHeaders(headers);
            return new Response(null, { status: 304, headers });
        }

        // Always serve fixed application/json + nosniff (never trust stored/client Content-Type).
        // Use no-store because client IndexedDB/image caches handle reuse safely per space/account/key,
        // preventing stale ciphertext after key rotation or cross-account browser HTTP cache hits.
        const headers = new Headers({
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": "attachment",
            ETag: obj.httpEtag,
            ...(obj.httpEtag ? { "X-Vault-Etag": obj.httpEtag } : {}),
            "Cache-Control": "no-store",
        });
        setSecurityHeaders(headers);
        if (method === "HEAD" && obj.body) {
            await obj.body.cancel().catch(() => {});
        }
        return new Response(method === "HEAD" ? null : obj.body, {
            status: 200,
            headers,
        });
    }

    if (method === "PUT") {
        // Only admins may overwrite shared family encryption master-key files
        if (!isBlobRoute && space === "family" && isKeyFile(fileName) && user.role !== "admin") {
            return jsonResponse({ error: "Only administrators can modify shared family encryption keys." }, 403);
        }

        const contentLength = Number(request.headers.get("content-length") || 0);
        if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES) {
            return jsonResponse({ error: "Upload exceeds maximum allowed size (25 MB)." }, 413);
        }

        const body = await request.arrayBuffer();
        if (body.byteLength > MAX_UPLOAD_BYTES) {
            return jsonResponse({ error: "Upload exceeds maximum allowed size (25 MB)." }, 413);
        }

        if (body.byteLength === 0) {
            return jsonResponse({ error: "Vault file content cannot be empty." }, 400);
        }

        // Validate JSON syntax and expected vault payload shape before persisting to R2
        try {
            const text = sharedDecoder.decode(body);
            if (!text.trim()) {
                return jsonResponse({ error: "Vault file content cannot be empty." }, 400);
            }
            const parsed = JSON.parse(text);
            const valid = isBlobRoute ? isValidBlobPayload(parsed) : isValidFilePayload(fileName, parsed);
            if (!valid) {
                return jsonResponse({ error: "Invalid vault file payload structure." }, 400);
            }
        } catch {
            return jsonResponse({ error: "Vault file content must be valid JSON." }, 400);
        }

        // Atomic R2 conditional write using native `onlyIf` Headers
        const ifMatch = request.headers.get("if-match");
        const ifNoneMatch = request.headers.get("if-none-match");
        let onlyIf;
        if (ifMatch || ifNoneMatch) {
            const condHeaders = new Headers();
            if (ifMatch) condHeaders.set("if-match", normalizeStrongIfMatch(ifMatch));
            if (ifNoneMatch) condHeaders.set("if-none-match", ifNoneMatch);
            onlyIf = condHeaders;
        }

        const putOpts = {
            httpMetadata: {
                contentType: "application/json; charset=utf-8",
            },
            customMetadata: {
                updatedBy: user.id,
                space,
            },
        };

        let putResult = await env.VAULT.put(key, body, {
            ...(onlyIf ? { onlyIf } : {}),
            ...putOpts,
        });

        // If `If-None-Match: *` hit a tombstone left by an atomic conditional DELETE,
        // atomically replace that exact tombstone using `etagMatches` (still zero TOCTOU race).
        if (putResult === null && ifNoneMatch === "*" && !ifMatch) {
            const head = await env.VAULT.head(key);
            if (head && head.customMetadata?.tombstone === "1") {
                putResult = await env.VAULT.put(key, body, {
                    onlyIf: { etagMatches: head.httpEtag },
                    ...putOpts,
                });
            }
        }

        if (putResult === null) {
            return jsonResponse({ error: "Precondition failed (412)." }, 412);
        }

        const headers = new Headers({
            "Cache-Control": "no-store",
            ...(putResult?.httpEtag
                ? { ETag: putResult.httpEtag, "X-Vault-Etag": putResult.httpEtag }
                : {}),
        });
        setSecurityHeaders(headers);
        return new Response(null, { status: 204, headers });
    }

    if (method === "DELETE") {
        // Only admins may delete shared family vault files or shared encryption keys
        if (space === "family" && user.role !== "admin") {
            return jsonResponse({ error: "Only administrators can delete shared family vault files." }, 403);
        }
        const ifMatch = request.headers.get("if-match");
        if (!ifMatch) {
            return jsonResponse({ error: "If-Match header is required to delete vault files." }, 428);
        }
        // R2 delete() does not accept `onlyIf`; replace atomically with a tombstone object
        // guarded by native R2 `onlyIf: Headers` so a concurrent newer write is never erased.
        const condHeaders = new Headers();
        condHeaders.set("if-match", normalizeStrongIfMatch(ifMatch));
        const tombResult = await env.VAULT.put(key, "{}", {
            onlyIf: condHeaders,
            httpMetadata: { contentType: "application/json; charset=utf-8" },
            customMetadata: {
                updatedBy: user.id,
                space,
                tombstone: "1",
            },
        });
        if (tombResult === null) {
            return jsonResponse({ error: "Precondition failed (412)." }, 412);
        }
        const headers = new Headers({ "Cache-Control": "no-store" });
        setSecurityHeaders(headers);
        return new Response(null, { status: 204, headers });
    }

    return jsonResponse({ error: "Method not allowed." }, 405);
};
