// Copyright (c) 2026. Licensed under AGPLv3.

import React, { useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { CheckCircle2, Cpu, Loader2, ShieldAlert, Sparkles, Square, XCircle } from "lucide-react";
import type { Note } from "@/types/note";
import { htmlToPlainText } from "@/utils/note-markdown-format";
import { generateBatchNoteHashtags, generateNoteHashtags } from "@/lib/ai-client";
import { suggestLocalTags } from "@/lib/local-auto-tag";
import { useVaultLocale } from "@/lib/vault-i18n";
import { cn } from "@/lib/utils";
import { showSuccess } from "@/utils/toast";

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
  selectedNotes: Note[];
  existingTags: string[];
  onApplyNoteTags: (updates: { noteId: string; tags: string[] }[]) => Promise<void>;
  onComplete?: () => void;
}

const BATCH_SIZE = 10;
const CONTENT_PREVIEW_CHARS = 350;
const BATCH_COOLDOWN_MS = 1500;
const MAX_SINGLE_FALLBACK_PER_CHUNK = 2;

const extractPlainBody = (note: Note): string =>
  htmlToPlainText(note.content || "").trim();

const isNonEmptyNote = (note: Note): boolean =>
  note.title.trim().length > 0 || extractPlainBody(note).length > 0;

