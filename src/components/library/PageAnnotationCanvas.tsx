'use client';

import React, { useRef, useEffect, useCallback } from 'react';
import type { PageAnnotationStroke, PageStrokePoint } from '@/lib/offline-library-vault';

export type AnnotationTool = 'none' | 'highlighter' | 'pencil' | 'eraser';

interface PageAnnotationCanvasProps {
  tool: AnnotationTool;
  color: string;
  strokeWidth: number; // normalized fraction of canvas width (e.g., 0.004 for pencil, 0.032 for highlighter)
  strokes: PageAnnotationStroke[];
  onChangeStrokes: (nextStrokes: PageAnnotationStroke[]) => void;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

function strokeHitByPoint(stroke: PageAnnotationStroke, px: number, py: number): boolean {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return false;
  const threshold = Math.max(0.022, stroke.width * 0.75);
  const thresholdSq = threshold * threshold;
  if (pts.length === 1) {
    const ex = px - pts[0].x;
    const ey = py - pts[0].y;
    return ex * ex + ey * ey <= thresholdSq;
  }
  for (let i = 1; i < pts.length; i++) {
    if (pointToSegmentDistSq(px, py, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y) <= thresholdSq) {
      return true;
    }
  }
  return false;
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: PageAnnotationStroke,
  width: number,
  height: number
) {
  if (!stroke.points || stroke.points.length === 0) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.globalAlpha = stroke.opacity;
  ctx.lineWidth = Math.max(2, stroke.width * width);
  if (stroke.tool === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
  } else {
    ctx.globalCompositeOperation = 'source-over';
  }

  const pts = stroke.points;
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x * width, pts[0].y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x * width, pts[0].y * height);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = ((pts[i].x + pts[i + 1].x) / 2) * width;
    const midY = ((pts[i].y + pts[i + 1].y) / 2) * height;
    ctx.quadraticCurveTo(pts[i].x * width, pts[i].y * height, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x * width, last.y * height);
  ctx.stroke();
  ctx.restore();
}

export function PageAnnotationCanvas({
  tool,
  color,
  strokeWidth,
  strokes,
  onChangeStrokes,
}: PageAnnotationCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeStrokeRef = useRef<PageAnnotationStroke | null>(null);
  const isPointerDownRef = useRef<boolean>(false);
  const strokesRef = useRef<PageAnnotationStroke[]>(strokes);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  const redraw = useCallback((extraStroke?: PageAnnotationStroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayW = canvas.clientWidth;
    const displayH = canvas.clientHeight;
    if (displayW <= 0 || displayH <= 0) return;

    const targetW = Math.round(displayW * dpr);
    const targetH = Math.round(displayH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, displayW, displayH);

    for (const st of strokesRef.current) {
      drawStroke(ctx, st, displayW, displayH);
    }
    if (extraStroke) {
      drawStroke(ctx, extraStroke, displayW, displayH);
    }
  }, []);

  useEffect(() => {
    redraw(activeStrokeRef.current);
  }, [strokes, redraw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      redraw(activeStrokeRef.current);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [redraw]);

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): PageStrokePoint | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const eraseAt = (pt: PageStrokePoint) => {
    const remaining = strokesRef.current.filter((st) => !strokeHitByPoint(st, pt.x, pt.y));
    if (remaining.length !== strokesRef.current.length) {
      strokesRef.current = remaining;
      onChangeStrokes(remaining);
      redraw(null);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool === 'none') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    isPointerDownRef.current = true;

    if (tool === 'eraser') {
      eraseAt(pt);
      return;
    }

    const newStroke: PageAnnotationStroke = {
      id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tool,
      color,
      width: strokeWidth,
      opacity: tool === 'highlighter' ? 0.36 : 0.95,
      points: [pt],
    };
    activeStrokeRef.current = newStroke;
    redraw(newStroke);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current || tool === 'none') return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    e.preventDefault();
    e.stopPropagation();

    if (tool === 'eraser') {
      eraseAt(pt);
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    const last = active.points[active.points.length - 1];
    const distSq = (pt.x - last.x) ** 2 + (pt.y - last.y) ** 2;
    if (distSq < 0.000004) return;
    active.points.push(pt);
    redraw(active);
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}

    if (activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      const next = [...strokesRef.current, finished];
      strokesRef.current = next;
      onChangeStrokes(next);
      redraw(null);
    }
  };

  const cursorClass =
    tool === 'none'
      ? 'pointer-events-none'
      : tool === 'eraser'
      ? 'pointer-events-auto touch-none cursor-cell'
      : 'pointer-events-auto touch-none cursor-crosshair';

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onContextMenu={(e) => e.preventDefault()}
      className={`absolute inset-0 w-full h-full z-10 ${cursorClass}`}
    />
  );
}
