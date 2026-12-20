// Copyright (c) 2026. Licensed under AGPLv3.
// Context banners for 888keep:
//   1. Family Shared Vault indicator (always visible on mobile & desktop so users never confuse
//      personal vs shared emergency notes).
//   2. Post-OTP Passkey setup promotion (when user has 0 passkeys and platform authenticator is available).

import React, { useEffect, useState } from "react";
import { KeyRound, Users, Lock, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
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

    return (
        <>
            {activeSpace === "family" ? (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-brand/10 border-b border-brand/30 px-4 py-1.5 text-xs text-foreground">
                    <div className="flex items-center gap-2 min-w-0 leading-relaxed">
                        <Users className="h-3.5 w-3.5 text-brand shrink-0" aria-hidden="true" />
                        <span className="font-semibold">{tVault("space.familyBannerTitle")}</span>
                        <span className="text-muted-foreground">
                            — {tVault("space.familyBannerDesc")}
                        </span>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1.5 shrink-0"
                        disabled={isSwitchingSpace}
                        onClick={() => void switchSpace("personal")}
                    >
                        {isSwitchingSpace ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                            <Lock className="h-3.5 w-3.5" />
                        )}
                        {tVault("space.switchToPersonal")}
                    </Button>
                </div>
            ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 border-b px-4 py-1 text-xs text-muted-foreground">
                    <div className="flex items-center gap-2 min-w-0">
                        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{tVault("space.personalBannerDesc")}</span>
                    </div>
                    <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs gap-1 text-brand hover:text-brand/80 shrink-0"
                        disabled={isSwitchingSpace}
                        onClick={() => void switchSpace("family")}
                    >
                        {isSwitchingSpace ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                            <Users className="h-3 w-3" />
                        )}
                        {tVault("space.switchToFamily")}
                    </Button>
                </div>
            )}

            {canPromotePasskey && !dismissedPromo && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-brand/10 border-b border-brand/25 px-4 py-2 text-xs sm:text-sm text-foreground">
                    <div className="flex items-center gap-2 min-w-0 leading-relaxed">
                        <KeyRound className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                        <span>{tVault("promo.passkeyText")}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                            type="button"
                            size="sm"
                            className="h-7 text-xs gap-1.5 bg-brand text-brand-foreground hover:bg-brand/90"
                            disabled={registering}
                            onClick={handleQuickRegister}
                        >
                            {registering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
                            {tVault("promo.passkeyBtn")}
                        </Button>
                        <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            aria-label={tVault("promo.dismiss")}
                            onClick={handleDismissPromo}
                        >
                            <X className="h-3.5 w-3.5" />
                        </Button>
                    </div>
                </div>
            )}
        </>
    );
};

export default VaultBanner;
