// Copyright (c) 2026. Licensed under AGPLv3.
// Passkey (WebAuthn), Email OTP, Session, and Family Invite API handlers.

import {
    generateAuthenticationOptions,
    generateRegistrationOptions,
    getDefaultSupportedAlgorithmIDs,
    verifyAuthenticationResponse,
    verifyRegistrationResponse,
} from "@simplewebauthn/server";
import {
    base64UrlToBytes,
    buildSessionCookie,
    bytesToBase64Url,
    clearSessionCookie,
    generateSixDigitOtp,
    getSessionCookieName,
    isSameOriginRequest,
    isValidEmail,
    jsonResponse,
    normalizeEmail,
    parseCookies,
    randomBase64Url,
    readBoundedJson,
    resolveWebAuthnConfig,
    safeDecodeURIComponent,
    sha256Hex,
    timingSafeEqual,
} from "./crypto-utils.js";
import { sendInviteEmail, sendOtpEmail } from "./email.js";

const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const OTP_MAX_ATTEMPTS = 5;
const OTP_COOLDOWN_MS = 45 * 1000; // 45s between OTP emails to the same address
const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const INVITE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const MAX_AUTH_BODY_BYTES = 32 * 1024; // 32 KiB

const parseJsonBody = (request) => readBoundedJson(request, MAX_AUTH_BODY_BYTES);

const CHALLENGE_LIMIT_AUTH = 500;
const CHALLENGE_LIMIT_REG = 200;

const insertWebAuthnChallenge = async (
    env,
    { id, challenge, type, userId, expectedUv, expiresAt, maxRows },
) => {
    const now = Date.now();
    await env.DB.prepare(`DELETE FROM webauthn_challenges WHERE expires_at < ?`).bind(now).run();
    const res = await env.DB.prepare(
        `INSERT INTO webauthn_challenges (id, challenge, type, user_id, expected_uv, expires_at)
         SELECT ?, ?, ?, ?, ?, ?
         WHERE (SELECT COUNT(*) FROM webauthn_challenges WHERE type = ?) < ?`,
    )
        .bind(id, challenge, type, userId, expectedUv, expiresAt, type, maxRows)
        .run();
    return Number(res?.meta?.changes || 0) === 1;
};

const getAdminEmails = (env) => {
    const raw = typeof env.ADMIN_EMAIL === "string" ? env.ADMIN_EMAIL : "";
    return raw
        .split(",")
        .map((e) => normalizeEmail(e))
        .filter(Boolean);
};

const defaultDisplayNameForEmail = (email) => {
    const local = email.split("@")[0] || "Member";
    return local.slice(0, 48);
};

