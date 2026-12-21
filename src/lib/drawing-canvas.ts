// Copyright (c) 2026. Licensed under AGPLv3.

import getStroke, { type StrokeOptions } from "perfect-freehand";
import type { VaultMessageKey } from "@/lib/vault-i18n";

export const CANVAS_WIDTH = 1440;
export const CANVAS_HEIGHT = 960;
export const MAX_HISTORY_STEPS = 100;

export type DrawingTool = "pen" | "highlighter" | "eraser";
export type PaperStyle = "blank" | "grid" | "dots" | "ruled";

export interface Point {
  x: number;
  y: number;
  pressure?: number;
}

export interface Stroke {
  tool: DrawingTool;
  color: string;
  size: number;
  points: Point[];
  /** True when velocity simulates pressure (mouse/touch); false for hardware stylus pressure. */
  simulatePressure?: boolean;
}

export interface BrushColorOption {
  hex: string;
  labelKey: VaultMessageKey;
}

export const BRUSH_COLORS: readonly BrushColorOption[] = [
  { hex: "#1c1917", labelKey: "drawing.colorBlack" },
  { hex: "#64748b", labelKey: "drawing.colorGray" },
  { hex: "#dc2626", labelKey: "drawing.colorRed" },
  { hex: "#ea580c", labelKey: "drawing.colorOrange" },
  { hex: "#eab308", labelKey: "drawing.colorYellow" },
  { hex: "#16a34a", labelKey: "drawing.colorGreen" },
  { hex: "#0d9488", labelKey: "drawing.colorTeal" },
  { hex: "#2563eb", labelKey: "drawing.colorBlue" },
  { hex: "#7c3aed", labelKey: "drawing.colorPurple" },
  { hex: "#db2777", labelKey: "drawing.colorPink" },
] as const;

export interface BrushSizeOption {
  id: string;
  size: number;
  dotPx: number;
  labelKey: VaultMessageKey;
}

export const BRUSH_SIZES: readonly BrushSizeOption[] = [
  { id: "fine", size: 3, dotPx: 6, labelKey: "drawing.sizeFine" },
  { id: "medium", size: 7, dotPx: 10, labelKey: "drawing.sizeMedium" },
  { id: "thick", size: 14, dotPx: 14, labelKey: "drawing.sizeThick" },
  { id: "bold", size: 24, dotPx: 18, labelKey: "drawing.sizeBold" },
] as const;

export const PAPER_STYLES: readonly { id: PaperStyle; labelKey: VaultMessageKey }[] = [
  { id: "blank", labelKey: "drawing.paperBlank" },
  { id: "grid", labelKey: "drawing.paperGrid" },
  { id: "dots", labelKey: "drawing.paperDots" },
  { id: "ruled", labelKey: "drawing.paperRuled" },
] as const;

export const getEffectiveStrokeWidth = (tool: DrawingTool, baseSize: number): number => {
  if (tool === "highlighter") return baseSize * 2.8;
  if (tool === "eraser") return baseSize * 2.4;
  return baseSize * 1.4;
};

/** Builds perfect-freehand options tuned for pen, highlighter, or eraser. */
export const getPerfectFreehandOptions = (
  stroke: Pick<Stroke, "tool" | "size" | "simulatePressure">,
  last = true,
): StrokeOptions => {
  const width = getEffectiveStrokeWidth(stroke.tool, stroke.size);
  if (stroke.tool === "highlighter") {
    return {
      size: width,
      thinning: 0,
      smoothing: 0.5,
      streamline: 0.55,
      simulatePressure: false,
      start: { cap: true, taper: 0 },
      end: { cap: true, taper: 0 },
      last,
    };
  }
  if (stroke.tool === "eraser") {
    return {
      size: width,
      thinning: 0,
      smoothing: 0.4,
      streamline: 0.4,
      simulatePressure: false,
      start: { cap: true, taper: 0 },
      end: { cap: true, taper: 0 },
      last,
    };
  }
  return {
    size: width,
    thinning: 0.55,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: stroke.simulatePressure ?? true,
    start: { cap: true, taper: 0 },
    end: { cap: true, taper: 0 },
    last,
  };
};

/**
 * Draws a single stroke onto an ink canvas context using `perfect-freehand`
 * pressure/velocity-sensitive outline polygons smoothed with quadratic curves.
 */
export const drawStroke = (
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  last = true,
): void => {
  const { points, tool, color } = stroke;
  if (points.length === 0) return;

  const inputPoints = points.map((p) =>
    p.pressure !== undefined ? ([p.x, p.y, p.pressure] as [number, number, number]) : ([p.x, p.y] as [number, number]),
  );
  const outline = getStroke(inputPoints, getPerfectFreehandOptions(stroke, last));
  if (outline.length === 0) return;

  ctx.save();
  if (tool === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000000";
  } else if (tool === "highlighter") {
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = color;
  } else {
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
  }

  ctx.beginPath();
  if (outline.length < 3) {
    const r = getEffectiveStrokeWidth(tool, stroke.size) / 2;
    ctx.arc(points[0].x, points[0].y, r, 0, Math.PI * 2);
  } else {
    const [first, second] = outline;
    ctx.moveTo(first[0], first[1]);
    ctx.quadraticCurveTo(first[0], first[1], (first[0] + second[0]) / 2, (first[1] + second[1]) / 2);
    for (let i = 1; i < outline.length; i++) {
      const a = outline[i];
      const b = outline[(i + 1) % outline.length];
      ctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
};

/**
 * Renders the crisp white drawing paper and optional Google Keep-style
 * guide pattern (grid, dots, or ruled lines).
 */
export const drawPaperBackground = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: PaperStyle,
): void => {
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  if (style === "blank") {
    ctx.restore();
    return;
  }

  const step = 48;

  if (style === "grid") {
    ctx.strokeStyle = "#e5e7eb";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = step; x < width; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (style === "dots") {
    ctx.fillStyle = "#cbd5e1";
    for (let x = step; x < width; x += step) {
      for (let y = step; y < height; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (style === "ruled") {
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let y = step; y < height; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }

  ctx.restore();
};

/** Converts an HTMLCanvasElement into a Blob asynchronously. */
export const canvasToBlob = (
  canvas: HTMLCanvasElement,
  mimeType: "image/jpeg" | "image/png",
  quality?: number,
): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Canvas export returned empty blob"));
      },
      mimeType,
      quality,
    );
  });

/**
 * Appends a new stroke to bounded undo/redo history, truncating any forward
 * redo branch and keeping at most MAX_HISTORY_STEPS entries.
 */
export const pushStrokeHistory = (
  history: Stroke[][],
  index: number,
  nextStrokes: Stroke[],
): { history: Stroke[][]; index: number } => {
  const base = history.slice(0, index + 1);
  base.push(nextStrokes);
  if (base.length > MAX_HISTORY_STEPS) {
    const trimmed = base.slice(base.length - MAX_HISTORY_STEPS);
    return { history: trimmed, index: trimmed.length - 1 };
  }
  return { history: base, index: base.length - 1 };
};
