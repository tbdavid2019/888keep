// Copyright (c) 2026. Licensed under AGPLv3.
// Keyboard shortcuts cheat sheet dialog triggered by "?" or the TopBar menu.

import React from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Keyboard } from "lucide-react";
import { useVaultLocale, type VaultMessageKey } from "@/lib/vault-i18n";

interface ShortcutsDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    aiEnabled?: boolean;
    showSpaceSwitch?: boolean;
    showSync?: boolean;
}

interface ShortcutRow {
    keys: string[];
    labelKey: VaultMessageKey;
    visible?: boolean;
}

const isMacPlatform = () =>
    typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);

const formatKey = (key: string, isMac: boolean): string => {
    if (isMac) return key;
    return key.replace(/⌘/g, "Ctrl+").replace(/⇧/g, "Shift+");
};

const ShortcutsDialog: React.FC<ShortcutsDialogProps> = ({
    open,
    onOpenChange,
    aiEnabled = true,
    showSpaceSwitch = true,
    showSync = true,
}) => {
    const { locale, tVault } = useVaultLocale();
    const isMac = React.useMemo(() => isMacPlatform(), []);

    const groups: { titleKey: VaultMessageKey; rows: ShortcutRow[] }[] = [
        {
            titleKey: "shortcuts.groupNav",
            rows: [
                { keys: ["/", "⌘K"], labelKey: "shortcuts.search" },
                { keys: ["V"], labelKey: "shortcuts.toggleView" },
                { keys: ["⌘⇧M"], labelKey: "shortcuts.toggleMarkdown" },
                { keys: ["?"], labelKey: "shortcuts.help" },
                { keys: ["Esc"], labelKey: "shortcuts.closeDialog" },
            ],
        },
        {
            titleKey: "shortcuts.groupCreate",
            rows: [
                { keys: ["C"], labelKey: "shortcuts.newNote" },
                { keys: ["L"], labelKey: "shortcuts.newList" },
                { keys: ["D"], labelKey: "shortcuts.newDrawing" },
                { keys: ["A"], labelKey: "shortcuts.askAi", visible: aiEnabled },
            ],
        },
        {
            titleKey: "shortcuts.groupVault",
            rows: [
                { keys: ["⇧S"], labelKey: "shortcuts.switchSpace", visible: showSpaceSwitch },
                { keys: ["⌘⇧S"], labelKey: "shortcuts.syncNow", visible: showSync },
                { keys: ["⌘,"], labelKey: "shortcuts.settings" },
            ],
        },
    ];

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Keyboard className="h-5 w-5 text-brand" aria-hidden="true" />
                        {tVault("shortcuts.title")}
                    </DialogTitle>
                    <DialogDescription>
                        {locale === "en"
                            ? "Single keys work when you are not typing inside an input or dialog. Space switching uses Shift+S to prevent accidental flips."
                            : "未在輸入框或對話框中打字時可直接按單鍵操作；切換空間採 Shift+S 以防誤觸。"}
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4">
                    {groups.map((group) => {
                        const visibleRows = group.rows.filter((r) => r.visible !== false);
                        if (visibleRows.length === 0) return null;
                        return (
                            <div key={group.titleKey} className="space-y-1.5">
                                <h3 className="text-xs font-semibold text-muted-foreground px-1">
                                    {tVault(group.titleKey)}
                                </h3>
                                <div className="divide-y rounded-xl border bg-muted/20">
                                    {visibleRows.map((row) => (
                                        <div
                                            key={row.labelKey}
                                            className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs"
                                        >
                                            <span className="text-foreground">{tVault(row.labelKey)}</span>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                {row.keys.map((k, idx) => (
                                                    <React.Fragment key={k}>
                                                        {idx > 0 && (
                                                            <span className="text-base text-muted-foreground">
                                                                {tVault("shortcuts.or")}
                                                            </span>
                                                        )}
                                                        <kbd className="rounded-md border bg-background px-2.5 py-0.5 font-mono text-base font-medium text-foreground shadow-sm">
                                                            {formatKey(k, isMac)}
                                                        </kbd>
                                                    </React.Fragment>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </DialogContent>
        </Dialog>
    );
};

export default ShortcutsDialog;
