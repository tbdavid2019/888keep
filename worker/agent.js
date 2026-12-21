// Copyright (c) 2026. Licensed under AGPLv3.
// Personal Access Token (PAT) management & /api/agent/v1/* REST API for external personal LLMs.
//
// Security:
//   - Raw tokens (`888k_<random>`) are returned ONCE on creation and NEVER stored.
//   - Only SHA-256 hex hashes are persisted in D1 `api_tokens`.
//   - Scopes (`read` | `read,write`) and spaces (`personal` | `family` | `personal,family`)
//     are strictly enforced on every agent request.
//   - Mutations use atomic R2 `onlyIf` conditional writes with 412 retry.

import { getAuthenticatedUser } from "./auth.js";
import {
    isSameOriginRequest,
    jsonResponse,
    randomBase64Url,
    readBoundedJson,
    safeDecodeURIComponent,
    setSecurityHeaders,
    sha256Hex,
} from "./crypto-utils.js";
import { ALLOWED_SPACES, vaultKeyFor } from "./vault.js";

const ALLOWED_SCOPES = new Set(["read", "write"]);
const ALLOWED_COLORS = new Set([
    "default",
    "coral",
    "peach",
    "sand",
    "mint",
    "sage",
    "fog",
    "storm",
    "dusk",
    "blossom",
    "clay",
    "chalk",
]);
const MAX_AGENT_BODY_BYTES = 128 * 1024;
const MAX_TITLE_CHARS = 1000;
const MAX_CONTENT_CHARS = 20000;
const MAX_WRITE_RETRIES = 3;
const LAST_USED_THROTTLE_MS = 5 * 60 * 1000;
const CURRENT_FORMAT_VERSION = 3;

const AGENT_CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
};

const agentJson = (body, status = 200) => jsonResponse(body, status, AGENT_CORS_HEADERS);

const parseCsvSet = (raw, allowed) =>
    new Set(
        String(raw || "")
            .split(",")
            .map((s) => s.trim().toLowerCase())
            .filter((s) => allowed.has(s)),
    );

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const parseStrictInt = (raw) => {
    if (typeof raw === "number") return Number.isInteger(raw) ? raw : NaN;
    if (typeof raw === "string" && /^\d+$/.test(raw.trim())) return Number(raw.trim());
    return NaN;
};

const parseExpiresAt = (rawExpiresInDays, now) => {
    if (rawExpiresInDays === undefined || rawExpiresInDays === null || rawExpiresInDays === "") {
        return { ok: true, expiresAt: null };
    }
    const expiresInDays = parseStrictInt(rawExpiresInDays);
    if (expiresInDays === 0) {
        return { ok: true, expiresAt: null };
    }
    if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 3650) {
        return { ok: false, error: "expiresInDays must be an integer between 1 and 3650 (or 0 for no expiry)." };
    }
    return { ok: true, expiresAt: now + expiresInDays * DAY_MS };
};

/**
 * Authenticated session endpoints for managing personal LLM API tokens:
 *   GET    /api/auth/tokens
 *   POST   /api/auth/tokens
 *   POST   /api/auth/tokens/:id/rotate
 *   DELETE /api/auth/tokens/:id
 */
