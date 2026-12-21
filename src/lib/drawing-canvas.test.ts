// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, expect, it, vi } from "vitest";
import {
  BRUSH_COLORS,
  BRUSH_SIZES,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  MAX_HISTORY_STEPS,
  drawPaperBackground,
  drawStroke,
  getEffectiveStrokeWidth,
  getPerfectFreehandOptions,
  pushStrokeHistory,
  type Stroke,
} from "./drawing-canvas";

const createMockCtx = () => {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    lineCap: "",
    lineJoin: "",
    lineWidth: 0,
    globalCompositeOperation: "source-over",
    globalAlpha: 1,
    strokeStyle: "",
    fillStyle: "",
  } as unknown as CanvasRenderingContext2D;
};

describe("drawing-canvas helpers", () => {
  it("computes effective stroke widths per tool", () => {
    expect(getEffectiveStrokeWidth("pen", 10)).toBe(14);
    expect(getEffectiveStrokeWidth("highlighter", 10)).toBe(28);
    expect(getEffectiveStrokeWidth("eraser", 10)).toBe(24);
  });

  it("configures thinning for pen and uniform widths for highlighter and eraser", () => {
    const penOpts = getPerfectFreehandOptions({ tool: "pen", size: 7, simulatePressure: true });
    expect(penOpts.thinning).toBeGreaterThan(0);
    expect(penOpts.simulatePressure).toBe(true);

    const stylusOpts = getPerfectFreehandOptions({ tool: "pen", size: 7, simulatePressure: false });
    expect(stylusOpts.simulatePressure).toBe(false);

    const markerOpts = getPerfectFreehandOptions({ tool: "highlighter", size: 7 });
    expect(markerOpts.thinning).toBe(0);
    expect(markerOpts.simulatePressure).toBe(false);

    const eraserOpts = getPerfectFreehandOptions({ tool: "eraser", size: 7 });
    expect(eraserOpts.thinning).toBe(0);
  });

  it("provides non-empty presets for colors and sizes", () => {
    expect(BRUSH_COLORS.length).toBeGreaterThanOrEqual(8);
    expect(BRUSH_SIZES.length).toBe(4);
    expect(CANVAS_WIDTH).toBe(1440);
    expect(CANVAS_HEIGHT).toBe(960);
  });

  it("pushes strokes to history, drops redo branch, and caps at MAX_HISTORY_STEPS", () => {
    const s1: Stroke = { tool: "pen", color: "#1c1917", size: 7, points: [{ x: 0, y: 0 }] };
    const s2: Stroke = { tool: "pen", color: "#dc2626", size: 7, points: [{ x: 10, y: 10 }] };
    const s3: Stroke = { tool: "eraser", color: "#1c1917", size: 7, points: [{ x: 5, y: 5 }] };

    let history: Stroke[][] = [[]];
    let index = 0;

    ({ history, index } = pushStrokeHistory(history, index, [s1]));
    ({ history, index } = pushStrokeHistory(history, index, [s1, s2]));
    expect(index).toBe(2);
    expect(history).toHaveLength(3);

    // Undo once then draw s3 -> s2 branch is replaced
    index = 1;
    ({ history, index } = pushStrokeHistory(history, index, [s1, s3]));
    expect(index).toBe(2);
    expect(history[2]).toEqual([s1, s3]);

    // Exceeding MAX_HISTORY_STEPS trims oldest entries
    for (let i = 0; i < MAX_HISTORY_STEPS + 10; i++) {
      ({ history, index } = pushStrokeHistory(history, index, [s1]));
    }
    expect(history.length).toBe(MAX_HISTORY_STEPS);
    expect(index).toBe(MAX_HISTORY_STEPS - 1);
  });

  it("draws dot, pen, highlighter, and eraser strokes via perfect-freehand outlines", () => {
    const ctx = createMockCtx();

    // Single-point tap fills a polygon or circle
    drawStroke(ctx, { tool: "pen", color: "#2563eb", size: 6, points: [{ x: 20, y: 30 }] });
    expect(ctx.fill).toHaveBeenCalledTimes(1);

    // Multi-point highlighter sets alpha 0.35 and fills closed outline
    const ctx2 = createMockCtx();
    drawStroke(ctx2, {
      tool: "highlighter",
      color: "#eab308",
      size: 10,
      points: [
        { x: 0, y: 0 },
        { x: 50, y: 50 },
        { x: 100, y: 20 },
      ],
    });
    expect(ctx2.globalAlpha).toBe(0.35);
    expect(ctx2.quadraticCurveTo).toHaveBeenCalled();
    expect(ctx2.closePath).toHaveBeenCalledTimes(1);
    expect(ctx2.fill).toHaveBeenCalledTimes(1);

    // Eraser uses destination-out
    const ctx3 = createMockCtx();
    drawStroke(ctx3, {
      tool: "eraser",
      color: "#000000",
      size: 8,
      points: [
        { x: 10, y: 10 },
        { x: 40, y: 40 },
      ],
    });
    expect(ctx3.globalCompositeOperation).toBe("destination-out");
    expect(ctx3.fill).toHaveBeenCalledTimes(1);
  });

  it("renders blank, grid, dots, and ruled paper backgrounds", () => {
    const blankCtx = createMockCtx();
    drawPaperBackground(blankCtx, 144, 96, "blank");
    expect(blankCtx.fillRect).toHaveBeenCalledWith(0, 0, 144, 96);
    expect(blankCtx.stroke).not.toHaveBeenCalled();

    const gridCtx = createMockCtx();
    drawPaperBackground(gridCtx, 144, 96, "grid");
    expect(gridCtx.stroke).toHaveBeenCalledTimes(1);

    const dotsCtx = createMockCtx();
    drawPaperBackground(dotsCtx, 144, 96, "dots");
    expect(dotsCtx.arc).toHaveBeenCalled();

    const ruledCtx = createMockCtx();
    drawPaperBackground(ruledCtx, 144, 96, "ruled");
    expect(ruledCtx.stroke).toHaveBeenCalledTimes(1);
  });
});
