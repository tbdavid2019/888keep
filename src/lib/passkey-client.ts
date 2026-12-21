// Copyright (c) 2026. Licensed under AGPLv3.
// Native WebAuthn browser API client with webauthn-polyfills fallback and Signal API sync.
// Follows modern-web-guidance: uses native PublicKeyCredential APIs directly (no browser wrapper),
// always reads rpId from server-provided options/responses, and gates Signal API calls safely.

import "webauthn-polyfills";

export interface VaultUser {
    id: string;
    passkeyUserId: string;
    email: string;
    displayName: string;
    role: "admin" | "member";
}

export interface AuthMeResponse {
    authenticated: boolean;
    authEnabled: boolean;
    rpId: string;
    user: VaultUser | null;
    passkeyCount: number;
}

export interface StoredPasskeyInfo {
    id: string;
    name: string;
    aaguid: string;
    deviceType: string;
    backedUp: boolean;
    registeredAt: number;
    lastUsedAt: number | null;
}

export interface PasskeyCapabilities {
    supported: boolean;
    platformAuthenticator: boolean;
    conditionalGet: boolean;
}

// Augment PublicKeyCredential static & instance types for newly shipped WebAuthn L3 / Signal APIs
interface PublicKeyCredentialExtended {
    getClientCapabilities?: () => Promise<Record<string, boolean>>;
    parseCreationOptionsFromJSON?: (options: Record<string, unknown>) => PublicKeyCredentialCreationOptions;
    parseRequestOptionsFromJSON?: (options: Record<string, unknown>) => PublicKeyCredentialRequestOptions;
    signalUnknownCredential?: (opts: { rpId: string; credentialId: string }) => Promise<void>;
    signalAllAcceptedCredentials?: (opts: {
        rpId: string;
        userId: string;
        allAcceptedCredentialIds: string[];
    }) => Promise<void>;
    signalCurrentUserDetails?: (opts: {
        rpId: string;
        userId: string;
        name: string;
        displayName: string;
    }) => Promise<void>;
}

const getPKC = (): PublicKeyCredentialExtended | undefined =>
    typeof window !== "undefined"
        ? (window.PublicKeyCredential as unknown as PublicKeyCredentialExtended | undefined)
        : undefined;

/** Valid unpadded Base64URL string per WebAuthn Signal API native validation rules. */
export const isValidBase64Url = (value: unknown): value is string =>
    typeof value === "string" &&
    value.length > 0 &&
    value.length % 4 !== 1 &&
    /^[A-Za-z0-9_-]+$/.test(value);

export const getPasskeyCapabilities = async (): Promise<PasskeyCapabilities> => {
    const pkc = getPKC();
    if (!pkc || typeof navigator === "undefined" || !navigator.credentials) {
        return { supported: false, platformAuthenticator: false, conditionalGet: false };
    }
    try {
        if (typeof pkc.getClientCapabilities === "function") {
            const caps = await pkc.getClientCapabilities();
            return {
                supported: true,
                platformAuthenticator: Boolean(caps.passkeyPlatformAuthenticator),
                conditionalGet: Boolean(caps.conditionalGet),
            };
        }
    } catch {
        // Fall through
    }
    return { supported: true, platformAuthenticator: false, conditionalGet: false };
};

export const signalUnknownCredentialSafe = async (rpId: string | undefined, credentialId: string) => {
    const pkc = getPKC();
    if (!pkc?.signalUnknownCredential || !rpId || !isValidBase64Url(credentialId)) return;
    try {
        await pkc.signalUnknownCredential({ rpId, credentialId });
    } catch (err) {
        console.warn("signalUnknownCredential warning:", err);
    }
};

