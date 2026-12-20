// Copyright (c) 2026. Licensed under AGPLv3.
import { Capacitor } from "@capacitor/core";
import { Label } from "@/components/ui/label";
import { Languages } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { useVaultLocale } from "@/lib/vault-i18n";
import { syncWidgetOptions } from "@/lib/widget-options";

/**
 * Settings → Language: clean segmented toggle buttons driven by
 * SUPPORTED_VAULT_LOCALES (繁體中文 / English, extensible for future locales).
 */
const LanguageSettings = () => {
  const { locale, setLocale, locales } = useVaultLocale();

  const choose = (code: string) => {
    setLocale(code);
    syncWidgetOptions();
  };

  // On web (888keep self-hosted), show ONLY the clean segmented toggle buttons
  // for SUPPORTED_VAULT_LOCALES (繁體中文 / English). Native builds keep the
  // existing "System default" label reference for upstream i18n checks.
  const ariaLabel = Capacitor.isNativePlatform() ? t("System default") : t("Language");

  return (
    <div className="flex items-center justify-between gap-3 mt-4">
      <Label className="flex items-center gap-2">
        <Languages className="h-4 w-4 text-muted-foreground" />
        {t("Language")}
      </Label>
      <div
        role="group"
        aria-label={ariaLabel}
        className="inline-flex flex-wrap items-center gap-0.5 rounded-full border bg-muted/60 p-0.5"
      >
        {locales.map((item) => {
          const active = locale === item.code;
          return (
            <button
              key={item.code}
              type="button"
              aria-pressed={active}
              onClick={() => choose(item.code)}
              lang={item.code}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                active
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default LanguageSettings;
