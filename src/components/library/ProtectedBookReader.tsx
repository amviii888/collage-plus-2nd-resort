'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  X,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  BookOpen,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  FileText,
  QrCode,
  Rows3,
  Square,
  PanelBottomClose,
  PanelBottomOpen,
  Image as ImageIcon,
  ChevronDown,
  Check,
  Bookmark,
  BookmarkCheck,
  Loader2,
  Highlighter,
  Pencil,
  Eraser,
  Undo2,
  Trash2,
  Hand,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { QRCodeSVG } from 'qrcode.react';
import { useFirestore } from '@/firebase';
import { doc, getDoc } from 'firebase/firestore';
import type {
  LibraryBook,
  BookUnit,
  BookUnitFile,
  LibraryReaderSecurityConfig,
} from '@/lib/library-types';
import { DEFAULT_LIBRARY_READER_SECURITY } from '@/lib/library-types';
import {
  getOfflineAssetObjectUrl,
  removeOfflineAssetBlob,
  saveBookForOfflineReading,
  isBookSavedOffline,
  removeSavedOfflineBook,
  getDocumentAnnotations,
  saveDocumentAnnotations,
  type PageAnnotationStroke,
} from '@/lib/offline-library-vault';
import { InAppPdfCanvasViewer } from '@/components/library/InAppPdfCanvasViewer';
import { PageAnnotationCanvas, type AnnotationTool } from '@/components/library/PageAnnotationCanvas';

const HIGHLIGHTER_COLORS = [
  { id: 'yellow', hex: '#facc15', label: 'أصفر' },
  { id: 'green', hex: '#4ade80', label: 'أخضر' },
  { id: 'pink', hex: '#f472b6', label: 'وردي' },
  { id: 'sky', hex: '#38bdf8', label: 'أزرق سماوي' },
];

const PENCIL_COLORS = [
  { id: 'red', hex: '#ef4444', label: 'أحمر' },
  { id: 'blue', hex: '#2563eb', label: 'أزرق' },
  { id: 'dark', hex: '#0f172a', label: 'أسود' },
  { id: 'emerald', hex: '#10b981', label: 'أخضر' },
];

interface ProtectedBookReaderProps {
  book: LibraryBook;
  studentId: string;
  studentName: string;
  studentBarcode: string;
  studentPhone?: string;
  teacherId?: string;
  forceCanvasStamp?: boolean;
  securityConfigOverride?: Partial<LibraryReaderSecurityConfig>;
  onOfflineSavedChange?: () => void;
  onClose: () => void;
}

function isValidUrlString(str?: string): boolean {
  if (!str || typeof str !== 'string') return false;
  const trimmed = str.trim().toLowerCase();
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/')
  );
}

function isPdfResource(url?: string, explicitType?: string): boolean {
  if (explicitType === 'pdf') return true;
  if (!url || typeof url !== 'string') return false;
  const clean = url.split('?')[0].split('#')[0].toLowerCase().trim();
  return (
    clean.endsWith('.pdf') ||
    clean.includes('.pdf/') ||
    url.toLowerCase().includes('/raw/upload/') ||
    url.toLowerCase().includes('application/pdf')
  );
}

function isImageResource(url?: string, explicitType?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  if (isPdfResource(url, explicitType)) return false;
  if (explicitType === 'image') return true;
  const clean = url.split('?')[0].split('#')[0].toLowerCase().trim();
  return (
    /\.(jpe?g|png|webp|gif|svg|bmp|tiff?|heic|avif)$/i.test(clean) ||
    url.toLowerCase().includes('/image/upload/')
  );
}

