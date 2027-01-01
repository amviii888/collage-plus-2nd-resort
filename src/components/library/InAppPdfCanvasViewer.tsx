'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getOfflineAssetBlob,
  cacheSingleAssetInBackground,
  type PageAnnotationStroke,
} from '@/lib/offline-library-vault';
import { PageAnnotationCanvas, type AnnotationTool } from '@/components/library/PageAnnotationCanvas';

const ALLOWED_PROXY_HOSTS = [
  'res.cloudinary.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
];

function canUsePdfProxy(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && ALLOWED_PROXY_HOSTS.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

interface PdfPageCanvasProps {
  pdfDoc: any;
  pageNumber: number; // 1-indexed
  totalPages: number;
  zoom: number;
  tool: AnnotationTool;
  color: string;
  strokeWidth: number;
  strokes: PageAnnotationStroke[];
  onChangeStrokes: (next: PageAnnotationStroke[]) => void;
  onBecomeVisible?: (pageNumber: number) => void;
}

function PdfPageCanvas({
  pdfDoc,
  pageNumber,
  totalPages,
  zoom,
  tool,
  color,
  strokeWidth,
  strokes,
  onChangeStrokes,
  onBecomeVisible,
}: PdfPageCanvasProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<any>(null);
  const [shouldRender, setShouldRender] = useState<boolean>(pageNumber <= 3);
  const [isRendered, setIsRendered] = useState<boolean>(false);
  const [aspectRatio, setAspectRatio] = useState<number>(1.414);

  // Lazy-activate page rendering when near the viewport
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldRender(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShouldRender(true);
            if (entry.intersectionRatio >= 0.35) {
              onBecomeVisible?.(pageNumber);
            }
          }
        }
      },
      { rootMargin: '600px 0px', threshold: [0.01, 0.35] }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageNumber, onBecomeVisible]);

  useEffect(() => {
    if (!shouldRender || !pdfDoc) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        setAspectRatio(baseViewport.height / Math.max(1, baseViewport.width));

        const canvas = canvasRef.current;
        if (!canvas) return;

        const containerWidth = Math.max(320, Math.min(920, window.innerWidth - 36)) * (zoom / 100);
        const cssScale = containerWidth / baseViewport.width;
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        const renderViewport = page.getViewport({ scale: cssScale * outputScale });

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {}
          renderTaskRef.current = null;
        }

        canvas.width = Math.floor(renderViewport.width);
        canvas.height = Math.floor(renderViewport.height);

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const task = page.render({
          canvasContext: ctx,
          viewport: renderViewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) {
          setIsRendered(true);
        }
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          // Ignore cancellation errors during rapid zoom/scroll
        }
      }
    };

    renderPage();
    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {}
        renderTaskRef.current = null;
      }
    };
  }, [shouldRender, pdfDoc, pageNumber, zoom]);

  return (
    <div
      ref={wrapperRef}
      className="w-full relative rounded-2xl overflow-hidden border border-slate-800/80 bg-white shadow-2xl"
      style={{ aspectRatio: isRendered ? undefined : `${1 / aspectRatio}` }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas
        ref={canvasRef}
        className="w-full h-auto block select-none pointer-events-none"
      />

      {!isRendered && (
        <div className="absolute inset-0 bg-[#0D1321] flex items-center justify-center text-slate-400 gap-2 text-xs font-bold">
          <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
          <span>جارٍ تحميل الصفحة {pageNumber}...</span>
        </div>
      )}

      {/* Synchronized Highlighter / Pencil / Eraser Drawing Overlay */}
      <PageAnnotationCanvas
        tool={tool}
        color={color}
        strokeWidth={strokeWidth}
        strokes={strokes}
        onChangeStrokes={onChangeStrokes}
      />

      {totalPages > 1 && (
        <div className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-black/65 backdrop-blur-sm text-[10px] font-mono text-slate-200 border border-white/10 pointer-events-none z-10 tabular-nums">
          {pageNumber} / {totalPages}
        </div>
      )}
    </div>
  );
}

interface InAppPdfCanvasViewerProps {
  pdfUrl: string;
  bookId: string;
  zoom: number;
  viewMode: 'scroll' | 'single';
  currentPage: number; // 0-indexed
  onTotalPagesChange: (count: number) => void;
  onCurrentPageChange: (pageIndex: number) => void;
  tool: AnnotationTool;
  color: string;
  strokeWidth: number;
  annotationsByPage: Record<number, PageAnnotationStroke[]>;
  onPageStrokesChange: (pageIndex: number, nextStrokes: PageAnnotationStroke[]) => void;
}

