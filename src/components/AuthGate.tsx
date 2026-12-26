// Copyright (c) 2026. Licensed under AGPLv3.
// Dedicated passwordless sign-in screen: Passkey primary (with Conditional UI) + Email OTP fallback,
// with pre-login extensible language toggle buttons (繁體中文 / English).

import React, { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Mail, ShieldCheck, Loader2, ArrowLeft, Sparkles, Languages } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    authenticateWithPasskey,
    getPasskeyCapabilities,
    requestEmailOtp,
    verifyEmailOtp,
    type PasskeyCapabilities,
} from "@/lib/passkey-client";
import { useVaultAuth } from "@/context/vault-auth-provider";
import { useVaultLocale, type VaultMessageKey } from "@/lib/vault-i18n";
import { guardFormKeyDown, useImeGuard } from "@/lib/ime";

const RESEND_COOLDOWN_SEC = 45;

const AuthGate: React.FC = () => {
    const { onLoginSuccess } = useVaultAuth();
    const { locale, setLocale, tVault, locales } = useVaultLocale();
    const otpRequestIme = useImeGuard();
    const otpVerifyIme = useImeGuard();

    const initialParams = React.useMemo(() => {
        if (typeof window === "undefined") return { invite: "", email: "" };
        const sp = new URLSearchParams(window.location.search);
        return {
            invite: sp.get("invite") || "",
            email: sp.get("email") || "",
        };
    }, []);

    const [email, setEmail] = useState(initialParams.email);
    const [inviteToken] = useState(initialParams.invite);
    const [otpSent, setOtpSent] = useState(false);
    const [otpCode, setOtpCode] = useState("");
    const [cooldown, setCooldown] = useState(0);
    const [busy, setBusy] = useState<"passkey" | "otp-request" | "otp-verify" | null>(null);
    const [errorState, setErrorState] = useState<{ key?: VaultMessageKey; raw?: string } | null>(null);
    const [noticeState, setNoticeState] = useState<{
        key: VaultMessageKey;
        vars?: Record<string, string | number>;
    } | null>(initialParams.invite ? { key: "auth.inviteNotice" } : null);
    const [caps, setCaps] = useState<PasskeyCapabilities>({
        supported: false,
        platformAuthenticator: false,
        conditionalGet: false,
    });

    const conditionalAbortRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = window.setInterval(() => {
            setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [cooldown]);

    const startConditionalAutofill = useCallback(async () => {
        const capabilities = await getPasskeyCapabilities();
        if (!mountedRef.current) return;
        setCaps(capabilities);
        if (!capabilities.conditionalGet) return;

        conditionalAbortRef.current?.abort();
        const controller = new AbortController();
        conditionalAbortRef.current = controller;

        const result = await authenticateWithPasskey({
            mediation: "conditional",
            signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted) return;

        if (result.ok && result.user) {
            await onLoginSuccess(result.user, result.passkeyCount || 1);
        } else if (!result.cancelled && result.error) {
            setErrorState({ raw: result.error });
        }
    }, [onLoginSuccess]);

    useEffect(() => {
        void startConditionalAutofill();
        return () => {
            conditionalAbortRef.current?.abort();
        };
    }, [startConditionalAutofill]);

    const errorMessage = errorState
        ? errorState.key
            ? tVault(errorState.key)
            : errorState.raw || null
        : null;
    const noticeMessage = noticeState ? tVault(noticeState.key, noticeState.vars) : null;

    const handlePasskeyButtonClick = async () => {
        setErrorState(null);
        setNoticeState(null);
        conditionalAbortRef.current?.abort();
        const controller = new AbortController();
        conditionalAbortRef.current = controller;

        setBusy("passkey");
        try {
            const result = await authenticateWithPasskey({ signal: controller.signal });
            if (result.ok && result.user) {
                await onLoginSuccess(result.user, result.passkeyCount || 1);
                return;
            }
            if (result.cancelled) {
                void startConditionalAutofill();
                return;
            }
            setErrorState(result.error ? { raw: result.error } : { key: "auth.errPasskey" });
        } finally {
            setBusy(null);
        }
    };

    const sendOtp = async () => {
        setErrorState(null);
        setNoticeState(null);
        const trimmed = email.trim().toLowerCase();
        if (!trimmed) {
            setErrorState({ key: "auth.errEnterEmail" });
            return;
        }
        setBusy("otp-request");
        try {
            const res = await requestEmailOtp(trimmed, inviteToken || undefined);
            if (!res.ok) {
                setErrorState(res.data.error ? { raw: res.data.error } : { key: "auth.errOtpSend" });
                return;
            }
            setOtpSent(true);
            setCooldown(RESEND_COOLDOWN_SEC);
            setNoticeState({ key: "auth.otpSentNotice", vars: { email: trimmed } });
        } catch {
            setErrorState({ key: "auth.errNetwork" });
        } finally {
            setBusy(null);
        }
    };

    const handleRequestOtp = (e: React.FormEvent) => {
        e.preventDefault();
        void sendOtp();
    };

    const handleVerifyOtp = async (e: React.FormEvent) => {
        e.preventDefault();
        setErrorState(null);
        const trimmedEmail = email.trim().toLowerCase();
        const cleanCode = otpCode.replace(/\s+/g, "");
        if (!/^\d{6}$/.test(cleanCode)) {
            setErrorState({ key: "auth.errOtpFormat" });
            return;
        }
        setBusy("otp-verify");
        try {
            const res = await verifyEmailOtp(trimmedEmail, cleanCode, inviteToken || undefined);
            if (!res.ok || !res.data.user) {
                setErrorState(res.data.error ? { raw: res.data.error } : { key: "auth.errOtpVerify" });
                return;
            }
            conditionalAbortRef.current?.abort();
            await onLoginSuccess(res.data.user, res.data.passkeyCount || 0, res.data.rpId);
        } catch {
            setErrorState({ key: "auth.errNetwork" });
        } finally {
            setBusy(null);
        }
    };

    return (
        <main className="min-h-screen w-full flex flex-col items-center justify-center bg-background px-4 py-10">
            <div className="w-full max-w-md rounded-2xl border bg-card p-6 sm:p-8 shadow-sm space-y-6">
                {/* Pre-login Language Toggle Buttons (extensible) */}
                <div className="flex items-center justify-end gap-2">
                    <Languages className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <div
                        role="group"
                        aria-label={tVault("auth.language")}
                        className="inline-flex flex-wrap items-center gap-0.5 rounded-full border bg-muted/60 p-0.5"
                    >
                        {locales.map((item) => {
                            const active = locale === item.code;
                            return (
                                <button
                                    key={item.code}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setLocale(item.code)}
                                    className={`min-h-[32px] rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                                        active
                                            ? "bg-background text-foreground shadow-sm"
                                            : "text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {item.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                <div className="space-y-2 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
                        <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <h1 id="signin-heading" className="text-2xl font-semibold tracking-tight text-foreground">
                        {tVault("auth.title")}
                    </h1>
                    <p id="signin-description" className="text-sm text-muted-foreground leading-relaxed">
                        {tVault("auth.subtitle")}
                    </p>
                </div>

                {errorMessage && (
                    <div
                        id="signin-error"
                        role="alert"
                        className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive leading-relaxed"
                    >
                        {errorMessage}
                    </div>
                )}

                {noticeMessage && (
                    <div
                        role="status"
                        className="rounded-xl border border-brand/30 bg-brand/10 px-4 py-3 text-sm text-foreground leading-relaxed"
                    >
                        {noticeMessage}
                    </div>
                )}

                {/* Primary: Passkey Sign-In */}
                {!otpSent && caps.supported && (
                    <div className="space-y-3">
                        <Button
                            type="button"
                            className="w-full h-12 text-base font-medium gap-2 rounded-xl bg-brand text-brand-foreground hover:bg-brand/90"
                            disabled={busy !== null}
                            onClick={handlePasskeyButtonClick}
                        >
                            {busy === "passkey" ? (
                                <Loader2 className="h-5 w-5 animate-spin" />
                            ) : (
                                <KeyRound className="h-5 w-5" />
                            )}
                            {tVault("auth.passkeyButton")}
                        </Button>

                        <div className="relative flex items-center py-1">
                            <div className="flex-grow border-t border-border" />
                            <span className="mx-3 shrink text-xs text-muted-foreground">
                                {tVault("auth.orEmailOtp")}
                            </span>
                            <div className="flex-grow border-t border-border" />
                        </div>
                    </div>
                )}

                {/* Secondary: Passwordless Email OTP */}
                {!otpSent ? (
                    <form
                        onSubmit={handleRequestOtp}
                        onCompositionStart={otpRequestIme.onCompositionStart}
                        onCompositionEnd={otpRequestIme.onCompositionEnd}
                        onKeyDown={(e) => guardFormKeyDown(e, otpRequestIme)}
                        className="space-y-4"
                    >
                        <div className="space-y-2">
                            <Label htmlFor="signin-email">{tVault("auth.emailLabel")}</Label>
                            <Input
                                id="signin-email"
                                name="username"
                                type="email"
                                required
                                autoFocus={!caps.supported}
                                aria-invalid={Boolean(errorMessage)}
                                aria-describedby={errorMessage ? "signin-error signin-description" : "signin-description"}
                                autoComplete="username webauthn"
                                placeholder="name@example.com"
                                value={email}
                                onChange={(e) => setEmail(e.target.value)}
                                disabled={busy !== null}
                                className="h-11 rounded-xl"
                            />
                        </div>
                        <Button
                            type="submit"
                            variant={caps.supported ? "secondary" : "default"}
                            className={`w-full h-11 gap-2 rounded-xl font-medium ${
                                caps.supported
                                    ? "border border-border"
                                    : "bg-brand text-brand-foreground hover:bg-brand/90"
                            }`}
                            disabled={busy !== null}
                        >
                            {busy === "otp-request" ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Mail className="h-4 w-4" />
                            )}
                            {tVault("auth.sendOtp")}
                        </Button>
                    </form>
                ) : (
                    <form
                        onSubmit={handleVerifyOtp}
                        onCompositionStart={otpVerifyIme.onCompositionStart}
                        onCompositionEnd={otpVerifyIme.onCompositionEnd}
                        onKeyDown={(e) => guardFormKeyDown(e, otpVerifyIme)}
                        className="space-y-4"
                    >
                        <div className="space-y-2">
                            <Label htmlFor="signin-otp">{tVault("auth.otpLabel")}</Label>
                            <Input
                                id="signin-otp"
                                name="one-time-code"
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]{6}"
                                maxLength={6}
                                required
                                autoFocus
                                aria-invalid={Boolean(errorMessage)}
                                aria-describedby={errorMessage ? "signin-error" : undefined}
                                autoComplete="one-time-code"
                                placeholder="······"
                                value={otpCode}
                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                disabled={busy !== null}
                                className="h-12 text-center text-2xl tracking-[0.4em] font-mono rounded-xl"
                            />
                        </div>
                        <Button
                            type="submit"
                            className="w-full h-11 gap-2 rounded-xl bg-brand text-brand-foreground hover:bg-brand/90 font-medium"
                            disabled={busy !== null || otpCode.length !== 6}
                        >
                            {busy === "otp-verify" ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <Sparkles className="h-4 w-4" />
                            )}
                            {tVault("auth.verifyAndSignIn")}
                        </Button>
                        <div className="flex items-center justify-between pt-1">
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="gap-1 text-muted-foreground"
                                onClick={() => {
                                    setOtpSent(false);
                                    setOtpCode("");
                                    setErrorState(null);
                                }}
                                disabled={busy !== null}
                            >
                                <ArrowLeft className="h-4 w-4" />
                                {tVault("auth.changeEmail")}
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => void sendOtp()}
                                disabled={busy !== null || cooldown > 0}
                            >
                                {cooldown > 0
                                    ? tVault("auth.resendCooldown", { sec: cooldown })
                                    : tVault("auth.resendOtp")}
                            </Button>
                        </div>
                    </form>
                )}

                <p className="text-center text-xs text-muted-foreground leading-relaxed">
                    {tVault("auth.footerNote")}
                </p>
            </div>
        </main>
    );
};

export default AuthGate;