export const handleTokenManagement = async (request, env, url) => {
    if (!env.DB) return jsonResponse({ error: "Database not configured." }, 503);
    const method = request.method;
    if (method !== "GET" && method !== "HEAD" && !isSameOriginRequest(request, url)) {
        return jsonResponse({ error: "Cross-origin request rejected." }, 403);
    }

    const user = await getAuthenticatedUser(request, env, url);
    if (!user) return jsonResponse({ error: "Authentication required." }, 401);

    if (url.pathname === "/api/auth/tokens" && method === "GET") {
        const res = await env.DB.prepare(
            `SELECT id, name, token_prefix, scopes, spaces, expires_at, last_used_at, revoked_at, created_at
             FROM api_tokens
             WHERE user_id = ? AND revoked_at IS NULL
             ORDER BY created_at DESC`,
        )
            .bind(user.id)
            .all();
        return jsonResponse({
            tokens: (res.results || []).map((row) => ({
                id: row.id,
                name: row.name,
                tokenPrefix: row.token_prefix,
                scopes: Array.from(parseCsvSet(row.scopes, ALLOWED_SCOPES)),
                spaces: Array.from(parseCsvSet(row.spaces, ALLOWED_SPACES)),
                expiresAt: row.expires_at,
                lastUsedAt: row.last_used_at,
                createdAt: row.created_at,
            })),
        });
    }

    if (url.pathname === "/api/auth/tokens" && method === "POST") {
        let body = {};
        if (request.body && request.headers.get("content-length") !== "0") {
            const parsed = await readBoundedJson(request, MAX_AGENT_BODY_BYTES);
            if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
            body = parsed.data && typeof parsed.data === "object" ? parsed.data : {};
        }

        const name = typeof body.name === "string" ? body.name.trim().slice(0, 64) : "";
        if (!name) return jsonResponse({ error: "Token name is required." }, 400);

        const reqScopes = Array.isArray(body.scopes)
            ? body.scopes.map((s) => String(s).trim().toLowerCase()).filter((s) => ALLOWED_SCOPES.has(s))
            : ["read"];
        const scopeSet = new Set(["read", ...reqScopes]); // read is always included
        const scopesStr = Array.from(scopeSet).join(",");

        const reqSpaces = Array.isArray(body.spaces)
            ? body.spaces.map((s) => String(s).trim().toLowerCase()).filter((s) => ALLOWED_SPACES.has(s))
            : ["personal"];
        if (reqSpaces.length === 0) return jsonResponse({ error: "At least one authorized space is required." }, 400);
        const uniqueSpaces = Array.from(new Set(reqSpaces));
        const spacesStr = uniqueSpaces.join(",");

        const now = Date.now();
        const expiry = parseExpiresAt(body.expiresInDays, now);
        if (!expiry.ok) return jsonResponse({ error: expiry.error }, 400);

        const id = crypto.randomUUID();
        const rawToken = `888k_${randomBase64Url(32)}`;
        const tokenPrefix = rawToken.slice(0, 12);
        const tokenHash = await sha256Hex(rawToken);

        await env.DB.prepare(
            `INSERT INTO api_tokens (id, user_id, name, token_hash, token_prefix, scopes, spaces, expires_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
            .bind(id, user.id, name, tokenHash, tokenPrefix, scopesStr, spacesStr, expiry.expiresAt, now)
            .run();

        return jsonResponse({
            ok: true,
            token: rawToken, // Shown ONCE
            info: {
                id,
                name,
                tokenPrefix,
                scopes: Array.from(scopeSet),
                spaces: uniqueSpaces,
                expiresAt: expiry.expiresAt,
                lastUsedAt: null,
                createdAt: now,
            },
        }, 201);
    }

    const rotateMatch = url.pathname.match(/^\/api\/auth\/tokens\/([^/]+)\/rotate$/);
    if (rotateMatch && method === "POST") {
        const tokenId = safeDecodeURIComponent(rotateMatch[1]);
        if (!tokenId) return jsonResponse({ error: "Invalid token ID." }, 400);

        let body = {};
        if (request.body && request.headers.get("content-length") !== "0") {
            const parsed = await readBoundedJson(request, MAX_AGENT_BODY_BYTES);
            if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
            body = parsed.data && typeof parsed.data === "object" ? parsed.data : {};
        }

        let graceHours = 0;
        if (body.graceHours !== undefined && body.graceHours !== null && body.graceHours !== "") {
            graceHours = parseStrictInt(body.graceHours);
            if (!Number.isInteger(graceHours) || graceHours < 0 || graceHours > 168) {
                return jsonResponse({ error: "graceHours must be an integer between 0 and 168." }, 400);
            }
        }

        const existing = await env.DB.prepare(
            `SELECT id, user_id, name, scopes, spaces, expires_at, created_at, revoked_at
             FROM api_tokens
             WHERE id = ? AND user_id = ?`,
        )
            .bind(tokenId, user.id)
            .first();

        if (!existing || existing.revoked_at !== null) {
            return jsonResponse({ error: "Active token not found." }, 404);
        }

        const now = Date.now();
        const origExpiresAt = existing.expires_at !== null ? Number(existing.expires_at) : null;
        const isAlreadyExpired = origExpiresAt !== null && origExpiresAt <= now;

        if (isAlreadyExpired && body.expiresInDays === undefined) {
            return jsonResponse(
                { error: "Expired token cannot preserve previous expiry; specify expiresInDays explicitly." },
                409,
            );
        }

        let nextExpiresAt = null;
        if (body.expiresInDays !== undefined) {
            const expiry = parseExpiresAt(body.expiresInDays, now);
            if (!expiry.ok) return jsonResponse({ error: expiry.error }, 400);
            nextExpiresAt = expiry.expiresAt;
        } else {
            // Preserve the exact existing expiry timestamp (or null for no expiry)
            // so rotation never silently extends an active token's deadline.
            nextExpiresAt = origExpiresAt;
        }

        // Expired tokens are always immediately revoked on regeneration instead of granting grace.
        const effectiveGraceHours = isAlreadyExpired ? 0 : graceHours;
        const newId = crypto.randomUUID();
        const rawToken = `888k_${randomBase64Url(32)}`;
        const tokenPrefix = rawToken.slice(0, 12);
        const tokenHash = await sha256Hex(rawToken);

        let graceExpiresAt = null;
        let retireOldStmt;
        let insertNewStmt;
        if (effectiveGraceHours === 0) {
            retireOldStmt = env.DB.prepare(
                `UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`,
            ).bind(now, existing.id, user.id);
            insertNewStmt = env.DB.prepare(
                `INSERT INTO api_tokens (id, user_id, name, token_hash, token_prefix, scopes, spaces, expires_at, created_at)
                 SELECT ?, user_id, name, ?, ?, scopes, spaces, ?, ?
                 FROM api_tokens
                 WHERE id = ? AND user_id = ? AND revoked_at = ?`,
            ).bind(newId, tokenHash, tokenPrefix, nextExpiresAt, now, existing.id, user.id, now);
        } else {
            // Sub-second random offset creates a unique compare-and-swap value so two
            // concurrent grace rotations can never both succeed on the same source row.
            const subSecondJitter = (crypto.getRandomValues(new Uint32Array(1))[0] % 997) + 1;
            const candidateGrace = now + effectiveGraceHours * HOUR_MS - subSecondJitter;
            const cappedGrace = origExpiresAt !== null ? Math.min(origExpiresAt, candidateGrace) : candidateGrace;
            graceExpiresAt = cappedGrace === origExpiresAt ? cappedGrace - 1 : cappedGrace;

            retireOldStmt = env.DB.prepare(
                `UPDATE api_tokens
                 SET expires_at = ?
                 WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at IS ?`,
            ).bind(graceExpiresAt, existing.id, user.id, existing.expires_at);
            insertNewStmt = env.DB.prepare(
                `INSERT INTO api_tokens (id, user_id, name, token_hash, token_prefix, scopes, spaces, expires_at, created_at)
                 SELECT ?, user_id, name, ?, ?, scopes, spaces, ?, ?
                 FROM api_tokens
                 WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at = ?`,
            ).bind(newId, tokenHash, tokenPrefix, nextExpiresAt, now, existing.id, user.id, graceExpiresAt);
        }

        const batchRes = await env.DB.batch([retireOldStmt, insertNewStmt]);
        const retired = Number(batchRes?.[0]?.meta?.changes || 0) === 1;
        const inserted = Number(batchRes?.[1]?.meta?.changes || 0) === 1;
        if (!retired || !inserted) {
            await env.DB.prepare(`DELETE FROM api_tokens WHERE id = ?`).bind(newId).run().catch(() => {});
            return jsonResponse({ error: "Token could not be rotated (already revoked or rotated)." }, 409);
        }

        return jsonResponse({
            ok: true,
            token: rawToken, // Shown ONCE
            rotatedFromId: existing.id,
            graceExpiresAt,
            info: {
                id: newId,
                name: existing.name,
                tokenPrefix,
                scopes: Array.from(parseCsvSet(existing.scopes, ALLOWED_SCOPES)),
                spaces: Array.from(parseCsvSet(existing.spaces, ALLOWED_SPACES)),
                expiresAt: nextExpiresAt,
                lastUsedAt: null,
                createdAt: now,
            },
        }, 201);
    }

    if (url.pathname.startsWith("/api/auth/tokens/") && method === "DELETE") {
        const tokenId = safeDecodeURIComponent(url.pathname.slice("/api/auth/tokens/".length));
        if (!tokenId || tokenId.includes("/")) return jsonResponse({ error: "Invalid token ID." }, 400);
        const existing = await env.DB.prepare(`SELECT id, user_id FROM api_tokens WHERE id = ?`)
            .bind(tokenId)
            .first();
        if (!existing || existing.user_id !== user.id) {
            return jsonResponse({ error: "Token not found." }, 404);
        }
        await env.DB.prepare(`UPDATE api_tokens SET revoked_at = ? WHERE id = ?`)
            .bind(Date.now(), tokenId)
            .run();
        return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: "Not found." }, 404);
};

const authenticateBearerToken = async (request, env, ctx) => {
    const authHeader = request.headers.get("authorization") || "";
    const match = authHeader.match(/^Bearer\s+([A-Za-z0-9_-]+)$/i);
    if (!match) return null;

    const rawToken = match[1];
    // Prefix check is strictly case-sensitive
    if (!rawToken.startsWith("888k_")) return null;

    const tokenHash = await sha256Hex(rawToken);
    const now = Date.now();

    const row = await env.DB.prepare(
        `SELECT t.id AS token_id, t.name AS token_name, t.scopes, t.spaces, t.expires_at, t.last_used_at, t.revoked_at,
                u.id AS user_id, u.email, u.display_name, u.role, u.status
         FROM api_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ?`,
    )
        .bind(tokenHash)
        .first();

    if (!row || row.revoked_at !== null || row.status !== "active") return null;
    if (row.expires_at !== null && Number(row.expires_at) <= now) return null;

    // Throttle last_used_at updates to reduce D1 write contention & latency
    if (!row.last_used_at || now - Number(row.last_used_at) > LAST_USED_THROTTLE_MS) {
        const updatePromise = env.DB.prepare(`UPDATE api_tokens SET last_used_at = ? WHERE id = ?`)
            .bind(now, row.token_id)
            .run()
            .catch(() => {});
        if (ctx && typeof ctx.waitUntil === "function") {
            ctx.waitUntil(updatePromise);
        }
    }

    return {
        tokenId: row.token_id,
        tokenName: row.token_name,
        userId: row.user_id,
        displayName: row.display_name,
        role: row.role,
        scopes: parseCsvSet(row.scopes, ALLOWED_SCOPES),
        spaces: parseCsvSet(row.spaces, ALLOWED_SPACES),
    };
};

const emptySpacePayload = () => ({
    notes: [],
    customTags: [],
    formatVersion: CURRENT_FORMAT_VERSION,
    tombstones: [],
    tagChanges: [],
});

const readSpaceNotes = async (env, space, userId) => {
    const key = vaultKeyFor(space, userId, "notes.json");
    const obj = await env.VAULT.get(key);
    if (!obj || obj.customMetadata?.tombstone === "1") {
        return { key, exists: false, etag: obj?.httpEtag || null, payload: emptySpacePayload() };
    }
    const text = (await obj.text()).trim();
    if (!text) {
        return { key, exists: true, etag: obj.httpEtag, payload: emptySpacePayload() };
    }
    if (text.startsWith('"')) {
        return { encrypted: true, key, exists: true, etag: obj.httpEtag };
    }
    let parsed;
    try {
        parsed = JSON.parse(text);
    } catch {
        return { corrupted: true, key, exists: true, etag: obj.httpEtag };
    }
    const notes = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.notes) ? parsed.notes : [];
    const payload = Array.isArray(parsed)
        ? { ...emptySpacePayload(), notes }
        : {
              ...parsed,
              notes,
              formatVersion: Math.max(Number(parsed.formatVersion) || CURRENT_FORMAT_VERSION, CURRENT_FORMAT_VERSION),
              tagChanges: Array.isArray(parsed.tagChanges) ? parsed.tagChanges : [],
              tombstones: Array.isArray(parsed.tombstones) ? parsed.tombstones : [],
              customTags: Array.isArray(parsed.customTags) ? parsed.customTags : [],
          };
    return { key, exists: true, etag: obj.httpEtag, payload };
};

const mutateSpaceNotes = async (env, space, auth, mutator) => {
    for (let attempt = 1; attempt <= MAX_WRITE_RETRIES; attempt++) {
        const state = await readSpaceNotes(env, space, auth.userId);
        if (state.encrypted) {
            return {
                ok: false,
                status: 409,
                error: "This space uses client-side E2EE (PIN) and cannot be modified server-side.",
            };
        }
        if (state.corrupted) {
            return {
                ok: false,
                status: 500,
                error: "Stored vault JSON is corrupted and cannot be updated.",
            };
        }
        const mutation = mutator(state.payload);
        if (!mutation.ok) {
            return mutation;
        }
        const cond = new Headers();
        if (state.etag) cond.set("if-match", state.etag);
        else cond.set("if-none-match", "*");

        const putRes = await env.VAULT.put(state.key, JSON.stringify(mutation.payload), {
            onlyIf: cond,
            httpMetadata: { contentType: "application/json; charset=utf-8" },
            customMetadata: { updatedBy: auth.userId, space, agentTokenId: auth.tokenId },
        });
        if (putRes !== null) {
            return { ok: true, status: mutation.status || 200, note: mutation.note };
        }
    }
    return { ok: false, status: 409, error: "Concurrent modification conflict. Please retry." };
};

const normalizeTags = (input) => {
    if (!Array.isArray(input)) return [];
    return Array.from(
        new Set(
            input
                .map((t) => String(t).replace(/^#+/, "").trim())
                .filter((t) => t.length > 0 && t.length <= 40),
        ),
    ).slice(0, 20);
};

const sanitizeColor = (color) =>
    typeof color === "string" && ALLOWED_COLORS.has(color) ? color : "default";

const toPublicNote = (n, space) => ({
    id: n.id,
    space,
    title: n.title || "",
    content: n.content || "",
    type: n.type || "text",
    tags: Array.isArray(n.tags) ? n.tags : [],
    color: sanitizeColor(n.color),
    isPinned: Boolean(n.isPinned),
    isArchived: Boolean(n.isArchived),
    isDeleted: Boolean(n.isDeleted),
    createdAt: n.createdAt ?? null,
    updatedAt: n.updatedAt ?? null,
});

/**
 * REST API for authorized personal LLMs & agents: /api/agent/v1/*
 */
export const handleAgentApi = async (request, env, url, ctx) => {
    if (!env.DB || !env.VAULT) {
        return agentJson({ error: "Vault or database is not configured." }, 503);
    }

    if (request.method === "OPTIONS") {
        const headers = new Headers(AGENT_CORS_HEADERS);
        setSecurityHeaders(headers);
        return new Response(null, { status: 204, headers });
    }

    const auth = await authenticateBearerToken(request, env, ctx);
    if (!auth) {
        return agentJson({ error: "Valid Bearer token required (format: Authorization: Bearer 888k_...)." }, 401);
    }

    const method = request.method;
    const path = url.pathname;

    // GET /api/agent/v1/me
    if (path === "/api/agent/v1/me" && method === "GET") {
        return agentJson({
            user: { id: auth.userId, displayName: auth.displayName },
            token: {
                id: auth.tokenId,
                name: auth.tokenName,
                scopes: Array.from(auth.scopes),
                spaces: Array.from(auth.spaces),
            },
        });
    }

    const resolveSpace = (requested) => {
        const s = (requested || "personal").trim().toLowerCase();
        if (!ALLOWED_SPACES.has(s)) return { error: "Invalid space. Use 'personal' or 'family'.", status: 400 };
        if (!auth.spaces.has(s)) return { error: `This token is not authorized for space '${s}'.`, status: 403 };
        // Single-family invite-only vault: only active members/admins may access family space
        if (s === "family" && auth.role !== "admin" && auth.role !== "member") {
            return { error: "Family vault access denied.", status: 403 };
        }
        return { space: s };
    };

    // GET /api/agent/v1/tags
    if (path === "/api/agent/v1/tags" && method === "GET") {
        const sp = resolveSpace(url.searchParams.get("space"));
        if (sp.error) return agentJson({ error: sp.error }, sp.status);

        const state = await readSpaceNotes(env, sp.space, auth.userId);
        if (state.encrypted) {
            return agentJson({ error: "This space uses client-side E2EE (PIN) and cannot be read server-side." }, 409);
        }
        if (state.corrupted) {
            return agentJson({ error: "Stored vault JSON is corrupted." }, 500);
        }
        const tagSet = new Set(Array.isArray(state.payload.customTags) ? state.payload.customTags : []);
        for (const n of state.payload.notes) {
            if (n.isDeleted) continue;
            for (const t of Array.isArray(n.tags) ? n.tags : []) tagSet.add(t);
        }
        return agentJson({ space: sp.space, tags: Array.from(tagSet).sort() });
    }

    // GET /api/agent/v1/notes
    if (path === "/api/agent/v1/notes" && method === "GET") {
        const sp = resolveSpace(url.searchParams.get("space"));
        if (sp.error) return agentJson({ error: sp.error }, sp.status);

        const q = (url.searchParams.get("q") || "").trim().toLowerCase();
        const tag = (url.searchParams.get("tag") || "").trim();
        const includeArchived = ["true", "1"].includes((url.searchParams.get("includeArchived") || "").toLowerCase());
        const includeDeleted = ["true", "1"].includes((url.searchParams.get("includeDeleted") || "").toLowerCase());
        const rawLimit = Number(url.searchParams.get("limit"));
        const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 200) : 50;

        const state = await readSpaceNotes(env, sp.space, auth.userId);
        if (state.encrypted) {
            return agentJson({ error: "This space uses client-side E2EE (PIN) and cannot be read server-side." }, 409);
        }
        if (state.corrupted) {
            return agentJson({ error: "Stored vault JSON is corrupted." }, 500);
        }

        const filtered = state.payload.notes
            .filter((n) => (includeDeleted ? true : !n.isDeleted))
            .filter((n) => (includeArchived ? true : !n.isArchived))
            .filter((n) => (!tag ? true : Array.isArray(n.tags) && n.tags.includes(tag)))
            .filter((n) => {
                if (!q) return true;
                const hay = `${n.title || ""}\n${n.content || ""}\n${(n.tags || []).join(" ")}`.toLowerCase();
                return hay.includes(q);
            })
            .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
            .slice(0, limit)
            .map((n) => toPublicNote(n, sp.space));

        return agentJson({ space: sp.space, count: filtered.length, notes: filtered });
    }

    // POST /api/agent/v1/notes
    if (path === "/api/agent/v1/notes" && method === "POST") {
        if (!auth.scopes.has("write")) {
            return agentJson({ error: "This token is read-only (missing 'write' scope)." }, 403);
        }
        const parsed = await readBoundedJson(request, MAX_AGENT_BODY_BYTES);
        if (!parsed.ok) return agentJson({ error: parsed.error }, parsed.status);
        const body = parsed.data && typeof parsed.data === "object" ? parsed.data : {};

        const sp = resolveSpace(body.space);
        if (sp.error) return agentJson({ error: sp.error }, sp.status);

        const title = typeof body.title === "string" ? body.title.slice(0, MAX_TITLE_CHARS) : "";
        const content = typeof body.content === "string" ? body.content.slice(0, MAX_CONTENT_CHARS) : "";
        if (!title.trim() && !content.trim()) {
            return agentJson({ error: "Either 'title' or 'content' is required." }, 400);
        }
        if (body.color !== undefined && !ALLOWED_COLORS.has(body.color)) {
            return agentJson({ error: `Invalid color. Allowed: ${Array.from(ALLOWED_COLORS).join(", ")}.` }, 400);
        }

        const now = Date.now();
        const newNote = {
            id: crypto.randomUUID(),
            title,
            content,
            type: body.type === "list" ? "list" : "text",
            tags: normalizeTags(body.tags),
            color: sanitizeColor(body.color),
            isPinned: Boolean(body.isPinned),
            isArchived: false,
            isDeleted: false,
            images: [],
            createdAt: now,
            updatedAt: now,
        };

        const result = await mutateSpaceNotes(env, sp.space, auth, (payload) => ({
            ok: true,
            status: 201,
            note: newNote,
            payload: {
                ...payload,
                notes: [newNote, ...payload.notes],
            },
        }));
        if (!result.ok) return agentJson({ error: result.error }, result.status);
        return agentJson({ ok: true, note: toPublicNote(result.note, sp.space) }, 201);
    }

    // /api/agent/v1/notes/:id
    if (path.startsWith("/api/agent/v1/notes/")) {
        const noteId = safeDecodeURIComponent(path.slice("/api/agent/v1/notes/".length));
        if (!noteId || noteId.includes("/")) return agentJson({ error: "Invalid note ID." }, 400);

        if (method === "GET") {
            const sp = resolveSpace(url.searchParams.get("space"));
            if (sp.error) return agentJson({ error: sp.error }, sp.status);
            const state = await readSpaceNotes(env, sp.space, auth.userId);
            if (state.encrypted) {
                return agentJson({ error: "This space uses client-side E2EE (PIN) and cannot be read server-side." }, 409);
            }
            if (state.corrupted) {
                return agentJson({ error: "Stored vault JSON is corrupted." }, 500);
            }
            const found = state.payload.notes.find((n) => n.id === noteId);
            if (!found) return agentJson({ error: "Note not found." }, 404);
            return agentJson({ note: toPublicNote(found, sp.space) });
        }

        if (method === "PATCH" || method === "DELETE") {
            if (!auth.scopes.has("write")) {
                return agentJson({ error: "This token is read-only (missing 'write' scope)." }, 403);
            }
            let body = {};
            if (method === "PATCH") {
                const parsed = await readBoundedJson(request, MAX_AGENT_BODY_BYTES);
                if (!parsed.ok) return agentJson({ error: parsed.error }, parsed.status);
                body = parsed.data && typeof parsed.data === "object" ? parsed.data : {};
                if (body.color !== undefined && !ALLOWED_COLORS.has(body.color)) {
                    return agentJson({ error: `Invalid color. Allowed: ${Array.from(ALLOWED_COLORS).join(", ")}.` }, 400);
                }
            }
            const sp = resolveSpace(body.space || url.searchParams.get("space"));
            if (sp.error) return agentJson({ error: sp.error }, sp.status);

            const result = await mutateSpaceNotes(env, sp.space, auth, (payload) => {
                const idx = payload.notes.findIndex((n) => n.id === noteId);
                if (idx === -1) return { ok: false, status: 404, error: "Note not found." };

                const existing = payload.notes[idx];
                const now = Date.now();
                let updated;
                if (method === "DELETE") {
                    updated = { ...existing, isDeleted: true, isPinned: false, deletedAt: now, updatedAt: now };
                } else {
                    if (existing.isDeleted) {
                        return { ok: false, status: 409, error: "Cannot edit a deleted note in Bin." };
                    }
                    const nextTitle = typeof body.title === "string" ? body.title.slice(0, MAX_TITLE_CHARS) : existing.title;
                    const nextContent = typeof body.content === "string" ? body.content.slice(0, MAX_CONTENT_CHARS) : existing.content;
                    if (!String(nextTitle || "").trim() && !String(nextContent || "").trim()) {
                        return { ok: false, status: 400, error: "Note title and content cannot both be empty." };
                    }
                    updated = {
                        ...existing,
                        title: nextTitle,
                        content: nextContent,
                        ...(body.type === "list" || body.type === "text" ? { type: body.type } : {}),
                        ...(Array.isArray(body.tags) ? { tags: normalizeTags(body.tags) } : {}),
                        ...(typeof body.isPinned === "boolean" ? { isPinned: body.isPinned } : {}),
                        ...(typeof body.isArchived === "boolean" ? { isArchived: body.isArchived } : {}),
                        ...(body.color !== undefined ? { color: sanitizeColor(body.color) } : {}),
                        updatedAt: now,
                    };
                }

                const nextNotes = [...payload.notes];
                nextNotes[idx] = updated;
                return {
                    ok: true,
                    status: 200,
                    note: updated,
                    payload: { ...payload, notes: nextNotes },
                };
            });

            if (!result.ok) return agentJson({ error: result.error }, result.status);
            return agentJson({ ok: true, note: toPublicNote(result.note, sp.space) });
        }
    }

    return agentJson({ error: "Not found." }, 404);
};
