// Copyright (c) 2026. Licensed under AGPLv3.
// Non-intrusive post-OTP Passkey setup banner (only when passkeyCount === 0).

import React, { useEffect, useState } from "react";
import { KeyRound, Loader2, X } from "lucide-react";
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

    if (!authEnabled || !isAuthenticated || passkeyCount > 0 || !canPromotePasskey || dismissedPromo) {
        return null;
    }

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
    );
};

export default VaultBanner;
