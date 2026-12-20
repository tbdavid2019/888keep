// Copyright (c) 2026. Licensed under AGPLv3.
// In-browser WebMCP tool registration for 888keep (strictly feature-detected).
// Exposes scoped tools on `navigator.modelContext` (preferred) / `document.modelContext`
// when available (e.g., Chrome M146+ with WebMCP enabled).

import { loadNotes, saveNote } from "@/lib/note-storage";
import { BODY_MAX, TITLE_MAX } from "@/lib/note-limits";
import { askAiNotesQa } from "@/lib/ai-client";
import { safeRandomUUID } from "@/lib/utils";
import type { Note } from "@/types/note";

interface WebMcpToolDefinition {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    annotations?: {
        readOnlyHint?: boolean;
        destructiveHint?: boolean;
    };
    execute: (args: Record<string, unknown>) => Promise<unknown>;
}

interface ModelContextLike {
    registerTool?: (tool: WebMcpToolDefinition, options?: { signal?: AbortSignal }) => void | Promise<void>;
    unregisterTool?: (name: string) => void;
}

const getModelContext = (): ModelContextLike | null => {
    if (typeof window === "undefined") return null;
    const navCtx = (navigator as unknown as { modelContext?: ModelContextLike }).modelContext;
    if (navCtx && typeof navCtx.registerTool === "function") return navCtx;
    const docCtx = (document as unknown as { modelContext?: ModelContextLike }).modelContext;
    if (docCtx && typeof docCtx.registerTool === "function") return docCtx;
    return null;
};

let activeGeneration = 0;

export interface RegisterWebMcpOptions {
    space: "personal" | "family";
    locale: string;
    aiEnabled?: boolean;
    isSwitchingSpace?: boolean;
    onNotesChanged: () => Promise<void> | void;
}

const summarizeNote = (n: Note, maxContent = 1200) => ({
    id: n.id,
    title: n.title || "",
    content: (n.content || "").slice(0, maxContent),
    truncated: (n.content || "").length > maxContent,
    tags: n.tags || [],
    type: n.type,
    isPinned: Boolean(n.isPinned),
    isArchived: Boolean(n.isArchived),
    updatedAt: n.updatedAt,
});

const safeString = (val: unknown, maxLen = 500): string =>
    typeof val === "string" ? val.slice(0, maxLen) : "";

const safeLimit = (val: unknown, fallback = 30, max = 100): number => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.min(Math.floor(n), max);
};

