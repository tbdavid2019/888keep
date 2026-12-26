// Copyright (c) 2026. Licensed under AGPLv3.
// Two-stage batch AI note classifier:
//   Step 1: Analyze sampled note titles/previews in 1 request to lock 8–15 broad categories.
//   Step 2: Strictly classify notes ONLY using the locked categories (zero tag sprawl).

import React, { useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Loader2,
  Lock,
  Plus,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import type { Note } from "@/types/note";
import { htmlToPlainText } from "@/utils/note-markdown-format";
import { generateBatchNoteHashtags, generateTagTaxonomy } from "@/lib/ai-client";
import { suggestLocalTags } from "@/lib/local-auto-tag";
import { useVaultLocale } from "@/lib/vault-i18n";
import { cn } from "@/lib/utils";
import { showError, showSuccess } from "@/utils/toast";
import { useImeGuard } from "@/lib/ime";

type BatchScope = "selected" | "untagged" | "all";

interface BatchResultLog {
  id: string;
  title: string;
  tags: string[];
  ok: boolean;
}

interface BatchAiTagDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  viewNotes: Note[];
  allNotes?: Note[];
  selectedNotes: Note[];
  existingTags: string[];
  onApplyNoteTags: (updates: { noteId: string; tags: string[] }[]) => Promise<void>;
  onClearAllTags?: () => Promise<void>;
  onSyncNow?: () => Promise<boolean>;
  onComplete?: () => void;
}

const BATCH_SIZE = 10;
const CONTENT_PREVIEW_CHARS = 350;
const BATCH_COOLDOWN_MS = 1500;
const MAX_TAXONOMY_CATEGORIES = 25;
const MAX_TAXONOMY_SAMPLES = 150;

const extractPlainBody = (note: Note): string =>
  htmlToPlainText(note.content || "").trim();

const isNonEmptyNote = (note: Note): boolean =>
  note.title.trim().length > 0 || extractPlainBody(note).length > 0;

const mergeTags = (
  existing: string[],
  incoming: string[],
  replaceExisting: boolean,
  maxTags: number,
): string[] => {
  const cleanIncoming = Array.from(
    new Set(incoming.map((t) => t.trim()).filter(Boolean)),
  ).slice(0, maxTags);
  if (cleanIncoming.length === 0) return existing;
  if (replaceExisting) return cleanIncoming;
  return Array.from(
    new Set([...existing, ...cleanIncoming].map((t) => t.trim()).filter(Boolean)),
  );
};

const sleepCancellable = (ms: number, cancelRef: React.MutableRefObject<boolean>): Promise<void> =>
  new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      if (cancelRef.current || Date.now() - start >= ms) {
        resolve();
        return;
      }
      setTimeout(tick, Math.min(150, ms - (Date.now() - start)));
    };
    setTimeout(tick, Math.min(150, ms));
  });

