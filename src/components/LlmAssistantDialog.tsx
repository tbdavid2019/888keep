// Copyright (c) 2026. Licensed under AGPLv3.
// Grounded AI Q&A Assistant over the current space's notes (Personal or Family Emergency Vault).

import React, { useEffect, useRef, useState } from "react";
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
import { Sparkles, Send, Loader2, Trash2 } from "lucide-react";
import { loadNotes } from "@/lib/note-storage";
import { askAiNotesQa } from "@/lib/ai-client";
import { useVaultAuth } from "@/context/vault-auth-provider";
import { useVaultLocale } from "@/lib/vault-i18n";
import { useImeGuard } from "@/lib/ime";

interface ChatMessage {
    role: "user" | "assistant";
    content: string;
    meta?: {
        providerUsed?: string;
        modelUsed?: string;
        fallbacksTried?: number;
        truncatedCount?: number;
    };
}

interface AiAssistantDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

const AiAssistantDialog: React.FC<AiAssistantDialogProps> = ({ open, onOpenChange }) => {
    const { activeSpace } = useVaultAuth();
    const { locale, tVault } = useVaultLocale();
    const inputIme = useImeGuard();
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [confirmClear, setConfirmClear] = useState(false);
    const endRef = useRef<HTMLDivElement | null>(null);
    const spaceGenRef = useRef(0);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages, loading]);

    useEffect(() => {
        spaceGenRef.current += 1;
        setMessages([]);
        setError(null);
        setLoading(false);
    }, [activeSpace]);

    const sendQuestion = async (rawQuestion: string) => {
        const question = rawQuestion.trim();
        if (!question || loading) return;

        const reqGen = spaceGenRef.current;
        setError(null);
        setInput("");
        const nextHistory = [...messages, { role: "user" as const, content: question }];
        setMessages(nextHistory);
        setLoading(true);

        try {
            const allNotes = await loadNotes();
            if (spaceGenRef.current !== reqGen) return;
            const activeNotes = allNotes
                .filter((n) => !n.isDeleted)
                .sort(
                    (a, b) =>
                        Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)) ||
                        Number(b.updatedAt || 0) - Number(a.updatedAt || 0),
                )
                .map((n) => ({
                    title: n.title || "",
                    content: n.content || "",
                    tags: n.tags || [],
                    isPinned: Boolean(n.isPinned),
                    updatedAt: n.updatedAt || 0,
                }));

            if (activeNotes.length === 0) {
                setMessages([
                    ...nextHistory,
                    { role: "assistant", content: tVault("ai.noNotes") },
                ]);
                return;
            }

            const res = await askAiNotesQa({
                question,
                notes: activeNotes,
                history: messages.map((m) => ({ role: m.role, content: m.content })),
                locale,
            });
            if (spaceGenRef.current !== reqGen) return;

            if (!res.ok || !res.data.answer) {
                setError(res.data.error || tVault("ai.tagsFailed"));
                return;
            }

            setMessages([
                ...nextHistory,
                {
                    role: "assistant",
                    content: res.data.answer,
                    meta: {
                        providerUsed: res.data.providerUsed,
                        modelUsed: res.data.modelUsed,
                        fallbacksTried: res.data.fallbacksTried,
                        truncatedCount: res.data.truncatedCount,
                    },
                },
            ]);
        } catch {
            if (spaceGenRef.current === reqGen) {
                setError(tVault("auth.errNetwork"));
            }
        } finally {
            if (spaceGenRef.current === reqGen) {
                setLoading(false);
            }
        }
    };

    const spaceLabel = activeSpace === "family" ? tVault("space.family") : tVault("space.personal");

    return (
        <>
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="max-w-xl h-[80vh] max-h-[680px] flex flex-col p-0 overflow-hidden">
                    <DialogHeader className="px-5 pt-5 pb-3 border-b shrink-0">
                        <div className="flex items-center justify-between gap-2 pe-6">
                            <div>
                                <DialogTitle className="flex items-center gap-2">
                                    <Sparkles className="h-5 w-5 text-brand" aria-hidden="true" />
                                    {tVault("ai.assistantTitle")}
                                </DialogTitle>
                                <DialogDescription className="mt-1">
                                    {tVault("ai.assistantDesc", { space: spaceLabel })}
                                </DialogDescription>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-8 gap-1.5 text-brand border-brand/30 hover:bg-brand/10"
                                    onClick={() => {
                                        onOpenChange(false);
                                        window.dispatchEvent(new Event("888keep-open-batch-tags"));
                                    }}
                                >
                                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span className="text-xs font-medium">{tVault("batchTag.menu")}</span>
                                </Button>
                                {messages.length > 0 && (
                                    <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-muted-foreground"
                                    onClick={() => setConfirmClear(true)}
                                    aria-label={tVault("ai.clearChat")}
                                    title={tVault("ai.clearChat")}
                                >
                                    <Trash2 className="h-4 w-4" />
                                </Button>
                                )}
                            </div>
                        </div>
                    </DialogHeader>

                    <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                        {messages.length === 0 && (
                            <div className="space-y-3 py-4">
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="rounded-full text-xs"
                                        onClick={() => void sendQuestion(tVault("ai.quickEmergency"))}
                                    >
                                        {tVault("ai.quickEmergency")}
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="rounded-full text-xs"
                                        onClick={() => void sendQuestion(tVault("ai.quickSummary"))}
                                    >
                                        {tVault("ai.quickSummary")}
                                    </Button>
                                </div>
                            </div>
                        )}

                        {messages.map((msg, idx) => (
                            <div
                                key={idx}
                                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
                            >
                                <div
                                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${
                                        msg.role === "user"
                                            ? "bg-brand text-brand-foreground"
                                            : "bg-muted text-foreground"
                                    }`}
                                >
                                    {msg.content}
                                </div>
                                {msg.role === "assistant" && msg.meta?.modelUsed && (
                                    <div className="mt-1 px-1 text-base text-muted-foreground">
                                        {tVault("ai.providerBadge", {
                                            provider: msg.meta.providerUsed || "",
                                            model: msg.meta.modelUsed,
                                        })}
                                        {msg.meta.fallbacksTried && msg.meta.fallbacksTried > 0
                                            ? tVault("ai.fallbackNote", { count: msg.meta.fallbacksTried })
                                            : ""}
                                        {msg.meta.truncatedCount && msg.meta.truncatedCount > 0
                                            ? tVault("ai.truncatedNote", { count: msg.meta.truncatedCount })
                                            : ""}
                                    </div>
                                )}
                            </div>
                        ))}

                        {loading && (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                <span>{tVault("ai.thinking")}</span>
                            </div>
                        )}

                        {error && (
                            <div
                                role="alert"
                                className="rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                            >
                                {error}
                            </div>
                        )}

                        <div ref={endRef} />
                    </div>

                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (inputIme.isComposing()) {
                                return;
                            }
                            void sendQuestion(input);
                        }}
                        className="border-t p-3 flex items-center gap-2 shrink-0 bg-background"
                    >
                        <Input
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            {...inputIme.imeProps}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && inputIme.isComposing(e)) {
                                    e.preventDefault();
                                }
                            }}
                            placeholder={tVault("ai.askPlaceholder")}
                            disabled={loading}
                            className="flex-1 rounded-xl"
                        />
                        <Button
                            type="submit"
                            size="icon"
                            disabled={loading || !input.trim()}
                            className="rounded-xl shrink-0 bg-brand text-brand-foreground hover:bg-brand/90"
                        >
                            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                            <span className="sr-only">{tVault("ai.send")}</span>
                        </Button>
                    </form>
                </DialogContent>
            </Dialog>

            <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{tVault("ai.clearChatConfirmTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>{tVault("ai.clearChatConfirmDesc")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{tVault("common.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                setMessages([]);
                                setError(null);
                                setConfirmClear(false);
                            }}
                        >
                            {tVault("common.confirm")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};

export default AiAssistantDialog;
