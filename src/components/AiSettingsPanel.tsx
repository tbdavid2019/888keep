// Copyright (c) 2026. Licensed under AGPLv3.
// Admin LLM Provider & Fallback Chain configuration panel (OpenAI-compatible + Cloudflare Workers AI).

import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ArrowUp, ArrowDown, Plus, Trash2, RefreshCw, Loader2, Save, CheckCircle2, AlertCircle } from "lucide-react";
import {
    fetchAiConfig,
    fetchAiModels,
    saveAiConfig,
    type LlmKeySlotInfo,
    type LlmProviderConfig,
} from "@/lib/ai-client";
import { useVaultLocale } from "@/lib/vault-i18n";
import { showError, showSuccess } from "@/utils/toast";

const AiSettingsPanel: React.FC = () => {
    const { locale, tVault } = useVaultLocale();
    const isEn = locale === "en";
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [chain, setChain] = useState<LlmProviderConfig[]>([]);
    const [keySlots, setKeySlots] = useState<LlmKeySlotInfo[]>([]);
    const [modelsByProvider, setModelsByProvider] = useState<Record<string, string[]>>({});
    const [fetchingModelsId, setFetchingModelsId] = useState<string | null>(null);

    const loadConfig = useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetchAiConfig();
            if (res.ok) {
                setChain(res.data.chain || []);
                setKeySlots(res.data.keySlots || []);
                const cfIds = (res.data.cloudflareModels || []).map((m) => m.id);
                const initialMap: Record<string, string[]> = {};
                for (const p of res.data.chain || []) {
                    if (p.type === "cloudflare-ai") {
                        initialMap[p.id] = cfIds;
                    }
                }
                setModelsByProvider(initialMap);
            } else {
                showError(res.data.error || tVault("ai.loadConfigFailed"));
            }
        } catch (err) {
            console.error("Failed to load AI config:", err);
            showError(tVault("ai.loadConfigFailed"));
        } finally {
            setLoading(false);
        }
    }, [tVault]);

    useEffect(() => {
        void loadConfig();
    }, [loadConfig]);

    const updateItem = (idx: number, patch: Partial<LlmProviderConfig>) => {
        setChain((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
    };

    const moveItem = (idx: number, dir: -1 | 1) => {
        setChain((prev) => {
            const target = idx + dir;
            if (target < 0 || target >= prev.length) return prev;
            const copy = [...prev];
            const [moved] = copy.splice(idx, 1);
            copy.splice(target, 0, moved);
            return copy;
        });
    };

    const removeItem = (idx: number) => {
        setChain((prev) => prev.filter((_, i) => i !== idx));
    };

    const addItem = () => {
        if (chain.length >= 8) return;
        const nextNum = chain.length + 1;
        setChain((prev) => [
            ...prev,
            {
                id: `fallback-${Date.now()}`,
                name: `Fallback ${nextNum}`,
                type: "openai-compatible",
                baseUrl: "https://api.openai.com/v1",
                model: "gpt-4o-mini",
                apiKeySlot: "LLM_FALLBACK_2_API_KEY",
                enabled: true,
            },
        ]);
    };

    const handleFetchModels = async (provider: LlmProviderConfig) => {
        setFetchingModelsId(provider.id);
        try {
            const res = await fetchAiModels({
                type: provider.type,
                baseUrl: provider.baseUrl,
                apiKeySlot: provider.apiKeySlot,
            });
            if (!res.ok || !res.data.models) {
                showError(res.data.error || tVault("ai.modelsFailed"));
                return;
            }
            setModelsByProvider((prev) => ({ ...prev, [provider.id]: res.data.models || [] }));
            showSuccess(tVault("ai.modelsLoaded", { count: res.data.models.length }));
        } finally {
            setFetchingModelsId(null);
        }
    };

    const handleSave = async () => {
        setSaving(true);
        try {
            const res = await saveAiConfig(chain);
            if (!res.ok) {
                showError(res.data.error || tVault("ai.saveConfigFailed"));
                return;
            }
            if (res.data.chain) setChain(res.data.chain);
            showSuccess(tVault("ai.saved"));
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
            </div>
        );
    }

    return (
        <div className="space-y-4 py-1">
            <div className="space-y-1">
                <h3 className="text-sm font-semibold">{tVault("ai.configTitle")}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                    {tVault("ai.configDesc")}
                </p>
            </div>

            <div className="space-y-3">
                {chain.map((provider, idx) => {
                    const models = modelsByProvider[provider.id] || [];
                    const datalistId = `models-${provider.id}`;
                    return (
                        <div key={provider.id} className="rounded-xl border p-3 space-y-2.5 bg-muted/20">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-brand/15 text-brand font-semibold shrink-0">
                                        #{idx + 1}
                                    </span>
                                    <Input
                                        value={provider.name}
                                        onChange={(e) => updateItem(idx, { name: e.target.value })}
                                        className="h-8 text-xs font-medium"
                                        placeholder={isEn ? "Provider name" : "節點名稱"}
                                    />
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                    <label className="flex items-center gap-1.5 text-xs cursor-pointer me-1">
                                        <Checkbox
                                            checked={provider.enabled}
                                            onCheckedChange={(v) => updateItem(idx, { enabled: Boolean(v) })}
                                        />
                                        {isEn ? "On" : "啟用"}
                                    </label>
                                    <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7"
                                        disabled={idx === 0}
                                        onClick={() => moveItem(idx, -1)}
                                        aria-label={tVault("ai.moveUp")}
                                        title={tVault("ai.moveUp")}
                                    >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                    </Button>
                                    <Button
                                        type="button"
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7"
                                        disabled={idx === chain.length - 1}
                                        onClick={() => moveItem(idx, 1)}
                                        aria-label={tVault("ai.moveDown")}
                                        title={tVault("ai.moveDown")}
                                    >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                    </Button>
                                    {chain.length > 1 && (
                                        <Button
                                            type="button"
                                            size="icon"
                                            variant="ghost"
                                            className="h-7 w-7 text-destructive hover:text-destructive"
                                            onClick={() => removeItem(idx)}
                                            aria-label={tVault("ai.removeProvider")}
                                            title={tVault("ai.removeProvider")}
                                        >
                                            <Trash2 className="h-3.5 w-3.5" />
                                        </Button>
                                    )}
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div className="space-y-1">
                                    <Label className="text-[11px]">{isEn ? "Provider type" : "供應商類型"}</Label>
                                    <select
                                        value={provider.type}
                                        onChange={(e) =>
                                            updateItem(idx, {
                                                type: e.target.value as "openai-compatible" | "cloudflare-ai",
                                            })
                                        }
                                        className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                                    >
                                        <option value="openai-compatible">
                                            {isEn ? "OpenAI-compatible API" : "OpenAI 相容 API"}
                                        </option>
                                        <option value="cloudflare-ai">Cloudflare Workers AI</option>
                                    </select>
                                </div>

                                {provider.type === "openai-compatible" ? (
                                    <div className="space-y-1">
                                        <Label className="text-[11px]">{isEn ? "API key secret" : "金鑰 Secret 名稱"}</Label>
                                        <select
                                            value={provider.apiKeySlot}
                                            onChange={(e) => updateItem(idx, { apiKeySlot: e.target.value })}
                                            className="w-full h-8 rounded-md border bg-background px-2 text-xs"
                                        >
                                            <option value="">{isEn ? "-- Select secret --" : "-- 請選擇 Secret --"}</option>
                                            {keySlots.map((slot) => (
                                                <option key={slot.slot} value={slot.slot}>
                                                    {slot.slot} ({slot.configured ? tVault("ai.configured") : tVault("ai.notConfigured")})
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                ) : (
                                    <div className="flex items-end pb-1 text-xs">
                                        {provider.hasCredentials !== false ? (
                                            <span className="flex items-center gap-1 text-success">
                                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                                {tVault("ai.cfReady")}
                                            </span>
                                        ) : (
                                            <span className="flex items-center gap-1 text-warning">
                                                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                                {tVault("ai.cfMissing")}
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>

                            {provider.type === "openai-compatible" && (
                                <div className="space-y-1">
                                    <Label className="text-[11px]">Base URL</Label>
                                    <Input
                                        value={provider.baseUrl}
                                        onChange={(e) => updateItem(idx, { baseUrl: e.target.value })}
                                        className="h-8 text-xs font-mono"
                                        placeholder="https://api.openai.com/v1"
                                    />
                                </div>
                            )}

                            <div className="space-y-1">
                                <Label className="text-[11px]">Model ID</Label>
                                <div className="flex gap-1.5">
                                    <Input
                                        list={datalistId}
                                        value={provider.model}
                                        onChange={(e) => updateItem(idx, { model: e.target.value })}
                                        className="h-8 text-xs font-mono flex-1"
                                        placeholder={
                                            provider.type === "cloudflare-ai"
                                                ? "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
                                                : "gpt-4o-mini"
                                        }
                                    />
                                    <datalist id={datalistId}>
                                        {models.map((m) => (
                                            <option key={m} value={m} />
                                        ))}
                                    </datalist>
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        className="h-8 text-xs gap-1 shrink-0"
                                        disabled={fetchingModelsId === provider.id}
                                        onClick={() => void handleFetchModels(provider)}
                                    >
                                        {fetchingModelsId === provider.id ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                            <RefreshCw className="h-3.5 w-3.5" />
                                        )}
                                        {tVault("ai.fetchModels")}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            <div className="flex items-center justify-between pt-2 border-t gap-2">
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={chain.length >= 8}
                    onClick={addItem}
                >
                    <Plus className="h-4 w-4" />
                    {tVault("ai.addProvider")}
                </Button>
                <Button
                    type="button"
                    size="sm"
                    className="gap-1.5 bg-brand text-brand-foreground hover:bg-brand/90"
                    disabled={saving}
                    onClick={() => void handleSave()}
                >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {tVault("ai.saveConfig")}
                </Button>
            </div>
        </div>
    );
};

export default AiSettingsPanel;