export const signalAllAcceptedCredentialsSafe = async (
    rpId: string | undefined,
    userId: string | undefined,
    credentialIds: string[],
) => {
    const pkc = getPKC();
    if (!pkc?.signalAllAcceptedCredentials) return;
    if (!rpId || !isValidBase64Url(userId) || !credentialIds.every(isValidBase64Url)) {
        console.warn("signalAllAcceptedCredentials skipped: valid server rpId and Base64URL IDs required.");
        return;
    }
    try {
        await pkc.signalAllAcceptedCredentials({
            rpId,
            userId,
            allAcceptedCredentialIds: credentialIds,
        });
    } catch (err) {
        console.warn("signalAllAcceptedCredentials warning:", err);
    }
};

export const signalCurrentUserDetailsSafe = async (
    rpId: string | undefined,
    userId: string | undefined,
    name: string,
    displayName: string,
) => {
    const pkc = getPKC();
    if (!pkc?.signalCurrentUserDetails) return;
    if (!rpId || !isValidBase64Url(userId)) {
        console.warn("signalCurrentUserDetails skipped: valid server rpId and Base64URL userId required.");
        return;
    }
    try {
        await pkc.signalCurrentUserDetails({ rpId, userId, name, displayName });
    } catch (err) {
        console.warn("signalCurrentUserDetails warning:", err);
    }
};

const apiJson = async <T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> => {
    const res = await fetch(url, {
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            ...(init?.headers || {}),
        },
        ...init,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { ok: res.ok, status: res.status, data };
};

export const fetchAuthMe = async (): Promise<AuthMeResponse> => {
    const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) {
        throw new Error(`Auth status check failed (${res.status})`);
    }
    return (await res.json()) as AuthMeResponse;
};

export const requestEmailOtp = async (email: string, inviteToken?: string) =>
    apiJson<{ ok?: boolean; error?: string; provider?: string; expiresInSeconds?: number }>(
        "/api/auth/otp/request",
        {
            method: "POST",
            body: JSON.stringify({ email, inviteToken: inviteToken || undefined }),
        },
    );

export const verifyEmailOtp = async (email: string, code: string, inviteToken?: string, displayName?: string) =>
    apiJson<{ ok?: boolean; error?: string; rpId?: string; user?: VaultUser; passkeyCount?: number }>(
        "/api/auth/otp/verify",
        {
            method: "POST",
            body: JSON.stringify({
                email,
                code,
                inviteToken: inviteToken || undefined,
                displayName: displayName || undefined,
            }),
        },
    );

export const logoutSession = async () =>
    apiJson<{ ok?: boolean }>("/api/auth/logout", { method: "POST" });

/**
 * Authenticate with a discoverable passkey (either explicit button click or conditional UI autofill).
 */
export const authenticateWithPasskey = async (options: {
    mediation?: CredentialMediationRequirement;
    signal?: AbortSignal;
}): Promise<{ ok: boolean; cancelled?: boolean; error?: string; user?: VaultUser; passkeyCount?: number }> => {
    const pkc = getPKC();
    if (!pkc?.parseRequestOptionsFromJSON) {
        return { ok: false, error: "此瀏覽器不支援 Passkey。" };
    }

    const optRes = await apiJson<{
        challengeId?: string;
        options?: Record<string, unknown>;
        error?: string;
    }>("/api/auth/passkey/login/options", { method: "POST" });

    if (!optRes.ok || !optRes.data.challengeId || !optRes.data.options) {
        return { ok: false, error: optRes.data.error || "無法取得 Passkey 登入選項。" };
    }

    const publicKey = pkc.parseRequestOptionsFromJSON(optRes.data.options);

    let credential: Credential | null;
    try {
        credential = await navigator.credentials.get({
            publicKey,
            signal: options.signal,
            ...(options.mediation ? { mediation: options.mediation } : {}),
        });
    } catch (err) {
        const name = (err as Error)?.name;
        if (name === "NotAllowedError" || name === "AbortError") {
            return { ok: false, cancelled: true };
        }
        return { ok: false, error: "Passkey 驗證發生錯誤，請改用 Email 驗證碼登入。" };
    }

    if (!credential || typeof (credential as unknown as { toJSON?: () => Record<string, unknown> }).toJSON !== "function") {
        return { ok: false, error: "未取得有效的 Passkey 憑證。" };
    }

    const encoded = (credential as unknown as { toJSON: () => { id: string } & Record<string, unknown> }).toJSON();
    try {
        const verifyRes = await apiJson<{
            ok?: boolean;
            error?: string;
            user?: VaultUser;
            passkeyCount?: number;
        }>("/api/auth/passkey/login/verify", {
            method: "POST",
            body: JSON.stringify({
                challengeId: optRes.data.challengeId,
                response: encoded,
            }),
        });

        if (!verifyRes.ok) {
            if (verifyRes.status === 404) {
                await signalUnknownCredentialSafe(publicKey.rpId, encoded.id);
            }
            return { ok: false, error: verifyRes.data.error || "Passkey 登入失敗。" };
        }

        return {
            ok: true,
            user: verifyRes.data.user,
            passkeyCount: verifyRes.data.passkeyCount,
        };
    } catch {
        return { ok: false, error: "網路連線異常，請重試。" };
    }
};

