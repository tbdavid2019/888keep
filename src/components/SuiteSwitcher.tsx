// Copyright (c) 2026. Licensed under AGPLv3.
import React, { useEffect, useRef, useState } from "react";

const SUITE_APPS = [
    { id: "wiki", name: "888wiki", url: "https://wiki.david888.com", badge: "W" },
    { id: "keep", name: "888keep", url: "https://keep.david888.com", badge: "K" },
    { id: "ssh", name: "888CloudSSH", url: "https://ssh.david888.com", badge: "S" },
    { id: "tools", name: "888tools", url: "https://tool.david888.com", badge: "T" },
    { id: "2fa", name: "8882fa", url: "https://2fa.david888.com", badge: "2" },
    { id: "passwd", name: "888PassWD", url: "https://passwd.david888.com", badge: "P" },
    { id: "box", name: "888box", url: "https://box.david888.com", badge: "B" },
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
        document.addEventListener("click", onDocClick);
        return () => document.removeEventListener("click", onDocClick);
    }, [open]);

    return (
        <div ref={rootRef} className="fixed bottom-4 left-4 z-50">
            {open && (
                <div
                    role="menu"
                    className="mb-2 w-52 rounded-xl border border-border bg-popover/95 p-2 text-popover-foreground shadow-xl backdrop-blur-md"
                >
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