export const registerVaultWebMcpTools = ({
    space,
    locale,
    aiEnabled = false,
    isSwitchingSpace = false,
    onNotesChanged,
}: RegisterWebMcpOptions): (() => void) => {
    const ctx = getModelContext();
    if (!ctx?.registerTool) return () => {};

    const generation = ++activeGeneration;
    const controller = new AbortController();
    const registeredNames: string[] = [];

    const ensureReady = () => {
        if (controller.signal.aborted || generation !== activeGeneration || isSwitchingSpace) {
            return { error: "Vault space is currently switching. Please retry in a moment." };
        }
        return null;
    };

    const tools: WebMcpToolDefinition[] = [
        {
            name: "888keep_list_notes",
            description: `List active notes in the current 888keep space (${space}), sorted by most recently updated.`,
            annotations: { readOnlyHint: true },
            inputSchema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    tag: { type: "string", maxLength: 40, description: "Optional tag/label filter" },
                    limit: { type: "number", minimum: 1, maximum: 100, description: "Max notes to return (default 30)" },
                },
            },
            execute: async (args) => {
                const blocked = ensureReady();
                if (blocked) return blocked;
                const notes = await loadNotes();
                const tag = safeString(args?.tag, 40).trim();
                const limit = safeLimit(args?.limit, 30, 100);
                const list = notes
                    .filter((n) => !n.isDeleted && !n.isArchived)
                    .filter((n) => (!tag ? true : n.tags?.includes(tag)))
                    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
                    .slice(0, limit)
                    .map((n) => summarizeNote(n));
                return { space, count: list.length, notes: list };
            },
        },
        {
            name: "888keep_search_notes",
            description: `Search notes in the current 888keep space (${space}) by keyword.`,
            annotations: { readOnlyHint: true },
            inputSchema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    query: { type: "string", maxLength: 200, description: "Search keyword" },
                },
                required: ["query"],
            },
            execute: async (args) => {
                const blocked = ensureReady();
                if (blocked) return blocked;
                const q = safeString(args?.query, 200).trim().toLowerCase();
                const notes = await loadNotes();
                const matches = notes
                    .filter((n) => !n.isDeleted)
                    .filter((n) => {
                        if (!q) return true;
                        return `${n.title}\n${n.content}\n${(n.tags || []).join(" ")}`.toLowerCase().includes(q);
                    })
                    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
                    .slice(0, 30)
                    .map((n) => summarizeNote(n));
                return { space, query: q, count: matches.length, notes: matches };
            },
        },
        {
            name: "888keep_get_note",
            description: "Retrieve a single note by its ID (excludes raw inline image blobs).",
            annotations: { readOnlyHint: true },
            inputSchema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    id: { type: "string", maxLength: 128, description: "Note ID" },
                },
                required: ["id"],
            },
            execute: async (args) => {
                const blocked = ensureReady();
                if (blocked) return blocked;
                const id = safeString(args?.id, 128).trim();
                if (!id) return { error: "Note ID is required." };
                const notes = await loadNotes();
                const found = notes.find((n) => n.id === id);
                if (!found) return { error: "Note not found" };
                return {
                    space,
                    note: {
                        ...summarizeNote(found, BODY_MAX),
                        hasImages: Boolean(found.images?.length),
                        isDeleted: Boolean(found.isDeleted),
                        createdAt: found.createdAt,
                    },
                };
            },
        },
        {
            name: "888keep_list_tags",
            description: `List all tags/labels used in the current 888keep space (${space}).`,
            annotations: { readOnlyHint: true },
            inputSchema: { type: "object", additionalProperties: false, properties: {} },
            execute: async () => {
                const blocked = ensureReady();
                if (blocked) return blocked;
                const notes = await loadNotes();
                const tags = new Set<string>();
                for (const n of notes) {
                    if (n.isDeleted) continue;
                    for (const t of n.tags || []) tags.add(t);
                }
                return { space, tags: Array.from(tags).sort() };
            },
        },
        {
            name: "888keep_create_note",
            description: `Create a new note in the current 888keep space (${space}).`,
            annotations: { readOnlyHint: false, destructiveHint: false },
            inputSchema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    title: { type: "string", maxLength: TITLE_MAX, description: "Note title" },
                    content: { type: "string", maxLength: BODY_MAX, description: "Note body (Markdown supported)" },
                    tags: {
                        type: "array",
                        maxItems: 20,
                        items: { type: "string", maxLength: 40 },
                        description: "Optional tags (max 20)",
                    },
                    type: { type: "string", enum: ["text", "list"] },
                },
            },
            execute: async (args) => {
                const blocked = ensureReady();
                if (blocked) return blocked;
                const title = safeString(args?.title, TITLE_MAX);
                const content = safeString(args?.content, BODY_MAX);
                if (!title.trim() && !content.trim()) {
                    return { error: "Either title or content is required." };
                }
                const now = Date.now();
                const tags = Array.isArray(args?.tags)
                    ? Array.from(
                          new Set(
                              args.tags
                                  .filter((t): t is string => typeof t === "string")
                                  .map((t) => t.replace(/^#+/, "").trim())
                                  .filter((t) => t.length > 0 && t.length <= 40),
                          ),
                      ).slice(0, 20)
                    : [];
                const note: Note = {
                    id: safeRandomUUID(),
                    title,
                    content,
                    type: args?.type === "list" ? "list" : "text",
                    tags,
                    isPinned: false,
                    isArchived: false,
                    isDeleted: false,
                    createdAt: now,
                    updatedAt: now,
                };
                try {
                    await saveNote(note);
                    await onNotesChanged();
                    return { ok: true, space, note: summarizeNote(note, BODY_MAX) };
                } catch (err) {
                    return { error: err instanceof Error ? err.message : "Failed to save note." };
                }
            },
        },
    ];

    if (aiEnabled) {
        tools.push({
            name: "888keep_ask_ai",
            description: `Ask a question grounded in the notes of the current 888keep space (${space}).`,
            annotations: { readOnlyHint: true },
            inputSchema: {
                type: "object",
                additionalProperties: false,
                properties: {
                    question: { type: "string", maxLength: 1000, description: "Question to answer from the notes" },
                },
                required: ["question"],
            },
            execute: async (args) => {
                const blocked = ensureReady();
                if (blocked) return blocked;
                const question = safeString(args?.question, 1000).trim();
                if (!question) return { error: "Question is required." };
                const notes = await loadNotes();
                const active = notes
                    .filter((n) => !n.isDeleted)
                    .sort((a, b) => Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned)) || Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
                    .map((n) => ({
                        title: n.title || "",
                        content: n.content || "",
                        tags: n.tags || [],
                        isPinned: Boolean(n.isPinned),
                        updatedAt: n.updatedAt || 0,
                    }));
                const res = await askAiNotesQa({ question, notes: active, locale });
                if (!res.ok) return { error: res.data.error || "AI query failed." };
                return {
                    space,
                    answer: res.data.answer,
                    modelUsed: res.data.modelUsed,
                    truncatedCount: res.data.truncatedCount || 0,
                };
            },
        });
    }

    for (const tool of tools) {
        try {
            const maybePromise = ctx.registerTool(tool, { signal: controller.signal });
            if (maybePromise && typeof (maybePromise as Promise<void>).catch === "function") {
                (maybePromise as Promise<void>).catch((err) => {
                    console.warn(`WebMCP registerTool(${tool.name}) rejected:`, err);
                });
            }
            registeredNames.push(tool.name);
        } catch (err) {
            console.warn(`WebMCP registerTool(${tool.name}) skipped:`, err);
        }
    }

    return () => {
        controller.abort();
        // Only unregister if no newer mount has replaced these tools
        if (generation === activeGeneration && typeof ctx.unregisterTool === "function") {
            for (const name of registeredNames) {
                try {
                    ctx.unregisterTool(name);
                } catch {
                    // Ignore
                }
            }
        }
    };
};