/**
 * Register a new passkey for the currently signed-in user.
 */
export const registerPasskey = async (options?: {
    promotion?: boolean;
    name?: string;
}): Promise<{ ok: boolean; cancelled?: boolean; error?: string; credential?: StoredPasskeyInfo }> => {
    const pkc = getPKC();
    if (!pkc?.parseCreationOptionsFromJSON) {
        return { ok: false, error: "此瀏覽器不支援 Passkey 建立。" };
    }

    const optRes = await apiJson<{
        challengeId?: string;
        options?: Record<string, unknown>;
        error?: string;
    }>("/api/auth/passkey/register/options", {
        method: "POST",
        body: JSON.stringify({ promotion: Boolean(options?.promotion) }),
    });

    if (!optRes.ok || !optRes.data.challengeId || !optRes.data.options) {
        return { ok: false, error: optRes.data.error || "無法取得 Passkey 註冊選項。" };
    }

    const publicKey = pkc.parseCreationOptionsFromJSON(optRes.data.options);

    let credential: Credential | null;
    try {
        credential = await navigator.credentials.create({ publicKey });
    } catch (err) {
        const name = (err as Error)?.name;
        if (name === "InvalidStateError") {
            return { ok: false, error: "此裝置或密碼管理器已註冊過本帳號的 Passkey。" };
        }
        if (name === "SecurityError") {
            return { ok: false, error: "網域或安全連線設定不符，無法建立 Passkey。" };
        }
        if (name === "NotAllowedError" || name === "AbortError") {
            return { ok: false, cancelled: true };
        }
        return { ok: false, error: "建立 Passkey 失敗。" };
    }

    if (!credential || typeof (credential as unknown as { toJSON?: () => Record<string, unknown> }).toJSON !== "function") {
        return { ok: false, error: "未取得有效的 Passkey 憑證。" };
    }

    const encoded = (credential as unknown as { toJSON: () => { id: string } & Record<string, unknown> }).toJSON();
    try {
        const verifyRes = await apiJson<{
            ok?: boolean;
            error?: string;
            credential?: StoredPasskeyInfo;
        }>("/api/auth/passkey/register/verify", {
            method: "POST",
            body: JSON.stringify({
                challengeId: optRes.data.challengeId,
                response: encoded,
                name: options?.name,
            }),
        });

        if (!verifyRes.ok) {
            // Only signal unknown credential when the server explicitly rejected registration (4xx)
            if (verifyRes.status >= 400 && verifyRes.status < 500) {
                await signalUnknownCredentialSafe(publicKey.rp?.id, encoded.id);
            }
            return { ok: false, error: verifyRes.data.error || "Passkey 伺服器驗證失敗。" };
        }

        return { ok: true, credential: verifyRes.data.credential };
    } catch {
        // Ambiguous network error: server may have saved the credential; do not delete it via Signal API
        return { ok: false, error: "網路連線異常，請重新整理 Passkey 清單確認是否已建立。" };
    }
};