const mergeTags = (existing: string[], incoming: string[], keepExisting: boolean): string[] => {
  const base = keepExisting ? existing : [];
  return Array.from(new Set([...base, ...incoming].map((t) => t.trim()).filter(Boolean)));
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
  selectedNotes: Note[];
  existingTags: string[];
  onApplyNoteTags: (updates: { noteId: string; tags: string[] }[]) => Promise<void>;
  onComplete?: () => void;
}> = ({
  onClose,
  viewNotes,
  selectedNotes,
  existingTags,
  onApplyNoteTags,
  onComplete,
}) => {
  const { locale, tVault } = useVaultLocale();

  const selectedTargets = useMemo(() => selectedNotes.filter(isNonEmptyNote), [selectedNotes]);
  const allTargets = useMemo(() => viewNotes.filter(isNonEmptyNote), [viewNotes]);
  const untaggedTargets = useMemo(
    () => allTargets.filter((n) => n.tags.length === 0),
    [allTargets],
  );

  const [scope, setScope] = useState<BatchScope>(() =>
    selectedTargets.length > 0 ? "selected" : "untagged",
  );
  const [mergeExisting, setMergeExisting] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [isLocalRunning, setIsLocalRunning] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
    tagged: number;
    skipped: number;
    failed: number;
  }>({ done: 0, total: 0, tagged: 0, skipped: 0, failed: 0 });
  const [recentLogs, setRecentLogs] = useState<BatchResultLog[]>([]);

  const cancelRef = useRef(false);
  const busy = isRunning || isLocalRunning;

  const activeTargets = useMemo(() => {
    if (scope === "selected") return selectedTargets;
    if (scope === "all") return allTargets;
    return untaggedTargets;
  }, [scope, selectedTargets, allTargets, untaggedTargets]);

  const estimatedRequests = Math.ceil(activeTargets.length / BATCH_SIZE);

  const handleLocalPass = async () => {
    if (busy || activeTargets.length === 0) return;
    setIsLocalRunning(true);
    setError(null);
    setLocalNotice(null);

    try {
      const updates: { noteId: string; tags: string[] }[] = [];
      const logs: BatchResultLog[] = [];
      for (const note of activeTargets) {
        const suggested = suggestLocalTags(note, existingTags, locale);
        if (suggested.length === 0) continue;
        const nextTags = mergeTags(note.tags, suggested, mergeExisting);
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
        setLocalNotice(tVault("batchTag.localNone"));
        return;
      }

      await onApplyNoteTags(updates);
      setRecentLogs(logs);
      const updatedMap = new Map(updates.map((u) => [u.noteId, u.tags]));
      const remaining = activeTargets.filter(
        (n) => (updatedMap.get(n.id) ?? n.tags).length === 0,
      ).length;
      const msg = tVault("batchTag.localDone", { tagged: updates.length, remaining });
      setLocalNotice(msg);
      showSuccess(msg);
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

    cancelRef.current = false;
    setIsRunning(true);
    setIsStopping(false);
    setError(null);
    setLocalNotice(null);
    setRecentLogs([]);

    const queue = [...activeTargets];
    const total = queue.length;
    let done = 0;
    let tagged = 0;
    let skipped = 0;
    let failed = 0;
    let hadFatalError = false;
    let consecutiveFailedBatches = 0;
    setProgress({ done: 0, total, tagged: 0, skipped: 0, failed: 0 });

    const tagPool = new Set(existingTags);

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
            existingTags: Array.from(tagPool).slice(0, 40),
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

        const mappedCount = Object.keys(batchResults).length;
        const missingItems = chunk.filter((note) => !batchResults[note.id]?.length);

        // Guard quota: only fall back to single-note /hashtags if the batch
        // mostly succeeded and dropped at most 1-2 notes. Never fan out a full
        // failed batch into 10 separate LLM requests.
        if (
          mappedCount > 0 &&
          missingItems.length > 0 &&
          missingItems.length <= MAX_SINGLE_FALLBACK_PER_CHUNK
        ) {
          for (const note of missingItems) {
            if (cancelRef.current) break;
            try {
              const singleRes = await generateNoteHashtags({
                title: note.title.trim().slice(0, 160),
                content: extractPlainBody(note).slice(0, CONTENT_PREVIEW_CHARS),
                existingTags: Array.from(tagPool).slice(0, 30),
                locale,
              });
              if (singleRes.status === 429) {
                hitRateLimit = true;
                batchFatalError = tVault("batchTag.rateLimitStop");
                break;
              }
              if (!singleRes.ok) {
                continue;
              }
              if (Array.isArray(singleRes.data.tags) && singleRes.data.tags.length > 0) {
                batchResults[note.id] = singleRes.data.tags.slice(0, 4);
              }
            } catch {
              // Count as failed below
            }
          }
        }

        if (cancelRef.current) break;

        if (hitRateLimit) {
          hadFatalError = true;
          setError(batchFatalError);
          break;
        }

        const chunkUpdates: { noteId: string; tags: string[] }[] = [];
        const chunkLogs: BatchResultLog[] = [];
        let chunkSucceeded = 0;

        for (const note of chunk) {
          done += 1;
          const suggested = batchResults[note.id];
          if (!suggested || suggested.length === 0) {
            failed += 1;
            chunkLogs.push({
              id: note.id,
              title: note.title.trim() || tVault("batchTag.untitled"),
              tags: [],
              ok: false,
            });
            continue;
          }

          chunkSucceeded += 1;
          const nextTags = mergeTags(note.tags, suggested, mergeExisting);
          const changed =
            nextTags.length !== note.tags.length ||
            nextTags.some((tag, idx) => tag !== note.tags[idx]);

          for (const tag of nextTags) tagPool.add(tag);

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
            // Undo counting this chunk as persisted since storage failed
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

        if (chunkSucceeded === 0) {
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
      setIsRunning(false);
      setIsStopping(false);
      const incomplete = Math.max(0, total - done) + failed;
      if (tagged > 0) {
        if (!hadFatalError && !cancelRef.current && failed === 0) {
          onComplete?.();
          showSuccess(tVault("batchTag.done", { tagged }));
        } else if (cancelRef.current && !hadFatalError) {
          showSuccess(tVault("batchTag.stopped", { tagged }));
        } else if (incomplete > 0) {
          showSuccess(tVault("batchTag.partialDone", { tagged, failed: incomplete }));
        }
      }
    }
  };

  const pct = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <DialogContent
      className="max-w-lg w-[94vw] max-h-[88vh] flex flex-col overflow-hidden"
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
        {/* Scope selection */}
        <div className="space-y-2" role="radiogroup" aria-label={tVault("batchTag.title")}>
          {selectedTargets.length > 0 && (
            <button
              type="button"
              role="radio"
              aria-checked={scope === "selected"}
              disabled={busy}
              onClick={() => setScope("selected")}
              className={cn(
                "w-full text-start rounded-xl border px-3.5 py-2.5 text-sm transition-colors",
                scope === "selected"
                  ? "border-brand bg-brand-container/40 text-foreground font-medium"
                  : "border-border hover:bg-muted/50 text-foreground",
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
              "w-full text-start rounded-xl border px-3.5 py-2.5 text-sm transition-colors",
              scope === "untagged"
                ? "border-brand bg-brand-container/40 text-foreground font-medium"
                : "border-border hover:bg-muted/50 text-foreground",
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
              "w-full text-start rounded-xl border px-3.5 py-2.5 text-sm transition-colors",
              scope === "all"
                ? "border-brand bg-brand-container/40 text-foreground font-medium"
                : "border-border hover:bg-muted/50 text-foreground",
              busy && "opacity-60 cursor-not-allowed",
            )}
          >
            {tVault("batchTag.scopeAll", { count: allTargets.length })}
          </button>
        </div>

        {/* Merge option */}
        <div className="flex items-center gap-2.5 px-1">
          <Checkbox
            id="batch-merge-tags"
            checked={mergeExisting}
            disabled={busy}
            onCheckedChange={(checked) => setMergeExisting(Boolean(checked))}
          />
          <Label htmlFor="batch-merge-tags" className="text-sm cursor-pointer">
            {tVault("batchTag.mergeExisting")}
          </Label>
        </div>

        {/* Quota & Zero-Quota Local Pass */}
        {activeTargets.length > 0 && !isRunning && (
          <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2.5">
            <div className="flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldAlert className="h-4 w-4 text-brand shrink-0 mt-0.5" aria-hidden="true" />
              <span>{tVault("batchTag.quotaEstimate", { requests: estimatedRequests })}</span>
            </div>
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
          </div>
        )}

        {localNotice && (
          <p className="text-xs text-foreground rounded-lg bg-brand-container/40 border border-brand/30 px-3 py-2">
            {localNotice}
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
              disabled={busy || activeTargets.length === 0}
              className="bg-brand text-brand-foreground hover:bg-brand/90 gap-1.5"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{tVault("batchTag.start", { count: activeTargets.length })}</span>
            </Button>
          </>
        )}
      </DialogFooter>
    </DialogContent>
  );
};

export const BatchAiTagDialog: React.FC<BatchAiTagDialogProps> = ({
  open,
  onOpenChange,
  viewNotes,
  selectedNotes,
  existingTags,
  onApplyNoteTags,
  onComplete,
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <BatchAiTagSession
          onClose={() => onOpenChange(false)}
          viewNotes={viewNotes}
          selectedNotes={selectedNotes}
          existingTags={existingTags}
          onApplyNoteTags={onApplyNoteTags}
          onComplete={onComplete}
        />
      ) : null}
    </Dialog>
  );
};

export default BatchAiTagDialog;
