// Copyright (c) 2026. Licensed under AGPLv3.
import React from "react";
import { t } from "@/i18n";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Settings, CloudSync, Loader2, ArrowUpDown, Check, LayoutGrid, List, Search, Users, Lock, Shield, KeyRound, LogOut, Sparkles, Keyboard, Terminal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Capacitor } from "@capacitor/core";
import { useGoogleDrive } from "@/hooks/use-google-drive";
import { useOneDrive } from "@/hooks/use-one-drive";
import { useWebDav } from "@/hooks/use-webdav";
import { useDropbox } from "@/hooks/use-dropbox";
import { useCfVault } from "@/hooks/use-cf-vault";
import { useVaultAuth } from "@/context/vault-auth-provider";
import { useVaultLocale } from "@/lib/vault-i18n";
import { useLocalVaultDirty } from "@/lib/cloud-sync-state";
import { awaitPendingWrites } from "@/lib/pending-writes";
import { getRuntimeConfig } from "@/lib/runtime-config";
import AccountDialog from "@/components/AccountDialog";
import LlmAssistantDialog from "@/components/LlmAssistantDialog";
import ShortcutsDialog from "@/components/ShortcutsDialog";
import { useImeGuard } from "@/lib/ime";

import type { SortMode } from "@/lib/note-order";

interface TopBarProps {
    searchTerm: string;
    onSearchChange: (value: string) => void;
    onSettingsClick: () => void;
    sortMode?: SortMode;
    onSortModeChange?: (mode: SortMode) => void;
    viewMode: "grid" | "list";
    onViewModeChange: (mode: "grid" | "list") => void;
    startAdornment?: React.ReactNode;
    className?: string;
}