const BatchAiTagSession: React.FC<{
  onClose: () => void;
  viewNotes: Note[];
  allNotes?: Note[];
  selectedNotes: Note[];
  existingTags: string[];
  onApplyNoteTags: (updates: { noteId: string; tags: string[] }[]) => Promise<void>;
  onClearAllTags?: () => Promise<void>;
  onSyncNow?: () => Promise<boolean>;
  onComplete?: () => void;
}> = ({
  onClose,
  viewNotes,
  allNotes,
  selectedNotes,
  existingTags,
  onApplyNoteTags,
  onClearAllTags,
  onSyncNow,
  onComplete,
}) => {
  const { locale, tVault } = useVaultLocale();

  const selectedTargets = useMemo(() => selectedNotes.filter(isNonEmptyNote), [selectedNotes]);
  const allTargets = useMemo(() => viewNotes.filter(isNonEmptyNote), [viewNotes]);
  const untaggedTargets = useMemo(
    () => allTargets.filter((n) => n.tags.length === 0),
    [allTargets],
  );
  const libraryNotes = useMemo(
    () => (allNotes !== undefined ? allNotes : viewNotes).filter((n) => !n.isDeleted && isNonEmptyNote(n)),
    [allNotes, viewNotes],
  );

  // Step 1: Locked category list (pre-seed cleanly only if the user already has a compact list <= 15)
  const [targetCount, setTargetCount] = useState<number>(12);
  const [taxonomyTags, setTaxonomyTags] = useState<string[]>(() =>
    existingTags.length > 0 && existingTags.length <= 15 ? existingTags : [],
  );
  const [customCategoryInput, setCustomCategoryInput] = useState("");
  const [editingTag, setEditingTag] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState("");
  const [isSuggesting, setIsSuggesting] = useState(false);

  // Step 2: Classification settings
  const [scope, setScope] = useState<BatchScope>(() => {
    if (selectedTargets.length > 0) return "selected";
    if (untaggedTargets.length > 0) return "untagged";
    return "all";
  });
  const [replaceExisting, setReplaceExisting] = useState<boolean>(existingTags.length > 15);
  const [maxPerNote, setMaxPerNote] = useState<number>(2);

  const [isRunning, setIsRunning] = useState(false);
  const [isLocalRunning, setIsLocalRunning] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
    tagged: number;
    skipped: number;
    failed: number;
  }>({ done: 0, total: 0, tagged: 0, skipped: 0, failed: 0 });
  const [recentLogs, setRecentLogs] = useState<BatchResultLog[]>([]);

  const cancelRef = useRef(false);
  const step1SectionRef = useRef<HTMLDivElement | null>(null);
  const [pendingAutoConfirm, setPendingAutoConfirm] = useState(false);
  const renameIme = useImeGuard();
  const addCategoryIme = useImeGuard();
  const busy = isRunning || isLocalRunning || isSuggesting || isClearing || isSyncingCloud;

  const syncCloudAfterBatch = async (): Promise<boolean> => {
    if (!onSyncNow) return true;
    setIsSyncingCloud(true);
    try {
      const ok = await onSyncNow();
      if (ok) {
        showSuccess(tVault("batchTag.syncedCloud"));
      } else {
        setError((prev) => prev ?? tVault("batchTag.syncCloudFailed"));
        showError(tVault("batchTag.syncCloudFailed"));
      }
      return ok;
    } catch {
      setError((prev) => prev ?? tVault("batchTag.syncCloudFailed"));
      showError(tVault("batchTag.syncCloudFailed"));
      return false;
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const activeTargets = useMemo(() => {
    if (scope === "selected") return selectedTargets;
    if (scope === "all") return allTargets;
    return untaggedTargets;
  }, [scope, selectedTargets, allTargets, untaggedTargets]);

  const estimatedRequests = Math.ceil(activeTargets.length / BATCH_SIZE);

  const addTaxonomyCategory = (raw: string) => {
    const clean = raw.replace(/^#+/, "").trim().slice(0, 24);
    if (!clean) return;
    setTaxonomyTags((prev) => {
      if (prev.length >= MAX_TAXONOMY_CATEGORIES) return prev;
      if (prev.some((t) => t.toLowerCase() === clean.toLowerCase())) return prev;
      return [...prev, clean];
    });
  };

  const commitRenameCategory = (oldTag: string, rawNext: string) => {
    const clean = rawNext.replace(/^#+/, "").trim().slice(0, 24);
    setEditingTag(null);
    setEditingValue("");
    if (!clean || clean === oldTag) return;
    setTaxonomyTags((prev) => {
      const duplicate = prev.some(
        (item) => item !== oldTag && item.toLowerCase() === clean.toLowerCase(),
      );
      if (duplicate) {
        return prev.filter((item) => item !== oldTag);
      }
      return prev.map((item) => (item === oldTag ? clean : item));
    });
  };

  const handleSuggestTaxonomy = async (scrollToChips = false) => {
    if (busy || libraryNotes.length === 0) return;
    setEditingTag(null);
    setEditingValue("");
    setPendingAutoConfirm(false);
    setIsSuggesting(true);
    setError(null);
    setNotice(null);
    try {
      // Sample evenly across the library up to MAX_TAXONOMY_SAMPLES notes
      const stride = Math.max(1, Math.floor(libraryNotes.length / MAX_TAXONOMY_SAMPLES));
      const sampled: { title: string; preview?: string }[] = [];
      for (let i = 0; i < libraryNotes.length && sampled.length < MAX_TAXONOMY_SAMPLES; i += stride) {
        const n = libraryNotes[i];
        const title = n.title.trim().slice(0, 80);
        const preview = extractPlainBody(n).slice(0, title ? 40 : 80);
        if (title || preview) {
          sampled.push({ title, preview });
        }
      }

      const res = await generateTagTaxonomy({
        notes: sampled,
        existingTags: existingTags.slice(0, 80),
        targetCount,
        locale,
      });
      if (res.status === 429) {
        setError(tVault("batchTag.rateLimitStop"));
        return;
      }
      if (!res.ok || !Array.isArray(res.data.categories) || res.data.categories.length === 0) {
        setError(res.data.error || tVault("batchTag.suggestFailed"));
        return;
      }
      setTaxonomyTags(res.data.categories.slice(0, MAX_TAXONOMY_CATEGORIES));
      setPendingAutoConfirm(true);
      const msg = tVault("batchTag.suggestDone", { count: res.data.categories.length });
      setNotice(msg);
      showSuccess(msg);
      if (scrollToChips) {
        requestAnimationFrame(() => {
          step1SectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    } catch {
      setError(tVault("auth.errNetwork"));
    } finally {
      setIsSuggesting(false);
    }
  };

  const handleLoadTopExisting = () => {
    if (busy || existingTags.length === 0) return;
    setEditingTag(null);
    setEditingValue("");
    setPendingAutoConfirm(true);
    // existingTags is already sorted by note frequency descending in Index.tsx
    setTaxonomyTags(existingTags.slice(0, targetCount));
    setNotice(tVault("batchTag.suggestDone", { count: Math.min(existingTags.length, targetCount) }));
  };

  const handleConfirmClearAll = async () => {
    if (!onClearAllTags || busy) return;
    setEditingTag(null);
    setEditingValue("");
    setPendingAutoConfirm(false);
    setIsClearing(true);
    setError(null);
    setNotice(null);
    try {
      await onClearAllTags();
      setConfirmClearOpen(false);
      setScope("all");
      setProgress({ done: 0, total: 0, tagged: 0, skipped: 0, failed: 0 });
      setRecentLogs([]);
      const msg = tVault("batchTag.clearAllDone");
      setNotice(msg);
      showSuccess(msg);
      await syncCloudAfterBatch();
    } catch {
      setError(tVault("batchTag.clearAllFailed"));
    } finally {
      setIsClearing(false);
    }
  };

  const handleLocalPass = async () => {
    if (busy || activeTargets.length === 0 || taxonomyTags.length === 0) return;
    setPendingAutoConfirm(false);
    setIsLocalRunning(true);
    setError(null);
    setNotice(null);

    try {
      const updates: { noteId: string; tags: string[] }[] = [];
      const logs: BatchResultLog[] = [];
      for (const note of activeTargets) {
        const suggested = suggestLocalTags(note, taxonomyTags, locale, {
          strictOnly: true,
          ignoreExistingTags: replaceExisting,
          maxTags: maxPerNote,
        });
        if (suggested.length === 0) continue;
        const nextTags = mergeTags(note.tags, suggested, replaceExisting, maxPerNote);
        const changed =
          nextTags.length !== note.tags.length ||
          nextTags.some((tag, idx) => tag !== note.tags[idx]);
        if (!changed) continue;
        updates.push({ noteId: note.id, tags: nextTags });
        if (logs.length < 8) {
          logs.push({
            id: note.id,
            title: note.title.trim() || tVault("batchTag.untitled"),
            tags: nextTags,
            ok: true,
          });
        }
      }

      if (updates.length === 0) {
        setNotice(tVault("batchTag.localNone"));
        return;
      }

      await onApplyNoteTags(updates);
      setRecentLogs(logs);
      const updatedMap = new Map(updates.map((u) => [u.noteId, u.tags]));
      const remaining = activeTargets.filter(
        (n) => (updatedMap.get(n.id) ?? n.tags).length === 0,
      ).length;
      const msg = tVault("batchTag.localDone", { tagged: updates.length, remaining });
      setNotice(msg);
      showSuccess(msg);
      await syncCloudAfterBatch();
    } catch {
      setError(tVault("batchTag.saveFailed"));
    } finally {
      setIsLocalRunning(false);
    }
  };

  const handleStop = () => {
    cancelRef.current = true;
    setIsStopping(true);
  };

  const handleStart = async () => {
    if (busy || activeTargets.length === 0) return;
    if (taxonomyTags.length === 0) {
      await handleSuggestTaxonomy(true);
      return;
    }
    setPendingAutoConfirm(false);

    cancelRef.current = false;
    setIsRunning(true);
    setIsStopping(false);
    setError(null);
    setNotice(null);
    setRecentLogs([]);

    const lockedCategories = [...taxonomyTags];
    const queue = [...activeTargets];
    const total = queue.length;
    let done = 0;
    let tagged = 0;
    let skipped = 0;
    let failed = 0;
    let hadFatalError = false;
    let consecutiveFailedBatches = 0;
    setProgress({ done: 0, total, tagged: 0, skipped: 0, failed: 0 });

    try {
      for (let i = 0; i < queue.length; i += BATCH_SIZE) {
        if (cancelRef.current) break;

        if (i > 0) {
          await sleepCancellable(BATCH_COOLDOWN_MS, cancelRef);
          if (cancelRef.current) break;
        }

        const chunk = queue.slice(i, i + BATCH_SIZE);
        const payloadItems = chunk.map((note) => ({
          id: note.id,
          title: note.title.trim().slice(0, 160),
          content: extractPlainBody(note).slice(0, CONTENT_PREVIEW_CHARS),
        }));

        let batchResults: Record<string, string[]> = {};
        let batchFatalError: string | null = null;
        let hitRateLimit = false;

        try {
          const res = await generateBatchNoteHashtags({
            items: payloadItems,
            allowedTags: lockedCategories,
            strictTaxonomy: true,
            maxTagsPerNote: maxPerNote,
            locale,
          });
          if (res.status === 429) {
            hitRateLimit = true;
            batchFatalError = tVault("batchTag.rateLimitStop");
          } else if (!res.ok) {
            batchFatalError = res.data.error || tVault("ai.tagsFailed");
          } else if (res.data.results) {
            batchResults = res.data.results;
          }
        } catch {
          batchFatalError = tVault("auth.errNetwork");
        }

        if (cancelRef.current) break;

        if (hitRateLimit || batchFatalError) {
          hadFatalError = true;
          setError(batchFatalError);
          break;
        }

        const chunkUpdates: { noteId: string; tags: string[] }[] = [];
        const chunkLogs: BatchResultLog[] = [];
        let chunkParsed = 0;

        for (const note of chunk) {
          done += 1;
          const suggested = batchResults[note.id];
          if (!Array.isArray(suggested)) {
            failed += 1;
            chunkLogs.push({
              id: note.id,
              title: note.title.trim() || tVault("batchTag.untitled"),
              tags: [],
              ok: false,
            });
            continue;
          }

          chunkParsed += 1;
          if (suggested.length === 0) {
            skipped += 1;
            chunkLogs.push({
              id: note.id,
              title: note.title.trim() || tVault("batchTag.untitled"),
              tags: note.tags,
              ok: true,
            });
            continue;
          }
          const nextTags = mergeTags(note.tags, suggested, replaceExisting, maxPerNote);
          const changed =
            nextTags.length !== note.tags.length ||
            nextTags.some((tag, idx) => tag !== note.tags[idx]);

          if (!changed) {
            skipped += 1;
          } else {
            tagged += 1;
            chunkUpdates.push({ noteId: note.id, tags: nextTags });
          }
          chunkLogs.push({
            id: note.id,
            title: note.title.trim() || tVault("batchTag.untitled"),
            tags: nextTags,
            ok: true,
          });
        }

        if (chunkUpdates.length > 0) {
          try {
            await onApplyNoteTags(chunkUpdates);
          } catch {
            tagged -= chunkUpdates.length;
            failed += chunkUpdates.length;
            hadFatalError = true;
            setError(tVault("batchTag.saveFailed"));
            setProgress({ done, total, tagged: Math.max(0, tagged), skipped, failed });
            break;
          }
        }

        setProgress({ done, total, tagged, skipped, failed });
        setRecentLogs((prev) => [...chunkLogs.reverse(), ...prev].slice(0, 8));

        if (chunkParsed === 0) {
          consecutiveFailedBatches += 1;
          if (consecutiveFailedBatches >= 2) {
            hadFatalError = true;
            setError(tVault("ai.tagsFailed"));
            break;
          }
        } else {
          consecutiveFailedBatches = 0;
        }
      }
    } finally {
      if (tagged > 0 && onSyncNow) {
        setIsSyncingCloud(true);
      }
      setIsRunning(false);
      setIsStopping(false);
      const incomplete = Math.max(0, total - done) + failed;
      if (tagged > 0 || skipped > 0) {
        if (!hadFatalError && !cancelRef.current && failed === 0) {
          onComplete?.();
          showSuccess(tVault("batchTag.done", { tagged }));
        } else if (cancelRef.current && !hadFatalError) {
          showSuccess(tVault("batchTag.stopped", { tagged }));
        } else if (incomplete > 0) {
          showSuccess(tVault("batchTag.partialDone", { tagged, failed: incomplete }));
        }
      }
      if (tagged > 0) {
        await syncCloudAfterBatch();
      }
    }
  };

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <>
      <DialogContent
        className="max-w-xl w-[94vw] max-h-[90vh] flex flex-col overflow-hidden"
        onEscapeKeyDown={(e) => {
          if (busy) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-brand" aria-hidden="true" />
            {tVault("batchTag.title")}
          </DialogTitle>
          <DialogDescription>{tVault("batchTag.desc")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto py-1 pe-1">
          {/* Scattered tag reset utility */}
          {onClearAllTags && existingTags.length > 0 && (
            <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              {existingTags.length > 15 ? (
                <div className="flex items-start gap-2 text-xs text-foreground leading-relaxed">
                  <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{tVault("batchTag.scatteredWarn", { count: existingTags.length })}</span>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {tVault("batchTag.clearAllDesc")}
                </span>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => setConfirmClearOpen(true)}
                className="shrink-0 gap-1.5 text-destructive border-destructive/30 hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tVault("batchTag.clearAllBtn", { count: existingTags.length })}</span>
              </Button>
            </div>
          )}

          {/* Step 1: Converge & Lock Category List */}
          <div
            ref={step1SectionRef}
            className={cn(
              "rounded-xl border border-border bg-muted/20 p-3.5 space-y-3 transition-colors",
              pendingAutoConfirm && taxonomyTags.length > 0 && "border-brand/60 bg-brand-container/15",
            )}
          >
            <div>
              <div className="text-sm font-semibold flex items-center gap-1.5">
                <Lock className="h-4 w-4 text-brand" aria-hidden="true" />
                {tVault("batchTag.step1Title")}
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {tVault("batchTag.step1Desc")}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="taxonomy-target-slider"
                  className="text-xs font-medium text-muted-foreground"
                >
                  {tVault("batchTag.targetCountLabel")}
                </label>
                <span className="rounded-full border border-brand/30 bg-brand-container/60 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-brand-container-foreground">
                  {tVault("batchTag.targetOption", { count: targetCount })}
                </span>
              </div>
              <input
                id="taxonomy-target-slider"
                type="range"
                min={4}
                max={25}
                step={1}
                disabled={busy}
                value={targetCount}
                onChange={(e) => setTargetCount(Number(e.target.value))}
                className="w-full h-2 cursor-pointer accent-[hsl(var(--brand))] disabled:cursor-not-allowed disabled:opacity-50"
              />
              <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums px-0.5">
                <span>4</span>
                <span>12</span>
                <span>25</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                disabled={busy || libraryNotes.length === 0}
                onClick={() => void handleSuggestTaxonomy()}
                className="gap-1.5 bg-brand text-brand-foreground hover:bg-brand/90"
              >
                {isSuggesting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {isSuggesting ? tVault("batchTag.suggesting") : tVault("batchTag.suggestBtn")}
                </span>
              </Button>
              {existingTags.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={handleLoadTopExisting}
                >
                  {tVault("batchTag.loadTopBtn", { count: Math.min(existingTags.length, targetCount) })}
                </Button>
              )}
            </div>

            {/* Editable category chips */}
            {taxonomyTags.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-brand">
                  {tVault("batchTag.lockedCount", { count: taxonomyTags.length })}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {taxonomyTags.map((tag) =>
                    editingTag === tag ? (
                      <Input
                        key={tag}
                        autoFocus
                        value={editingValue}
                        disabled={busy}
                        maxLength={24}
                        aria-label={tVault("batchTag.renameCatAria", { tag })}
                        onChange={(e) => setEditingValue(e.target.value)}
                        onCompositionStart={renameIme.onCompositionStart}
                        onCompositionEnd={renameIme.onCompositionEnd}
                        onBlur={() => {
                          renameIme.isComposingRef.current = false;
                          commitRenameCategory(tag, editingValue);
                        }}
                        onKeyDown={(e) => {
                          if (renameIme.shouldIgnoreKeyEvent(e)) return;
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitRenameCategory(tag, editingValue);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            e.stopPropagation();
                            setEditingTag(null);
                            setEditingValue("");
                          }
                        }}
                        className="h-6 w-32 rounded-full px-2.5 text-xs font-medium"
                      />
                    ) : (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full border border-brand/30 bg-brand-container/40 px-2.5 py-0.5 text-xs font-medium text-foreground"
                      >
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEditingTag(tag);
                            setEditingValue(tag);
                          }}
                          title={tVault("batchTag.renameCatAria", { tag })}
                          aria-label={tVault("batchTag.renameCatAria", { tag })}
                          className="cursor-text hover:underline focus-visible:outline-none focus-visible:underline"
                        >
                          {tag}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setTaxonomyTags((prev) => prev.filter((item) => item !== tag))
                          }
                          aria-label={tVault("batchTag.removeCatAria", { tag })}
                          className="rounded-full p-0.5 text-muted-foreground hover:text-destructive transition-colors"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ),
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <Input
                value={customCategoryInput}
                disabled={busy}
                maxLength={24}
                onChange={(e) => setCustomCategoryInput(e.target.value)}
                onCompositionStart={addCategoryIme.onCompositionStart}
                onCompositionEnd={addCategoryIme.onCompositionEnd}
                onKeyDown={(e) => {
                  if (addCategoryIme.shouldIgnoreKeyEvent(e)) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTaxonomyCategory(customCategoryInput);
                    setCustomCategoryInput("");
                  }
                }}
                placeholder={tVault("batchTag.addCatPlaceholder")}
                className="h-8 text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || !customCategoryInput.trim()}
                onClick={() => {
                  addTaxonomyCategory(customCategoryInput);
                  setCustomCategoryInput("");
                }}
                className="h-8 shrink-0 gap-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{tVault("batchTag.addCatBtn")}</span>
              </Button>
            </div>
          </div>

          {/* Step 2: Classify Using Locked List */}
          <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
            <div className="text-sm font-semibold">{tVault("batchTag.step2Title")}</div>

            {/* Scope selection */}
            <div className="space-y-2" role="radiogroup" aria-label={tVault("batchTag.step2Title")}>
              {selectedTargets.length > 0 && (
                <button
                  type="button"
                  role="radio"
                  aria-checked={scope === "selected"}
                  disabled={busy}
                  onClick={() => setScope("selected")}
                  className={cn(
                    "w-full text-start rounded-xl border px-3.5 py-2 text-xs transition-colors",
                    scope === "selected"
                      ? "border-brand bg-brand-container/40 text-foreground font-medium"
                      : "border-border bg-background hover:bg-muted/50 text-foreground",
                    busy && "opacity-60 cursor-not-allowed",
                  )}
                >
                  {tVault("batchTag.scopeSelected", { count: selectedTargets.length })}
                </button>
              )}

              <button
                type="button"
                role="radio"
                aria-checked={scope === "untagged"}
                disabled={busy}
                onClick={() => setScope("untagged")}
                className={cn(
                  "w-full text-start rounded-xl border px-3.5 py-2 text-xs transition-colors",
                  scope === "untagged"
                    ? "border-brand bg-brand-container/40 text-foreground font-medium"
                    : "border-border bg-background hover:bg-muted/50 text-foreground",
                  busy && "opacity-60 cursor-not-allowed",
                )}
              >
                {tVault("batchTag.scopeUntagged", { count: untaggedTargets.length })}
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={scope === "all"}
                disabled={busy}
                onClick={() => setScope("all")}
                className={cn(
                  "w-full text-start rounded-xl border px-3.5 py-2 text-xs transition-colors",
                  scope === "all"
                    ? "border-brand bg-brand-container/40 text-foreground font-medium"
                    : "border-border bg-background hover:bg-muted/50 text-foreground",
                  busy && "opacity-60 cursor-not-allowed",
                )}
              >
                {tVault("batchTag.scopeAll", { count: allTargets.length })}
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="batch-max-tags-slider" className="text-xs font-medium text-muted-foreground">
                  {tVault("batchTag.maxPerNoteLabel")}
                </label>
                <span className="rounded-full border border-brand/30 bg-brand-container/60 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-brand-container-foreground">
                  {tVault("batchTag.maxPerNoteOption", { count: maxPerNote })}
                </span>
              </div>
              <input
                id="batch-max-tags-slider"
                type="range"
                min={1}
                max={5}
                step={1}
                disabled={busy}
                value={maxPerNote}
                onChange={(e) => setMaxPerNote(Number(e.target.value))}
                className="w-full h-2 cursor-pointer accent-[hsl(var(--brand))] disabled:cursor-not-allowed disabled:opacity-50"
              />
              <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums px-0.5">
                <span>1</span>
                <span>2</span>
                <span>3</span>
                <span>4</span>
                <span>5</span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 px-0.5">
              <Checkbox
                id="batch-replace-tags"
                checked={replaceExisting}
                disabled={busy}
                onCheckedChange={(checked) => setReplaceExisting(Boolean(checked))}
              />
              <Label htmlFor="batch-replace-tags" className="text-xs cursor-pointer">
                {tVault("batchTag.replaceExisting")}
              </Label>
            </div>

            {activeTargets.length > 0 && !isRunning && (
              <div className="rounded-lg border border-border bg-background/70 p-2.5 space-y-2">
                <div className="flex items-start gap-2 text-xs text-muted-foreground">
                  <ShieldAlert className="h-4 w-4 text-brand shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{tVault("batchTag.quotaEstimate", { requests: estimatedRequests })}</span>
                </div>
                {taxonomyTags.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void handleLocalPass()}
                    className="w-full gap-1.5"
                  >
                    {isLocalRunning ? (
                      <Loader2 className="h-4 w-4 animate-spin text-brand" aria-hidden="true" />
                    ) : (
                      <Cpu className="h-4 w-4 text-brand" aria-hidden="true" />
                    )}
                    <span>{tVault("batchTag.localPass")}</span>
                  </Button>
                )}
              </div>
            )}
          </div>

          {notice && (
            <p className="text-xs text-foreground rounded-lg bg-brand-container/40 border border-brand/30 px-3 py-2">
              {notice}
            </p>
          )}

          {activeTargets.length === 0 && !isRunning && progress.total === 0 && (
            <p className="text-sm text-muted-foreground rounded-lg bg-muted/50 px-3 py-2.5">
              {tVault("batchTag.emptyScope")}
            </p>
          )}

          {/* Progress */}
          {(isRunning || progress.total > 0) && (
            <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between text-sm font-medium">
                <span>{tVault("batchTag.progress", { done: progress.done, total: progress.total })}</span>
                <span>{pct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-brand transition-[width] duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="text-xs text-muted-foreground">
                {tVault("batchTag.stats", {
                  tagged: progress.tagged,
                  skipped: progress.skipped,
                  failed: progress.failed,
                })}
              </div>
            </div>
          )}

          {isSyncingCloud && (
            <div className="flex items-center gap-2 rounded-lg border border-brand/30 bg-brand-container/30 px-3 py-2 text-xs text-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand shrink-0" aria-hidden="true" />
              <span>{tVault("batchTag.syncingCloud")}</span>
            </div>
          )}

          {error && (
            <p role="alert" className="text-sm text-destructive rounded-lg bg-destructive/10 px-3 py-2">
              {error}
            </p>
          )}

          {/* Recent log */}
          {recentLogs.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                {tVault("batchTag.recentHeader")}
              </div>
              <div className="divide-y rounded-xl border bg-card max-h-44 overflow-y-auto">
                {recentLogs.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-2 px-3 py-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {item.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate font-medium">{item.title}</span>
                    </div>
                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap justify-end gap-1 shrink-0 max-w-[55%]">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {pendingAutoConfirm && taxonomyTags.length > 0 && !isRunning && (
          <div className="flex items-center gap-2 rounded-lg border border-brand/40 bg-brand-container/45 px-3 py-2 text-xs font-medium text-foreground">
            <CheckCircle2 className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
            <span>{tVault("batchTag.autoConfirmBanner", { count: taxonomyTags.length })}</span>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          {isRunning ? (
            <Button
              type="button"
              variant="destructive"
              onClick={handleStop}
              disabled={isStopping}
              className="gap-1.5"
            >
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>{isStopping ? tVault("batchTag.stopping") : tVault("batchTag.stop")}</span>
            </Button>
          ) : (
            <>
              <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
                {tVault("common.close")}
              </Button>
              <Button
                type="button"
                onClick={() => void handleStart()}
                disabled={busy || activeTargets.length === 0 || (taxonomyTags.length === 0 && libraryNotes.length === 0)}
                className="bg-brand text-brand-foreground hover:bg-brand/90 gap-1.5"
              >
                {isSuggesting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {isSuggesting
                    ? tVault("batchTag.suggesting")
                    : taxonomyTags.length === 0
                      ? tVault("batchTag.autoStart", { count: activeTargets.length })
                      : pendingAutoConfirm
                        ? tVault("batchTag.confirmAndStart", { count: activeTargets.length })
                        : tVault("batchTag.start", { count: activeTargets.length })}
                </span>
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmClearOpen} onOpenChange={(o) => !o && !isClearing && setConfirmClearOpen(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tVault("batchTag.clearAllTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{tVault("batchTag.clearAllDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isClearing}>{tVault("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={isClearing}
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmClearAll();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isClearing && <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />}
              {tVault("batchTag.clearAllConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export const BatchAiTagDialog: React.FC<BatchAiTagDialogProps> = ({
  open,
  onOpenChange,
  viewNotes,
  allNotes,
  selectedNotes,
  existingTags,
  onApplyNoteTags,
  onClearAllTags,
  onSyncNow,
  onComplete,
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <BatchAiTagSession
          onClose={() => onOpenChange(false)}
          viewNotes={viewNotes}
          allNotes={allNotes}
          selectedNotes={selectedNotes}
          existingTags={existingTags}
          onApplyNoteTags={onApplyNoteTags}
          onClearAllTags={onClearAllTags}
          onSyncNow={onSyncNow}
          onComplete={onComplete}
        />
      ) : null}
    </Dialog>
  );
};

export default BatchAiTagDialog;
