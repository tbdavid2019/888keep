// Copyright (c) 2026. Licensed under AGPLv3.
import React, { useEffect, useRef, useState } from "react";
import { isImeComposingEvent } from "@/lib/ime";

const SUITE_APPS = [
    { id: "wiki", name: "888wiki", url: "https://wiki.david888.com", badge: "W" },
    { id: "keep", name: "888keep", url: "https://keep.david888.com", badge: "K" },
    { id: "ssh", name: "888CloudSSH", url: "https://ssh.david888.com", badge: "S" },
    { id: "tools", name: "888tools", url: "https://tool.david888.com", badge: "T" },
    { id: "2fa", name: "8882fa", url: "https://2fa.david888.com", badge: "2" },
    { id: "passwd", name: "888PassWD", url: "https://passwd.david888.com", badge: "P" },
    { id: "box", name: "888box", url: "https://box.david888.com", badge: "B" },
] as const;

const SUITE_SERVICES = [
    { id: "2md", name: "2MD", url: "https://2md.david888.com", badge: "2M" },
    { id: "news", name: "888news", url: "https://news2.david888.com", badge: "AI" },
    { id: "stockbot", name: "StockBot", url: "https://bot.david888.com", badge: "ST" },
    { id: "stockquant", name: "StockQuant", url: "https://stockdata.david888.com", badge: "SQ" },
    { id: "storepulse", name: "Store Pulse", url: "https://storepulse.david888.com", badge: "SP" },
    { id: "font", name: "Font Workbench", url: "https://font.david888.com", badge: "FN" },
    { id: "webtalk", name: "WebTalk 333", url: "https://webtalk.david888.com", badge: "WT" },
    { id: "a2a", name: "888a2a-lite", url: "https://a2a.david888.com", badge: "A2" },
    { id: "podcast", name: "Daily Podcast", url: "https://podcast.david888.com", badge: "PC" },
    { id: "qimen", name: "奇門遁甲", url: "https://qi.david888.com", badge: "QI" },
    { id: "ip", name: "888ip", url: "https://ip.david888.com", badge: "IP" },
] as const;

export const SuiteSwitcher: React.FC = () => {
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDocClick = (event: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (isImeComposingEvent(event)) return;
            if (event.key === "Escape") {
                setOpen(false);
            }
        };
        document.addEventListener("click", onDocClick);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("click", onDocClick);
            window.removeEventListener("keydown", onKeyDown);
        };
    }, [open]);

    return (
        <div ref={rootRef} className="fixed bottom-4 left-4 z-50">
            {open && (
                <div
                    role="menu"
                    className="mb-2 max-h-[min(62vh,420px)] w-60 overflow-y-auto rounded-xl border border-border bg-popover/95 p-2 text-popover-foreground shadow-xl backdrop-blur-md"
                >
                    <div className="px-2 pb-1 pt-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        888 生產力套件
                    </div>
                    {SUITE_APPS.map((app) => (
                        <a
                            key={app.id}
                            href={app.url}
                            target={app.id === "keep" ? "_self" : "_blank"}
                            rel="noopener noreferrer"
                            role="menuitem"
                            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-accent ${
                                app.id === "keep" ? "opacity-60" : ""
                            }`}
                        >
                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-xs font-bold">
                                {app.badge}
                            </span>
                            <span>{app.name}</span>
                        </a>
                    ))}
                    <div className="mt-1.5 border-t border-border/60 px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        其他線上服務
                    </div>
                    {SUITE_SERVICES.map((app) => (
                        <a
                            key={app.id}
                            href={app.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            role="menuitem"
                            className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors hover:bg-accent"
                        >
                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted text-[11px] font-bold">
                                {app.badge}
                            </span>
                            <span>{app.name}</span>
                        </a>
                    ))}
                </div>
            )}
            <button
                type="button"
                onClick={(event) => {
                    event.stopPropagation();
                    setOpen((prev) => !prev);
                }}
                aria-expanded={open}
                aria-haspopup="menu"
                title="888 Suite"
                className="rounded-full border border-border bg-popover/90 px-3 py-1.5 text-xs font-semibold text-popover-foreground shadow-md backdrop-blur-md transition-colors hover:bg-accent"
            >
                ⊞ 888
            </button>
        </div>
    );
};