const TopBar: React.FC<TopBarProps> = ({
    searchTerm,
    onSearchChange,
    onSettingsClick,
    sortMode = "recent",
    onSortModeChange,
    viewMode,
    onViewModeChange,
    startAdornment,
    className,
}) => {
    const googleDrive = useGoogleDrive();
    const oneDrive = useOneDrive();
    const dropbox = useDropbox();
    const webDav = useWebDav();
    const cfVault = useCfVault();
    const {
        authEnabled,
        isAuthenticated,
        user,
        activeSpace,
        isSwitchingSpace,
        switchSpace,
        logout,
    } = useVaultAuth();

    const { locale, setLocale, tVault, locales } = useVaultLocale();
    const aiEnabled = Boolean(getRuntimeConfig().aiEnabled);
    const [accountDialogOpen, setAccountDialogOpen] = React.useState(false);
    const [accountDialogTab, setAccountDialogTab] = React.useState<"account" | "tokens" | "family" | "ai">("account");
    const [aiDialogOpen, setAiDialogOpen] = React.useState(false);
    const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
    const searchInputRef = React.useRef<HTMLInputElement>(null);
    const searchIme = useImeGuard();
    const [composingSearch, setComposingSearch] = React.useState<string | null>(null);
    const displaySearchTerm = composingSearch ?? searchTerm;

    React.useEffect(() => {
        const onOpenAi = () => {
            if (aiEnabled) setAiDialogOpen(true);
        };
        const onOpenShortcuts = () => setShortcutsOpen((prev) => !prev);
        const onFocusSearch = () => {
            const el = document.getElementById("keep-search-input") as HTMLInputElement | null;
            el?.focus();
            el?.select();
        };
        const onOpenTokens = () => {
            setAccountDialogTab("tokens");
            setAccountDialogOpen(true);
        };
        window.addEventListener("888keep-open-ai", onOpenAi);
        window.addEventListener("888keep-open-shortcuts", onOpenShortcuts);
        window.addEventListener("888keep-focus-search", onFocusSearch);
        window.addEventListener("888keep-open-tokens", onOpenTokens);
        return () => {
            window.removeEventListener("888keep-open-ai", onOpenAi);
            window.removeEventListener("888keep-open-shortcuts", onOpenShortcuts);
            window.removeEventListener("888keep-focus-search", onFocusSearch);
            window.removeEventListener("888keep-open-tokens", onOpenTokens);
        };
    }, [aiEnabled]);

    const activeService = React.useMemo(() => {
        if (cfVault.isConnected) {
            return {
                ...cfVault,
                id: "cfvault",
                name: activeSpace === "family" ? tVault("space.familyBannerTitle") : tVault("space.personal"),
            };
        }
        if (googleDrive.isConnected) return { ...googleDrive, id: "googledrive", name: "Google Drive" };
        if (oneDrive.isConnected) return { ...oneDrive, id: "onedrive", name: "OneDrive" };
        if (dropbox.isConnected) return { ...dropbox, id: "dropbox", name: "Dropbox" };
        if (webDav.isConnected) return { ...webDav, id: "webdav", name: "WebDAV" };
        return null;
    }, [cfVault, activeSpace, googleDrive, oneDrive, dropbox, webDav, tVault]);

    const [justSynced, setJustSynced] = React.useState(false);
    const justSyncedTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const hasLocalPendingChanges = useLocalVaultDirty(activeSpace);

    React.useEffect(() => {
        return () => {
            if (justSyncedTimeoutRef.current) clearTimeout(justSyncedTimeoutRef.current);
        };
    }, []);

    const isTokenExpired = (svc: object): boolean =>
        "isTokenExpired" in svc && !!svc.isTokenExpired;

    const handleSync = async () => {
        if (!activeService) return;
        await awaitPendingWrites();
        const result = await activeService.sync();
        if (result && result.status === "conflict" && "cloudPayload" in result) {
            window.dispatchEvent(
                new CustomEvent("open-sync-conflict", {
                    detail: {
                        service: activeService.id,
                        payload: result.cloudPayload,
                        reason: result.reason,
                    },
                }),
            );
        } else if (result && result.status === "success") {
            if (justSyncedTimeoutRef.current) clearTimeout(justSyncedTimeoutRef.current);
            setJustSynced(true);
            justSyncedTimeoutRef.current = setTimeout(() => setJustSynced(false), 1200);
        }
    };

    const isWeb = Capacitor.getPlatform() === "web";
    const showSyncButton = isWeb && activeService;
    const showPendingSyncDot = Boolean(
        showSyncButton &&
        hasLocalPendingChanges &&
        !activeService?.isSyncing &&
        !justSynced &&
        !isTokenExpired(activeService),
    );

    return (
        <div className={cn("flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 pt-[calc(0.5rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] border-b bg-background sticky top-0 z-50", className)}>
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0">
                {startAdornment}
            </div>

            <div className="relative flex-grow min-w-0 max-w-3xl mx-auto">
                <Search className="pointer-events-none absolute start-3 sm:start-4 top-1/2 h-4 w-4 sm:h-5 sm:w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                    ref={searchInputRef}
                    id="keep-search-input"
                    type="text"
                    placeholder={t("Search")}
                    aria-label={tVault("topbar.search")}
                    dir="auto"
                    className={cn(
                        "w-full h-11 sm:h-12 rounded-full border-0 bg-surface-container-high text-card-foreground shadow-elevation-0 own-words ps-10 sm:ps-12 text-base",
                        displaySearchTerm.length > 0 ? "pe-28 sm:pe-32" : "pe-20 sm:pe-24",
                    )}
                    value={displaySearchTerm}
                    onCompositionStart={(e) => {
                        searchIme.onCompositionStart();
                        setComposingSearch(e.currentTarget.value);
                    }}
                    onCompositionEnd={(e) => {
                        searchIme.onCompositionEnd();
                        const finalValue = e.currentTarget.value;
                        setComposingSearch(null);
                        onSearchChange(finalValue);
                    }}
                    onBlur={(e) => {
                        if (searchIme.isComposingRef.current) {
                            searchIme.onCompositionEnd();
                            const finalValue = e.currentTarget.value;
                            setComposingSearch(null);
                            onSearchChange(finalValue);
                        }
                    }}
                    onChange={(e) => {
                        const next = e.target.value;
                        const nativeComposing = (e.nativeEvent as { isComposing?: boolean } | undefined)?.isComposing === true;
                        if (searchIme.isComposingRef.current || nativeComposing) {
                            setComposingSearch(next);
                        } else {
                            setComposingSearch(null);
                            onSearchChange(next);
                        }
                    }}
                    onKeyDown={(e) => {
                        if (searchIme.shouldIgnoreKeyEvent(e)) return;
                        if (e.key === "Escape" && displaySearchTerm.length > 0) {
                            e.preventDefault();
                            setComposingSearch(null);
                            onSearchChange("");
                        }
                    }}
                />
                <div className="absolute end-1 top-1/2 -translate-y-1/2 flex items-center">
                    {displaySearchTerm.length > 0 && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={tVault("topbar.clearSearch")}
                            title={tVault("topbar.clearSearch")}
                            className="h-9 w-9 sm:h-10 sm:w-10 text-foreground/75 hover:text-foreground"
                            onClick={() => {
                                setComposingSearch(null);
                                onSearchChange("");
                                searchInputRef.current?.focus();
                            }}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    )}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                aria-label={tVault("topbar.sort")}
                                title={tVault("topbar.sort")}
                                className="h-9 w-9 sm:h-10 sm:w-10 text-foreground/75 hover:text-foreground"
                            >
                                <ArrowUpDown className="h-4 w-4" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem
                                onClick={() => onSortModeChange?.("recent")}
                                className="flex items-center justify-between"
                            >
                                <span>{t("Recent")}</span>
                                {sortMode === "recent" && <Check className="h-4 w-4" />}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() => onSortModeChange?.("alphabetical")}
                                className="flex items-center justify-between"
                            >
                                <span>{t("Alphabetical")}</span>
                                {sortMode === "alphabetical" && <Check className="h-4 w-4" />}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() => onSortModeChange?.("custom")}
                                className="flex items-center justify-between"
                            >
                                <span>{t("Custom", { context: "order" })}</span>
                                {sortMode === "custom" && <Check className="h-4 w-4" />}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                        variant="ghost"
                        size="icon"
                        aria-label={tVault("topbar.toggleView")}
                        title={tVault("topbar.toggleView")}
                        className="h-9 w-9 sm:h-10 sm:w-10 text-foreground/75 hover:text-foreground"
                        onClick={() => onViewModeChange(viewMode === "grid" ? "list" : "grid")}
                    >
                        {viewMode === "grid" ? <List className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
                    </Button>
                </div>
            </div>

            {showSyncButton && (
                <Button
                    variant={isTokenExpired(activeService) ? "destructive" : "ghost"}
                    size="sm"
                    onClick={handleSync}
                    disabled={activeService.isSyncing}
                    aria-label={showPendingSyncDot ? tVault("topbar.syncPending") : t("Sync")}
                    title={showPendingSyncDot ? tVault("topbar.syncPending") : t("Sync")}
                    className={cn(
                        "relative flex-shrink-0 justify-center text-muted-foreground transition-colors duration-md3-short4 ease-md3-standard px-2 md:px-3",
                        isTokenExpired(activeService) && "bg-warning hover:bg-warning/90 text-warning-foreground",
                        justSynced && "bg-success hover:bg-success text-success-foreground",
                        showPendingSyncDot && "text-foreground",
                    )}
                >
                    {activeService.isSyncing ? (
                        <Loader2 className="h-4 w-4 md:me-1.5 animate-spin" />
                    ) : justSynced ? (
                        <Check className="h-4 w-4 md:me-1.5" />
                    ) : (
                        <CloudSync className="h-4 w-4 md:me-1.5" />
                    )}
                    {showPendingSyncDot && (
                        <span
                            aria-hidden="true"
                            className="absolute top-1.5 end-1.5 h-2 w-2 rounded-full bg-warning ring-2 ring-background"
                        />
                    )}
                    <span className="hidden md:inline text-base font-medium">
                        {activeService.isSyncing
                            ? t("Syncing...")
                            : justSynced
                              ? t("Synced")
                              : isTokenExpired(activeService)
                                ? t("Session Expired")
                                : t("Sync")}
                    </span>
                </Button>
            )}

            {authEnabled && isAuthenticated && user && (
                <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
                    {/* Clear 2-button segmented switcher: Personal vs Family Shared */}
                    <div
                        role="group"
                        aria-label={tVault("space.switchTooltip")}
                        className="inline-flex items-center rounded-full border bg-muted/60 p-0.5"
                    >
                        <button
                            type="button"
                            aria-pressed={activeSpace === "personal"}
                            disabled={isSwitchingSpace}
                            onClick={() => {
                                if (activeSpace !== "personal") void switchSpace("personal");
                            }}
                            title={tVault("space.personalTip")}
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-base font-medium transition-all",
                                activeSpace === "personal"
                                    ? "bg-background text-foreground shadow-sm"
                                    : "text-muted-foreground hover:text-foreground",
                                isSwitchingSpace && "opacity-60 cursor-wait",
                            )}
                        >
                            {isSwitchingSpace && activeSpace !== "personal" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{tVault("space.personalShort")}</span>
                        </button>
                        <button
                            type="button"
                            aria-pressed={activeSpace === "family"}
                            disabled={isSwitchingSpace}
                            onClick={() => {
                                if (activeSpace !== "family") void switchSpace("family");
                            }}
                            title={tVault("space.familyTip")}
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-base font-medium transition-all",
                                activeSpace === "family"
                                    ? "bg-brand text-brand-foreground shadow-sm"
                                    : "text-muted-foreground hover:text-foreground",
                                isSwitchingSpace && "opacity-60 cursor-wait",
                            )}
                        >
                            {isSwitchingSpace && activeSpace !== "family" ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>{tVault("space.familyShort")}</span>
                        </button>
                    </div>

                    {aiEnabled && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 flex-shrink-0 hidden sm:inline-flex"
                            onClick={() => setAiDialogOpen(true)}
                            title={tVault("ai.assistantTitle")}
                            aria-label={tVault("ai.assistantTitle")}
                        >
                            <Sparkles className="h-5 w-5 text-brand" />
                        </Button>
                    )}

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 flex-shrink-0"
                                title={`${user.displayName} (${user.email})`}
                                aria-label={tVault("topbar.accountMenu")}
                            >
                                <Shield className="h-5 w-5 text-muted-foreground" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-72">
                            <div className="px-3 py-2.5 border-b text-base">
                                <div className="font-medium truncate">{user.displayName}</div>
                                <div className="text-muted-foreground truncate">{user.email}</div>
                            </div>
                            <div className="px-3 py-2.5 border-b flex items-center justify-between gap-2">
                                <span className="text-base text-muted-foreground">{tVault("auth.language")}</span>
                                <div role="group" aria-label={tVault("auth.language")} className="inline-flex items-center rounded-full border bg-muted/60 p-0.5">
                                    {locales.map((item) => (
                                        <button
                                            key={item.code}
                                            type="button"
                                            aria-pressed={locale === item.code}
                                            onClick={() => setLocale(item.code)}
                                            className={cn(
                                                "rounded-full px-3 py-1 text-base font-medium transition-colors",
                                                locale === item.code
                                                    ? "bg-background text-foreground shadow-sm"
                                                    : "text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            {item.shortLabel}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            {aiEnabled && (
                                <DropdownMenuItem
                                    onClick={() => setAiDialogOpen(true)}
                                    className="gap-2 sm:hidden"
                                >
                                    <Sparkles className="h-4 w-4 text-brand" />
                                    {tVault("ai.assistantTitle")}
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                                onClick={() => {
                                    setAccountDialogTab("account");
                                    setAccountDialogOpen(true);
                                }}
                                className="gap-2"
                            >
                                <KeyRound className="h-4 w-4" />
                                {tVault("account.menuPasskey")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() => {
                                    setAccountDialogTab("tokens");
                                    setAccountDialogOpen(true);
                                }}
                                className="gap-2"
                            >
                                <Terminal className="h-4 w-4" />
                                {tVault("account.menuTokens")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() => setShortcutsOpen(true)}
                                className="gap-2"
                            >
                                <Keyboard className="h-4 w-4" />
                                {tVault("account.menuShortcuts")}
                            </DropdownMenuItem>
                            {user.role === "admin" && (
                                <>
                                    <DropdownMenuItem
                                        onClick={() => {
                                            setAccountDialogTab("family");
                                            setAccountDialogOpen(true);
                                        }}
                                        className="gap-2"
                                    >
                                        <Users className="h-4 w-4" />
                                        {tVault("account.menuFamily")}
                                    </DropdownMenuItem>
                                    {aiEnabled && (
                                        <DropdownMenuItem
                                            onClick={() => {
                                                setAccountDialogTab("ai");
                                                setAccountDialogOpen(true);
                                            }}
                                            className="gap-2"
                                        >
                                            <Sparkles className="h-4 w-4" />
                                            {tVault("account.menuAi")}
                                        </DropdownMenuItem>
                                    )}
                                </>
                            )}
                            <DropdownMenuItem
                                onClick={() => void logout()}
                                className="gap-2 text-destructive focus:text-destructive"
                            >
                                <LogOut className="h-4 w-4" />
                                {tVault("account.logout")}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>

                    <AccountDialog
                        open={accountDialogOpen}
                        onOpenChange={setAccountDialogOpen}
                        initialTab={accountDialogTab}
                    />
                    {aiEnabled && (
                        <LlmAssistantDialog open={aiDialogOpen} onOpenChange={setAiDialogOpen} />
                    )}
                    <ShortcutsDialog
                        open={shortcutsOpen}
                        onOpenChange={setShortcutsOpen}
                        aiEnabled={aiEnabled}
                        showSpaceSwitch={authEnabled && isAuthenticated}
                        showSync={Boolean(showSyncButton)}
                    />
                </div>
            )}

            <Button
                variant="ghost"
                size="icon"
                onClick={onSettingsClick}
                aria-label={tVault("topbar.settings")}
                title={tVault("topbar.settings")}
                className="h-9 w-9 flex-shrink-0"
            >
                <Settings className="h-5 w-5 text-muted-foreground" />
            </Button>
        </div>
    );
};

export default TopBar;