export function ProtectedBookReader({
  book,
  studentId,
  studentName,
  studentBarcode,
  studentPhone,
  securityConfigOverride,
  onOfflineSavedChange,
  onClose,
}: ProtectedBookReaderProps) {
  const firestore = useFirestore();
  const [zoom, setZoom] = useState<number>(100);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [pdfPageCount, setPdfPageCount] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'single' | 'scroll'>('scroll');
  const [showThumbnails, setShowThumbnails] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [securityWarning, setSecurityWarning] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  // Annotation Editor state (Highlighter / Pencil / Eraser + Persistent IndexedDB save)
  const [annotationTool, setAnnotationTool] = useState<AnnotationTool>('none');
  const [highlighterColor, setHighlighterColor] = useState<string>(HIGHLIGHTER_COLORS[0].hex);
  const [pencilColor, setPencilColor] = useState<string>(PENCIL_COLORS[0].hex);
  const [pencilThick, setPencilThick] = useState<boolean>(false);
  const [annotationsByPage, setAnnotationsByPage] = useState<Record<number, PageAnnotationStroke[]>>({});
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const undoStackRef = useRef<Array<{ pageIndex: number; prev: PageAnnotationStroke[] }>>([]);
  const [canUndo, setCanUndo] = useState<boolean>(false);

  // Load librarian-configured reader security settings
  const [securityConfig, setSecurityConfig] = useState<LibraryReaderSecurityConfig>(() => {
    if (securityConfigOverride) {
      return { ...DEFAULT_LIBRARY_READER_SECURITY, ...securityConfigOverride };
    }
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('library_reader_security_config');
        if (cached) {
          return { ...DEFAULT_LIBRARY_READER_SECURITY, ...JSON.parse(cached) };
        }
      } catch {}
    }
    return DEFAULT_LIBRARY_READER_SECURITY;
  });

  useEffect(() => {
    if (securityConfigOverride) {
      setSecurityConfig({ ...DEFAULT_LIBRARY_READER_SECURITY, ...securityConfigOverride });
      return;
    }
    if (!firestore) return;
    let cancelled = false;
    getDoc(doc(firestore, 'library_settings', 'access_config'))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data();
        if (data?.readerSecurity && typeof data.readerSecurity === 'object') {
          const merged = { ...DEFAULT_LIBRARY_READER_SECURITY, ...data.readerSecurity };
          setSecurityConfig(merged);
          try {
            localStorage.setItem('library_reader_security_config', JSON.stringify(merged));
          } catch {}
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [firestore, securityConfigOverride]);

  // Resolve student phone from prop or cached profile
  const resolvedPhone = useMemo(() => {
    if (studentPhone) return studentPhone;
    if (typeof window === 'undefined') return '';
    try {
      const activeProfile = JSON.parse(localStorage.getItem('mol5saty_active_student_profile') || '{}');
      return (
        activeProfile?.phoneNumber ||
        activeProfile?.phone ||
        localStorage.getItem('verified_student_phone') ||
        localStorage.getItem('student_phone') ||
        ''
      );
    } catch {
      return '';
    }
  }, [studentPhone]);

  // Book-level pictures (uploaded via "صفحات الكتاب (صور)")
  const bookValidPages = useMemo(
    () => (Array.isArray(book.pages) ? book.pages : []).filter((u) => isValidUrlString(u) && !isPdfResource(u)),
    [book.pages]
  );
  const hasBookPages = bookValidPages.length > 0;

  // Units navigation state
  const hasUnits = Boolean(book.units && book.units.length > 0);
  const hasAnyUnitFile = Boolean(book.units?.some((u) => (u.files?.length || 0) > 0));
  const firstNonEmptyUnitIdx = Math.max(
    0,
    book.units?.findIndex((u) => (u.files?.length || 0) > 0) ?? 0
  );
  const [activeSection, setActiveSection] = useState<'units' | 'pages'>(() =>
    hasAnyUnitFile ? 'units' : hasBookPages ? 'pages' : hasUnits ? 'units' : 'pages'
  );
  const [selectedUnitIndex, setSelectedUnitIndex] = useState<number>(firstNonEmptyUnitIdx);
  // -1 means "view all images in this unit together"
  const [selectedFileIndex, setSelectedFileIndex] = useState<number>(0);
  const [openDropdownUnitIdx, setOpenDropdownUnitIdx] = useState<number | null>(null);
  const dropdownBarRef = useRef<HTMLDivElement>(null);

  // Close unit dropdown when clicking outside
  useEffect(() => {
    if (openDropdownUnitIdx === null) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownBarRef.current && !dropdownBarRef.current.contains(e.target as Node)) {
        setOpenDropdownUnitIdx(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openDropdownUnitIdx]);

  const activeUnit: BookUnit | undefined = hasUnits ? book.units?.[selectedUnitIndex] : undefined;
  const activeUnitFiles = useMemo(() => activeUnit?.files || [], [activeUnit]);
  const activeUnitImageUrls = useMemo(
    () =>
      activeUnitFiles
        .filter((f) => isValidUrlString(f.fileUrl) && isImageResource(f.fileUrl, f.fileType))
        .map((f) => f.fileUrl.trim()),
    [activeUnitFiles]
  );
  const activeUnitFile: BookUnitFile | undefined =
    activeSection === 'units' && selectedFileIndex >= 0
      ? activeUnitFiles[selectedFileIndex]
      : undefined;

  // Determine available PDF and Image resources accurately (NEVER misclassify Cloudinary PDFs as images!)
  const activePdfUrl = useMemo(() => {
    if (activeSection === 'pages') return null;
    if (activeUnitFile) {
      if (
        isValidUrlString(activeUnitFile.fileUrl) &&
        isPdfResource(activeUnitFile.fileUrl, activeUnitFile.fileType)
      ) {
        return activeUnitFile.fileUrl.trim();
      }
      return null;
    }
    if (!hasUnits && book.pdfUrl && isValidUrlString(book.pdfUrl) && !isImageResource(book.pdfUrl)) {
      return book.pdfUrl.trim();
    }
    return null;
  }, [activeSection, activeUnitFile, hasUnits, book.pdfUrl]);

  const activePages = useMemo(() => {
    if (activeSection === 'pages') {
      return bookValidPages;
    }
    // Special "All images in this unit" gallery mode
    if (activeSection === 'units' && selectedFileIndex === -1) {
      return activeUnitImageUrls;
    }
    if (activeUnitFile) {
      const unitFilePages = (Array.isArray(activeUnitFile.pages) ? activeUnitFile.pages : []).filter(
        (u) => isValidUrlString(u) && !isPdfResource(u)
      );
      if (unitFilePages.length > 0) return unitFilePages;
      if (
        isValidUrlString(activeUnitFile.fileUrl) &&
        isImageResource(activeUnitFile.fileUrl, activeUnitFile.fileType)
      ) {
        return [activeUnitFile.fileUrl.trim()];
      }
      return [];
    }
    if (!hasUnits && bookValidPages.length > 0) return bookValidPages;
    return [];
  }, [activeSection, bookValidPages, selectedFileIndex, activeUnitImageUrls, activeUnitFile, hasUnits]);

  const hasBothPdfAndImages = Boolean(activePdfUrl && activePages.length > 0);
  const [contentMode, setContentMode] = useState<'pdf' | 'images'>(() =>
    activePdfUrl ? 'pdf' : 'images'
  );

  // Sync content mode when switching sections, units, or files
  useEffect(() => {
    setCurrentPage(0);
    setPdfPageCount(0);
    if (activePdfUrl && activePages.length === 0) {
      setContentMode('pdf');
    } else if (!activePdfUrl && activePages.length > 0) {
      setContentMode('images');
    } else if (activePdfUrl) {
      setContentMode('pdf');
    }
  }, [activeSection, selectedUnitIndex, selectedFileIndex, activePdfUrl, activePages.length]);

  const showingImages = contentMode === 'images' && activePages.length > 0;
  const showingPdf = contentMode === 'pdf' && Boolean(activePdfUrl);
  const totalPagesCount = showingPdf ? pdfPageCount : activePages.length;

  // Unique persistence key for the active resource (book + unit/file/pages)
  const activeResourceKey = useMemo(() => {
    if (showingPdf && activePdfUrl) return `pdf::${activePdfUrl}`;
    if (activeSection === 'pages') return 'book_pages';
    if (activeUnitFile?.id) return `unit_file::${activeUnitFile.id}`;
    if (activeUnit?.id) return `unit::${activeUnit.id}::${selectedFileIndex}`;
    return 'default';
  }, [showingPdf, activePdfUrl, activeSection, activeUnitFile?.id, activeUnit?.id, selectedFileIndex]);

  const activeDocAnnotationKey = useMemo(
    () => `${studentId || 'student'}::${book.id}::${activeResourceKey}`,
    [studentId, book.id, activeResourceKey]
  );

  // Load saved annotations for this book/file from IndexedDB
  useEffect(() => {
    let cancelled = false;
    undoStackRef.current = [];
    setCanUndo(false);
    setLastSavedAt(null);
    getDocumentAnnotations(activeDocAnnotationKey).then((rec) => {
      if (cancelled) return;
      setAnnotationsByPage(rec?.pages || {});
      if (rec?.updatedAt) setLastSavedAt(rec.updatedAt);
    });
    return () => {
      cancelled = true;
    };
  }, [activeDocAnnotationKey]);

  const persistAnnotations = useCallback(
    (nextMap: Record<number, PageAnnotationStroke[]>) => {
      const now = Date.now();
      setLastSavedAt(now);
      saveDocumentAnnotations({
        docKey: activeDocAnnotationKey,
        studentId: studentId || 'student',
        bookId: book.id,
        resourceKey: activeResourceKey,
        pages: nextMap,
        updatedAt: now,
      })
        .then(() => {
          onOfflineSavedChange?.();
        })
        .catch(() => {});
    },
    [activeDocAnnotationKey, studentId, book.id, activeResourceKey, onOfflineSavedChange]
  );

  const handlePageStrokesChange = useCallback(
    (pageIndex: number, nextStrokes: PageAnnotationStroke[]) => {
      setAnnotationsByPage((prev) => {
        const previousPageStrokes = prev[pageIndex] || [];
        undoStackRef.current = [
          ...undoStackRef.current.slice(-24),
          { pageIndex, prev: previousPageStrokes },
        ];
        setCanUndo(true);
        const updated = { ...prev, [pageIndex]: nextStrokes };
        persistAnnotations(updated);
        return updated;
      });
    },
    [persistAnnotations]
  );

  const handleUndoAnnotation = () => {
    const lastEntry = undoStackRef.current.pop();
    setCanUndo(undoStackRef.current.length > 0);
    if (!lastEntry) return;
    setAnnotationsByPage((prev) => {
      const updated = { ...prev, [lastEntry.pageIndex]: lastEntry.prev };
      persistAnnotations(updated);
      return updated;
    });
  };

  const handleClearCurrentPageAnnotations = () => {
    const targetIdx = Math.max(0, currentPage);
    const existing = annotationsByPage[targetIdx] || [];
    if (existing.length === 0) return;
    handlePageStrokesChange(targetIdx, []);
  };

  const activeStrokeColor = annotationTool === 'highlighter' ? highlighterColor : pencilColor;
  const activeStrokeWidth =
    annotationTool === 'highlighter' ? 0.032 : pencilThick ? 0.0075 : 0.0038;

  // Offline IndexedDB Vault: resolve local cached images + save/remove book
  const [offlineImageMap, setOfflineImageMap] = useState<Record<string, string>>({});
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [imageRetryKeys, setImageRetryKeys] = useState<Record<string, number>>({});
  const [isSavedOffline, setIsSavedOffline] = useState<boolean>(false);
  const [isSavingOffline, setIsSavingOffline] = useState<boolean>(false);

  const safeImageIndex = Math.max(0, Math.min(Math.max(0, activePages.length - 1), currentPage));

  const handleBookImageError = useCallback((pgUrl: string) => {
    if (!pgUrl) return;
    // If a corrupted local IndexedDB blob failed on this device, evict it and fall back to the live URL automatically
    setOfflineImageMap((prev) => {
      if (prev[pgUrl]) {
        const next = { ...prev };
        delete next[pgUrl];
        removeOfflineAssetBlob(pgUrl).catch(() => {});
        return next;
      }
      // Live URL also failed — show clean inline retry state
      setFailedImages((f) => ({ ...f, [pgUrl]: true }));
      return prev;
    });
  }, []);

  const handleRetryBookImage = useCallback((pgUrl: string) => {
    setFailedImages((prev) => {
      const next = { ...prev };
      delete next[pgUrl];
      return next;
    });
    setImageRetryKeys((prev) => ({ ...prev, [pgUrl]: (prev[pgUrl] || 0) + 1 }));
  }, []);

  useEffect(() => {
    setFailedImages({});
  }, [activePages]);

  useEffect(() => {
    let cancelled = false;
    isBookSavedOffline(book.id).then((saved) => {
      if (!cancelled) setIsSavedOffline(saved);
    });
    return () => {
      cancelled = true;
    };
  }, [book.id]);

  // Resolve cached Image blobs from IndexedDB for offline viewing
  useEffect(() => {
    let cancelled = false;
    const createdUrls: string[] = [];

    if (!activePages.length) {
      setOfflineImageMap({});
      return;
    }

    (async () => {
      const resolved: Record<string, string> = {};
      for (const pageUrl of activePages) {
        const localUrl = await getOfflineAssetObjectUrl(pageUrl);
        if (cancelled) {
          if (localUrl) URL.revokeObjectURL(localUrl);
          createdUrls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        if (localUrl) {
          resolved[pageUrl] = localUrl;
          createdUrls.push(localUrl);
        }
      }
      if (!cancelled) {
        setOfflineImageMap(resolved);
      }
    })();

    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [activePages]);

  const handleToggleSaveOffline = async () => {
    if (isSavingOffline) return;
    setIsSavingOffline(true);
    try {
      if (isSavedOffline) {
        await removeSavedOfflineBook(book.id);
        setIsSavedOffline(false);
        onOfflineSavedChange?.();
      } else {
        await saveBookForOfflineReading(book, studentId);
        setIsSavedOffline(true);
        onOfflineSavedChange?.();
      }
    } catch {
      // ignore storage quota errors gracefully
    } finally {
      setIsSavingOffline(false);
    }
  };

  // Moving watermark animation state (smooth corner cycle or gentle bounce)
  const [cornerIdx, setCornerIdx] = useState(0);
  const [wanderPos, setWanderPos] = useState({ x: 24, y: 24 });
  const wanderStateRef = useRef({ x: 24, y: 24, vx: 0.7, vy: 0.55 });

  useEffect(() => {
    if (!securityConfig.showMovingWatermark) return;
    if (securityConfig.movingMovementType === 'corner_cycle') {
      const intervalMs =
        securityConfig.movingSpeed === 'ultra_slow'
          ? 20000
          : securityConfig.movingSpeed === 'slow'
          ? 12000
          : securityConfig.movingSpeed === 'fast'
          ? 4000
          : 7500;
      const timer = setInterval(() => {
        setCornerIdx((prev) => (prev + 1) % 4);
      }, intervalMs);
      return () => clearInterval(timer);
    }

    if (securityConfig.movingMovementType === 'wandering') {
      let animId = 0;
      let last = performance.now();
      const mult =
        securityConfig.movingSpeed === 'ultra_slow'
          ? 0.25
          : securityConfig.movingSpeed === 'slow'
          ? 0.55
          : securityConfig.movingSpeed === 'fast'
          ? 1.8
          : 1.0;

      wanderStateRef.current.vx = (wanderStateRef.current.vx >= 0 ? 1 : -1) * 0.85 * mult;
      wanderStateRef.current.vy = (wanderStateRef.current.vy >= 0 ? 1 : -1) * 0.65 * mult;

      const tick = (now: number) => {
        const dt = Math.min((now - last) / 16.6, 2.5);
        last = now;
        const rect = viewportRef.current?.getBoundingClientRect();
        const maxX = Math.max(20, (rect?.width || 640) - 210);
        const maxY = Math.max(20, (rect?.height || 400) - 70);
        const st = wanderStateRef.current;
        st.x += st.vx * dt;
        st.y += st.vy * dt;
        if (st.x <= 16) {
          st.x = 16;
          st.vx = Math.abs(st.vx);
        } else if (st.x >= maxX) {
          st.x = maxX;
          st.vx = -Math.abs(st.vx);
        }
        if (st.y <= 16) {
          st.y = 16;
          st.vy = Math.abs(st.vy);
        } else if (st.y >= maxY) {
          st.y = maxY;
          st.vy = -Math.abs(st.vy);
        }
        setWanderPos({ x: Math.round(st.x), y: Math.round(st.y) });
        animId = requestAnimationFrame(tick);
      };
      animId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(animId);
    }
  }, [
    securityConfig.showMovingWatermark,
    securityConfig.movingMovementType,
    securityConfig.movingSpeed,
  ]);

  // Anti-print, anti-save, and keyboard page navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setSecurityWarning('الطباعة معطلة لحماية حقوق المحتوى الأكاديمي.');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        setSecurityWarning('حفظ المستند محظور للحفاظ على سرية المواد.');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'u') {
        e.preventDefault();
        return;
      }
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        e.preventDefault();
        setSecurityWarning('التقاط الشاشة محظور لحماية الملكية الفكرية للمكتبة.');
        return;
      }
      if (e.key === 'Escape' && !document.fullscreenElement) {
        if (openDropdownUnitIdx !== null) {
          setOpenDropdownUnitIdx(null);
          return;
        }
        onClose();
        return;
      }
      if ((showingImages || showingPdf) && viewMode === 'single' && totalPagesCount > 1) {
        if (e.key === 'ArrowLeft') {
          setCurrentPage((prev) => Math.min(totalPagesCount - 1, prev + 1));
        } else if (e.key === 'ArrowRight') {
          setCurrentPage((prev) => Math.max(0, prev - 1));
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, showingImages, showingPdf, viewMode, totalPagesCount, openDropdownUnitIdx]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  // Build diagonal watermark string from librarian config
  const diagonalStampText = useMemo(() => {
    const parts: string[] = [];
    if (securityConfig.diagonalShowName && studentName) parts.push(studentName);
    if (securityConfig.diagonalShowCode && (studentBarcode || studentId)) {
      parts.push(`ID: ${studentBarcode || studentId}`);
    }
    if (securityConfig.diagonalShowPhone && resolvedPhone) parts.push(resolvedPhone);
    if (securityConfig.customWatermarkText?.trim()) parts.push(securityConfig.customWatermarkText.trim());
    return parts.length > 0 ? parts.join('  •  ') : (studentBarcode || studentName || 'MOL5SATY');
  }, [securityConfig, studentName, studentBarcode, studentId, resolvedPhone]);

  // Moving badge style
  const movingBadgePositionStyle = useMemo<React.CSSProperties>(() => {
    if (securityConfig.movingMovementType === 'wandering') {
      return {
        left: `${wanderPos.x}px`,
        top: `${wanderPos.y}px`,
      };
    }
    if (securityConfig.movingMovementType === 'fixed') {
      return {
        top: '18px',
        left: '18px',
      };
    }
    const corners: React.CSSProperties[] = [
      { top: '18px', left: '18px' },
      { top: '18px', right: '18px' },
      { bottom: '22px', right: '18px' },
      { bottom: '22px', left: '18px' },
    ];
    return {
      ...corners[cornerIdx],
      transition: 'all 0.9s cubic-bezier(0.4, 0, 0.2, 1)',
    };
  }, [securityConfig.movingMovementType, wanderPos, cornerIdx]);

  const qrPositionClass =
    securityConfig.qrPosition === 'top-right'
      ? 'top-4 right-4'
      : securityConfig.qrPosition === 'top-left'
      ? 'top-4 left-4'
      : securityConfig.qrPosition === 'bottom-right'
      ? 'bottom-4 right-4'
      : 'bottom-4 left-4';

  const diagonalFontSize = Math.max(10, Math.min(36, securityConfig.diagonalFontSize ?? 14));
  const diagonalTileW = Math.max(460, diagonalFontSize * 34);
  const diagonalTileH = Math.max(200, diagonalFontSize * 15);

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      onCopy={(e) => e.preventDefault()}
      className="fixed inset-0 z-50 bg-[#070A12] text-slate-100 flex flex-col select-none overflow-hidden"
      dir="rtl"
      style={{
        userSelect: 'none',
        WebkitUserSelect: 'none',
        fontFamily: "'Cairo', sans-serif",
      }}
    >
      {/* Clean Top Toolbar */}
      <header className="min-h-14 border-b border-slate-800/90 bg-[#0D1321]/95 backdrop-blur-md px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 z-30 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-400 shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0 text-right">
            <h2 className="text-xs sm:text-sm font-black text-white truncate max-w-[160px] sm:max-w-xs md:max-w-md">
              {book.title}
            </h2>
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 truncate">
              <span className="text-amber-400 font-bold">نسخة محمية</span>
              <span>•</span>
              <span className="truncate">{book.author || 'المكتبة الأكاديمية'}</span>
            </div>
          </div>
        </div>

        {/* Center/Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          {/* Switch between PDF and Page Images when a book has both */}
          {hasBothPdfAndImages && (
            <div className="flex items-center bg-[#131C2E] border border-slate-700/80 rounded-xl p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setContentMode('pdf')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer ${
                  contentMode === 'pdf' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setContentMode('images')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer ${
                  contentMode === 'images' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>الصور ({activePages.length})</span>
              </button>
            </div>
          )}

          {/* Unified In-App Reading Controls (PDF Canvas + Page Images): Scroll vs Single Page, Zoom, Thumbnails */}
          {(showingImages || showingPdf) && (
            <>
              {totalPagesCount > 1 && (
                <div className="flex items-center bg-[#131C2E] border border-slate-700/80 rounded-xl p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setViewMode('scroll')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer ${
                      viewMode === 'scroll' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                    title="تصفح متواصل عمودي"
                  >
                    <Rows3 className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">متواصل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('single')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 cursor-pointer ${
                      viewMode === 'single' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                    title="صفحة بصفحة"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">صفحة</span>
                  </button>
                </div>
              )}

              {viewMode === 'single' && totalPagesCount > 1 && (
                <div className="flex items-center gap-1 bg-[#131C2E] border border-slate-700/80 rounded-xl px-1.5 py-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(0, prev - 1))}
                    disabled={currentPage === 0}
                    className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                    title="الصفحة السابقة"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <span className="font-mono text-slate-200 px-1 text-[11px] font-bold tabular-nums">
                    {currentPage + 1} / {totalPagesCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.min(totalPagesCount - 1, prev + 1))}
                    disabled={currentPage >= totalPagesCount - 1}
                    className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                    title="الصفحة التالية"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Zoom controls */}
              <div className="flex items-center gap-0.5 bg-[#131C2E] border border-slate-700/80 rounded-xl px-1.5 py-0.5 text-xs font-mono">
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.max(60, prev - 15))}
                  className="p-1 text-slate-300 hover:text-blue-400 cursor-pointer"
                  title="تصغير"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(100)}
                  className="px-1 text-[11px] text-slate-200 font-bold tabular-nums cursor-pointer"
                  title="إعادة الحجم الطبيعي"
                >
                  {zoom}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((prev) => Math.min(200, prev + 15))}
                  className="p-1 text-slate-300 hover:text-blue-400 cursor-pointer"
                  title="تكبير"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>

              {showingImages && totalPagesCount > 1 && viewMode === 'single' && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowThumbnails((prev) => !prev)}
                  className="h-8 w-8 p-0 rounded-xl border border-slate-700/80 bg-[#131C2E] hover:bg-slate-800 text-slate-300 cursor-pointer"
                  title={showThumbnails ? 'إخفاء المصغرات' : 'إظهار مصغرات الصفحات'}
                >
                  {showThumbnails ? (
                    <PanelBottomClose className="w-4 h-4" />
                  ) : (
                    <PanelBottomOpen className="w-4 h-4" />
                  )}
                </Button>
              )}
            </>
          )}

          {/* Save to In-App Offline Protected Vault button (Strictly In-App — External Viewers Disabled) */}
          <Button
            size="sm"
            variant="ghost"
            onClick={handleToggleSaveOffline}
            disabled={isSavingOffline}
            className={`h-8 px-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer ${
              isSavedOffline
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                : 'border-slate-700/80 bg-[#131C2E] hover:bg-slate-800 text-slate-200'
            }`}
            title={isSavedOffline ? 'محفوظ للقراءة بدون إنترنت (اضغط للإزالة)' : 'حفظ داخل التطبيق للقراءة بدون إنترنت'}
          >
            {isSavingOffline ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
            ) : isSavedOffline ? (
              <BookmarkCheck className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Bookmark className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span className="hidden sm:inline">
              {isSavingOffline ? 'جارٍ الحفظ...' : isSavedOffline ? 'محفوظ بدون إنترنت' : 'حفظ بدون إنترنت'}
            </span>
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={toggleFullscreen}
            className="h-8 w-8 p-0 rounded-xl border border-slate-700/80 bg-[#131C2E] hover:bg-slate-800 text-slate-300 cursor-pointer hidden sm:flex"
            title="ملء الشاشة"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={onClose}
            className="h-8 px-2.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/25 font-bold text-xs flex items-center gap-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>إغلاق</span>
          </Button>
        </div>
      </header>

      {/* Content Categorization & Interactive Unit Dropdown Bar */}
      {(hasUnits || hasBookPages) && (
        <div ref={dropdownBarRef} className="relative border-b border-slate-800/90 bg-[#0B101D] shrink-0 z-30">
          <div className="min-h-12 px-3 sm:px-5 py-2 flex items-center justify-between gap-3">
            {/* Scrollable Category & Unit Trigger Buttons */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {/* Dedicated Book Pictures Button (when pages were uploaded via "صفحات الكتاب") */}
              {hasBookPages && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('pages');
                    setOpenDropdownUnitIdx(null);
                  }}
                  className={`h-8 px-3 rounded-xl text-xs font-black flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap cursor-pointer border ${
                    activeSection === 'pages'
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-300 shadow-xs'
                      : 'bg-[#131C2E] border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                  }`}
                >
                  <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                  <span>صور الكتاب</span>
                  <span className="text-[10px] opacity-80 font-mono tabular-nums">({bookValidPages.length})</span>
                </button>
              )}

              {hasBookPages && hasUnits && (
                <div className="h-5 w-px bg-slate-800 shrink-0 mx-0.5" />
              )}

              {/* Interactive Unit Dropdown Triggers */}
              {hasUnits && book.units && (
                <>
                  <span className="text-[11px] font-bold text-slate-400 shrink-0 hidden sm:flex items-center gap-1">
                    <FolderOpen className="w-3.5 h-3.5 text-blue-400" />
                    <span>الوحدات:</span>
                  </span>
                  {book.units.map((unit, uIdx) => {
                    const isUnitActive = activeSection === 'units' && selectedUnitIndex === uIdx;
                    const isDropdownOpen = openDropdownUnitIdx === uIdx;
                    const filesCount = unit.files?.length || 0;
                    return (
                      <button
                        key={unit.id || uIdx}
                        type="button"
                        onClick={() => {
                          if (filesCount === 0) {
                            setActiveSection('units');
                            setSelectedUnitIndex(uIdx);
                            setSelectedFileIndex(0);
                            setOpenDropdownUnitIdx(null);
                            return;
                          }
                          setOpenDropdownUnitIdx((prev) => (prev === uIdx ? null : uIdx));
                        }}
                        className={`h-8 px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shrink-0 whitespace-nowrap cursor-pointer border ${
                          isDropdownOpen
                            ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/25'
                            : isUnitActive
                            ? 'bg-blue-600/20 border-blue-500/60 text-blue-300'
                            : 'bg-[#131C2E] border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                        }`}
                      >
                        <FolderOpen className="w-3.5 h-3.5 opacity-80" />
                        <span>{unit.title || `الوحدة ${uIdx + 1}`}</span>
                        <span className="text-[10px] opacity-75 font-mono tabular-nums">({filesCount})</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-150 ${
                            isDropdownOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    );
                  })}
                </>
              )}
            </div>

            {/* Active Item Indicator + Quick Next/Prev inside current Unit */}
            {activeSection === 'units' && activeUnit && activeUnitFiles.length > 0 && (
              <div className="hidden md:flex items-center gap-2 shrink-0 text-xs">
                <span className="text-slate-400 truncate max-w-[200px] font-bold">
                  {selectedFileIndex === -1
                    ? `كل صور ${activeUnit.title}`
                    : activeUnitFile?.title || `ملف ${selectedFileIndex + 1}`}
                </span>
                {activeUnitFiles.length > 1 && selectedFileIndex >= 0 && (
                  <div className="flex items-center gap-0.5 bg-[#131C2E] border border-slate-800 rounded-lg p-0.5">
                    <button
                      type="button"
                      disabled={selectedFileIndex <= 0}
                      onClick={() => setSelectedFileIndex((prev) => Math.max(0, prev - 1))}
                      className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                      title="الملف السابق"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[10px] font-mono text-slate-300 px-1 tabular-nums">
                      {selectedFileIndex + 1}/{activeUnitFiles.length}
                    </span>
                    <button
                      type="button"
                      disabled={selectedFileIndex >= activeUnitFiles.length - 1}
                      onClick={() =>
                        setSelectedFileIndex((prev) => Math.min(activeUnitFiles.length - 1, prev + 1))
                      }
                      className="p-1 text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer"
                      title="الملف التالي"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Floating Unit Files Dropdown Panel (never clipped by horizontal scroll!) */}
          {openDropdownUnitIdx !== null && book.units?.[openDropdownUnitIdx] && (() => {
            const targetUnit = book.units[openDropdownUnitIdx];
            const files = targetUnit.files || [];
            const pdfEntries = files
              .map((file, fIdx) => ({ file, fIdx }))
              .filter(({ file }) => !isImageResource(file.fileUrl, file.fileType));
            const imageEntries = files
              .map((file, fIdx) => ({ file, fIdx }))
              .filter(({ file }) => isImageResource(file.fileUrl, file.fileType));

            return (
              <div className="absolute top-full right-3 sm:right-5 left-3 sm:left-auto mt-1.5 sm:w-[400px] max-h-[65vh] overflow-y-auto rounded-2xl bg-[#0F172A]/98 backdrop-blur-xl border border-slate-700/90 shadow-2xl p-3 space-y-3 z-50">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div className="text-right">
                    <div className="text-xs font-black text-white flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-blue-400" />
                      <span>{targetUnit.title || `الوحدة ${openDropdownUnitIdx + 1}`}</span>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                      اختر الملف أو الصورة لعرضها داخل القارئ ({files.length} عنصر)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenDropdownUnitIdx(null)}
                    className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* PDF / Document Files Section */}
                {pdfEntries.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold text-blue-400 px-1 flex items-center gap-1">
                      <FileText className="w-3 h-3" />
                      <span>ملفات PDF والمذكرات ({pdfEntries.length})</span>
                    </div>
                    <div className="space-y-1">
                      {pdfEntries.map(({ file, fIdx }) => {
                        const isSelected =
                          activeSection === 'units' &&
                          selectedUnitIndex === openDropdownUnitIdx &&
                          selectedFileIndex === fIdx;
                        return (
                          <button
                            key={file.id || fIdx}
                            type="button"
                            onClick={() => {
                              setActiveSection('units');
                              setSelectedUnitIndex(openDropdownUnitIdx);
                              setSelectedFileIndex(fIdx);
                              setOpenDropdownUnitIdx(null);
                            }}
                            className={`w-full p-2.5 rounded-xl flex items-center justify-between gap-2.5 text-right transition-all cursor-pointer border ${
                              isSelected
                                ? 'bg-blue-600/20 border-blue-500/60 text-white'
                                : 'bg-[#131C2E]/80 border-slate-800/80 text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-8 h-8 rounded-lg bg-blue-500/15 border border-blue-500/25 text-blue-400 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">
                                  {file.title || `ملف ${fIdx + 1}`}
                                </div>
                                <div className="text-[10px] text-slate-400">مستند PDF</div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-blue-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Unit Images Section */}
                {imageEntries.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-1">
                      <div className="text-[10px] font-bold text-amber-400 flex items-center gap-1">
                        <ImageIcon className="w-3 h-3" />
                        <span>صور الوحدة ({imageEntries.length})</span>
                      </div>
                      {imageEntries.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSection('units');
                            setSelectedUnitIndex(openDropdownUnitIdx);
                            setSelectedFileIndex(-1);
                            setOpenDropdownUnitIdx(null);
                          }}
                          className="text-[10px] font-bold text-amber-300 hover:text-amber-200 underline cursor-pointer"
                        >
                          عرض كل الصور معاً
                        </button>
                      )}
                    </div>
                    <div className="space-y-1">
                      {imageEntries.map(({ file, fIdx }) => {
                        const isSelected =
                          activeSection === 'units' &&
                          selectedUnitIndex === openDropdownUnitIdx &&
                          selectedFileIndex === fIdx;
                        return (
                          <button
                            key={file.id || fIdx}
                            type="button"
                            onClick={() => {
                              setActiveSection('units');
                              setSelectedUnitIndex(openDropdownUnitIdx);
                              setSelectedFileIndex(fIdx);
                              setOpenDropdownUnitIdx(null);
                            }}
                            className={`w-full p-2 rounded-xl flex items-center justify-between gap-2.5 text-right transition-all cursor-pointer border ${
                              isSelected
                                ? 'bg-amber-500/20 border-amber-400/60 text-white'
                                : 'bg-[#131C2E]/80 border-slate-800/80 text-slate-200 hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={file.fileUrl}
                                alt={file.title}
                                className="w-8 h-8 rounded-lg object-cover border border-slate-700 shrink-0 bg-slate-900"
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold truncate">
                                  {file.title || `صورة ${fIdx + 1}`}
                                </div>
                                <div className="text-[10px] text-amber-400/90">صورة</div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-amber-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* In-App PDF & Page Annotation Toolbar (Highlighter, Pencil, Eraser, Undo, Auto-Save) */}
      {(showingPdf || showingImages) && (
        <div className="border-b border-slate-800/90 bg-[#0A101E] px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 z-30">
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Read / Scroll mode */}
            <button
              type="button"
              onClick={() => setAnnotationTool('none')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition-all cursor-pointer ${
                annotationTool === 'none'
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-[#131C2E] border-slate-800 text-slate-300 hover:text-white'
              }`}
              title="وضع القراءة والتمرير"
            >
              <Hand className="w-3.5 h-3.5" />
              <span>تصفح</span>
            </button>

            {/* Highlighter */}
            <button
              type="button"
              onClick={() =>
                setAnnotationTool((prev) => (prev === 'highlighter' ? 'none' : 'highlighter'))
              }
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition-all cursor-pointer ${
                annotationTool === 'highlighter'
                  ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                  : 'bg-[#131C2E] border-slate-800 text-slate-300 hover:text-white'
              }`}
              title="قلم التحديد (Highlighter)"
            >
              <Highlighter className="w-3.5 h-3.5 text-amber-300" />
              <span>تحديد</span>
            </button>

            {/* Pencil */}
            <button
              type="button"
              onClick={() => setAnnotationTool((prev) => (prev === 'pencil' ? 'none' : 'pencil'))}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition-all cursor-pointer ${
                annotationTool === 'pencil'
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                  : 'bg-[#131C2E] border-slate-800 text-slate-300 hover:text-white'
              }`}
              title="قلم رسم وكتابة (Pencil)"
            >
              <Pencil className="w-3.5 h-3.5 text-emerald-300" />
              <span>قلم</span>
            </button>

            {/* Eraser */}
            <button
              type="button"
              onClick={() => setAnnotationTool((prev) => (prev === 'eraser' ? 'none' : 'eraser'))}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 border transition-all cursor-pointer ${
                annotationTool === 'eraser'
                  ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                  : 'bg-[#131C2E] border-slate-800 text-slate-300 hover:text-white'
              }`}
              title="ممحاة لإزالة التحديد أو الرسم"
            >
              <Eraser className="w-3.5 h-3.5 text-rose-300" />
              <span>ممحاة</span>
            </button>

            {/* Color picker swatches when Highlighter or Pencil is active */}
            {annotationTool === 'highlighter' && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#131C2E] border border-slate-800">
                {HIGHLIGHTER_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setHighlighterColor(c.hex)}
                    title={c.label}
                    className={`w-4 h-4 rounded-full cursor-pointer transition-transform ${
                      highlighterColor === c.hex ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>
            )}

            {annotationTool === 'pencil' && (
              <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#131C2E] border border-slate-800">
                {PENCIL_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setPencilColor(c.hex)}
                    title={c.label}
                    className={`w-4 h-4 rounded-full border border-white/25 cursor-pointer transition-transform ${
                      pencilColor === c.hex ? 'ring-2 ring-white scale-110' : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
                <span className="h-3.5 w-px bg-slate-700 mx-0.5" />
                <button
                  type="button"
                  onClick={() => setPencilThick((prev) => !prev)}
                  className="text-[10px] font-bold text-slate-300 hover:text-white px-1 cursor-pointer"
                  title="تبديل سُمك القلم"
                >
                  {pencilThick ? 'عريض' : 'رفيع'}
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {lastSavedAt && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400/90 px-2">
                <Check className="w-3 h-3" />
                <span>تم حفظ ملاحظاتك تلقائياً</span>
              </span>
            )}
            <button
              type="button"
              onClick={handleUndoAnnotation}
              disabled={!canUndo}
              className="h-7 px-2 rounded-lg bg-[#131C2E] border border-slate-800 text-slate-300 hover:text-white disabled:opacity-30 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              title="تراجع عن آخر خطوة"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">تراجع</span>
            </button>
            <button
              type="button"
              onClick={handleClearCurrentPageAnnotations}
              disabled={(annotationsByPage[Math.max(0, currentPage)] || []).length === 0}
              className="h-7 px-2 rounded-lg bg-[#131C2E] border border-slate-800 text-rose-300 hover:bg-rose-500/15 disabled:opacity-30 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
              title="مسح التحديد والرسوم من الصفحة الحالية"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">مسح الصفحة</span>
            </button>
          </div>
        </div>
      )}

      {/* Security Warning Banner */}
      {securityWarning && (
        <div className="bg-amber-500/20 border-b border-amber-500/40 text-amber-200 text-xs px-4 py-2 flex items-center justify-between shrink-0 z-30">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{securityWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => setSecurityWarning(null)}
            className="text-amber-300 hover:text-white text-xs underline font-bold cursor-pointer"
          >
            حسناً
          </button>
        </div>
      )}

      {/* Main Spacious Reader Stage + Configurable Non-Cluttered Protection Overlays */}
      <div ref={viewportRef} className="flex-1 relative overflow-hidden bg-[#070A12]">
        {/* Scrollable Content Layer */}
        <div className="absolute inset-0 overflow-auto">
          {showingPdf && activePdfUrl ? (
            <InAppPdfCanvasViewer
              pdfUrl={activePdfUrl}
              bookId={book.id}
              zoom={zoom}
              viewMode={viewMode}
              currentPage={currentPage}
              onTotalPagesChange={setPdfPageCount}
              onCurrentPageChange={setCurrentPage}
              tool={annotationTool}
              color={activeStrokeColor}
              strokeWidth={activeStrokeWidth}
              annotationsByPage={annotationsByPage}
              onPageStrokesChange={handlePageStrokesChange}
            />
          ) : showingImages ? (
            <div className="min-h-full w-full flex flex-col items-center py-5 sm:py-8 px-3 sm:px-8">
              {viewMode === 'scroll' ? (
                /* Continuous Vertical Scroll Mode - crisp, spacious, full-width reading */
                <div
                  className="flex flex-col items-center gap-5 sm:gap-7 transition-all duration-150"
                  style={{ width: `${Math.min(100, zoom)}%`, maxWidth: `${Math.round(920 * (zoom / 100))}px` }}
                >
                  {activePages.map((pgUrl, idx) => {
                    const retryCount = imageRetryKeys[pgUrl] || 0;
                    const resolvedSrc = offlineImageMap[pgUrl] || (retryCount > 0 ? `${pgUrl}${pgUrl.includes('?') ? '&' : '?'}retry=${retryCount}` : pgUrl);
                    const isFailed = Boolean(failedImages[pgUrl]);
                    return (
                      <div
                        key={`${pgUrl}-${idx}`}
                        className="w-full relative rounded-2xl overflow-hidden border border-slate-800/80 bg-[#0D1321] shadow-2xl"
                        onPointerDown={() => setCurrentPage(idx)}
                      >
                        {isFailed ? (
                          <div className="min-h-[260px] flex flex-col items-center justify-center gap-3 p-6 text-center">
                            <AlertTriangle className="w-8 h-8 text-amber-400" />
                            <p className="text-xs font-bold text-slate-200">
                              تعذر تحميل صورة الصفحة {idx + 1} على هذا الجهاز
                            </p>
                            <button
                              type="button"
                              onClick={() => handleRetryBookImage(pgUrl)}
                              className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition-colors"
                            >
                              إعادة تحميل الصورة
                            </button>
                          </div>
                        ) : (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={resolvedSrc}
                              alt={`صفحة ${idx + 1}`}
                              loading={idx < 2 ? 'eager' : 'lazy'}
                              className="w-full h-auto block select-none pointer-events-none"
                              onContextMenu={(e) => e.preventDefault()}
                              onError={() => handleBookImageError(pgUrl)}
                              draggable={false}
                            />
                            <PageAnnotationCanvas
                              tool={annotationTool}
                              color={activeStrokeColor}
                              strokeWidth={activeStrokeWidth}
                              strokes={annotationsByPage[idx] || []}
                              onChangeStrokes={(next) => handlePageStrokesChange(idx, next)}
                            />
                          </>
                        )}
                        {totalPagesCount > 1 && (
                          <div className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-black/65 backdrop-blur-sm text-[10px] font-mono text-slate-200 border border-white/10 pointer-events-none z-10">
                            {idx + 1} / {totalPagesCount}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* Single-Page Cinema Mode */
                <div
                  className="my-auto flex flex-col items-center transition-all duration-150"
                  style={{ width: `${Math.min(100, zoom)}%`, maxWidth: `${Math.round(920 * (zoom / 100))}px` }}
                >
                  {(() => {
                    const activeSingleUrl = activePages[safeImageIndex];
                    if (!activeSingleUrl) return null;
                    const retryCount = imageRetryKeys[activeSingleUrl] || 0;
                    const resolvedSingleSrc =
                      offlineImageMap[activeSingleUrl] ||
                      (retryCount > 0 ? `${activeSingleUrl}${activeSingleUrl.includes('?') ? '&' : '?'}retry=${retryCount}` : activeSingleUrl);
                    const isFailed = Boolean(failedImages[activeSingleUrl]);
                    return (
                      <div className="w-full relative rounded-2xl overflow-hidden border border-slate-800/80 bg-[#0D1321] shadow-2xl flex items-center justify-center">
                        {isFailed ? (
                          <div className="min-h-[300px] flex flex-col items-center justify-center gap-3 p-6 text-center">
                            <AlertTriangle className="w-8 h-8 text-amber-400" />
                            <p className="text-xs font-bold text-slate-200">
                              تعذر تحميل صورة الصفحة {safeImageIndex + 1} على هذا الجهاز
                            </p>
                            <button
                              type="button"
                              onClick={() => handleRetryBookImage(activeSingleUrl)}
                              className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition-colors"
                            >
                              إعادة تحميل الصورة
                            </button>
                          </div>
                        ) : (
                          <>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={resolvedSingleSrc}
                              alt={`صفحة ${safeImageIndex + 1}`}
                              className="w-full h-auto max-h-[82vh] object-contain select-none pointer-events-none"
                              onContextMenu={(e) => e.preventDefault()}
                              onError={() => handleBookImageError(activeSingleUrl)}
                              draggable={false}
                            />
                            <PageAnnotationCanvas
                              tool={annotationTool}
                              color={activeStrokeColor}
                              strokeWidth={activeStrokeWidth}
                              strokes={annotationsByPage[safeImageIndex] || []}
                              onChangeStrokes={(next) => handlePageStrokesChange(safeImageIndex, next)}
                            />
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          ) : (
            /* Fallback: No PDF or Pages attached yet */
            <div className="min-h-full w-full flex items-center justify-center p-4 sm:p-8">
              <div className="w-full max-w-xl bg-[#0F172A] border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-5">
                <div className="w-16 h-16 rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-400 mx-auto flex items-center justify-center">
                  <BookOpen className="w-8 h-8" />
                </div>
                <div>
                  <Badge variant="outline" className="border-amber-500/30 text-amber-400 bg-amber-500/10 mb-2 font-bold">
                    تم التحقق من صلاحية الوصول
                  </Badge>
                  <h1 className="text-xl font-black text-white">{book.title}</h1>
                  <p className="text-xs text-slate-400 mt-1">
                    المؤلف: {book.author || 'المكتبة الأكاديمية'}
                  </p>
                </div>
                {book.coverUrl && (
                  <div className="max-w-[220px] mx-auto rounded-2xl overflow-hidden border border-slate-800 shadow-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={book.coverUrl} alt="Cover" className="w-full h-auto object-cover" />
                  </div>
                )}
                <div className="p-4 rounded-2xl bg-[#090D16] border border-slate-800 text-xs text-slate-300 leading-relaxed">
                  لم يتم إرفاق ملف PDF أو صفحات مصورة لهذا الكتاب بعد. يرجى التواصل مع أمين المكتبة لرفع الملف.
                </div>
                <div className="p-3 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-xs text-blue-300 flex items-center justify-center gap-2 font-bold">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>الكتاب مرخص رسمياً لحسابك وجاهز فور رفع المحتوى.</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* PROTECTION LAYER 1: Configurable Diagonal Watermark (Dynamic Size & Opacity) */}
        {securityConfig.showDiagonalWatermark && (
          <div
            className="absolute inset-0 pointer-events-none select-none z-20 overflow-hidden"
            style={{ opacity: Math.max(0.04, Math.min(0.65, securityConfig.diagonalOpacity)) }}
            dir="ltr"
          >
            <svg className="w-full h-full pointer-events-none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern
                  id="library-clean-diagonal-watermark"
                  width={diagonalTileW}
                  height={diagonalTileH}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(-22)"
                >
                  <text
                    x="30"
                    y={Math.round(diagonalTileH * 0.35)}
                    fill="#ffffff"
                    fontSize={diagonalFontSize}
                    fontWeight="700"
                    fontFamily="system-ui, -apple-system, monospace"
                    style={{ textShadow: '0 1px 3px rgba(0,0,0,0.85)' }}
                  >
                    {diagonalStampText}
                  </text>
                  <text
                    x={Math.round(diagonalTileW * 0.52)}
                    y={Math.round(diagonalTileH * 0.85)}
                    fill="#93c5fd"
                    fontSize={Math.max(10, diagonalFontSize - 1)}
                    fontWeight="700"
                    fontFamily="system-ui, -apple-system, monospace"
                    style={{ textShadow: '0 1px 3px rgba(0,0,0,0.85)' }}
                  >
                    {diagonalStampText}
                  </text>
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#library-clean-diagonal-watermark)" />
            </svg>
          </div>
        )}

        {/* PROTECTION LAYER 2: Configurable Moving Floating Watermark Badge */}
        {securityConfig.showMovingWatermark && (
          <div
            className="absolute pointer-events-none select-none z-20"
            style={{
              ...movingBadgePositionStyle,
              opacity: Math.max(0.08, Math.min(0.95, securityConfig.movingOpacity)),
            }}
          >
            <div className="px-3 py-1.5 rounded-xl bg-slate-950/75 border border-blue-400/30 backdrop-blur-sm shadow-lg text-right font-mono">
              {securityConfig.movingShowName && (
                <div className="text-[11px] font-bold text-white leading-tight whitespace-nowrap">
                  {studentName || 'طالب مسجل'}
                </div>
              )}
              <div className="flex items-center gap-1.5 text-[10px] text-amber-300/95 font-bold whitespace-nowrap tabular-nums">
                {securityConfig.movingShowCode && (
                  <span>ID: {studentBarcode || studentId}</span>
                )}
                {securityConfig.movingShowCode && securityConfig.movingShowPhone && resolvedPhone && (
                  <span className="text-slate-500">•</span>
                )}
                {securityConfig.movingShowPhone && resolvedPhone && (
                  <span className="text-slate-200">{resolvedPhone}</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* PROTECTION LAYER 3: Single Clean Compact QR Verification Stamp */}
        {securityConfig.showQrStamp && (
          <div
            className={`absolute ${qrPositionClass} z-20 pointer-events-none select-none p-2 rounded-2xl bg-slate-950/80 border border-slate-700/70 backdrop-blur-md shadow-xl flex items-center gap-2.5`}
            style={{ opacity: Math.max(0.15, Math.min(1, securityConfig.qrOpacity)) }}
          >
            <div className="bg-white p-1 rounded-lg shrink-0">
              <QRCodeSVG value={studentBarcode || studentId || 'MOL5SATY'} size={38} level="M" />
            </div>
            {(securityConfig.qrShowName || securityConfig.qrShowCode) && (
              <div className="text-right font-mono leading-tight">
                <div className="text-[8px] text-amber-400 font-extrabold uppercase tracking-wider flex items-center justify-end gap-1">
                  <QrCode className="w-2.5 h-2.5" />
                  <span>VERIFIED</span>
                </div>
                {securityConfig.qrShowName && (
                  <div className="text-[11px] text-white font-bold max-w-[120px] truncate">
                    {studentName}
                  </div>
                )}
                {securityConfig.qrShowCode && (
                  <div className="text-[9px] text-slate-300 tabular-nums">
                    {studentBarcode || studentId}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Bottom Thumbnail Strip (Single-Page Image Mode Only) */}
      {showingImages && viewMode === 'single' && totalPagesCount > 1 && showThumbnails && (
        <div className="border-t border-slate-800/90 bg-[#0D1321]/95 px-4 py-2.5 flex items-center justify-center gap-2 overflow-x-auto shrink-0 z-30">
          {activePages.map((pgUrl, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setCurrentPage(idx)}
              className={`relative w-11 h-14 rounded-lg overflow-hidden border transition-all shrink-0 cursor-pointer ${
                currentPage === idx
                  ? 'border-blue-500 ring-2 ring-blue-500/40 scale-105'
                  : 'border-slate-800 opacity-60 hover:opacity-100'
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pgUrl} alt={`Page ${idx + 1}`} className="w-full h-full object-cover" />
              <span className="absolute bottom-0 inset-x-0 bg-black/80 text-[9px] text-white font-mono text-center">
                {idx + 1}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