const createSession = async (env, url, request, userId) => {
    const token = randomBase64Url(32);
    const tokenHash = await sha256Hex(token);
    const now = Date.now();
    const expiresAt = now + SESSION_TTL_SECONDS * 1000;
    const ua = (request.headers.get("user-agent") || "").slice(0, 240);

    await env.DB.prepare(
        `INSERT INTO sessions (id, token_hash, user_id, user_agent, created_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
        .bind(crypto.randomUUID(), tokenHash, userId, ua, now, expiresAt, now)
        .run();

    await env.DB.prepare(`UPDATE users SET last_login_at = ? WHERE id = ?`)
        .bind(now, userId)
        .run();

    return buildSessionCookie(url, token, SESSION_TTL_SECONDS);
};

/**
 * Resolve authenticated user from session cookie. Returns null if unauthenticated
 * or if the user has been disabled.
 */
export const getAuthenticatedUser = async (request, env, url) => {
    if (!env.DB) return null;
    const cookies = parseCookies(request.headers.get("cookie"));
    const token = cookies[getSessionCookieName(url)];
    if (!token) return null;

    const tokenHash = await sha256Hex(token);
    const now = Date.now();
    const row = await env.DB.prepare(
        `SELECT s.id AS session_id, s.expires_at,
                u.id, u.passkey_user_id, u.email, u.display_name, u.role, u.status, u.created_at, u.last_login_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
        .bind(tokenHash, now)
        .first();

    if (!row || row.status !== "active") return null;

    return {
        sessionId: row.session_id,
        id: row.id,
        passkeyUserId: row.passkey_user_id,
        email: row.email,
        displayName: row.display_name,
        role: row.role,
        createdAt: row.created_at,
        lastLoginAt: row.last_login_at,
    };
};

const formatUser = (user) => ({
    id: user.id,
    passkeyUserId: user.passkeyUserId ?? user.passkey_user_id,
    email: user.email,
    displayName: user.displayName ?? user.display_name,
    role: user.role,
});

const findValidInvite = async (env, email, inviteToken) => {
    const now = Date.now();
    // If an explicit invite token is supplied, strictly require that exact token to match
    // (never silently fall back to another invite when a revoked/wrong token was presented).
    if (inviteToken && typeof inviteToken === "string" && inviteToken.trim()) {
        const tokenHash = await sha256Hex(inviteToken.trim());
        const invite = await env.DB.prepare(
            `SELECT * FROM invites
             WHERE token_hash = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
        )
            .bind(tokenHash, email, now)
            .first();
        return invite || null;
    }
    return env.DB.prepare(
        `SELECT * FROM invites
         WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`,
    )
        .bind(email, now)
        .first();
};

const findOrCreateUserOnOtp = async (env, email, inviteToken, providedDisplayName) => {
    const existing = await env.DB.prepare(`SELECT * FROM users WHERE email = ?`)
        .bind(email)
        .first();

    if (existing) {
        if (existing.status !== "active") {
            return { error: "此信箱目前無法接收驗證碼，請聯繫管理員確認帳號或邀請狀態。", status: 403 };
        }
        return { user: existing };
    }

    const now = Date.now();
    const adminEmails = getAdminEmails(env);
    const isBootstrapAdmin = adminEmails.includes(email);
    const invite = isBootstrapAdmin ? null : await findValidInvite(env, email, inviteToken);

    if (!isBootstrapAdmin && !invite) {
        return { error: "此信箱目前無法接收驗證碼，請聯繫管理員確認帳號或邀請狀態。", status: 403 };
    }

    const userId = crypto.randomUUID();
    const passkeyUserId = randomBase64Url(32);
    const displayName =
        (typeof providedDisplayName === "string" && providedDisplayName.trim().slice(0, 64)) ||
        (invite?.display_name && invite.display_name.trim()) ||
        defaultDisplayNameForEmail(email);
    const role = isBootstrapAdmin ? "admin" : invite.role || "member";

    try {
        await env.DB.prepare(
            `INSERT INTO users (id, passkey_user_id, email, display_name, role, status, created_at, last_login_at)
             VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
        )
            .bind(userId, passkeyUserId, email, displayName, role, now, now)
            .run();
    } catch (err) {
        // Handle concurrent invite acceptance gracefully
        const raced = await env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(email).first();
        if (raced) {
            if (raced.status !== "active") {
                return { error: "此信箱目前無法接收驗證碼，請聯繫管理員確認帳號或邀請狀態。", status: 403 };
            }
            return { user: raced };
        }
        throw err;
    }

    if (invite) {
        await env.DB.prepare(
            `UPDATE invites SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL`,
        )
            .bind(now, invite.id)
            .run();
    }

    const created = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`).bind(userId).first();
    return { user: created };
};

const guessDeviceNameFromUA = (ua) => {
    if (!ua) return "Passkey 裝置";
    if (/iPhone/i.test(ua)) return "iPhone Passkey";
    if (/iPad/i.test(ua)) return "iPad Passkey";
    if (/Macintosh|Mac OS X/i.test(ua)) return "Mac Passkey";
    if (/Android/i.test(ua)) return "Android Passkey";
    if (/Windows/i.test(ua)) return "Windows Passkey";
    return "Passkey 裝置";
};

/**
 * Main router for /api/auth/* and /api/admin/* endpoints.
 */
export const handleAuthAndAdmin = async (request, env, url) => {
    if (!env.DB) {
        return jsonResponse({ error: "Authentication database (DB) is not configured." }, 503);
    }

    const method = request.method;
    const path = url.pathname;

    if (method !== "GET" && method !== "HEAD" && !isSameOriginRequest(request, url)) {
        return jsonResponse({ error: "Cross-origin request rejected." }, 403);
    }

    const webauthn = resolveWebAuthnConfig(env, url);

    // ── GET /api/auth/me ────────────────────────────────────────────
    if (path === "/api/auth/me" && method === "GET") {
        const user = await getAuthenticatedUser(request, env, url);
        if (!user) {
            return jsonResponse({
                authenticated: false,
                authEnabled: true,
                rpId: webauthn.rpID,
                user: null,
                passkeyCount: 0,
            });
        }
        const countRow = await env.DB.prepare(
            `SELECT COUNT(*) AS cnt FROM passkeys WHERE user_id = ?`,
        )
            .bind(user.id)
            .first();
        return jsonResponse({
            authenticated: true,
            authEnabled: true,
            rpId: webauthn.rpID,
            user: formatUser(user),
            passkeyCount: Number(countRow?.cnt || 0),
        });
    }

    // ── POST /api/auth/logout ───────────────────────────────────────
    if (path === "/api/auth/logout" && method === "POST") {
        const cookies = parseCookies(request.headers.get("cookie"));
        const token = cookies[getSessionCookieName(url)];
        if (token) {
            const tokenHash = await sha256Hex(token);
            await env.DB.prepare(`DELETE FROM sessions WHERE token_hash = ?`).bind(tokenHash).run();
        }
        return jsonResponse(
            { ok: true },
            200,
            { "Set-Cookie": clearSessionCookie(url) },
        );
    }

    // ── POST /api/auth/otp/request ──────────────────────────────────
    if (path === "/api/auth/otp/request" && method === "POST") {
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
        const body = parsed.data;
        const email = normalizeEmail(body?.email);
        const inviteToken = typeof body?.inviteToken === "string" ? body.inviteToken.trim() : "";

        if (!isValidEmail(email)) {
            return jsonResponse({ error: "請輸入有效的 Email 地址。" }, 400);
        }

        // Check eligibility with a uniform error response to prevent account/invite enumeration
        const existingUser = await env.DB.prepare(`SELECT id, status FROM users WHERE email = ?`)
            .bind(email)
            .first();

        let eligible = false;
        if (existingUser) {
            eligible = existingUser.status === "active";
        } else {
            const isBootstrapAdmin = getAdminEmails(env).includes(email);
            const invite = isBootstrapAdmin ? null : await findValidInvite(env, email, inviteToken);
            eligible = Boolean(isBootstrapAdmin || invite);
        }
        if (!eligible) {
            return jsonResponse(
                { error: "此信箱目前無法接收驗證碼，請聯繫管理員確認帳號或邀請狀態。" },
                403,
            );
        }

        const now = Date.now();
        const code = generateSixDigitOtp();
        const salt = randomBase64Url(16);
        const codeHash = await sha256Hex(`${salt}:${code}`);
        const otpId = crypto.randomUUID();

        // Atomically insert OTP row ONLY if no recent OTP exists within cooldown window
        // so concurrent requests cannot bypass OTP_COOLDOWN_MS and spam email providers.
        const reserveRes = await env.DB.prepare(
            `INSERT INTO email_otps (id, email, code_hash, salt, attempts, expires_at, created_at)
             SELECT ?, ?, ?, ?, 0, ?, ?
             WHERE NOT EXISTS (
                 SELECT 1 FROM email_otps WHERE email = ? AND created_at > ?
             )`,
        )
            .bind(otpId, email, codeHash, salt, now + OTP_TTL_MS, now, email, now - OTP_COOLDOWN_MS)
            .run();

        if (Number(reserveRes?.meta?.changes || 0) !== 1) {
            const recentOtp = await env.DB.prepare(
                `SELECT created_at FROM email_otps WHERE email = ? ORDER BY created_at DESC LIMIT 1`,
            )
                .bind(email)
                .first();
            const waitSec = recentOtp
                ? Math.max(1, Math.ceil((OTP_COOLDOWN_MS - (now - Number(recentOtp.created_at))) / 1000))
                : Math.ceil(OTP_COOLDOWN_MS / 1000);
            return jsonResponse(
                { error: `驗證碼已寄出，請稍候 ${waitSec} 秒再重試。` },
                429,
            );
        }

        try {
            const sendResult = await sendOtpEmail(env, url, { to: email, code });

            // Clean up old expired OTPs opportunistically
            await env.DB.prepare(`DELETE FROM email_otps WHERE expires_at < ?`)
                .bind(now - 24 * 60 * 60 * 1000)
                .run();

            return jsonResponse({
                ok: true,
                provider: sendResult.provider,
                expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
            });
        } catch (err) {
            // Roll back reserved OTP row so user can retry immediately
            await env.DB.prepare(`DELETE FROM email_otps WHERE id = ?`).bind(otpId).run().catch(() => {});
            console.error("Failed to send OTP email:", err);
            return jsonResponse(
                { error: "驗證碼寄送失敗，請稍後再試。" },
                502,
            );
        }
    }

    // ── POST /api/auth/otp/verify ───────────────────────────────────
    if (path === "/api/auth/otp/verify" && method === "POST") {
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
        const body = parsed.data;
        const email = normalizeEmail(body?.email);
        const code = typeof body?.code === "string" ? body.code.replace(/\s+/g, "") : "";
        const inviteToken = typeof body?.inviteToken === "string" ? body.inviteToken.trim() : "";
        const displayName = typeof body?.displayName === "string" ? body.displayName : undefined;

        if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
            return jsonResponse({ error: "請輸入有效的 Email 與 6 位數驗證碼。" }, 400);
        }

        const now = Date.now();
        const otpRow = await env.DB.prepare(
            `SELECT * FROM email_otps
             WHERE email = ? AND used_at IS NULL AND expires_at > ?
             ORDER BY created_at DESC LIMIT 1`,
        )
            .bind(email, now)
            .first();

        if (!otpRow) {
            return jsonResponse({ error: "驗證碼已過期或不存在，請重新取得。" }, 400);
        }

        // Atomically reserve an attempt BEFORE comparing the hash so concurrent requests
        // cannot bypass OTP_MAX_ATTEMPTS.
        const attemptRes = await env.DB.prepare(
            `UPDATE email_otps
             SET attempts = attempts + 1
             WHERE id = ? AND used_at IS NULL AND expires_at > ? AND attempts < ?`,
        )
            .bind(otpRow.id, now, OTP_MAX_ATTEMPTS)
            .run();

        if (Number(attemptRes?.meta?.changes || 0) !== 1) {
            return jsonResponse({ error: "嘗試次數過多或驗證碼已過期，請重新取得。" }, 429);
        }

        const candidateHash = await sha256Hex(`${otpRow.salt}:${code}`);
        if (!timingSafeEqual(candidateHash, otpRow.code_hash)) {
            return jsonResponse({ error: "驗證碼不正確，請再試一次。" }, 400);
        }

        // Validate user/invite eligibility BEFORE consuming the OTP so a wrong/typo inviteToken
        // doesn't burn a valid verification code.
        const userResult = await findOrCreateUserOnOtp(env, email, inviteToken, displayName);
        if (userResult.error) {
            return jsonResponse({ error: userResult.error }, userResult.status || 403);
        }

        // Atomically consume this exact OTP row so concurrent replays cannot succeed
        const consumeRes = await env.DB.prepare(
            `UPDATE email_otps SET used_at = ? WHERE id = ? AND used_at IS NULL`,
        )
            .bind(now, otpRow.id)
            .run();

        if (Number(consumeRes?.meta?.changes || 0) !== 1) {
            return jsonResponse({ error: "驗證碼已使用或過期，請重新取得。" }, 400);
        }

        // Also invalidate any older unused OTPs for this email
        await env.DB.prepare(`UPDATE email_otps SET used_at = ? WHERE email = ? AND used_at IS NULL`)
            .bind(now, email)
            .run();

        const user = userResult.user;
        const setCookie = await createSession(env, url, request, user.id);
        const countRow = await env.DB.prepare(
            `SELECT COUNT(*) AS cnt FROM passkeys WHERE user_id = ?`,
        )
            .bind(user.id)
            .first();

        return jsonResponse(
            {
                ok: true,
                rpId: webauthn.rpID,
                user: formatUser(user),
                passkeyCount: Number(countRow?.cnt || 0),
            },
            200,
            { "Set-Cookie": setCookie },
        );
    }

    // ── POST /api/auth/passkey/login/options ────────────────────────
    if (path === "/api/auth/passkey/login/options" && method === "POST") {
        const now = Date.now();
        const expectedUV = "preferred";
        const options = await generateAuthenticationOptions({
            rpID: webauthn.rpID,
            allowCredentials: [],
            userVerification: expectedUV,
        });

        const challengeId = randomBase64Url(24);
        const inserted = await insertWebAuthnChallenge(env, {
            id: challengeId,
            challenge: options.challenge,
            type: "authenticate",
            userId: null,
            expectedUv: expectedUV,
            expiresAt: now + CHALLENGE_TTL_MS,
            maxRows: CHALLENGE_LIMIT_AUTH,
        });
        if (!inserted) {
            return jsonResponse({ error: "登入請求過於頻繁，請稍後再試。" }, 429);
        }

        return jsonResponse({ challengeId, options });
    }

    // ── POST /api/auth/passkey/login/verify ─────────────────────────
    if (path === "/api/auth/passkey/login/verify" && method === "POST") {
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
        const body = parsed.data;
        const challengeId = typeof body?.challengeId === "string" ? body.challengeId : "";
        const credentialResponse = body?.response;

        if (!challengeId || !credentialResponse || typeof credentialResponse.id !== "string") {
            return jsonResponse({ error: "無效的 Passkey 驗證請求。" }, 400);
        }

        const now = Date.now();
        // Atomically claim and delete the challenge so concurrent assertions cannot replay it
        const challengeRow = await env.DB.prepare(
            `DELETE FROM webauthn_challenges
             WHERE id = ? AND type = 'authenticate' AND expires_at > ?
             RETURNING *`,
        )
            .bind(challengeId, now)
            .first();

        if (!challengeRow) {
            return jsonResponse({ error: "登入驗證已逾時，請重試。" }, 400);
        }

        const credRow = await env.DB.prepare(
            `SELECT p.*, u.status AS user_status
             FROM passkeys p
             JOIN users u ON u.id = p.user_id
             WHERE p.id = ?`,
        )
            .bind(credentialResponse.id)
            .first();

        if (!credRow) {
            // Explicit HTTP 404 so client triggers PublicKeyCredential.signalUnknownCredential
            return jsonResponse({ error: "找不到對應的 Passkey 憑證，請改用 Email 驗證碼登入。" }, 404);
        }

        if (credRow.user_status !== "active") {
            return jsonResponse({ error: "此帳號已被停用，請聯繫管理員。" }, 403);
        }

        let transports = [];
        try {
            transports = JSON.parse(credRow.transports || "[]");
        } catch {
            transports = [];
        }

        let verification;
        try {
            verification = await verifyAuthenticationResponse({
                response: credentialResponse,
                expectedChallenge: challengeRow.challenge,
                expectedOrigin: webauthn.expectedOrigins,
                expectedRPID: webauthn.rpID,
                requireUserVerification: challengeRow.expected_uv === "required",
                credential: {
                    id: credRow.id,
                    publicKey: base64UrlToBytes(credRow.public_key),
                    counter: Number(credRow.counter || 0),
                    transports,
                },
            });
        } catch (err) {
            console.error("Passkey login verification failed:", err);
            return jsonResponse({ error: "Passkey 驗證失敗，請重試或改用 Email 驗證碼。" }, 401);
        }

        if (!verification.verified) {
            return jsonResponse({ error: "Passkey 驗證未通過。" }, 401);
        }

        const newCounter = verification.authenticationInfo?.newCounter ?? credRow.counter;
        await env.DB.prepare(
            `UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ? AND counter <= ?`,
        )
            .bind(newCounter, now, credRow.id, newCounter)
            .run();

        const user = await env.DB.prepare(`SELECT * FROM users WHERE id = ?`)
            .bind(credRow.user_id)
            .first();

        if (!user || user.status !== "active") {
            return jsonResponse({ error: "此帳號已被停用，請聯繫管理員。" }, 403);
        }

        const setCookie = await createSession(env, url, request, user.id);
        const countRow = await env.DB.prepare(
            `SELECT COUNT(*) AS cnt FROM passkeys WHERE user_id = ?`,
        )
            .bind(user.id)
            .first();

        return jsonResponse(
            {
                ok: true,
                rpId: webauthn.rpID,
                user: formatUser(user),
                passkeyCount: Number(countRow?.cnt || 0),
            },
            200,
            { "Set-Cookie": setCookie },
        );
    }

    // ── Authenticated routes below ──────────────────────────────────
    const authUser = await getAuthenticatedUser(request, env, url);
    if (!authUser) {
        return jsonResponse({ error: "請先登入。" }, 401);
    }

    // ── POST /api/auth/passkey/register/options ─────────────────────
    if (path === "/api/auth/passkey/register/options" && method === "POST") {
        const parsed = await parseJsonBody(request);
        const body = parsed.ok && parsed.data ? parsed.data : {};
        const isPromotion = Boolean(body.promotion);
        const expectedUV = "preferred";

        const existingCreds = await env.DB.prepare(
            `SELECT id, transports FROM passkeys WHERE user_id = ?`,
        )
            .bind(authUser.id)
            .all();

        const excludeCredentials = (existingCreds.results || []).map((row) => {
            let transports;
            try {
                transports = JSON.parse(row.transports || "[]");
            } catch {
                transports = undefined;
            }
            return {
                id: row.id,
                transports: Array.isArray(transports) && transports.length ? transports : undefined,
            };
        });

        const options = await generateRegistrationOptions({
            rpName: webauthn.rpName,
            rpID: webauthn.rpID,
            userID: base64UrlToBytes(authUser.passkeyUserId),
            userName: authUser.email,
            userDisplayName: authUser.displayName,
            attestationType: "none",
            supportedAlgorithmIDs: getDefaultSupportedAlgorithmIDs(),
            excludeCredentials,
            authenticatorSelection: {
                residentKey: "required",
                requireResidentKey: true,
                userVerification: expectedUV,
                ...(isPromotion ? { authenticatorAttachment: "platform" } : {}),
            },
        });

        const challengeId = randomBase64Url(24);
        const now = Date.now();
        const inserted = await insertWebAuthnChallenge(env, {
            id: challengeId,
            challenge: options.challenge,
            type: "register",
            userId: authUser.id,
            expectedUv: expectedUV,
            expiresAt: now + CHALLENGE_TTL_MS,
            maxRows: CHALLENGE_LIMIT_REG,
        });
        if (!inserted) {
            return jsonResponse({ error: "Passkey 註冊請求過於頻繁，請稍後再試。" }, 429);
        }

        return jsonResponse({ challengeId, options });
    }

    // ── POST /api/auth/passkey/register/verify ──────────────────────
    if (path === "/api/auth/passkey/register/verify" && method === "POST") {
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
        const body = parsed.data;
        const challengeId = typeof body?.challengeId === "string" ? body.challengeId : "";
        const credentialResponse = body?.response;
        const customName = typeof body?.name === "string" ? body.name.trim().slice(0, 80) : "";

        if (!challengeId || !credentialResponse) {
            return jsonResponse({ error: "無效的 Passkey 註冊請求。" }, 400);
        }

        const now = Date.now();
        const challengeRow = await env.DB.prepare(
            `DELETE FROM webauthn_challenges
             WHERE id = ? AND type = 'register' AND user_id = ? AND expires_at > ?
             RETURNING *`,
        )
            .bind(challengeId, authUser.id, now)
            .first();

        if (!challengeRow) {
            return jsonResponse({ error: "註冊驗證已逾時，請重試。" }, 400);
        }

        let verification;
        try {
            verification = await verifyRegistrationResponse({
                response: credentialResponse,
                expectedChallenge: challengeRow.challenge,
                expectedOrigin: webauthn.expectedOrigins,
                expectedRPID: webauthn.rpID,
                requireUserPresence: true,
                requireUserVerification: challengeRow.expected_uv === "required",
                supportedAlgorithmIDs: getDefaultSupportedAlgorithmIDs(),
            });
        } catch (err) {
            console.error("Passkey registration verification failed:", err);
            return jsonResponse({ error: "Passkey 註冊驗證失敗。" }, 400);
        }

        if (!verification.verified || !verification.registrationInfo) {
            return jsonResponse({ error: "Passkey 註冊未通過驗證。" }, 400);
        }

        const { credential, credentialDeviceType, credentialBackedUp, aaguid } =
            verification.registrationInfo;

        const name = customName || guessDeviceNameFromUA(request.headers.get("user-agent"));
        const transports = Array.isArray(credential.transports)
            ? credential.transports
            : Array.isArray(credentialResponse.response?.transports)
                ? credentialResponse.response.transports
                : [];

        try {
            await env.DB.prepare(
                `INSERT INTO passkeys
                 (id, user_id, public_key, counter, device_type, backed_up, transports, aaguid, name, registered_at, last_used_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
            )
                .bind(
                    credential.id,
                    authUser.id,
                    bytesToBase64Url(credential.publicKey),
                    credential.counter,
                    credentialDeviceType || "multiDevice",
                    credentialBackedUp ? 1 : 0,
                    JSON.stringify(transports),
                    aaguid || "00000000-0000-0000-0000-000000000000",
                    name,
                    now,
                )
                .run();
        } catch (err) {
            console.warn("Passkey insert failed (likely duplicate):", err);
            return jsonResponse({ error: "此 Passkey 已經註冊過。" }, 409);
        }

        return jsonResponse({
            ok: true,
            credential: {
                id: credential.id,
                name,
                aaguid: aaguid || "00000000-0000-0000-0000-000000000000",
                deviceType: credentialDeviceType || "multiDevice",
                backedUp: Boolean(credentialBackedUp),
                registeredAt: now,
                lastUsedAt: null,
            },
        });
    }

    // ── GET /api/auth/passkeys ──────────────────────────────────────
    if (path === "/api/auth/passkeys" && method === "GET") {
        const rows = await env.DB.prepare(
            `SELECT id, name, aaguid, device_type, backed_up, registered_at, last_used_at
             FROM passkeys WHERE user_id = ? ORDER BY registered_at DESC`,
        )
            .bind(authUser.id)
            .all();

        return jsonResponse({
            rpId: webauthn.rpID,
            userId: authUser.passkeyUserId,
            credentials: (rows.results || []).map((r) => ({
                id: r.id,
                name: r.name,
                aaguid: r.aaguid,
                deviceType: r.device_type,
                backedUp: Boolean(r.backed_up),
                registeredAt: r.registered_at,
                lastUsedAt: r.last_used_at,
            })),
        });
    }

    // ── PUT / DELETE /api/auth/passkeys/:id ─────────────────────────
    if (path.startsWith("/api/auth/passkeys/")) {
        const credId = safeDecodeURIComponent(path.slice("/api/auth/passkeys/".length));
        if (!credId) return jsonResponse({ error: "Invalid credential ID." }, 400);

        const existing = await env.DB.prepare(
            `SELECT id, user_id FROM passkeys WHERE id = ?`,
        )
            .bind(credId)
            .first();

        if (!existing || existing.user_id !== authUser.id) {
            return jsonResponse({ error: "找不到該 Passkey。" }, 404);
        }

        if (method === "PUT") {
            const parsed = await parseJsonBody(request);
            if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
            const body = parsed.data;
            const name = typeof body?.name === "string" ? body.name.trim().slice(0, 80) : "";
            if (!name) return jsonResponse({ error: "請輸入 Passkey 名稱。" }, 400);
            await env.DB.prepare(`UPDATE passkeys SET name = ? WHERE id = ?`)
                .bind(name, credId)
                .run();
            return jsonResponse({ ok: true, id: credId, name });
        }

        if (method === "DELETE") {
            await env.DB.prepare(`DELETE FROM passkeys WHERE id = ?`).bind(credId).run();
            return jsonResponse({ ok: true });
        }
    }

    // ── PUT /api/auth/profile ───────────────────────────────────────
    if (path === "/api/auth/profile" && method === "PUT") {
        const parsed = await parseJsonBody(request);
        if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
        const body = parsed.data;
        const displayName =
            typeof body?.displayName === "string" ? body.displayName.trim().slice(0, 64) : "";
        if (!displayName) {
            return jsonResponse({ error: "顯示名稱不能為空。" }, 400);
        }
        await env.DB.prepare(`UPDATE users SET display_name = ? WHERE id = ?`)
            .bind(displayName, authUser.id)
            .run();

        return jsonResponse({
            ok: true,
            rpId: webauthn.rpID,
            userId: authUser.passkeyUserId,
            user: { ...formatUser(authUser), displayName },
        });
    }

    // ── Admin routes (/api/admin/*) ─────────────────────────────────
    if (path.startsWith("/api/admin/")) {
        if (authUser.role !== "admin") {
            return jsonResponse({ error: "需要管理員權限。" }, 403);
        }

        // GET /api/admin/members
        if (path === "/api/admin/members" && method === "GET") {
            const now = Date.now();
            const usersRes = await env.DB.prepare(
                `SELECT u.id, u.email, u.display_name, u.role, u.status, u.created_at, u.last_login_at,
                        (SELECT COUNT(*) FROM passkeys p WHERE p.user_id = u.id) AS passkey_count
                 FROM users u ORDER BY u.created_at ASC`,
            ).all();

            const invitesRes = await env.DB.prepare(
                `SELECT id, email, display_name, role, expires_at, created_at
                 FROM invites
                 WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?
                 ORDER BY created_at DESC`,
            )
                .bind(now)
                .all();

            return jsonResponse({
                users: (usersRes.results || []).map((u) => ({
                    id: u.id,
                    email: u.email,
                    displayName: u.display_name,
                    role: u.role,
                    status: u.status,
                    createdAt: u.created_at,
                    lastLoginAt: u.last_login_at,
                    passkeyCount: Number(u.passkey_count || 0),
                })),
                invites: (invitesRes.results || []).map((inv) => ({
                    id: inv.id,
                    email: inv.email,
                    displayName: inv.display_name,
                    role: inv.role,
                    expiresAt: inv.expires_at,
                    createdAt: inv.created_at,
                })),
            });
        }

        // POST /api/admin/invites
        if (path === "/api/admin/invites" && method === "POST") {
            const parsed = await parseJsonBody(request);
            if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
            const body = parsed.data;
            const email = normalizeEmail(body?.email);
            const displayName =
                typeof body?.displayName === "string" ? body.displayName.trim().slice(0, 64) : null;
            const role = body?.role === "admin" ? "admin" : "member";
            const sendMail = body?.sendEmail !== false;

            if (!isValidEmail(email)) {
                return jsonResponse({ error: "請輸入有效的 Email 地址。" }, 400);
            }

            const existingUser = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`)
                .bind(email)
                .first();
            if (existingUser) {
                return jsonResponse({ error: "此 Email 已經是成員，無須重複邀請。" }, 409);
            }

            const now = Date.now();
            // Revoke previous pending invites for the same email to keep one clean invite active
            await env.DB.prepare(
                `UPDATE invites SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
            )
                .bind(now, email)
                .run();

            const inviteId = crypto.randomUUID();
            const rawToken = randomBase64Url(24);
            const tokenHash = await sha256Hex(rawToken);
            const expiresAt = now + INVITE_TTL_MS;

            await env.DB.prepare(
                `INSERT INTO invites (id, email, token_hash, display_name, role, invited_by, expires_at, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            )
                .bind(inviteId, email, tokenHash, displayName, role, authUser.id, expiresAt, now)
                .run();

            const baseOrigin =
                (typeof env.APP_ORIGIN === "string" && env.APP_ORIGIN.trim().replace(/\/+$/, "")) ||
                url.origin;
            const inviteUrl = `${baseOrigin}/?invite=${encodeURIComponent(rawToken)}&email=${encodeURIComponent(email)}`;

            let emailSent = false;
            let emailWarning = null;
            if (sendMail) {
                try {
                    await sendInviteEmail(env, url, {
                        to: email,
                        inviteUrl,
                        inviterName: authUser.displayName,
                    });
                    emailSent = true;
                } catch (err) {
                    console.warn("Invite email failed (invite still created):", err);
                    emailWarning = "邀請已建立，但寄信失敗（仍可直接複製邀請連結傳給家人）。";
                }
            }

            return jsonResponse({
                ok: true,
                invite: {
                    id: inviteId,
                    email,
                    displayName,
                    role,
                    expiresAt,
                    createdAt: now,
                    inviteUrl,
                },
                emailSent,
                emailWarning,
            });
        }

        // DELETE /api/admin/invites/:id
        if (path.startsWith("/api/admin/invites/") && method === "DELETE") {
            const inviteId = safeDecodeURIComponent(path.slice("/api/admin/invites/".length));
            if (!inviteId || inviteId.includes("/")) return jsonResponse({ error: "Invalid invite ID." }, 400);
            const delRes = await env.DB.prepare(
                `UPDATE invites SET revoked_at = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
            )
                .bind(Date.now(), inviteId)
                .run();
            if (Number(delRes?.meta?.changes || 0) === 0) {
                return jsonResponse({ error: "找不到該待接受邀請。" }, 404);
            }
            return jsonResponse({ ok: true });
        }

        // PATCH /api/admin/users/:id
        if (path.startsWith("/api/admin/users/") && method === "PATCH") {
            const targetId = safeDecodeURIComponent(path.slice("/api/admin/users/".length));
            const parsed = await parseJsonBody(request);
            if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
            const body = parsed.data;
            if (!targetId || targetId.includes("/") || !body) return jsonResponse({ error: "Invalid request." }, 400);

            const targetUser = await env.DB.prepare(`SELECT id, email, role, status FROM users WHERE id = ?`)
                .bind(targetId)
                .first();
            if (!targetUser) {
                return jsonResponse({ error: "找不到該成員。" }, 404);
            }

            if (targetId === authUser.id && body.status === "disabled") {
                return jsonResponse({ error: "不能停用自己的管理員帳號。" }, 400);
            }

            const protectedAdmins = getAdminEmails(env);
            if (
                protectedAdmins.includes(normalizeEmail(targetUser.email)) &&
                (body.status === "disabled" || body.role === "member")
            ) {
                return jsonResponse({ error: "不能停用或降級環境變數指定的主管理員帳號。" }, 403);
            }

            if (body.status === "active" || body.status === "disabled") {
                await env.DB.prepare(`UPDATE users SET status = ? WHERE id = ?`)
                    .bind(body.status, targetId)
                    .run();
                if (body.status === "disabled") {
                    const now = Date.now();
                    await env.DB.prepare(`DELETE FROM sessions WHERE user_id = ?`)
                        .bind(targetId)
                        .run();
                    // Also revoke all API tokens so re-enabling the user cannot resurrect old PATs
                    await env.DB.prepare(`UPDATE api_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`)
                        .bind(now, targetId)
                        .run();
                }
            }

            if ((body.role === "admin" || body.role === "member") && targetId !== authUser.id) {
                await env.DB.prepare(`UPDATE users SET role = ? WHERE id = ?`)
                    .bind(body.role, targetId)
                    .run();
            }

            return jsonResponse({ ok: true });
        }
    }

    return jsonResponse({ error: "Not found." }, 404);
};