export function InAppPdfCanvasViewer({
  pdfUrl,
  bookId,
  zoom,
  viewMode,
  currentPage,
  onTotalPagesChange,
  onCurrentPageChange,
  tool,
  color,
  strokeWidth,
  annotationsByPage,
  onPageStrokesChange,
}: InAppPdfCanvasViewerProps) {
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const activeDocRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setErrorMsg(null);
    setPdfDoc(null);
    setTotalPages(0);

    const loadPdf = async () => {
      try {
        // 1. Prefer offline cached PDF Blob from IndexedDB for instant offline reading
        let arrayBuffer: ArrayBuffer | null = null;
        const cachedBlob = await getOfflineAssetBlob(pdfUrl);
        if (cachedBlob && cachedBlob.size > 0) {
          arrayBuffer = await cachedBlob.arrayBuffer();
        } else {
          const fetchUrl = canUsePdfProxy(pdfUrl)
            ? `/api/library/pdf-proxy?url=${encodeURIComponent(pdfUrl)}`
            : pdfUrl;
          const res = await fetch(fetchUrl, { method: 'GET', cache: 'force-cache' });
          if (!res.ok) {
            throw new Error(`تعذر تحميل ملف PDF (HTTP ${res.status}).`);
          }
          const blob = await res.blob();
          if (!blob || blob.size === 0) {
            throw new Error('ملف PDF فارغ أو غير صالح.');
          }
          arrayBuffer = await blob.arrayBuffer();
          // Quietly save to IndexedDB for offline reopening inside the protected reader
          cacheSingleAssetInBackground(pdfUrl, bookId, true).catch(() => {});
        }

        if (cancelled) return;

        // 2. Load pdfjs-dist dynamically on the client with our local offline worker
        const pdfjsLib = await import('pdfjs-dist');
        pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

        const loadingTask = pdfjsLib.getDocument({
          data: new Uint8Array(arrayBuffer),
          isEvalSupported: false,
          useSystemFonts: true,
        });

        const doc = await loadingTask.promise;
        if (cancelled) {
          doc.destroy().catch(() => {});
          return;
        }

        if (activeDocRef.current && activeDocRef.current !== doc) {
          activeDocRef.current.destroy().catch(() => {});
        }
        activeDocRef.current = doc;
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
        onTotalPagesChange(doc.numPages);
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(
            typeof navigator !== 'undefined' && !navigator.onLine
              ? 'أنت غير متصل بالإنترنت وهذا الملف غير محفوظ مسبقاً. اضغط "حفظ بدون إنترنت" عند توفر الاتصال.'
              : err?.message || 'تعذر فتح ملف PDF داخل العارض المحمي.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    loadPdf();

    return () => {
      cancelled = true;
    };
  }, [pdfUrl, bookId, reloadNonce, onTotalPagesChange]);

  useEffect(() => {
    return () => {
      if (activeDocRef.current) {
        activeDocRef.current.destroy().catch(() => {});
        activeDocRef.current = null;
      }
    };
  }, []);

  const handlePageVisible = useCallback(
    (pageNum: number) => {
      if (viewMode === 'scroll') {
        onCurrentPageChange(Math.max(0, pageNum - 1));
      }
    },
    [viewMode, onCurrentPageChange]
  );

  if (isLoading) {
    return (
      <div className="min-h-full w-full flex flex-col items-center justify-center p-8 text-center space-y-3">
        <div className="w-14 h-14 rounded-2xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center">
          <Loader2 className="w-7 h-7 text-blue-400 animate-spin" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-black text-white">جارٍ تجهيز الصفحات داخل العارض المحمي...</p>
          <p className="text-[11px] text-slate-400">
            يتم العرض حصرياً داخل التطبيق بدون أي عارض خارجي مع تفعيل أدوات التحديد والرسم.
          </p>
        </div>
      </div>
    );
  }

  if (errorMsg || !pdfDoc || totalPages === 0) {
    return (
      <div className="min-h-full w-full flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <div className="space-y-1 max-w-md">
          <h3 className="text-base font-black text-white">تعذر عرض ملف PDF</h3>
          <p className="text-xs text-slate-400 leading-relaxed">{errorMsg}</p>
        </div>
        <Button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-5 h-10 cursor-pointer"
        >
          <RefreshCw className="w-4 h-4 ml-1.5" />
          إعادة المحاولة
        </Button>
      </div>
    );
  }

  const safeSingleIdx = Math.max(0, Math.min(totalPages - 1, currentPage));
  const pageIndices =
    viewMode === 'single'
      ? [safeSingleIdx]
      : Array.from({ length: totalPages }, (_, idx) => idx);

  return (
    <div className="min-h-full w-full flex flex-col items-center py-5 sm:py-8 px-3 sm:px-8">
      <div
        className="flex flex-col items-center gap-5 sm:gap-7 transition-all duration-150"
        style={{
          width: `${Math.min(100, zoom)}%`,
          maxWidth: `${Math.round(920 * (zoom / 100))}px`,
        }}
      >
        {pageIndices.map((pageIdx) => (
          <PdfPageCanvas
            key={`${pdfUrl}-p-${pageIdx + 1}`}
            pdfDoc={pdfDoc}
            pageNumber={pageIdx + 1}
            totalPages={totalPages}
            zoom={zoom}
            tool={tool}
            color={color}
            strokeWidth={strokeWidth}
            strokes={annotationsByPage[pageIdx] || []}
            onChangeStrokes={(next) => onPageStrokesChange(pageIdx, next)}
            onBecomeVisible={handlePageVisible}
          />
        ))}
      </div>
    </div>
  );
}
