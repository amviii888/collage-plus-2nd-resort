'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileText,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Highlighter,
  Loader2,
  WifiOff,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFirestore } from '@/firebase';
import { collection, getDocs, doc, getDoc } from 'firebase/firestore';
import type { LibraryBook } from '@/lib/library-types';
import {
  getSavedOfflineBooks,
  saveBookForOfflineReading,
  removeSavedOfflineBook,
  getBookAnnotationSummary,
  formatOfflineBytes,
  type SavedOfflineBookRecord,
} from '@/lib/offline-library-vault';
import { ProtectedBookReader } from '@/components/library/ProtectedBookReader';
import { useToast } from '@/hooks/use-toast';

interface StudentMyPdfsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: string;
  studentName: string;
  studentBarcode: string;
  studentPhone?: string;
  isArabic?: boolean;
}

export function StudentMyPdfsDialog({
  open,
  onOpenChange,
  studentId,
  studentName,
  studentBarcode,
  studentPhone,
  isArabic = true,
}: StudentMyPdfsDialogProps) {
  const firestore = useFirestore();
  const { toast } = useToast();

  const [isLoading, setIsLoading] = useState(false);
  const [unlockedBooks, setUnlockedBooks] = useState<LibraryBook[]>([]);
  const [offlineRecords, setOfflineRecords] = useState<SavedOfflineBookRecord[]>([]);
  const [annotationStats, setAnnotationStats] = useState<
    Record<string, { strokeCount: number; updatedAt: number }>
  >({});
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'offline' | 'annotated'>('all');
  const [savingBookId, setSavingBookId] = useState<string | null>(null);
  const [savingProgressText, setSavingProgressText] = useState('');
  const [activeReadingBook, setActiveReadingBook] = useState<LibraryBook | null>(null);

  const loadStudentPdfs = useCallback(async () => {
    setIsLoading(true);
    try {
      // 1. Always load IndexedDB offline-saved books & annotation counts first (works 100% offline!)
      const [savedRecs, annSummary] = await Promise.all([
        getSavedOfflineBooks(studentId || undefined),
        getBookAnnotationSummary(studentId || undefined),
      ]);
      setOfflineRecords(savedRecs);
      setAnnotationStats(annSummary);

      const booksMap = new Map<string, LibraryBook>();
      savedRecs.forEach((rec) => {
        if (rec?.book?.id) {
          booksMap.set(rec.book.id, rec.book);
        }
      });

      // 2. If online and Firestore is available, also fetch all unlocked books from bookAccess + localStorage cache
      const unlockedIds = new Set<string>();
      if (typeof window !== 'undefined' && studentId) {
        try {
          const cachedIds = JSON.parse(localStorage.getItem(`unlocked_books_${studentId}`) || '[]');
          if (Array.isArray(cachedIds)) {
            cachedIds.forEach((id) => {
              if (typeof id === 'string' && id.trim()) unlockedIds.add(id.trim());
            });
          }
        } catch {}
      }

      const isOnline = typeof navigator === 'undefined' || navigator.onLine;
      if (firestore && studentId && isOnline) {
        try {
          const accessSnap = await getDocs(collection(firestore, `students/${studentId}/bookAccess`));
          accessSnap.docs.forEach((d) => {
            const data = d.data();
            if (data?.granted !== false) {
              unlockedIds.add((data?.bookId || d.id || '').trim());
            }
          });
        } catch {}

        if (unlockedIds.size > 0) {
          // Persist unlocked IDs locally so offline checks know about them
          try {
            localStorage.setItem(`unlocked_books_${studentId}`, JSON.stringify(Array.from(unlockedIds)));
          } catch {}

          // Fetch fresh metadata for each unlocked book
          await Promise.all(
            Array.from(unlockedIds).map(async (bId) => {
              try {
                const bSnap = await getDoc(doc(firestore, 'library_books', bId));
                if (bSnap.exists()) {
                  const data = bSnap.data() as Omit<LibraryBook, 'id'>;
                  booksMap.set(bSnap.id, { ...data, id: bSnap.id });
                }
              } catch {}
            })
          );
        }
      }

      setUnlockedBooks(Array.from(booksMap.values()));
    } finally {
      setIsLoading(false);
    }
  }, [firestore, studentId]);

  useEffect(() => {
    if (open) {
      loadStudentPdfs();
    }
  }, [open, loadStudentPdfs]);

  const offlineMap = useMemo(() => {
    const map = new Map<string, SavedOfflineBookRecord>();
    offlineRecords.forEach((r) => map.set(r.bookId, r));
    return map;
  }, [offlineRecords]);

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unlockedBooks.filter((book) => {
      if (filterMode === 'offline' && !offlineMap.has(book.id)) return false;
      if (filterMode === 'annotated' && !(annotationStats[book.id]?.strokeCount > 0)) return false;
      if (!q) return true;
      return (
        book.title.toLowerCase().includes(q) ||
        (book.author || '').toLowerCase().includes(q) ||
        (book.category || '').toLowerCase().includes(q)
      );
    });
  }, [unlockedBooks, searchQuery, filterMode, offlineMap, annotationStats]);

  const handleToggleOfflineSave = async (book: LibraryBook) => {
    if (savingBookId) return;
    if (offlineMap.has(book.id)) {
      await removeSavedOfflineBook(book.id);
      await loadStudentPdfs();
      toast({
        title: isArabic ? 'تمت الإزالة من الحفظ بدون إنترنت' : 'Removed from offline storage',
        description: book.title,
      });
      return;
    }

    setSavingBookId(book.id);
    setSavingProgressText(isArabic ? 'جارٍ الحفظ...' : 'Saving...');
    try {
      const rec = await saveBookForOfflineReading(book, studentId || 'student', (done, total) => {
        setSavingProgressText(`${done}/${total}`);
      });
      await loadStudentPdfs();
      toast({
        title: isArabic ? 'تم حفظ الملف بدون إنترنت ✓' : 'Saved for offline reading ✓',
        description: `${book.title} (${formatOfflineBytes(rec.totalBytes)})`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: isArabic ? 'تعذر الحفظ بدون إنترنت' : 'Offline save failed',
        description: err?.message || (isArabic ? 'تأكد من اتصالك بالإنترنت أثناء الحفظ.' : 'Check your connection.'),
      });
    } finally {
      setSavingBookId(null);
      setSavingProgressText('');
    }
  };

  return (
    <>
      <Dialog open={open && !activeReadingBook} onOpenChange={onOpenChange}>
        <DialogContent
          className="max-w-3xl max-h-[88vh] flex flex-col bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B] rounded-3xl p-0 overflow-hidden"
          dir={isArabic ? 'rtl' : 'ltr'}
        >
          <DialogHeader className="p-5 sm:p-6 border-b border-slate-200 dark:border-[#1E293B] bg-slate-50/80 dark:bg-[#0B1222]">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-blue-600/15 border border-blue-500/30 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="text-right">
                  <DialogTitle className="text-lg font-black text-slate-900 dark:text-white">
                    {isArabic ? 'ملفاتي وكتبي (My PDFs)' : 'My PDFs & Unlocked Books'}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
                    {isArabic
                      ? 'جميع كتبك ومذكراتك المفتوحة والمحفوظة بدون إنترنت مع ملاحظاتك وتحديداتك.'
                      : 'All your unlocked & offline-saved PDFs with your highlights and pencil notes.'}
                  </DialogDescription>
                </div>
              </div>
              {typeof navigator !== 'undefined' && !navigator.onLine && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                  <WifiOff className="w-3 h-3" />
                  <span>{isArabic ? 'وضع بدون إنترنت' : 'Offline Mode'}</span>
                </span>
              )}
            </div>

            {/* Search & Quick Filter Tabs */}
            <div className="pt-4 flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isArabic ? 'ابحث في كتبك ومذكراتك...' : 'Search your PDFs...'}
                  className="h-9 pr-9 text-xs bg-white dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] rounded-xl"
                />
              </div>
              <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-[#131C2E] p-1 rounded-xl border border-slate-300/70 dark:border-[#1E293B] text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                    filterMode === 'all'
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isArabic ? `الكل (${unlockedBooks.length})` : `All (${unlockedBooks.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('offline')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                    filterMode === 'offline'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isArabic ? `بدون إنترنت (${offlineRecords.length})` : `Offline (${offlineRecords.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('annotated')}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                    filterMode === 'annotated'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isArabic ? 'بها تحديدات' : 'Highlighted'}
                </button>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 sm:p-6">
            {isLoading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
                <Loader2 className="w-7 h-7 animate-spin text-blue-500" />
                <span className="text-xs font-bold">
                  {isArabic ? 'جارٍ تحميل ملفاتك وكتبك...' : 'Loading your PDFs...'}
                </span>
              </div>
            ) : filteredBooks.length === 0 ? (
              <div className="py-14 text-center space-y-3 rounded-2xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-slate-50/50 dark:bg-[#090D16]/60 p-6">
                <BookOpen className="w-11 h-11 text-slate-400 mx-auto" />
                <h3 className="text-sm font-black text-slate-800 dark:text-slate-200">
                  {isArabic ? 'لا توجد كتب أو ملفات PDF مفتوحة بعد' : 'No unlocked PDFs yet'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                  {isArabic
                    ? 'افتح أي كتاب من المكتبة الأكاديمية وسيظهر هنا تلقائياً لتتمكن من قراءته وتحديده وحفظه بدون إنترنت.'
                    : 'Unlock books from the Academic Library and they will appear here with offline access and saved highlights.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {filteredBooks.map((book) => {
                  const offlineRec = offlineMap.get(book.id);
                  const annInfo = annotationStats[book.id];
                  const isSavingThis = savingBookId === book.id;

                  return (
                    <div
                      key={book.id}
                      className="rounded-2xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#131C2E]/80 overflow-hidden shadow-xs hover:shadow-md transition-all flex flex-col justify-between"
                    >
                      <div className="p-4 flex items-start gap-3">
                        <div className="w-16 h-20 rounded-xl overflow-hidden bg-slate-100 dark:bg-[#090D16] border border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-center">
                          {book.coverUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={book.coverUrl}
                              alt={book.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <FileText className="w-6 h-6 text-blue-500" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1 text-right">
                          <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 block truncate">
                            {book.category || 'عام'}
                          </span>
                          <h4 className="text-sm font-black text-slate-900 dark:text-white line-clamp-2 leading-snug">
                            {book.title}
                          </h4>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {book.author || (isArabic ? 'المكتبة الأكاديمية' : 'Academic Library')}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {offlineRec && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tabular-nums">
                                <BookmarkCheck className="w-3 h-3" />
                                <span>
                                  {isArabic ? 'بدون إنترنت' : 'Offline'} ({formatOfflineBytes(offlineRec.totalBytes)})
                                </span>
                              </span>
                            )}
                            {annInfo && annInfo.strokeCount > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold tabular-nums">
                                <Highlighter className="w-3 h-3" />
                                <span>
                                  {annInfo.strokeCount} {isArabic ? 'تحديد محفوظ' : 'saved notes'}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#0B1222] border-t border-slate-200 dark:border-[#1E293B] flex items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setActiveReadingBook(book)}
                          className="flex-1 h-9 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{isArabic ? 'فتح وقراءة (مع تحديداتك)' : 'Open Reader'}</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={Boolean(savingBookId)}
                          onClick={() => handleToggleOfflineSave(book)}
                          className={`h-9 px-2.5 rounded-xl text-xs font-bold cursor-pointer ${
                            offlineRec
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-300'
                          }`}
                          title={
                            offlineRec
                              ? isArabic
                                ? 'محفوظ بدون إنترنت (اضغط للإزالة)'
                                : 'Saved offline (click to remove)'
                              : isArabic
                              ? 'حفظ للقراءة بدون إنترنت'
                              : 'Save for offline reading'
                          }
                        >
                          {isSavingThis ? (
                            <span className="flex items-center gap-1 text-[10px]">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{savingProgressText}</span>
                            </span>
                          ) : offlineRec ? (
                            <BookmarkCheck className="w-4 h-4 text-emerald-500" />
                          ) : (
                            <Bookmark className="w-4 h-4 text-amber-500" />
                          )}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {activeReadingBook && (
        <ProtectedBookReader
          book={activeReadingBook}
          studentId={studentId}
          studentName={studentName}
          studentBarcode={studentBarcode}
          studentPhone={studentPhone}
          onOfflineSavedChange={loadStudentPdfs}
          onClose={() => {
            setActiveReadingBook(null);
            loadStudentPdfs();
          }}
        />
      )}
    </>
  );
}
