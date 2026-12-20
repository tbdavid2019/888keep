// Copyright (c) 2026. Licensed under AGPLv3.
// Non-intrusive vault context controls for 888keep:
//   1. Bottom-left info / alert indicator (keeps the top workspace clean like Google Keep).
//      Clicking opens a popover explaining the active space (Personal vs Family Shared)
//      with a one-click switch button.
//   2. Dismissible post-OTP Passkey setup banner (only when passkeyCount === 0).

import React, { useEffect, useState } from "react";
import { KeyRound, Users, Lock, Loader2, X, Info, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useVaultAuth } from "@/context/vault-auth-provider";
import { getPasskeyCapabilities, registerPasskey } from "@/lib/passkey-client";
import { useVaultLocale } from "@/lib/vault-i18n";
import { showError, showSuccess } from "@/utils/toast";

const PROMO_DISMISS_KEY = "888keep-passkey-promo-dismissed";

const VaultBanner: React.FC = () => {
    const { tVault } = useVaultLocale();
    const {
        authEnabled,
        isAuthenticated,
        activeSpace,
        isSwitchingSpace,
        switchSpace,
        passkeyCount,
        setPasskeyCount,
    } = useVaultAuth();

    const [canPromotePasskey, setCanPromotePasskey] = useState(false);
    const [dismissedPromo, setDismissedPromo] = useState(() => {
        try {
            return sessionStorage.getItem(PROMO_DISMISS_KEY) === "1";
        } catch {
            return false;
        }
    });
    const [registering, setRegistering] = useState(false);

    useEffect(() => {
        if (!authEnabled || !isAuthenticated || passkeyCount > 0) {
            setCanPromotePasskey(false);
            return;
        }
        let active = true;
        void getPasskeyCapabilities().then((caps) => {
            if (active) {
                setCanPromotePasskey(caps.platformAuthenticator && caps.conditionalGet);
            }
        });
        return () => {
            active = false;
        };
    }, [authEnabled, isAuthenticated, passkeyCount]);

    if (!authEnabled || !isAuthenticated) return null;

    const handleQuickRegister = async () => {
        setRegistering(true);
        try {
            const res = await registerPasskey({ promotion: true });
            if (res.ok) {
                setPasskeyCount(passkeyCount + 1);
                showSuccess(tVault("promo.passkeySuccess"));
            } else if (!res.cancelled && res.error) {
                showError(res.error);
            }
        } finally {
            setRegistering(false);
        }
    };

    const handleDismissPromo = () => {
        setDismissedPromo(true);
        try {
            sessionStorage.setItem(PROMO_DISMISS_KEY, "1");
        } catch {
            // Ignore
        }
    };

    const isFamily = activeSpace === "family";

    return (
        <>
            {canPromotePasskey && !dismissedPromo && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-brand/10 border-b border-brand/25 px-4 py-2.5 text-base text-foreground">
                    <div className="flex items-center gap-2 min-w-0 leading-relaxed">
                        <KeyRound className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                        <span>{tVault("promo.passkeyText")}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Button
                            type="button"
                            size="sm"
                            className="h-9 text-base gap-1.5 bg-brand text-brand-foreground hover:bg-brand/90"
                            disabled={registering}
                            onClick={handleQuickRegister}
                        >
                            {registering ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                                <KeyRound className="h-4 w-4" />
                            )}
                            {tVault("promo.passkeyBtn")}
                        </Button>
                        <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9"
                            aria-label={tVault("promo.dismiss")}
                            onClick={handleDismissPromo}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            )}

            {/* Quiet bottom-left space info / alert trigger (no permanent top bar stealing height) */}
            <div className="fixed start-4 bottom-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] z-40">
                <Popover>
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            aria-label={
                                isFamily
                                    ? tVault("space.familyBannerTitle")
                                    : tVault("space.personal")
                            }
                            title={
                                isFamily
                                    ? tVault("space.familyBannerTitle")
                                    : tVault("space.personalBannerDesc")
                            }
                            className={`inline-flex items-center gap-1.5 rounded-full border shadow-elevation-1 transition-colors ${
                                isFamily
                                    ? "h-10 px-3 bg-brand/15 border-brand/40 text-brand hover:bg-brand/25"
                                    : "h-10 w-10 justify-center bg-card/90 border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                            }`}
                        >
                            {isFamily ? (
                                <>
                                    <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
                                    <span className="text-base font-medium hidden sm:inline">
                                        {tVault("space.familyShort")}
                                    </span>
                                </>
                            ) : (
                                <Info className="h-5 w-5 shrink-0" aria-hidden="true" />
                            )}
                        </button>
                    </PopoverTrigger>
                    <PopoverContent side="top" align="start" className="w-80 space-y-3 p-4">
                        <div className="flex items-start gap-2.5">
                            {isFamily ? (
                                <Users className="h-5 w-5 text-brand shrink-0 mt-0.5" aria-hidden="true" />
                            ) : (
                                <Lock className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" aria-hidden="true" />
                            )}
                            <div className="space-y-1 text-base leading-relaxed">
                                <div className="font-semibold text-foreground">
                                    {isFamily
                                        ? tVault("space.familyBannerTitle")
                                        : tVault("space.personal")}
                                </div>
                                <p className="text-muted-foreground">
                                    {isFamily
                                        ? tVault("space.familyBannerDesc")
                                        : tVault("space.personalBannerDesc")}
                                </p>
                            </div>
                        </div>
                        <Button
                            type="button"
                            size="sm"
                            variant={isFamily ? "outline" : "default"}
                            className={`w-full h-10 text-base gap-2 ${
                                isFamily ? "" : "bg-brand text-brand-foreground hover:bg-brand/90"
                            }`}
                            disabled={isSwitchingSpace}
                            onClick={() => void switchSpace(isFamily ? "personal" : "family")}
                        >
                            {isSwitchingSpace ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                            ) : isFamily ? (
                                <Lock className="h-4 w-4" />
                            ) : (
                                <Users className="h-4 w-4" />
                            )}
                            {isFamily
                                ? tVault("space.switchToPersonal")
                                : tVault("space.switchToFamily")}
                        </Button>
                    </PopoverContent>
                </Popover>
            </div>
        </>
    );
};

export default VaultBanner;
