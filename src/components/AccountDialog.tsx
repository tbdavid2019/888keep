// Copyright (c) 2026. Licensed under AGPLv3.
// Account, Passkey Management (with WebAuthn Signal API sync), API Tokens, AI Settings, and Family Invite dialog.

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
    KeyRound,
    Users,
    LogOut,
    Plus,
    Trash2,
    Pencil,
    Copy,
    Check,
    Loader2,
    Shield,
    UserPlus,
    Ban,
    CheckCircle2,
    Sparkles,
    Languages,
    Terminal,
} from "lucide-react";
import AiSettingsPanel from "@/components/AiSettingsPanel";
import ApiTokensPanel from "@/components/ApiTokensPanel";
import { useVaultLocale } from "@/lib/vault-i18n";
import {
    createAdminInvite,
    deletePasskey,
    getPasskeyCapabilities,
    listAdminMembers,
    listPasskeys,
    registerPasskey,
    renamePasskey,
    revokeAdminInvite,
    signalAllAcceptedCredentialsSafe,
    signalCurrentUserDetailsSafe,
    updateAdminUser,
    updateUserProfile,
    type AdminInviteInfo,
    type AdminMemberInfo,
    type StoredPasskeyInfo,
} from "@/lib/passkey-client";
import { useVaultAuth } from "@/context/vault-auth-provider";
import { showError, showSuccess } from "@/utils/toast";
import { guardFormKeyDown, useImeGuard } from "@/lib/ime";

interface AccountDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialTab?: "account" | "tokens" | "family" | "ai";
}

type ConfirmState =
    | { kind: "delete-passkey"; cred: StoredPasskeyInfo; isLast: boolean }
    | { kind: "revoke-invite"; inv: AdminInviteInfo }
    | { kind: "disable-member"; member: AdminMemberInfo }
    | null;