export const listPasskeys = async () =>
    apiJson<{ rpId: string; userId: string; credentials: StoredPasskeyInfo[]; error?: string }>(
        "/api/auth/passkeys",
    );

export const renamePasskey = async (id: string, name: string) =>
    apiJson<{ ok?: boolean; error?: string }>(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify({ name }),
    });

export const deletePasskey = async (id: string) =>
    apiJson<{ ok?: boolean; error?: string }>(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
        method: "DELETE",
    });

export const updateUserProfile = async (displayName: string) =>
    apiJson<{ ok?: boolean; rpId?: string; userId?: string; user?: VaultUser; error?: string }>(
        "/api/auth/profile",
        {
            method: "PUT",
            body: JSON.stringify({ displayName }),
        },
    );

// ── Admin APIs ──────────────────────────────────────────────────────
export interface AdminMemberInfo {
    id: string;
    email: string;
    displayName: string;
    role: "admin" | "member";
    status: "active" | "disabled";
    createdAt: number;
    lastLoginAt: number | null;
    passkeyCount: number;
}

export interface AdminInviteInfo {
    id: string;
    email: string;
    displayName: string | null;
    role: "admin" | "member";
    expiresAt: number;
    createdAt: number;
    inviteUrl?: string;
}

export const listAdminMembers = async () =>
    apiJson<{ users: AdminMemberInfo[]; invites: AdminInviteInfo[]; error?: string }>(
        "/api/admin/members",
    );

export const createAdminInvite = async (payload: {
    email: string;
    displayName?: string;
    role?: "admin" | "member";
    sendEmail?: boolean;
}) =>
    apiJson<{
        ok?: boolean;
        invite?: AdminInviteInfo;
        emailSent?: boolean;
        emailWarning?: string | null;
        error?: string;
    }>("/api/admin/invites", {
        method: "POST",
        body: JSON.stringify(payload),
    });

export const revokeAdminInvite = async (id: string) =>
    apiJson<{ ok?: boolean; error?: string }>(`/api/admin/invites/${encodeURIComponent(id)}`, {
        method: "DELETE",
    });

export const updateAdminUser = async (
    id: string,
    payload: { status?: "active" | "disabled"; role?: "admin" | "member" },
) =>
    apiJson<{ ok?: boolean; error?: string }>(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
    });

// ── Personal LLM API Tokens ─────────────────────────────────────────
export interface ApiTokenInfo {
    id: string;
    name: string;
    tokenPrefix: string;
    scopes: string[];
    spaces: string[];
    expiresAt: number | null;
    lastUsedAt: number | null;
    createdAt: number;
}

export const listApiTokens = async () =>
    apiJson<{ tokens: ApiTokenInfo[]; error?: string }>("/api/auth/tokens");

export const createApiToken = async (payload: {
    name: string;
    scopes: ("read" | "write")[];
    spaces: ("personal" | "family")[];
    expiresInDays?: number;
}) =>
    apiJson<{ ok?: boolean; token?: string; info?: ApiTokenInfo; error?: string }>(
        "/api/auth/tokens",
        {
            method: "POST",
            body: JSON.stringify(payload),
        },
    );

export const rotateApiToken = async (
    id: string,
    payload?: {
        graceHours?: number;
        expiresInDays?: number | null;
    },
) =>
    apiJson<{
        ok?: boolean;
        token?: string;
        rotatedFromId?: string;
        graceExpiresAt?: number | null;
        info?: ApiTokenInfo;
        error?: string;
    }>(`/api/auth/tokens/${encodeURIComponent(id)}/rotate`, {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
    });

export const revokeApiToken = async (id: string) =>
    apiJson<{ ok?: boolean; error?: string }>(`/api/auth/tokens/${encodeURIComponent(id)}`, {
        method: "DELETE",
    });
