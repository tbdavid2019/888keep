// Copyright (c) 2026. Licensed under AGPLv3.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { isImeComposingEvent } from "@/lib/ime";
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Brush,
  Check,
  Download,
  Eraser,
  Grid3X3,
  Highlighter,
  Loader2,
  Pen,
  Redo2,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useVaultLocale } from "@/lib/vault-i18n";
import { saveFile } from "@/lib/save-file";
import { toast } from "sonner";
import {
  BRUSH_COLORS,
  BRUSH_SIZES,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PAPER_STYLES,
  canvasToBlob,
  drawPaperBackground,
  drawStroke,
  pushStrokeHistory,
  type DrawingTool,
  type PaperStyle,
  type Point,
  type Stroke,
} from "@/lib/drawing-canvas";

interface DrawingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaveDrawing: (file: File) => Promise<void> | void;
  requestCloseRef?: React.MutableRefObject<(() => void) | null>;
}

const createOffscreenCanvas = (): HTMLCanvasElement => {
  const c = document.createElement("canvas");
  c.width = CANVAS_WIDTH;
  c.height = CANVAS_HEIGHT;
  return c;
};

const toCanvasPoint = (
  clientX: number,
  clientY: number,
  pressure: number,
  pointerType: string,
  rect: DOMRect,
): Point => ({
  x: Math.min(CANVAS_WIDTH, Math.max(0, ((clientX - rect.left) / rect.width) * CANVAS_WIDTH)),
  y: Math.min(CANVAS_HEIGHT, Math.max(0, ((clientY - rect.top) / rect.height) * CANVAS_HEIGHT)),
  pressure: pointerType === "pen" ? pressure : undefined,
});

interface DrawingSessionProps {
  onClose: () => void;
  onSaveDrawing: (file: File) => Promise<void> | void;
  requestCloseRef?: React.MutableRefObject<(() => void) | null>;
}