const AccountDialog: React.FC<AccountDialogProps> = ({ open, onOpenChange, initialTab = "account" }) => {
    const { user, logout, setPasskeyCount, setUser } = useVaultAuth();
    const { locale, setLocale, tVault, locales } = useVaultLocale();
    const isAdmin = user?.role === "admin";
    const profileIme = useImeGuard();
    const inviteIme = useImeGuard();

    const [tab, setTab] = useState<"account" | "tokens" | "family" | "ai">(initialTab);
    const [passkeys, setPasskeys] = useState<StoredPasskeyInfo[]>([]);
    const [loadingPasskeys, setLoadingPasskeys] = useState(false);
    const [passkeySupported, setPasskeySupported] = useState(false);
    const [addingPasskey, setAddingPasskey] = useState(false);
    const [editingCredId, setEditingCredId] = useState<string | null>(null);
    const [editingCredName, setEditingCredName] = useState("");

    const [displayName, setDisplayName] = useState(user?.displayName || "");
    const [savingProfile, setSavingProfile] = useState(false);

    // Admin state
    const [members, setMembers] = useState<AdminMemberInfo[]>([]);
    const [invites, setInvites] = useState<AdminInviteInfo[]>([]);
    const [loadingMembers, setLoadingMembers] = useState(false);
    const [inviteEmail, setInviteEmail] = useState("");
    const [inviteName, setInviteName] = useState("");
    const [inviteRole, setInviteRole] = useState<"member" | "admin">("member");
    const [creatingInvite, setCreatingInvite] = useState(false);
    const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
    const [copiedUrl, setCopiedUrl] = useState(false);
    const [confirmState, setConfirmState] = useState<ConfirmState>(null);

    const copyTimerRef = useRef<number | null>(null);

    useEffect(() => {
        return () => {
            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
        };
    }, []);

    const formatDate = (ts: number | null) => {
        if (!ts) return tVault("common.never");
        try {
            return new Date(ts).toLocaleString(locale === "en" ? "en-US" : "zh-TW", {
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
            });
        } catch {
            return new Date(ts).toISOString();
        }
    };

    const resetTransientState = useCallback(() => {
        setEditingCredId(null);
        setEditingCredName("");
        setInviteEmail("");
        setInviteName("");
        setInviteRole("member");
        setLatestInviteUrl(null);
        setConfirmState(null);
    }, []);

    useEffect(() => {
        if (open) {
            if (initialTab === "tokens") setTab("tokens");
            else if ((initialTab === "family" || initialTab === "ai") && isAdmin) setTab(initialTab);
            else setTab("account");
            setDisplayName(user?.displayName || "");
            resetTransientState();
        } else {
            resetTransientState();
        }
    }, [open, initialTab, isAdmin, user?.displayName, resetTransientState]);

    const loadPasskeys = useCallback(async () => {
        setLoadingPasskeys(true);
        try {
            const [caps, res] = await Promise.all([getPasskeyCapabilities(), listPasskeys()]);
            setPasskeySupported(caps.supported);
            if (res.ok && Array.isArray(res.data.credentials)) {
                setPasskeys(res.data.credentials);
                setPasskeyCount(res.data.credentials.length);
                void signalAllAcceptedCredentialsSafe(
                    res.data.rpId,
                    res.data.userId,
                    res.data.credentials.map((c) => c.id),
                );
            }
        } catch (err) {
            console.error("Failed to load passkeys:", err);
        } finally {
            setLoadingPasskeys(false);
        }
    }, [setPasskeyCount]);

    const loadMembers = useCallback(async () => {
        if (!isAdmin) return;
        setLoadingMembers(true);
        try {
            const res = await listAdminMembers();
            if (res.ok) {
                setMembers(res.data.users || []);
                setInvites(res.data.invites || []);
            } else {
                showError(res.data.error || tVault("account.familyLoadFailed"));
            }
        } catch (err) {
            console.error("Failed to load members:", err);
            showError(tVault("account.familyLoadFailed"));
        } finally {
            setLoadingMembers(false);
        }
    }, [isAdmin, tVault]);

    useEffect(() => {
        if (!open) return;
        void loadPasskeys();
        if (isAdmin) void loadMembers();
    }, [open, isAdmin, loadPasskeys, loadMembers]);

    const handleAddPasskey = async () => {
        setAddingPasskey(true);
        try {
            const result = await registerPasskey({ promotion: false });
            if (result.ok) {
                showSuccess(tVault("account.passkeyAdded"));
                await loadPasskeys();
            } else if (!result.cancelled && result.error) {
                showError(result.error);
            }
        } finally {
            setAddingPasskey(false);
        }
    };

    const handleRenamePasskey = async (id: string) => {
        const trimmed = editingCredName.trim();
        if (!trimmed) return;
        const res = await renamePasskey(id, trimmed);
        if (res.ok) {
            setEditingCredId(null);
            showSuccess(tVault("account.passkeyRenamed"));
            await loadPasskeys();
        } else {
            showError(res.data.error || tVault("account.passkeyRenameFailed"));
        }
    };

    const executeConfirmedAction = async () => {
        if (!confirmState) return;
        const current = confirmState;
        setConfirmState(null);

        if (current.kind === "delete-passkey") {
            const res = await deletePasskey(current.cred.id);
            if (res.ok) {
                showSuccess(tVault("account.passkeyDeleted"));
                await loadPasskeys();
            } else {
                showError(res.data.error || tVault("account.passkeyDeleteFailed"));
            }
            return;
        }
        if (current.kind === "revoke-invite") {
            const res = await revokeAdminInvite(current.inv.id);
            if (res.ok) {
                showSuccess(tVault("account.inviteRevoked"));
                await loadMembers();
            } else {
                showError(res.data.error || tVault("account.revokeFailed"));
            }
            return;
        }
        if (current.kind === "disable-member") {
            const res = await updateAdminUser(current.member.id, { status: "disabled" });
            if (res.ok) {
                showSuccess(tVault("account.memberUpdated"));
                await loadMembers();
            } else {
                showError(res.data.error || tVault("account.memberUpdateFailed"));
            }
        }
    };

    const handleSaveProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = displayName.trim();
        if (!trimmed || !user) return;
        setSavingProfile(true);
        try {
            const res = await updateUserProfile(trimmed);
            if (res.ok && res.data.user) {
                setUser(res.data.user);
                showSuccess(tVault("account.nameSaved"));
                void signalCurrentUserDetailsSafe(
                    res.data.rpId,
                    res.data.userId,
                    res.data.user.email,
                    res.data.user.displayName,
                );
            } else {
                showError(res.data.error || tVault("account.nameSaveFailed"));
            }
        } finally {
            setSavingProfile(false);
        }
    };

    const handleCreateInvite = async (e: React.FormEvent) => {
        e.preventDefault();
        const email = inviteEmail.trim().toLowerCase();
        if (!email) return;
        setCreatingInvite(true);
        setLatestInviteUrl(null);
        try {
            const res = await createAdminInvite({
                email,
                displayName: inviteName.trim() || undefined,
                role: inviteRole,
                sendEmail: true,
            });
            if (!res.ok) {
                showError(res.data.error || tVault("account.inviteCreateFailed"));
                return;
            }
            if (res.data.invite?.inviteUrl) {
                setLatestInviteUrl(res.data.invite.inviteUrl);
            }
            if (res.data.emailWarning) {
                showError(tVault("account.inviteEmailWarning"));
            } else {
                showSuccess(tVault("account.inviteCreated"));
            }
            setInviteEmail("");
            setInviteName("");
            setInviteRole("member");
            await loadMembers();
        } finally {
            setCreatingInvite(false);
        }
    };

    const handleCopyInviteUrl = async () => {
        if (!latestInviteUrl) return;
        try {
            await navigator.clipboard.writeText(latestInviteUrl);
            setCopiedUrl(true);
            if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
            copyTimerRef.current = window.setTimeout(() => setCopiedUrl(false), 2000);
        } catch {
            showError(tVault("account.inviteCreateFailed"));
        }
    };

    const handleEnableMember = async (member: AdminMemberInfo) => {
        const res = await updateAdminUser(member.id, { status: "active" });
        if (res.ok) {
            showSuccess(tVault("account.memberUpdated"));
            await loadMembers();
        } else {
            showError(res.data.error || tVault("account.memberUpdateFailed"));
        }
    };

    const handleLogout = async () => {
        onOpenChange(false);
        await logout();
    };

    if (!user) return null;

    const tabs: { id: "account" | "tokens" | "family" | "ai"; label: string; icon: React.ReactNode; show: boolean }[] = [
        { id: "account", label: tVault("account.passkeysTab"), icon: <KeyRound className="h-4 w-4" />, show: true },
        { id: "tokens", label: tVault("account.tokensTab"), icon: <Terminal className="h-4 w-4" />, show: true },
        { id: "family", label: tVault("account.familyTab"), icon: <Users className="h-4 w-4" />, show: isAdmin },
        { id: "ai", label: tVault("account.aiTab"), icon: <Sparkles className="h-4 w-4" />, show: isAdmin },
    ];

    const confirmTitle =
        confirmState?.kind === "delete-passkey"
            ? tVault("account.passkeyDeleteConfirmTitle")
            : confirmState?.kind === "revoke-invite"
              ? tVault("account.revokeInviteTitle")
              : confirmState?.kind === "disable-member"
                ? tVault("account.disableMemberTitle")
                : "";

    const confirmDesc =
        confirmState?.kind === "delete-passkey"
            ? `${tVault("account.passkeyDeleteConfirmDesc", { name: confirmState.cred.name })}${
                  confirmState.isLast ? ` ${tVault("account.passkeyDeleteLastWarn")}` : ""
              }`
            : confirmState?.kind === "revoke-invite"
              ? tVault("account.revokeInviteDesc", { email: confirmState.inv.email })
              : confirmState?.kind === "disable-member"
                ? tVault("account.disableMemberDesc", { email: confirmState.member.email })
                : "";

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent
                    className="max-w-2xl max-h-[88vh] overflow-y-auto"
                    onEscapeKeyDown={(e) => {
                        if (editingCredId) {
                            e.preventDefault();
                            setEditingCredId(null);
                        }
                    }}
                >
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Shield className="h-5 w-5 text-brand" aria-hidden="true" />
                            {tVault("account.title")}
                        </DialogTitle>
                        <DialogDescription>
                            {user.email} · {isAdmin ? tVault("account.roleAdmin") : tVault("account.roleMember")}
                        </DialogDescription>
                    </DialogHeader>

                    <div role="tablist" aria-label={tVault("account.title")} className="flex flex-wrap gap-1.5 border-b pb-3">
                        {tabs
                            .filter((t) => t.show)
                            .map((item) => {
                                const active = tab === item.id;
                                return (
                                    <Button
                                        key={item.id}
                                        type="button"
                                        role="tab"
                                        aria-selected={active}
                                        size="sm"
                                        variant={active ? "default" : "ghost"}
                                        className={`gap-1.5 ${
                                            active ? "bg-brand text-brand-foreground hover:bg-brand/90" : ""
                                        }`}
                                        onClick={() => {
                                            setTab(item.id);
                                            setEditingCredId(null);
                                        }}
                                    >
                                        {item.icon}
                                        {item.label}
                                    </Button>
                                );
                            })}
                    </div>

                    {tab === "tokens" ? (
                        <ApiTokensPanel />
                    ) : tab === "ai" ? (
                        <AiSettingsPanel />
                    ) : tab === "account" ? (
                        <div className="space-y-6 py-1">
                            {/* Language toggle buttons */}
                            <div className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2">
                                <div className="flex items-center gap-2 text-sm">
                                    <Languages className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                    <span>{tVault("auth.language")}</span>
                                </div>
                                <div
                                    role="group"
                                    aria-label={tVault("auth.language")}
                                    className="inline-flex flex-wrap items-center gap-0.5 rounded-full border bg-muted/50 p-0.5"
                                >
                                    {locales.map((item) => {
                                        const active = locale === item.code;
                                        return (
                                            <button
                                                key={item.code}
                                                type="button"
                                                aria-pressed={active}
                                                onClick={() => setLocale(item.code)}
                                                className={`min-h-[30px] rounded-full px-3 py-1 text-xs font-medium transition-colors ${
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

                            {/* Profile Display Name */}
                            <form
                                onSubmit={handleSaveProfile}
                                onCompositionStart={profileIme.onCompositionStart}
                                onCompositionEnd={profileIme.onCompositionEnd}
                                onKeyDown={(e) => guardFormKeyDown(e, profileIme)}
                                className="space-y-2"
                            >
                                <Label htmlFor="account-display-name">{tVault("account.displayName")}</Label>
                                <div className="flex gap-2">
                                    <Input
                                        id="account-display-name"
                                        value={displayName}
                                        onChange={(e) => setDisplayName(e.target.value)}
                                        maxLength={64}
                                    />
                                    <Button
                                        type="submit"
                                        variant="secondary"
                                        className="border border-border shrink-0"
                                        disabled={savingProfile || !displayName.trim()}
                                    >
                                        {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : tVault("common.save")}
                                    </Button>
                                </div>
                            </form>

                            {/* Passkey List */}
                            <div className="space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <h3 className="text-sm font-semibold">
                                        {tVault("account.passkeysHeading", { count: passkeys.length })}
                                    </h3>
                                    {passkeySupported && (
                                        <Button
                                            type="button"
                                            size="sm"
                                            className="gap-1.5 shrink-0 bg-brand text-brand-foreground hover:bg-brand/90"
                                            disabled={addingPasskey}
                                            onClick={handleAddPasskey}
                                        >
                                            {addingPasskey ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            ) : (
                                                <Plus className="h-4 w-4" />
                                            )}
                                            {tVault("account.addPasskey")}
                                        </Button>
                                    )}
                                </div>

                                {loadingPasskeys ? (
                                    <div className="flex items-center justify-center py-6 text-sm text-muted-foreground gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    </div>
                                ) : passkeys.length === 0 ? (
                                    <div className="rounded-xl border border-dashed p-4 text-center text-xs text-muted-foreground leading-relaxed">
                                        {tVault("account.noPasskeys")}
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {passkeys.map((cred) => (
                                            <div
                                                key={cred.id}
                                                className="rounded-xl border p-3 flex items-start justify-between gap-2"
                                            >
                                                <div className="min-w-0 flex-1 space-y-1">
                                                    {editingCredId === cred.id ? (
                                                        <div className="flex gap-1.5">
                                                            <Input
                                                                aria-label={tVault("account.passkeyRename")}
                                                                value={editingCredName}
                                                                onChange={(e) => setEditingCredName(e.target.value)}
                                                                className="h-8 text-sm"
                                                                maxLength={80}
                                                                autoFocus
                                                            />
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                className="h-8 bg-brand text-brand-foreground hover:bg-brand/90"
                                                                onClick={() => void handleRenamePasskey(cred.id)}
                                                            >
                                                                {tVault("common.save")}
                                                            </Button>
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                variant="ghost"
                                                                className="h-8"
                                                                onClick={() => setEditingCredId(null)}
                                                            >
                                                                {tVault("common.cancel")}
                                                            </Button>
                                                        </div>
                                                    ) : (
                                                        <div className="font-medium text-sm truncate flex items-center gap-1.5">
                                                            <KeyRound className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                                                            <span className="truncate">{cred.name}</span>
                                                        </div>
                                                    )}
                                                    <div className="text-base text-muted-foreground">
                                                        {tVault("account.passkeyMeta", {
                                                            registered: formatDate(cred.registeredAt),
                                                            lastUsed: formatDate(cred.lastUsedAt),
                                                        })}
                                                    </div>
                                                </div>
                                                {editingCredId !== cred.id && (
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <Button
                                                            type="button"
                                                            size="icon"
                                                            variant="ghost"
                                                            className="h-8 w-8"
                                                            aria-label={tVault("account.passkeyRename")}
                                                            title={tVault("account.passkeyRename")}
                                                            onClick={() => {
                                                                setEditingCredId(cred.id);
                                                                setEditingCredName(cred.name);
                                                            }}
                                                        >
                                                            <Pencil className="h-3.5 w-3.5" />
                                                        </Button>
                                                        <Button
                                                            type="button"
                                                            size="icon"
                                                            variant="ghost"
                                                            className="h-8 w-8 text-destructive hover:text-destructive"
                                                            aria-label={tVault("account.passkeyDelete")}
                                                            title={tVault("account.passkeyDelete")}
                                                            onClick={() =>
                                                                setConfirmState({
                                                                    kind: "delete-passkey",
                                                                    cred,
                                                                    isLast: passkeys.length === 1,
                                                                })
                                                            }
                                                        >
                                                            <Trash2 className="h-3.5 w-3.5" />
                                                        </Button>
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="pt-2 border-t flex justify-end">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="gap-2 text-destructive hover:text-destructive"
                                    onClick={() => void handleLogout()}
                                >
                                    <LogOut className="h-4 w-4" />
                                    {tVault("account.logout")}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        /* Admin Family Invite & Member Tab */
                        <div className="space-y-6 py-1">
                            <form
                                onSubmit={handleCreateInvite}
                                onCompositionStart={inviteIme.onCompositionStart}
                                onCompositionEnd={inviteIme.onCompositionEnd}
                                onKeyDown={(e) => guardFormKeyDown(e, inviteIme)}
                                className="space-y-3 rounded-xl border p-4 bg-muted/30"
                            >
                                <div className="space-y-1">
                                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                                        <UserPlus className="h-4 w-4 text-brand" aria-hidden="true" />
                                        {tVault("account.inviteHeading")}
                                    </div>
                                    <p className="text-xs text-muted-foreground leading-relaxed">
                                        {tVault("account.inviteDesc")}
                                    </p>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <div className="space-y-1">
                                        <Label htmlFor="invite-email" className="text-xs">
                                            Email *
                                        </Label>
                                        <Input
                                            id="invite-email"
                                            type="email"
                                            required
                                            placeholder={tVault("account.inviteEmailPlaceholder")}
                                            value={inviteEmail}
                                            onChange={(e) => setInviteEmail(e.target.value)}
                                            disabled={creatingInvite}
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label htmlFor="invite-name" className="text-xs">
                                            {tVault("account.displayName")}
                                        </Label>
                                        <Input
                                            id="invite-name"
                                            type="text"
                                            placeholder={tVault("account.inviteNamePlaceholder")}
                                            value={inviteName}
                                            onChange={(e) => setInviteName(e.target.value)}
                                            disabled={creatingInvite}
                                        />
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer min-h-[28px]">
                                        <Checkbox
                                            checked={inviteRole === "admin"}
                                            onCheckedChange={(v) => setInviteRole(v ? "admin" : "member")}
                                        />
                                        {tVault("account.inviteAdminCheckbox")}
                                    </label>
                                    <Button
                                        type="submit"
                                        size="sm"
                                        className="bg-brand text-brand-foreground hover:bg-brand/90"
                                        disabled={creatingInvite || !inviteEmail.trim()}
                                    >
                                        {creatingInvite ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                                        {tVault("account.inviteSubmit")}
                                    </Button>
                                </div>

                                {latestInviteUrl && (
                                    <div role="status" className="rounded-lg border bg-background p-2.5 space-y-1.5">
                                        <div className="text-xs font-medium text-foreground">
                                            {tVault("account.inviteLinkReady")}
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <Input readOnly value={latestInviteUrl} className="h-8 text-xs font-mono" />
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                className="h-8 shrink-0 gap-1"
                                                onClick={() => void handleCopyInviteUrl()}
                                            >
                                                {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                                                {copiedUrl ? tVault("common.copied") : tVault("common.copy")}
                                            </Button>
                                        </div>
                                    </div>
                                )}
                            </form>

                            {/* Pending Invites */}
                            {invites.length > 0 && (
                                <div className="space-y-2">
                                    <h3 className="text-sm font-semibold">
                                        {tVault("account.pendingInvites", { count: invites.length })}
                                    </h3>
                                    <div className="space-y-1.5">
                                        {invites.map((inv) => (
                                            <div
                                                key={inv.id}
                                                className="rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-sm"
                                            >
                                                <div className="min-w-0">
                                                    <div className="font-medium truncate">
                                                        {inv.displayName ? `${inv.displayName} (${inv.email})` : inv.email}
                                                    </div>
                                                    <div className="text-xs text-muted-foreground">
                                                        {tVault("tokens.metaExpires", { date: formatDate(inv.expiresAt) })}
                                                    </div>
                                                </div>
                                                <Button
                                                    type="button"
                                                    size="sm"
                                                    variant="ghost"
                                                    className="text-destructive hover:text-destructive shrink-0"
                                                    onClick={() => setConfirmState({ kind: "revoke-invite", inv })}
                                                >
                                                    {tVault("account.revokeInvite")}
                                                </Button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Active & Disabled Members */}
                            <div className="space-y-2">
                                <h3 className="text-sm font-semibold">
                                    {tVault("account.membersHeading", { count: members.length })}
                                </h3>
                                {loadingMembers ? (
                                    <div className="flex items-center justify-center py-4 text-sm text-muted-foreground gap-2">
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    </div>
                                ) : (
                                    <div className="space-y-1.5">
                                        {members.map((m) => (
                                            <div
                                                key={m.id}
                                                className="rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 text-sm"
                                            >
                                                <div className="min-w-0">
                                                    <div className="font-medium truncate flex items-center gap-1.5 flex-wrap">
                                                        <span>{m.displayName}</span>
                                                        <span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                                            {m.role === "admin"
                                                                ? tVault("account.roleAdmin")
                                                                : tVault("account.roleMember")}
                                                        </span>
                                                        {m.status === "disabled" && (
                                                            <span className="text-xs px-1.5 py-0.5 rounded bg-destructive/10 text-destructive">
                                                                {tVault("account.memberDisabled")}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-xs text-muted-foreground truncate">
                                                        {m.email} ·{" "}
                                                        {tVault("account.memberMeta", {
                                                            passkeys: m.passkeyCount,
                                                            lastLogin: formatDate(m.lastLoginAt),
                                                        })}
                                                    </div>
                                                </div>
                                                {m.id !== user.id && (
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        variant="ghost"
                                                        className="shrink-0 gap-1"
                                                        onClick={() =>
                                                            m.status === "active"
                                                                ? setConfirmState({ kind: "disable-member", member: m })
                                                                : void handleEnableMember(m)
                                                        }
                                                    >
                                                        {m.status === "active" ? (
                                                            <>
                                                                <Ban className="h-3.5 w-3.5 text-destructive" />
                                                                {tVault("account.disableMember")}
                                                            </>
                                                        ) : (
                                                            <>
                                                                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                                                                {tVault("account.enableMember")}
                                                            </>
                                                        )}
                                                    </Button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            <AlertDialog open={Boolean(confirmState)} onOpenChange={(o) => !o && setConfirmState(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{confirmTitle}</AlertDialogTitle>
                        <AlertDialogDescription>{confirmDesc}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{tVault("common.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => void executeConfirmedAction()}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            {tVault("common.confirm")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};

export default AccountDialog;
