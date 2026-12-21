// Copyright (c) 2026. Licensed under AGPLv3.
// Frontend client for 888keep LLM APIs (hashtag generation, grounded Q&A, model discovery, fallback chain config).

export interface LlmProviderConfig {
    id: string;
    name: string;
    type: "openai-compatible" | "cloudflare-ai";
    baseUrl: string;
    model: string;
    apiKeySlot: string;
    enabled: boolean;
    hasCredentials?: boolean;
}

export interface LlmKeySlotInfo {
    slot: string;
    configured: boolean;
}

export interface LlmConfigResponse {
    enabled: boolean;
    hasCloudflareAi: boolean;
    chain: LlmProviderConfig[];
    keySlots: LlmKeySlotInfo[];
    cloudflareModels: { id: string; name: string }[];
    error?: string;
}

const apiJson = async <T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> => {
    const res = await fetch(url, {
        credentials: "same-origin",
        headers: {
            "Content-Type": "application/json",
            ...(init?.headers || {}),
        },
        ...init,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    return { ok: res.ok, status: res.status, data };
};

export const fetchAiConfig = () => apiJson<LlmConfigResponse>("/api/ai/config");

export const saveAiConfig = (chain: LlmProviderConfig[]) =>
    apiJson<{ ok?: boolean; chain?: LlmProviderConfig[]; error?: string }>("/api/ai/config", {
        method: "PUT",
        body: JSON.stringify({ chain }),
    });

export const fetchAiModels = (payload: {
    type: "openai-compatible" | "cloudflare-ai";
    baseUrl?: string;
    apiKeySlot?: string;
}) =>
    apiJson<{ ok?: boolean; models?: string[]; error?: string }>("/api/ai/models", {
        method: "POST",
        body: JSON.stringify(payload),
    });

export const generateNoteHashtags = (payload: {
    title: string;
    content: string;
    existingTags?: string[];
    locale?: string;
}) =>
    apiJson<{
        ok?: boolean;
        tags?: string[];
        providerUsed?: string;
        modelUsed?: string;
        fallbacksTried?: number;
        error?: string;
    }>("/api/ai/hashtags", {
        method: "POST",
        body: JSON.stringify(payload),
    });

export const generateTagTaxonomy = (payload: {
    notes: { title: string; preview?: string }[];
    existingTags?: string[];
    targetCount?: number;
    locale?: string;
}) =>
    apiJson<{
        ok?: boolean;
        categories?: string[];
        providerUsed?: string;
        modelUsed?: string;
        fallbacksTried?: number;
        error?: string;
    }>("/api/ai/hashtags/taxonomy", {
        method: "POST",
        body: JSON.stringify(payload),
    });

export const generateBatchNoteHashtags = (payload: {
    items: { id: string; title: string; content: string }[];
    existingTags?: string[];
    allowedTags?: string[];
    strictTaxonomy?: boolean;
    maxTagsPerNote?: number;
    locale?: string;
}) =>
    apiJson<{
        ok?: boolean;
        results?: Record<string, string[]>;
        providerUsed?: string;
        modelUsed?: string;
        fallbacksTried?: number;
        error?: string;
    }>("/api/ai/hashtags/batch", {
        method: "POST",
        body: JSON.stringify(payload),
    });

export const askAiNotesQa = (payload: {
    question: string;
    notes: { title: string; content: string; tags?: string[]; isPinned?: boolean; updatedAt?: number }[];
    history?: { role: "user" | "assistant"; content: string }[];
    locale?: string;
}) =>
    apiJson<{
        ok?: boolean;
        answer?: string;
        providerUsed?: string;
        modelUsed?: string;
        fallbacksTried?: number;
        truncatedCount?: number;
        error?: string;
    }>("/api/ai/qa", {
        method: "POST",
        body: JSON.stringify(payload),
    });
