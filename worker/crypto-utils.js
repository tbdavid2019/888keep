// Copyright (c) 2026. Licensed under AGPLv3.
// Cryptographic, encoding, cookie, and security helpers for the 888keep Worker.

export const SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
};

const sharedTextDecoder = new TextDecoder();
const sharedTextEncoder = new TextEncoder();

export const setSecurityHeaders = (headers) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        headers.set(name, value);
    }
};

export const jsonResponse = (body, status = 200, extraHeaders = {}) => {
    const headers = new Headers({
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        ...extraHeaders,
    });
    setSecurityHeaders(headers);
    return new Response(JSON.stringify(body), { status, headers });
};

export const textResponse = (body, status = 200, extraHeaders = {}) => {
    const headers = new Headers({
        "Content-Type": "text/plain; charset=utf-8",
        ...extraHeaders,
    });
    setSecurityHeaders(headers);
    return new Response(body, { status, headers });
};

/**
 * Read a JSON request body enforcing a streaming byte cap so oversized payloads
 * return 413 without buffering arbitrarily large streams into Worker memory.
 */
export const readBoundedJson = async (request, maxBytes) => {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        return { ok: false, status: 413, error: "Request body too large.", data: null };
    }
    if (!request.body) {
        return { ok: false, status: 400, error: "Invalid JSON.", data: null };
    }

    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
                await reader.cancel().catch(() => {});
                return { ok: false, status: 413, error: "Request body too large.", data: null };
            }
            chunks.push(value);
        }
    } catch {
        return { ok: false, status: 400, error: "Could not read request body.", data: null };
    } finally {
        try {
            reader.releaseLock();
        } catch {
            // Ignore
        }
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }

    try {
        const text = sharedTextDecoder.decode(merged);
        if (!text.trim()) {
            return { ok: false, status: 400, error: "Invalid JSON.", data: null };
        }
        return { ok: true, status: 200, error: null, data: JSON.parse(text) };
    } catch {
        return { ok: false, status: 400, error: "Invalid JSON.", data: null };
    }
};

export const bytesToBase64Url = (bytes) => {
    let binary = "";
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) {
        binary += String.fromCharCode(arr[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

export const base64UrlToBytes = (str) => {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
};

export const randomBase64Url = (byteLength = 32) => {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return bytesToBase64Url(bytes);
};

export const generateSixDigitOtp = () => {
    // Rejection sampling for uniform distribution in [0, 999999]
    const limit = 4294000000; // multiple of 1_000_000 below 2^32
    const buf = new Uint32Array(1);
    while (true) {
        crypto.getRandomValues(buf);
        if (buf[0] < limit) {
            return String(buf[0] % 1_000_000).padStart(6, "0");
        }
    }
};

export const sha256Hex = async (input) => {
    const data = typeof input === "string" ? sharedTextEncoder.encode(input) : input;
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
};

export const timingSafeEqual = (a, b) => {
    if (typeof a !== "string" || typeof b !== "string") return false;
    const aBytes = sharedTextEncoder.encode(a);
    const bBytes = sharedTextEncoder.encode(b);
    if (aBytes.length !== bBytes.length) return false;
    let diff = 0;
    for (let i = 0; i < aBytes.length; i++) {
        diff |= aBytes[i] ^ bBytes[i];
    }
    return diff === 0;
};

export const isLocalHost = (hostname) =>
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1";

const useSecureCookie = (url) => url.protocol === "https:" || !isLocalHost(url.hostname);

export const getSessionCookieName = (url) =>
    useSecureCookie(url) ? "__Host-888keep_session" : "888keep_session";

export const parseCookies = (cookieHeader) => {
    const out = {};
    if (!cookieHeader) return out;
    for (const part of cookieHeader.split(";")) {
        const idx = part.indexOf("=");
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        const val = part.slice(idx + 1).trim();
        if (!key) continue;
        try {
            out[key] = decodeURIComponent(val);
        } catch {
            // Ignore malformed percent-encoding instead of throwing URIError
        }
    }
    return out;
};

export const safeDecodeURIComponent = (value) => {
    try {
        return decodeURIComponent(value);
    } catch {
        return null;
    }
};

export const buildSessionCookie = (url, token, maxAgeSeconds = 30 * 24 * 60 * 60) => {
    const name = getSessionCookieName(url);
    const secure = useSecureCookie(url) ? "; Secure" : "";
    return `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
};

export const clearSessionCookie = (url) => {
    const name = getSessionCookieName(url);
    const secure = useSecureCookie(url) ? "; Secure" : "";
    return `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
};

export const normalizeEmail = (value) =>
    typeof value === "string" ? value.trim().toLowerCase() : "";

export const isValidEmail = (email) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;

/**
 * Resolve the effective RP ID and expected origins for WebAuthn.
 * On localhost/127.0.0.1, uses request hostname for local dev;
 * in production, uses configured RP_ID (e.g. keep.david888.com).
 */
export const resolveWebAuthnConfig = (env, url) => {
    const rpName = (env.RP_NAME || "888keep").trim();
    if (isLocalHost(url.hostname)) {
        return {
            rpName,
            rpID: url.hostname,
            expectedOrigins: [url.origin],
        };
    }
    const configuredRpId = (env.RP_ID || "").trim();
    // Allow workers.dev preview or configured custom domain to match cleanly
    const rpID =
        configuredRpId && (url.hostname === configuredRpId || url.hostname.endsWith(`.${configuredRpId}`))
            ? configuredRpId
            : url.hostname;
    const origins = new Set([url.origin]);
    if (env.APP_ORIGIN && typeof env.APP_ORIGIN === "string" && env.APP_ORIGIN.trim()) {
        const candidate = env.APP_ORIGIN.trim().replace(/\/+$/, "");
        try {
            const parsedOrigin = new URL(candidate);
            if (parsedOrigin.hostname === rpID || parsedOrigin.hostname.endsWith(`.${rpID}`)) {
                origins.add(parsedOrigin.origin);
            }
        } catch {
            // Ignore malformed APP_ORIGIN
        }
    }
    return {
        rpName,
        rpID,
        expectedOrigins: Array.from(origins),
    };
};

/**
 * Basic CSRF check for mutating API requests: reject cross-origin browser requests.
 */
export const isSameOriginRequest = (request, url) => {
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) {
        return false;
    }
    const fetchSite = request.headers.get("sec-fetch-site");
    if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
        return false;
    }
    return true;
};