const DrawingSession: React.FC<DrawingSessionProps> = ({
  onClose,
  onSaveDrawing,
  requestCloseRef,
}) => {
  const { tVault } = useVaultLocale();

  const [tool, setTool] = useState<DrawingTool>("pen");
  const [color, setColor] = useState<string>(BRUSH_COLORS[0].hex);
  const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[1].size);
  const [paperStyle, setPaperStyle] = useState<PaperStyle>("blank");

  const [history, setHistory] = useState<Stroke[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState<boolean>(false);
  const [paperPopoverOpen, setPaperPopoverOpen] = useState<boolean>(false);

  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const committedInkRef = useRef<HTMLCanvasElement | null>(null);
  const scratchInkRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const currentStrokes = useMemo(
    () => history[historyIndex] ?? [],
    [history, historyIndex],
  );
  const hasStrokes = currentStrokes.length > 0;
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex < history.length - 1;

  const ensureOffscreenCanvases = useCallback(() => {
    if (!committedInkRef.current) committedInkRef.current = createOffscreenCanvas();
    if (!scratchInkRef.current) scratchInkRef.current = createOffscreenCanvas();
    return {
      committed: committedInkRef.current,
      scratch: scratchInkRef.current,
    };
  }, []);

  const compositeVisible = useCallback(
    (inkSource: HTMLCanvasElement) => {
      const display = displayCanvasRef.current;
      if (!display) return;
      const ctx = display.getContext("2d");
      if (!ctx) return;
      drawPaperBackground(ctx, CANVAS_WIDTH, CANVAS_HEIGHT, paperStyle);
      ctx.drawImage(inkSource, 0, 0);
    },
    [paperStyle],
  );

  const replayCommittedInk = useCallback(
    (strokes: Stroke[]) => {
      const { committed } = ensureOffscreenCanvases();
      const ctx = committed.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      for (const stroke of strokes) {
        drawStroke(ctx, stroke, true);
      }
      compositeVisible(committed);
    },
    [compositeVisible, ensureOffscreenCanvases],
  );

  useEffect(() => {
    replayCommittedInk(currentStrokes);
  }, [currentStrokes, replayCommittedInk]);

  const setCanvasRef = useCallback(
    (node: HTMLCanvasElement | null) => {
      displayCanvasRef.current = node;
      if (node) {
        replayCommittedInk(currentStrokes);
      }
    },
    [currentStrokes, replayCommittedInk],
  );

  const handleUndo = useCallback(() => {
    setHistoryIndex((idx) => (idx > 0 ? idx - 1 : idx));
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryIndex((idx) => (idx < history.length - 1 ? idx + 1 : idx));
  }, [history.length]);

  const handleClear = useCallback(() => {
    if (currentStrokes.length === 0) return;
    const next = pushStrokeHistory(history, historyIndex, []);
    setHistory(next.history);
    setHistoryIndex(next.index);
  }, [currentStrokes.length, history, historyIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isImeComposingEvent(e)) return;
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleUndo, handleRedo]);

  const renderActivePreview = useCallback(() => {
    const stroke = activeStrokeRef.current;
    if (!stroke) return;
    const { committed, scratch } = ensureOffscreenCanvases();
    const sCtx = scratch.getContext("2d");
    if (!sCtx) return;
    sCtx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    sCtx.drawImage(committed, 0, 0);
    drawStroke(sCtx, stroke, false);
    compositeVisible(scratch);
  }, [compositeVisible, ensureOffscreenCanvases]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (activePointerIdRef.current !== null) return;
    const canvas = displayCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;
    activeStrokeRef.current = {
      tool,
      color,
      size: brushSize,
      simulatePressure: e.pointerType !== "pen",
      points: [toCanvasPoint(e.clientX, e.clientY, e.pressure, e.pointerType, rect)],
    };
    renderActivePreview();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    const nativeEvt = e.nativeEvent as PointerEvent;
    const coalesced =
      typeof nativeEvt.getCoalescedEvents === "function"
        ? nativeEvt.getCoalescedEvents()
        : null;

    const canvas = displayCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const events = coalesced && coalesced.length > 0 ? coalesced : [nativeEvt];
    for (const ev of events) {
      activeStrokeRef.current.points.push(
        toCanvasPoint(ev.clientX, ev.clientY, ev.pressure, ev.pointerType, rect),
      );
    }
    renderActivePreview();
  };

  const finishActiveStroke = (pointerId: number) => {
    if (activePointerIdRef.current !== pointerId) return;
    const finished = activeStrokeRef.current;
    activePointerIdRef.current = null;
    activeStrokeRef.current = null;

    if (!finished || finished.points.length === 0) return;

    const next = pushStrokeHistory(history, historyIndex, [...currentStrokes, finished]);
    setHistory(next.history);
    setHistoryIndex(next.index);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    finishActiveStroke(e.pointerId);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    activePointerIdRef.current = null;
    activeStrokeRef.current = null;
    replayCommittedInk(currentStrokes);
  };

  const handleRequestClose = useCallback(() => {
    if (isSaving) return;
    if (hasStrokes) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  }, [isSaving, hasStrokes, onClose]);

  useEffect(() => {
    if (!requestCloseRef) return;
    requestCloseRef.current = handleRequestClose;
    return () => {
      requestCloseRef.current = null;
    };
  }, [requestCloseRef, handleRequestClose]);

  const handleExportPng = async () => {
    const display = displayCanvasRef.current;
    if (!display) return;
    try {
      const blob = await canvasToBlob(display, "image/png");
      await saveFile(blob, `drawing-${Date.now()}.png`, [
        { name: "PNG Image", extensions: ["png"] },
      ]);
    } catch (err) {
      console.error("Failed to export drawing:", err);
      toast.error(tVault("drawing.saveFailed"));
    }
  };

  const handleSave = async () => {
    const display = displayCanvasRef.current;
    if (!display || !hasStrokes || isSaving) return;
    setIsSaving(true);
    try {
      // Export as JPEG to match image-storage.ts storage format (.jpg + data:image/jpeg)
      const blob = await canvasToBlob(display, "image/jpeg", 0.92);
      const file = new File([blob], `drawing-${Date.now()}.jpg`, { type: "image/jpeg" });
      await onSaveDrawing(file);
      onClose();
    } catch (err) {
      console.error("Failed to save drawing:", err);
      toast.error(tVault("drawing.saveFailed"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <DialogContent
        overlayClassName="z-[60]"
        className="z-[60] max-w-5xl w-[96vw] max-h-[94vh] p-0 gap-0 overflow-hidden flex flex-col bg-surface-container-high"
        onEscapeKeyDown={(e) => {
          if (hasStrokes || isSaving) {
            e.preventDefault();
            handleRequestClose();
          }
        }}
        onPointerDownOutside={(e) => {
          if (hasStrokes || isSaving) {
            e.preventDefault();
            handleRequestClose();
          }
        }}
      >
        {/* Top Bar */}
        <DialogHeader className="flex flex-row items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-border space-y-0 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Brush className="h-5 w-5 text-brand shrink-0" aria-hidden="true" />
            <DialogTitle className="text-base sm:text-lg font-semibold truncate">
              {tVault("drawing.title")}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {tVault("drawing.description")}
            </DialogDescription>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleUndo}
                  disabled={!canUndo || isSaving}
                  aria-label={tVault("drawing.undo")}
                >
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.undo")}</p></TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleRedo}
                  disabled={!canRedo || isSaving}
                  aria-label={tVault("drawing.redo")}
                >
                  <Redo2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.redo")}</p></TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleClear}
                  disabled={!hasStrokes || isSaving}
                  aria-label={tVault("drawing.clear")}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.clear")}</p></TooltipContent>
            </Tooltip>

            {/* Paper style selector */}
            <Popover open={paperPopoverOpen} onOpenChange={setPaperPopoverOpen}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isSaving}
                      aria-label={tVault("drawing.paperStyle")}
                      className={cn(paperStyle !== "blank" && "bg-brand-container text-brand-container-foreground")}
                    >
                      <Grid3X3 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent><p>{tVault("drawing.paperStyle")}</p></TooltipContent>
              </Tooltip>
              <PopoverContent align="end" className="w-40 p-1.5">
                <div className="flex flex-col gap-0.5" role="radiogroup" aria-label={tVault("drawing.paperStyle")}>
                  {PAPER_STYLES.map((style) => {
                    const active = paperStyle === style.id;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          setPaperStyle(style.id);
                          setPaperPopoverOpen(false);
                        }}
                        className={cn(
                          "flex items-center justify-between rounded-md px-2.5 py-1.5 text-sm transition-colors text-start",
                          active
                            ? "bg-brand-container text-brand-container-foreground font-medium"
                            : "hover:bg-muted text-foreground",
                        )}
                      >
                        <span>{tVault(style.labelKey)}</span>
                        {active && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => void handleExportPng()}
                  disabled={!hasStrokes || isSaving}
                  aria-label={tVault("drawing.exportPng")}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.exportPng")}</p></TooltipContent>
            </Tooltip>

            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => void handleSave()}
              disabled={!hasStrokes || isSaving}
              className="bg-brand text-brand-foreground hover:bg-brand/90 gap-1.5 ms-1"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isSaving ? tVault("drawing.saving") : tVault("drawing.save")}</span>
            </Button>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleRequestClose}
                  disabled={isSaving}
                  aria-label={tVault("drawing.cancel")}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.cancel")}</p></TooltipContent>
            </Tooltip>
          </div>
        </DialogHeader>

        {/* Canvas Area */}
        <div className="flex-1 min-h-0 bg-muted/60 p-2 sm:p-4 flex items-center justify-center overflow-hidden">
          <div
            className="relative rounded-lg overflow-hidden border border-border shadow-elevation-2 bg-white flex items-center justify-center"
            style={{ aspectRatio: "3 / 2", width: "min(100%, calc(58vh * 1.5), 840px)" }}
          >
            <canvas
              ref={setCanvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              aria-label={tVault("drawing.title")}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              className={cn(
                "w-full h-full block touch-none select-none",
                tool === "eraser" ? "cursor-cell" : "cursor-crosshair",
              )}
            />
          </div>
        </div>

        {/* Bottom Tools & Palette Bar */}
        <div className="border-t border-border bg-card px-3 py-2.5 flex flex-wrap items-center justify-center gap-3 sm:gap-4 shrink-0">
          {/* Tool Switcher */}
          <div
            role="group"
            aria-label={tVault("drawing.title")}
            className="inline-flex items-center gap-1 rounded-full bg-muted/70 p-1"
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={tool === "pen"}
                  aria-label={tVault("drawing.pen")}
                  onClick={() => setTool("pen")}
                  className={cn(
                    "rounded-full h-8 px-3 gap-1.5",
                    tool === "pen" && "bg-brand-container text-brand-container-foreground shadow-sm",
                  )}
                >
                  <Pen className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline text-xs font-medium">{tVault("drawing.pen")}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.pen")}</p></TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={tool === "highlighter"}
                  aria-label={tVault("drawing.highlighter")}
                  onClick={() => setTool("highlighter")}
                  className={cn(
                    "rounded-full h-8 px-3 gap-1.5",
                    tool === "highlighter" && "bg-brand-container text-brand-container-foreground shadow-sm",
                  )}
                >
                  <Highlighter className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline text-xs font-medium">{tVault("drawing.highlighter")}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.highlighter")}</p></TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={tool === "eraser"}
                  aria-label={tVault("drawing.eraser")}
                  onClick={() => setTool("eraser")}
                  className={cn(
                    "rounded-full h-8 px-3 gap-1.5",
                    tool === "eraser" && "bg-brand-container text-brand-container-foreground shadow-sm",
                  )}
                >
                  <Eraser className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline text-xs font-medium">{tVault("drawing.eraser")}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent><p>{tVault("drawing.eraser")}</p></TooltipContent>
            </Tooltip>
          </div>

          {/* Brush Size Presets */}
          <div className="inline-flex items-center gap-1 rounded-full bg-muted/70 px-2 py-1">
            {BRUSH_SIZES.map((opt) => {
              const active = brushSize === opt.size;
              return (
                <Tooltip key={opt.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-pressed={active}
                      aria-label={tVault(opt.labelKey)}
                      onClick={() => setBrushSize(opt.size)}
                      className={cn(
                        "h-8 w-8 rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? "bg-brand-container text-brand-container-foreground shadow-sm"
                          : "hover:bg-muted text-foreground",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="rounded-full bg-current block"
                        style={{ width: opt.dotPx, height: opt.dotPx }}
                      />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent><p>{tVault(opt.labelKey)}</p></TooltipContent>
                </Tooltip>
              );
            })}
          </div>

          {/* Color Swatches */}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {BRUSH_COLORS.map((swatch) => {
              const active = tool !== "eraser" && color === swatch.hex;
              const colorName = tVault(swatch.labelKey);
              return (
                <Tooltip key={swatch.hex}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-pressed={active}
                      aria-label={tVault("drawing.colorLabel", { color: colorName })}
                      onClick={() => {
                        setColor(swatch.hex);
                        if (tool === "eraser") setTool("pen");
                      }}
                      className={cn(
                        "h-7 w-7 rounded-full border border-border/80 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active && "ring-2 ring-brand ring-offset-2 ring-offset-card scale-110",
                      )}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  </TooltipTrigger>
                  <TooltipContent><p>{colorName}</p></TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </DialogContent>

      <AlertDialog open={confirmDiscardOpen} onOpenChange={setConfirmDiscardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tVault("drawing.discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tVault("drawing.discardDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tVault("drawing.keepDrawing")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmDiscardOpen(false);
                onClose();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {tVault("drawing.discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export const DrawingDialog: React.FC<DrawingDialogProps> = ({
  open,
  onOpenChange,
  onSaveDrawing,
  requestCloseRef,
}) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <DrawingSession
          onClose={() => onOpenChange(false)}
          onSaveDrawing={onSaveDrawing}
          requestCloseRef={requestCloseRef}
        />
      ) : null}
    </Dialog>
  );
};

export default DrawingDialog;
