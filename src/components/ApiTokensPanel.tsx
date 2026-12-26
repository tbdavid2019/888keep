// Copyright (c) 2026. Licensed under AGPLv3.
// Personal Access Token (PAT) manager for authorizing external personal LLMs via /api/agent/v1/*.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { KeyRound, Plus, Trash2, Copy, Check, Loader2, ExternalLink, AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    createApiToken,
    listApiTokens,
    revokeApiToken,
    rotateApiToken,
    type ApiTokenInfo,
} from "@/lib/passkey-client";
import { useVaultLocale } from "@/lib/vault-i18n";
import { showError, showSuccess } from "@/utils/toast";
import { guardFormKeyDown, useImeGuard } from "@/lib/ime";

const ApiTokensPanel: React.FC = () => {
    const { locale, tVault } = useVaultLocale();
    const createFormIme = useImeGuard();

    const [tokens, setTokens] = useState<ApiTokenInfo[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [name, setName] = useState("");
    const [allowWrite, setAllowWrite] = useState(false);
    const [allowPersonal, setAllowPersonal] = useState(true);
    const [allowFamily, setAllowFamily] = useState(false);
    const [expiresInDays, setExpiresInDays] = useState<string>("90");
    const [customDays, setCustomDays] = useState<string>("14");
    const [creating, setCreating] = useState(false);
    const [newRawToken, setNewRawToken] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [revokeTarget, setRevokeTarget] = useState<ApiTokenInfo | null>(null);
    const [rotateTarget, setRotateTarget] = useState<ApiTokenInfo | null>(null);
    const [rotateGraceHours, setRotateGraceHours] = useState<string>("0");
    const [rotateExpiryMode, setRotateExpiryMode] = useState<string>("keep");
    const [rotateCustomDays, setRotateCustomDays] = useState<string>("90");
    const [rotating, setRotating] = useState(false);
    const [renderedAt, setRenderedAt] = useState<number>(() => Date.now());
    const copyTimerRef = useRef<number | null>(null);
    const tokenBannerRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const interval = window.setInterval(() => setRenderedAt(Date.now()), 60_000);
        return () => {
            window.clearInterval(interval);
            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        };
    }, []);

    const formatDate = (ts: number | null) => {
        if (!ts) return tVault("common.never");
        try {
            return new Date(ts).toLocaleDateString(locale === "en" ? "en-US" : "zh-TW");
        } catch {
            return String(ts);
        }
    };

    const load = useCallback(async () => {
        setLoading(true);
        setLoadError(false);
        try {
            const res = await listApiTokens();
            if (res.ok) {
                setTokens(res.data.tokens || []);
                setRenderedAt(Date.now());
            } else {
                setLoadError(true);
            }
        } catch {
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = name.trim();
        if (!trimmed) {
            showError(tVault("tokens.nameRequired"));
            return;
        }
        const spaces: ("personal" | "family")[] = [];
        if (allowPersonal) spaces.push("personal");
        if (allowFamily) spaces.push("family");
        if (spaces.length === 0) {
            showError(tVault("tokens.spacesLabel"));
            return;
        }
        let resolvedDays: number | undefined;
        if (expiresInDays === "custom") {
            const parsedCustom = Number(customDays);
            if (!Number.isInteger(parsedCustom) || parsedCustom < 1 || parsedCustom > 3650) {
                showError(tVault("tokens.customDaysInvalid"));
                return;
            }
            resolvedDays = parsedCustom;
        } else {
            const days = Number(expiresInDays);
            resolvedDays = Number.isFinite(days) && days > 0 ? days : undefined;
        }
        setCreating(true);
        setNewRawToken(null);
        try {
            const res = await createApiToken({
                name: trimmed,
                scopes: allowWrite ? ["read", "write"] : ["read"],
                spaces,
                expiresInDays: resolvedDays,
            });
            if (!res.ok || !res.data.token) {
                showError(res.data.error || tVault("tokens.createFailed"));
                return;
            }
            setNewRawToken(res.data.token);
            setName("");
            showSuccess(tVault("tokens.createdToast"));
            await load();
        } catch {
            showError(tVault("auth.errNetwork"));
        } finally {
            setCreating(false);
        }
    };

    const handleCopy = async () => {
        if (!newRawToken) return;
        try {
            await navigator.clipboard.writeText(newRawToken);
            setCopied(true);
            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
        } catch {
            showError(tVault("tokens.createFailed"));
        }
    };

    const confirmRotate = async () => {
        if (!rotateTarget || rotating) return;
        let expiresInDaysPayload: number | null | undefined;
        if (rotateExpiryMode === "keep") {
            expiresInDaysPayload = undefined;
        } else if (rotateExpiryMode === "0") {
            expiresInDaysPayload = 0;
        } else if (rotateExpiryMode === "custom") {
            const parsedCustom = Number(rotateCustomDays);
            if (!Number.isInteger(parsedCustom) || parsedCustom < 1 || parsedCustom > 3650) {
                showError(tVault("tokens.customDaysInvalid"));
                return;
            }
            expiresInDaysPayload = parsedCustom;
        } else {
            expiresInDaysPayload = Number(rotateExpiryMode);
        }

        const graceHours = Number(rotateGraceHours) || 0;
        setRotating(true);
        try {
            const res = await rotateApiToken(rotateTarget.id, {
                graceHours,
                ...(expiresInDaysPayload !== undefined ? { expiresInDays: expiresInDaysPayload } : {}),
            });
            if (!res.ok || !res.data.token) {
                showError(res.data.error || tVault("tokens.rotateFailed"));
                return;
            }
            setNewRawToken(res.data.token);
            setCopied(false);
            setRotateTarget(null);
            showSuccess(
                graceHours > 0
                    ? tVault("tokens.rotatedGraceToast", { hours: graceHours })
                    : tVault("tokens.rotatedToast"),
            );
            await load();
            requestAnimationFrame(() => {
                tokenBannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            });
        } catch {
            showError(tVault("auth.errNetwork"));
        } finally {
            setRotating(false);
        }
    };

    const confirmRevoke = async () => {
        if (!revokeTarget) return;
        const target = revokeTarget;
        setRevokeTarget(null);
        try {
            const res = await revokeApiToken(target.id);
            if (res.ok) {
                showSuccess(tVault("tokens.revokedToast"));
                await load();
            } else {
                showError(res.data.error || tVault("tokens.revokeFailed"));
            }
        } catch {
            showError(tVault("auth.errNetwork"));
        }
    };

    const formatSpaces = (spaces: string[]) =>
        spaces
            .map((s) => (s === "family" ? tVault("tokens.spaceFamily") : tVault("tokens.spacePersonal")))
            .join(", ");

    const formatScopes = (scopes: string[]) =>
        scopes.includes("write") ? tVault("tokens.scopeReadWrite") : tVault("tokens.scopeRead");

    return (
        <div className="space-y-4 py-1">
            <form
                onSubmit={handleCreate}
                onCompositionStart={createFormIme.onCompositionStart}
                onCompositionEnd={createFormIme.onCompositionEnd}
                onKeyDown={(e) => guardFormKeyDown(e, createFormIme)}
                className="rounded-xl border p-3.5 space-y-3 bg-muted/20"
            >
                <div className="text-sm font-semibold flex items-center gap-1.5">
                    <KeyRound className="h-4 w-4 text-brand" aria-hidden="true" />
                    {tVault("tokens.createBtn")}
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor="api-token-name" className="text-xs">
                        {tVault("tokens.nameLabel")}
                    </Label>
                    <Input
                        id="api-token-name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder={tVault("tokens.namePlaceholder")}
                        maxLength={64}
                        className="h-9 text-sm"
                    />
                </div>

                <div className="space-y-2 text-xs">
                    <div className="font-medium text-foreground">{tVault("tokens.spacesLabel")}</div>
                    <div className="flex flex-wrap gap-x-5 gap-y-2">
                        <label className="flex items-center gap-2 cursor-pointer min-h-[28px]">
                            <Checkbox
                                checked={allowPersonal}
                                onCheckedChange={(v) => setAllowPersonal(Boolean(v))}
                            />
                            {tVault("tokens.spacePersonal")}
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer min-h-[28px]">
                            <Checkbox
                                checked={allowFamily}
                                onCheckedChange={(v) => setAllowFamily(Boolean(v))}
                            />
                            {tVault("tokens.spaceFamily")}
                        </label>
                    </div>
                    {allowFamily && (
                        <p className="text-base text-warning leading-relaxed">
                            {tVault("tokens.spaceFamilyWarn")}
                        </p>
                    )}
                </div>

                <div className="space-y-2 text-xs">
                    <div className="font-medium text-foreground">{tVault("tokens.scopesLabel")}</div>
                    <label className="flex items-center gap-2 cursor-pointer min-h-[28px]">
                        <Checkbox
                            checked={allowWrite}
                            onCheckedChange={(v) => setAllowWrite(Boolean(v))}
                        />
                        {tVault("tokens.allowWrite")}
                    </label>
                    <p className="text-base text-muted-foreground leading-relaxed">
                        {tVault("tokens.e2eeNote")}
                    </p>
                </div>

                <div className="space-y-1.5">
                    <Label htmlFor="api-token-expiry" className="text-xs">
                        {tVault("tokens.expiryLabel")}
                    </Label>
                    <select
                        id="api-token-expiry"
                        value={expiresInDays}
                        onChange={(e) => setExpiresInDays(e.target.value)}
                        className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                    >
                        <option value="7">{tVault("tokens.expiry7")}</option>
                        <option value="30">{tVault("tokens.expiry30")}</option>
                        <option value="90">{tVault("tokens.expiry90")}</option>
                        <option value="365">{tVault("tokens.expiry365")}</option>
                        <option value="custom">{tVault("tokens.expiryCustom")}</option>
                        <option value="0">{tVault("tokens.expiryNever")}</option>
                    </select>
                    {expiresInDays === "custom" && (
                        <Input
                            type="number"
                            min={1}
                            max={3650}
                            value={customDays}
                            onChange={(e) => setCustomDays(e.target.value)}
                            placeholder={tVault("tokens.customDaysPlaceholder")}
                            className="h-9 text-xs"
                        />
                    )}
                </div>

                <Button
                    type="submit"
                    size="sm"
                    disabled={creating || !name.trim()}
                    className="gap-1.5 bg-brand text-brand-foreground hover:bg-brand/90"
                >
                    {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    {tVault("tokens.createBtn")}
                </Button>

                {newRawToken && (
                    <div
                        ref={tokenBannerRef}
                        role="status"
                        aria-live="polite"
                        className="rounded-lg border border-brand/40 bg-brand/10 p-2.5 space-y-1.5"
                    >
                        <div className="text-xs font-medium text-foreground">
                            {tVault("tokens.onceBanner")}
                        </div>
                        <div className="flex items-center gap-1.5">
                            <Input readOnly value={newRawToken} className="h-8 text-xs font-mono" />
                            <Button type="button" size="sm" variant="outline" className="h-8 shrink-0 gap-1" onClick={handleCopy}>
                                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                {copied ? tVault("common.copied") : tVault("common.copy")}
                            </Button>
                        </div>
                    </div>
                )}
            </form>

            <div className="space-y-2">
                <h3 className="text-sm font-semibold">
                    {tVault("tokens.activeHeading", { count: tokens.length })}
                </h3>
                {loading ? (
                    <div className="flex items-center justify-center py-4 text-xs text-muted-foreground gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                ) : loadError ? (
                    <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 flex items-center justify-between gap-2 text-xs text-destructive">
                        <span className="flex items-center gap-1.5">
                            <AlertCircle className="h-4 w-4 shrink-0" />
                            {tVault("tokens.loadFailed")}
                        </span>
                        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
                            {tVault("tokens.retry")}
                        </Button>
                    </div>
                ) : tokens.length === 0 ? (
                    <div className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground">
                        {tVault("tokens.empty")}
                    </div>
                ) : (
                    <div className="space-y-1.5">
                        {tokens.map((tok) => {
                            const isExpired = tok.expiresAt !== null && tok.expiresAt <= renderedAt;
                            const isExpiringSoon = !isExpired && tok.expiresAt !== null && tok.expiresAt - renderedAt <= 7 * 24 * 60 * 60 * 1000;
                            return (
                            <div
                                key={tok.id}
                                className="rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                                <div className="min-w-0 space-y-0.5">
                                    <div className="font-medium min-w-0 flex items-center gap-1.5">
                                        <span className="truncate">{tok.name}</span>
                                        <span className="font-mono text-muted-foreground shrink-0">{tok.tokenPrefix}…</span>
                                        {isExpired && (
                                            <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive shrink-0">
                                                {tVault("tokens.statusExpired")}
                                            </span>
                                        )}
                                        {isExpiringSoon && (
                                            <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning shrink-0">
                                                {tVault("tokens.statusExpiringSoon")}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-muted-foreground">
                                        {formatScopes(tok.scopes)} · {formatSpaces(tok.spaces)}
                                    </div>
                                    <div className="text-base text-muted-foreground">
                                        {tVault("tokens.metaCreated", { date: formatDate(tok.createdAt) })} ·{" "}
                                        {tVault("tokens.metaLastUsed", { date: formatDate(tok.lastUsedAt) })} ·{" "}
                                        {tok.expiresAt
                                            ? tVault("tokens.metaExpires", { date: formatDate(tok.expiresAt) })
                                            : tVault("tokens.metaNeverExpires")}
                                    </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        className="h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
                                        aria-label={tVault("tokens.rotate")}
                                        title={tVault("tokens.rotate")}
                                        onClick={() => {
                                            setRotateTarget(tok);
                                            setRotateGraceHours("0");
                                            setRotateExpiryMode(isExpired ? "90" : "keep");
                                            setRotateCustomDays("90");
                                        }}
                                    >
                                        <RefreshCw className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        className="h-8 w-8 text-destructive hover:text-destructive shrink-0"
                                        aria-label={tVault("tokens.revoke")}
                                        title={tVault("tokens.revoke")}
                                        onClick={() => setRevokeTarget(tok)}
                                    >
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                            </div>
                            );
                        })}
                    </div>
                )}
            </div>

            <div className="rounded-xl border bg-muted/30 p-3 text-xs space-y-2">
                <div className="text-muted-foreground leading-relaxed">{tVault("tokens.docsHint")}</div>
                <div className="flex flex-wrap gap-2">
                    {[
                        { href: "/SKILL.md", label: "SKILL.md" },
                        { href: "/llms.txt", label: "llms.txt" },
                        { href: "/llms-full.txt", label: "llms-full.txt" },
                    ].map((link) => (
                        <a
                            key={link.href}
                            href={link.href}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-1 hover:bg-muted transition-colors"
                        >
                            {link.label}
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            <span className="sr-only">{tVault("common.openInNewTab")}</span>
                        </a>
                    ))}
                </div>
            </div>

            <AlertDialog open={Boolean(rotateTarget)} onOpenChange={(o) => !o && !rotating && setRotateTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{tVault("tokens.rotateTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {tVault("tokens.rotateDesc", { name: rotateTarget?.name || "" })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="space-y-3 py-1 text-xs">
                        {!(rotateTarget?.expiresAt !== null && rotateTarget?.expiresAt !== undefined && rotateTarget.expiresAt <= renderedAt) && (
                            <div className="space-y-1.5">
                                <Label htmlFor="rotate-grace-select" className="text-xs">
                                    {tVault("tokens.rotateGraceLabel")}
                                </Label>
                                <select
                                    id="rotate-grace-select"
                                    value={rotateGraceHours}
                                    onChange={(e) => setRotateGraceHours(e.target.value)}
                                    className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                                >
                                    <option value="0">{tVault("tokens.rotateGrace0")}</option>
                                    <option value="24">{tVault("tokens.rotateGrace24")}</option>
                                    <option value="168">{tVault("tokens.rotateGrace168")}</option>
                                </select>
                            </div>
                        )}
                        <div className="space-y-1.5">
                            <Label htmlFor="rotate-expiry-select" className="text-xs">
                                {tVault("tokens.rotateExpiryLabel")}
                            </Label>
                            <select
                                id="rotate-expiry-select"
                                value={rotateExpiryMode}
                                onChange={(e) => setRotateExpiryMode(e.target.value)}
                                className="h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                            >
                                {!(rotateTarget?.expiresAt !== null && rotateTarget?.expiresAt !== undefined && rotateTarget.expiresAt <= renderedAt) && (
                                    <option value="keep">{tVault("tokens.rotateExpiryKeep")}</option>
                                )}
                                <option value="7">{tVault("tokens.expiry7")}</option>
                                <option value="30">{tVault("tokens.expiry30")}</option>
                                <option value="90">{tVault("tokens.expiry90")}</option>
                                <option value="365">{tVault("tokens.expiry365")}</option>
                                <option value="custom">{tVault("tokens.expiryCustom")}</option>
                                <option value="0">{tVault("tokens.expiryNever")}</option>
                            </select>
                            {rotateExpiryMode === "custom" && (
                                <Input
                                    type="number"
                                    min={1}
                                    max={3650}
                                    value={rotateCustomDays}
                                    onChange={(e) => setRotateCustomDays(e.target.value)}
                                    placeholder={tVault("tokens.customDaysPlaceholder")}
                                    className="h-9 text-xs"
                                />
                            )}
                        </div>
                    </div>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={rotating}>{tVault("common.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            disabled={rotating}
                            onClick={(e) => {
                                e.preventDefault();
                                void confirmRotate();
                            }}
                            className="bg-brand text-brand-foreground hover:bg-brand/90"
                        >
                            {rotating && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
                            {tVault("tokens.rotateConfirm")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={Boolean(revokeTarget)} onOpenChange={(o) => !o && setRevokeTarget(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{tVault("tokens.revokeTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {tVault("tokens.revokeDesc", { name: revokeTarget?.name || "" })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{tVault("common.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => void confirmRevoke()}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            {tVault("tokens.revoke")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
};

export default ApiTokensPanel;
