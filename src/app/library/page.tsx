'use client';

import { useState, useMemo, useEffect } from 'react';
import { 
  BookOpen, 
  Search, 
  Filter, 
  Lock, 
  CheckCircle2, 
  Clock, 
  ShieldCheck, 
  Sparkles, 
  Library, 
  BookMarked, 
  ExternalLink,
  ChevronRight,
  FileText,
  Sun,
  Moon,
  KeyRound,
  Unlock,
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  WifiOff,
  Trash2,
  Loader2,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { motion } from 'motion/react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useFirestore, useUser, useAuth, useCollection, useMemoFirebase } from '@/firebase';
import { fetchSessionRole } from '@/lib/admin-client';
import { collection, query, where, doc, setDoc, serverTimestamp, getDocs, getDoc } from 'firebase/firestore';
import type { LibraryBook, LibraryRequest, BookAccess } from '@/lib/library-types';
import { RequestBookDialog } from '@/components/library/RequestBookDialog';
import { ProtectedBookReader } from '@/components/library/ProtectedBookReader';
import { useToast } from '@/hooks/use-toast';
import { normalizeImagePath } from '@/lib/professors-registry';
import { isStudentEmail } from '@/lib/auth-helpers';
import {
  getSavedOfflineBooks,
  saveBookForOfflineReading,
  removeSavedOfflineBook,
  formatOfflineBytes,
  type SavedOfflineBookRecord,
} from '@/lib/offline-library-vault';
import Link from 'next/link';

// Seed starter academic books if library is fresh
const STARTER_BOOKS: Omit<LibraryBook, 'id'>[] = [
  {
    title: 'مرجع الكيمياء الحيوية والجينات الطبية (Biochemistry & Genetics Guide)',
    author: 'د. محمود الفقي',
    category: 'الطب البشري',
    description: 'شرح مبسط ومصور لجميع دورات الأيض، المسارات الحيوية، والجينات الوراثية مع تجميعات لأهم أسئلة الامتحانات.',
    price: 180,
    pageCount: 240,
    edition: 'الطبعة الحديثة 2026',
    coverUrl: 'https://images.unsplash.com/photo-1532012164546-f432f2e3777f?w=600&auto=format&fit=crop&q=80',
    pdfUrl: '',
    isAvailable: true,
  },
  {
    title: 'أطلس الفارماكولوجي الإكلينيكي والعلاجيات (Clinical Pharmacology)',
    author: 'أ.د. حسام الشريف',
    category: 'الصيدلة والطب',
    description: 'دليل شامل لآليات عمل الأدوية والتفاعلات الدوائية وحساب الجرعات وتطبيقات الرعاية الصيدلية السريرية.',
    price: 220,
    pageCount: 310,
    edition: 'الإصدار المعتمد 2026',
    coverUrl: 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?w=600&auto=format&fit=crop&q=80',
    pdfUrl: '',
    isAvailable: true,
  },
  {
    title: 'ملخص الفسيولوجيا ووظائف الأعضاء المتكاملة (Physiology Master Review)',
    author: 'د. سارة المنشاوي',
    category: 'العلوم الطبية',
    description: 'مراجعة مركزة لوظائف الجهاز العصبي والقلب والدوري والتنفسي مع مخططات ورسوم بيانية تسهل المذاكرة السريعة.',
    price: 150,
    pageCount: 195,
    edition: 'طبعة المراجعة النهائية',
    coverUrl: 'https://images.unsplash.com/photo-1497633762265-9d179a990aa6?w=600&auto=format&fit=crop&q=80',
    pdfUrl: '',
    isAvailable: true,
  }
];

export default function LibraryPage() {
  const { user } = useUser();
  const firestore = useFirestore();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('الكل');
  const [selectedAuthor, setSelectedAuthor] = useState('الكل');
  const [selectedBookForRequest, setSelectedBookForRequest] = useState<LibraryBook | null>(null);
  const [isRequestDialogOpen, setIsRequestDialogOpen] = useState(false);
  const [activeReadingBook, setActiveReadingBook] = useState<LibraryBook | null>(null);
  const [hasSeeded, setHasSeeded] = useState(false);

  // Active student identifier
  const activeStudentId = typeof window !== 'undefined'
    ? (localStorage.getItem('viewingStudentId') || user?.uid)
    : user?.uid;

  const studentBarcode = typeof window !== 'undefined'
    ? (localStorage.getItem('student_barcode') || localStorage.getItem('studentBarcode') || '')
    : '';

  const studentName = useMemo(() => {
    if (typeof window === 'undefined') return 'Student';
    try {
      const raw = localStorage.getItem('mol5saty_active_student_profile');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.name && typeof parsed.name === 'string') return parsed.name;
      }
    } catch {
      // Ignore malformed local cache
    }
    return user?.displayName || 'Student';
  }, [user?.displayName]);

  // 1. Fetch library books from Firestore
  const booksQuery = useMemoFirebase(() => {
    if (!firestore) return null;
    return collection(firestore, 'library_books');
  }, [firestore]);
  const { data: remoteBooks, isLoading: isBooksLoading } = useCollection<LibraryBook>(booksQuery);

  // 2. Fetch student granted book accesses
  const accessQuery = useMemoFirebase(() => {
    if (!firestore || !activeStudentId) return null;
    return collection(firestore, `students/${activeStudentId}/bookAccess`);
  }, [firestore, activeStudentId]);
  const { data: grantedAccessDocs } = useCollection<BookAccess>(accessQuery);

  // 3. Fetch student pending requests
  const requestsQuery = useMemoFirebase(() => {
    if (!firestore || !activeStudentId) return null;
    return query(
      collection(firestore, 'library_requests'),
      where('studentId', '==', activeStudentId)
    );
  }, [firestore, activeStudentId]);
  const { data: studentRequests } = useCollection<LibraryRequest>(requestsQuery);

  // Check if librarian via server-verified session role + Firestore fallback
  const auth = useAuth();
  const [isLibrarian, setIsLibrarian] = useState(false);

  useEffect(() => {
    if (!user || user.isAnonymous) {
      setIsLibrarian(false);
      return;
    }
    let cancelled = false;
    Promise.all([
      fetchSessionRole(auth).catch(() => ({ isLibrarian: false, isAdmin: false })),
      firestore ? getDoc(doc(firestore, 'users', user.uid)).catch(() => null) : Promise.resolve(null),
      firestore ? getDoc(doc(firestore, 'librarians', user.uid)).catch(() => null) : Promise.resolve(null),
    ]).then(([role, userSnap, libSnap]) => {
      if (cancelled) return;
      const docRole =
        userSnap && userSnap.exists() && typeof userSnap.data()?.role === 'string'
          ? userSnap.data()!.role.trim().toLowerCase()
          : '';
      const hasFirestoreLibrarian =
        docRole === 'librarian' || Boolean(libSnap && libSnap.exists() && libSnap.data()?.active !== false);
      setIsLibrarian(Boolean(role.isLibrarian || hasFirestoreLibrarian));
    });
    return () => {
      cancelled = true;
    };
  }, [user, auth, firestore]);

  // Seed default starter books only when the authorized librarian visits an empty library
  useEffect(() => {
    if (!firestore || isBooksLoading || hasSeeded || !isLibrarian) return;
    if (remoteBooks && remoteBooks.length === 0) {
      setHasSeeded(true);
      const seedInitialBooks = async () => {
        try {
          for (let i = 0; i < STARTER_BOOKS.length; i++) {
            const starter = STARTER_BOOKS[i];
            const newRef = doc(collection(firestore, 'library_books'));
            await setDoc(newRef, {
              ...starter,
              id: newRef.id,
              createdAt: serverTimestamp(),
            });
          }
        } catch (e) {
          console.error('Error seeding starter books:', e);
        }
      };
      seedInitialBooks();
    }
  }, [firestore, remoteBooks, isBooksLoading, hasSeeded, isLibrarian]);

  // Set of unlocked book IDs
  const unlockedBookIds = useMemo(() => {
    const ids = new Set<string>();
    // From Firestore
    grantedAccessDocs?.forEach(doc => {
      if (doc.granted || doc.id) {
        ids.add(doc.bookId || doc.id || '');
      }
    });
    // From local storage cache
    if (typeof window !== 'undefined' && activeStudentId) {
      try {
        const localAccess = localStorage.getItem(`unlocked_books_${activeStudentId}`);
        if (localAccess) {
          JSON.parse(localAccess).forEach((id: string) => ids.add(id));
        }
      } catch (e) {}
    }
    return ids;
  }, [grantedAccessDocs, activeStudentId]);

  // Set of pending book request IDs
  const pendingBookRequestIds = useMemo(() => {
    const ids = new Set<string>();
    // From Firestore
    studentRequests?.forEach(r => {
      if (r.status === 'pending') {
        ids.add(r.bookId);
      }
    });
    // From local storage
    if (typeof window !== 'undefined' && activeStudentId) {
      try {
        const localRequests = localStorage.getItem(`student_pending_book_requests_${activeStudentId}`);
        if (localRequests) {
          JSON.parse(localRequests).forEach((r: any) => {
            if (r.status === 'pending' && r.bookId) ids.add(r.bookId);
          });
        }
      } catch (e) {}
    }
    return ids;
  }, [studentRequests, activeStudentId]);

  // Available categories (Section/Subject)
  const categories = useMemo(() => {
    const list = ['الكل'];
    const books = remoteBooks && remoteBooks.length > 0 ? remoteBooks : STARTER_BOOKS.map((b, i) => ({ ...b, id: `seed_${i}` }));
    books.forEach(b => {
      const cat = (b.category || '').trim();
      if (cat && !list.includes(cat)) {
        list.push(cat);
      }
    });
    return list;
  }, [remoteBooks]);

  // Available authors
  const authors = useMemo(() => {
    const list = ['الكل'];
    const books = remoteBooks && remoteBooks.length > 0 ? remoteBooks : STARTER_BOOKS.map((b, i) => ({ ...b, id: `seed_${i}` }));
    books.forEach(b => {
      const author = (b.author || '').trim();
      if (author && !list.includes(author)) {
        list.push(author);
      }
    });
    return list;
  }, [remoteBooks]);

  // Filtered books (by search + Section/Category + Author)
  const filteredBooks = useMemo(() => {
    const source = (remoteBooks && remoteBooks.length > 0)
      ? remoteBooks
      : STARTER_BOOKS.map((b, i) => ({ ...b, id: `seed_${i}` }));

    const q = searchQuery.trim().toLowerCase();
    return source.filter(book => {
      const matchesSearch =
        !q ||
        book.title.toLowerCase().includes(q) ||
        book.author?.toLowerCase().includes(q) ||
        book.category?.toLowerCase().includes(q) ||
        book.description?.toLowerCase().includes(q);

      const matchesCategory =
        selectedCategory === 'الكل' || (book.category || '').trim() === selectedCategory;

      const matchesAuthor =
        selectedAuthor === 'الكل' || (book.author || '').trim() === selectedAuthor;

      return matchesSearch && matchesCategory && matchesAuthor;
    });
  }, [remoteBooks, searchQuery, selectedCategory, selectedAuthor]);

  const handleOpenRequest = (book: LibraryBook) => {
    setSelectedBookForRequest(book);
    setIsRequestDialogOpen(true);
  };

  const handleOpenReader = (book: LibraryBook) => {
    setActiveReadingBook(book);
  };

  // Library Icon & Reader Security pre-cache (library is open directly to students — no access code lock)
  const [libraryIconPath, setLibraryIconPath] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const cachedIcon = localStorage.getItem('library_custom_icon_path') || '';
    setLibraryIconPath(cachedIcon);

    if (firestore) {
      getDoc(doc(firestore, 'library_settings', 'access_config')).then(snap => {
        if (snap.exists()) {
          const data = snap.data();
          if (data.iconPath) setLibraryIconPath(data.iconPath);
          if (data.readerSecurity) {
            try {
              localStorage.setItem('library_reader_security_config', JSON.stringify(data.readerSecurity));
            } catch {}
          }
        }
      }).catch(() => {});
    }
  }, [firestore]);

  const { toast } = useToast();
  const [libraryView, setLibraryView] = useState<'all' | 'saved'>('all');
  const [savedOfflineBooks, setSavedOfflineBooks] = useState<SavedOfflineBookRecord[]>([]);
  const [savingOfflineBookId, setSavingOfflineBookId] = useState<string | null>(null);
  const [savingOfflineProgress, setSavingOfflineProgress] = useState<string>('');
  const [isOfflineMode, setIsOfflineMode] = useState<boolean>(false);

  const refreshSavedOfflineBooks = async () => {
    const records = await getSavedOfflineBooks(activeStudentId || undefined);
    setSavedOfflineBooks(records);
  };

  useEffect(() => {
    refreshSavedOfflineBooks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStudentId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncOnlineStatus = () => {
      const offline = !navigator.onLine;
      setIsOfflineMode(offline);
      if (offline) {
        setLibraryView('saved');
      }
    };
    syncOnlineStatus();
    window.addEventListener('online', syncOnlineStatus);
    window.addEventListener('offline', syncOnlineStatus);
    return () => {
      window.removeEventListener('online', syncOnlineStatus);
      window.removeEventListener('offline', syncOnlineStatus);
    };
  }, []);

  const savedOfflineBookIds = useMemo(
    () => new Set(savedOfflineBooks.map((r) => r.bookId)),
    [savedOfflineBooks]
  );

  const handleToggleOfflineSave = async (book: LibraryBook) => {
    if (savingOfflineBookId) return;
    if (savedOfflineBookIds.has(book.id)) {
      await removeSavedOfflineBook(book.id);
      await refreshSavedOfflineBooks();
      toast({
        title: 'تمت الإزالة من المحفوظات',
        description: `تم حذف النسخة المحلية من (${book.title}).`,
      });
      return;
    }

    setSavingOfflineBookId(book.id);
    setSavingOfflineProgress('جارٍ التجهيز...');
    try {
      const record = await saveBookForOfflineReading(
        book,
        activeStudentId || 'student',
        (done, total) => setSavingOfflineProgress(`حفظ (${done}/${total})`)
      );
      await refreshSavedOfflineBooks();
      toast({
        title: 'تم الحفظ للقراءة بدون إنترنت',
        description: `تم حفظ (${book.title}) داخل المكتبة المحمية (${formatOfflineBytes(record.totalBytes)}).`,
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'تعذر حفظ الكتاب بدون إنترنت',
        description: err?.message || 'تأكد من اتصالك بالإنترنت أثناء الحفظ الأولي.',
      });
    } finally {
      setSavingOfflineBookId(null);
      setSavingOfflineProgress('');
    }
  };

  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isDark = mounted ? resolvedTheme !== 'light' : true;

  return (
    <div 
      className="min-h-screen bg-slate-100 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-28 selection:bg-[#2563EB] selection:text-white transition-colors duration-200"
      dir="rtl"
      style={{ fontFamily: "'Cairo', sans-serif" }}
    >
      {/* Background Ambience */}
      <div className="fixed top-0 right-1/4 w-[500px] h-[350px] bg-blue-500/10 dark:bg-[#2563EB]/10 rounded-full blur-[140px] pointer-events-none -z-10" />
      <div className="fixed bottom-10 left-10 w-[450px] h-[400px] bg-amber-500/10 dark:bg-[#F59E0B]/10 rounded-full blur-[140px] pointer-events-none -z-10" />

      {/* Top Banner / Navigation */}
      <header className="border-b border-slate-300/80 dark:border-[#1E293B] bg-white/95 dark:bg-[#0F172A]/90 backdrop-blur-xl sticky top-0 z-30 px-4 sm:px-8 py-3.5 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-gradient-to-tr from-[#2563EB] to-[#1D4ED8] text-white shadow-lg shadow-blue-600/25">
            <Library className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-black text-slate-950 dark:text-white flex items-center gap-2">
              <span>المكتبة الأكاديمية الرقمية</span>
              <Badge variant="outline" className="text-[10px] bg-blue-500/15 text-blue-700 dark:text-[#3B82F6] border-blue-500/40 font-bold">
                Digital Vault
              </Badge>
            </h1>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium hidden sm:block">
              المراجع والكتب والمذكرات المعتمدة لكافة الطلاب
            </p>
          </div>
        </div>

        {/* Action Controls - Saved Offline Vault, Light/Dark Mode Toggle & Librarian Shortcut */}
        <div className="flex items-center gap-2 sm:gap-3">
          <Button
            size="sm"
            variant={libraryView === 'saved' ? 'default' : 'outline'}
            onClick={() => setLibraryView((prev) => (prev === 'saved' ? 'all' : 'saved'))}
            className={`h-9 px-3 rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs cursor-pointer ${
              libraryView === 'saved'
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-500'
                : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#090D16] hover:bg-slate-100 dark:hover:bg-[#131C2E] text-slate-900 dark:text-slate-200'
            }`}
            title="عرض الكتب والمستندات المحفوظة للقراءة بدون إنترنت"
          >
            <BookmarkCheck className={`w-4 h-4 ${libraryView === 'saved' ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} />
            <span>المحفوظات</span>
            {savedOfflineBooks.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-black tabular-nums ${
                  libraryView === 'saved'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {savedOfflineBooks.length}
              </span>
            )}
          </Button>

          {isLibrarian && (
            <Link href="/librarian">
              <Button 
                size="sm" 
                className="h-9 px-3.5 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] hover:opacity-95 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-blue-600/25 cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>لوحة أمين المكتبة</span>
              </Button>
            </Link>
          )}

          <Button 
            size="sm" 
            variant="outline"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className="h-9 px-3 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#090D16] hover:bg-slate-100 dark:hover:bg-[#131C2E] text-slate-900 dark:text-slate-200 text-xs font-bold flex items-center gap-2 shadow-xs cursor-pointer"
            title="تبديل المظهر النهاري / الليلي"
          >
            {isDark ? (
              <>
                <Sun className="w-4 h-4 text-[#F59E0B]" />
                <span className="hidden sm:inline font-bold">الوضع النهاري</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4 text-[#2563EB]" />
                <span className="hidden sm:inline font-bold">الوضع الليلي</span>
              </>
            )}
          </Button>
        </div>
      </header>

      {/* Hero Section */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-6">
        <motion.div 
          initial={{ opacity: 0, y: 15 }} 
          animate={{ opacity: 1, y: 0 }} 
          className="relative overflow-hidden rounded-3xl border border-slate-300 dark:border-[#1E293B] bg-gradient-to-br from-white via-blue-50/40 to-slate-100 dark:from-[#0F172A] dark:via-[#131C2E] dark:to-[#090D16] p-6 sm:p-10 shadow-lg dark:shadow-2xl"
        >
          <div className="max-w-2xl space-y-3 relative z-10 text-right">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-amber-800 dark:text-[#F59E0B]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>محتوى محمي ومشفر ضد النسخ وتصوير الشاشة</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-black text-slate-950 dark:text-white leading-tight">
              كتب ومراجع دراسية موثوقة <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#2563EB] via-[#3B82F6] to-[#F59E0B]">
                متاحة لجميع الطلاب الآن
              </span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 font-medium leading-relaxed">
              اطلب نسختك من أي كتاب مباشرة بكل سهولة. تتم مراجعة وتفعيل الكتب عبر أمين المكتبة فورياً لتتمكن من القراءة داخل العارض الأكاديمي المحمي.
            </p>
          </div>

          <div className="mt-6 flex flex-col sm:flex-row gap-3 relative z-10">
            {/* Search Bar */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث عن اسم الكتاب، المؤلف، أو القسم..."
                className="h-11 pr-10 pl-4 bg-white dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] rounded-2xl text-xs sm:text-sm text-slate-950 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:border-[#3B82F6] shadow-sm"
              />
            </div>

            {/* Author Categorization Selector */}
            {authors.length > 1 && (
              <div className="sm:w-56 shrink-0">
                <select
                  value={selectedAuthor}
                  onChange={(e) => setSelectedAuthor(e.target.value)}
                  aria-label="تصفية حسب المؤلف"
                  className="h-11 w-full px-3.5 bg-white dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B] rounded-2xl text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-[#3B82F6] shadow-sm cursor-pointer"
                >
                  <option value="الكل">كل المؤلفين ({authors.length - 1})</option>
                  {authors.filter((a) => a !== 'الكل').map((author) => (
                    <option key={author} value={author}>
                      المؤلف: {author}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Section / Subject Categorization Filter Bar */}
          <div className="pt-4 space-y-2.5 relative z-10">
            <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1.5">
                <Filter className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>التصنيف حسب القسم / التخصص:</span>
              </span>
              {(selectedCategory !== 'الكل' || selectedAuthor !== 'الكل' || searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('الكل');
                    setSelectedAuthor('الكل');
                    setSearchQuery('');
                  }}
                  className="text-[#2563EB] dark:text-[#3B82F6] hover:underline cursor-pointer"
                >
                  إعادة ضبط الفلاتر
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none text-xs">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 rounded-xl font-bold whitespace-nowrap transition-all cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-[#2563EB] text-white shadow-md shadow-blue-600/30 scale-100'
                      : 'bg-white dark:bg-[#090D16] text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#131C2E] border border-slate-300 dark:border-[#1E293B]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>
        </motion.div>
      </div>

      {/* Books Grid / Saved Offline Vault */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6">
        {isOfflineMode && (
          <div className="mb-5 p-3.5 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs font-bold flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>أنت حالياً بدون اتصال بالإنترنت — يمكنك فتح وقراءة جميع كتبك المحفوظة داخل القارئ المحمي.</span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2 bg-slate-200/80 dark:bg-[#131C2E] p-1 rounded-xl border border-slate-300 dark:border-[#1E293B]">
            <button
              type="button"
              onClick={() => setLibraryView('all')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                libraryView === 'all'
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <BookMarked className="w-3.5 h-3.5" />
              <span>الكتب والمراجع ({filteredBooks.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setLibraryView('saved')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition-all cursor-pointer ${
                libraryView === 'saved'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <BookmarkCheck className="w-3.5 h-3.5" />
              <span>المحفوظات بدون إنترنت ({savedOfflineBooks.length})</span>
            </button>
          </div>

          {unlockedBookIds.size > 0 && libraryView === 'all' && (
            <span className="text-xs font-bold text-blue-700 dark:text-[#3B82F6] tabular-nums">
              لديك {unlockedBookIds.size} كتاب مفتوح للقراءة
            </span>
          )}
        </div>

        {libraryView === 'saved' ? (
          savedOfflineBooks.length === 0 ? (
            <div className="text-center py-20 rounded-3xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-white/70 dark:bg-[#0F172A] p-8 space-y-3">
              <Bookmark className="w-12 h-12 text-slate-400 dark:text-slate-600 mx-auto" />
              <h3 className="text-base font-black text-slate-800 dark:text-slate-200">
                لا توجد كتب محفوظة للقراءة بدون إنترنت بعد
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                اضغط على زر &quot;حفظ بدون إنترنت&quot; على أي كتاب مفتوح لك لحفظ ملفاته وصفحاته داخل التطبيق وقراءتها في أي وقت بدون إنترنت وبنفس طبقة الحماية.
              </p>
              <Button
                type="button"
                onClick={() => setLibraryView('all')}
                className="rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                تصفح كتب المكتبة
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {savedOfflineBooks.map((record) => {
                const savedBook = record.book;
                return (
                  <Card
                    key={record.bookId}
                    className="bg-white dark:bg-[#0F172A] border-slate-300/80 dark:border-[#1E293B] rounded-3xl overflow-hidden flex flex-col shadow-md"
                  >
                    <div className="relative aspect-[16/10] bg-slate-200 dark:bg-[#090D16] overflow-hidden border-b border-slate-300/80 dark:border-[#1E293B] flex items-center justify-center">
                      {savedBook.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={savedBook.coverUrl}
                          alt={savedBook.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center text-center p-4">
                          <BookOpen className="w-10 h-10 text-emerald-500 mb-2" />
                          <span className="text-xs font-bold text-slate-800 dark:text-slate-300 line-clamp-1">
                            {savedBook.title}
                          </span>
                        </div>
                      )}
                      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-600 text-white flex items-center gap-1 shadow-sm">
                        <BookmarkCheck className="w-3 h-3" />
                        <span>جاهز بدون إنترنت</span>
                      </div>
                    </div>

                    <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
                      <div className="space-y-1.5 text-right">
                        <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center justify-between tabular-nums">
                          <span>{savedBook.author || 'المكتبة الأكاديمية'}</span>
                          <span className="font-mono text-emerald-700 dark:text-emerald-400">
                            {formatOfflineBytes(record.totalBytes)}
                          </span>
                        </div>
                        <h3 className="font-black text-base text-slate-950 dark:text-white line-clamp-2">
                          {savedBook.title}
                        </h3>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium tabular-nums">
                          تم حفظ {record.cachedCount} من {record.assetCount} ملف داخل القارئ المحمي ·{' '}
                          {new Date(record.savedAt).toLocaleDateString('ar-EG')}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-slate-200 dark:border-[#1E293B] flex items-center gap-2">
                        <Button
                          onClick={() => handleOpenReader(savedBook)}
                          className="flex-1 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <BookOpen className="w-4 h-4" />
                          <span>فتح بدون إنترنت</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          onClick={() => handleToggleOfflineSave(savedBook)}
                          className="h-10 w-10 rounded-xl border-slate-300 dark:border-[#1E293B] text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                          title="إزالة من المحفوظات المحلية"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )
        ) : isBooksLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((n) => (
              <Skeleton key={n} className="h-80 w-full rounded-3xl bg-slate-200 dark:bg-[#0F172A]" />
            ))}
          </div>
        ) : filteredBooks.length === 0 ? (
          <div className="text-center py-20 rounded-3xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-white/70 dark:bg-[#0F172A] p-8 space-y-3">
            <BookOpen className="w-12 h-12 text-slate-400 dark:text-slate-600 mx-auto" />
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-300">لم يتم العثور على كتب مطابقة</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
              جرب تغيير عبارة البحث أو اختيار تصنيف آخر لعرض الكتب المتوفرة.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredBooks.map((book) => {
              const isUnlocked = unlockedBookIds.has(book.id);
              const isPending = pendingBookRequestIds.has(book.id);

              return (
                <Card 
                  key={book.id}
                  className="bg-white dark:bg-[#0F172A] border-slate-300/80 dark:border-[#1E293B] rounded-3xl overflow-hidden hover:border-blue-500 dark:hover:border-[#3B82F6]/60 transition-all duration-300 flex flex-col shadow-md hover:shadow-xl group relative"
                >
                  {/* Top Cover / Thumbnail Area */}
                  <div className="relative aspect-[16/10] bg-slate-200 dark:bg-[#090D16] overflow-hidden border-b border-slate-300/80 dark:border-[#1E293B] flex items-center justify-center">
                    {book.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img 
                        src={book.coverUrl} 
                        alt={book.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" 
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-blue-100 dark:from-[#0F172A] via-slate-100 dark:via-[#131C2E] to-slate-200 dark:to-[#090D16] flex flex-col items-center justify-center text-center p-4">
                        <BookOpen className="w-12 h-12 text-[#2563EB] dark:text-[#3B82F6] mb-2" />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-300 line-clamp-1">{book.title}</span>
                      </div>
                    )}

                    {/* Gradient Overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 dark:from-[#0F172A] via-transparent to-transparent opacity-80" />

                    {/* Top Badges */}
                    <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
                      {book.category && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#090D16]/80 backdrop-blur-md text-white border border-[#1E293B]">
                          {book.category}
                        </span>
                      )}
                    </div>

                    {/* Status Badge */}
                    <div className="absolute top-3 left-3 z-10">
                      {isUnlocked ? (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#2563EB] text-white border border-[#3B82F6] flex items-center gap-1 backdrop-blur-md shadow-sm">
                          <CheckCircle2 className="w-3 h-3" /> مفتوح لك
                        </span>
                      ) : isPending ? (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#D97706] text-white border border-[#F59E0B] flex items-center gap-1 backdrop-blur-md shadow-sm">
                          <Clock className="w-3 h-3" /> قيد المراجعة
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#090D16]/90 text-white border border-[#1E293B] flex items-center gap-1 backdrop-blur-md shadow-sm">
                          <Lock className="w-3 h-3 text-[#F59E0B]" /> مقفل
                        </span>
                      )}
                    </div>

                    {/* Price tag on bottom right of image */}
                    <div className="absolute bottom-2 right-3 z-10">
                      <div className="px-3 py-1 rounded-xl bg-white/95 dark:bg-[#090D16]/95 backdrop-blur-md border border-slate-300 dark:border-[#1E293B] text-[#D97706] dark:text-[#F59E0B] font-black text-xs shadow-md tabular-nums">
                        {book.price > 0 ? `${book.price} EGP` : 'مجاني Free'}
                      </div>
                    </div>
                  </div>

                  {/* Body Content */}
                  <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div className="space-y-2">
                      <div className="text-xs text-slate-700 dark:text-slate-300 font-bold flex items-center justify-between">
                        <span>المؤلف: {book.author || 'الأستاذ المعتمد'}</span>
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          {book.pageCount && <span>{book.pageCount} صفحة</span>}
                          {book.pages && book.pages.length > 0 && (
                            <span className="text-[#3B82F6] font-bold">
                              ({book.pages.length} مصورة)
                            </span>
                          )}
                        </div>
                      </div>

                      <h3 className="font-black text-base text-slate-950 dark:text-white leading-snug line-clamp-2">
                        {book.title}
                      </h3>

                      <p className="text-xs text-slate-800 dark:text-slate-300 leading-relaxed line-clamp-3 font-medium">
                        {book.description || 'كتاب دراسي ومذكرة مرجعية تحتوي على الشروحات والملخصات والأسئلة التدريبية.'}
                      </p>

                      {/* Downloadability tag */}
                      <div className="pt-1">
                        {book.allowDownload ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-black text-blue-700 dark:text-[#3B82F6]">
                            ✓ متاح للتحميل كملف PDF
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-black text-[#D97706] dark:text-[#F59E0B]">
                            🔒 للمعاينة والقراءة المحمية فقط
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Bottom Action Area */}
                    <div className="pt-2 border-t border-slate-200 dark:border-[#1E293B]">
                      {isUnlocked ? (
                        <div className="flex items-center gap-2">
                          <Button
                            onClick={() => handleOpenReader(book)}
                            className="flex-1 h-10 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-black text-xs flex items-center justify-center gap-1.5 shadow-md shadow-blue-600/25 cursor-pointer"
                          >
                            <BookOpen className="w-4 h-4" />
                            <span>فتح وقراءة</span>
                          </Button>

                          <Button
                            type="button"
                            onClick={() => handleToggleOfflineSave(book)}
                            disabled={savingOfflineBookId === book.id}
                            variant="outline"
                            className={`h-10 px-3 rounded-xl font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0 ${
                              savedOfflineBookIds.has(book.id)
                                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                                : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#090D16] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#131C2E]'
                            }`}
                            title={
                              savedOfflineBookIds.has(book.id)
                                ? 'محفوظ بدون إنترنت داخل التطبيق (اضغط للإزالة)'
                                : 'حفظ داخل التطبيق للقراءة بدون إنترنت'
                            }
                          >
                            {savingOfflineBookId === book.id ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                                <span className="text-[11px]">{savingOfflineProgress || 'حفظ...'}</span>
                              </>
                            ) : savedOfflineBookIds.has(book.id) ? (
                              <>
                                <BookmarkCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                <span>محفوظ</span>
                              </>
                            ) : (
                              <>
                                <Bookmark className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                <span>حفظ</span>
                              </>
                            )}
                          </Button>
                        </div>
                      ) : isPending ? (
                        <Button
                          disabled
                          className="w-full h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-300 font-bold text-xs flex items-center justify-center gap-2 cursor-not-allowed"
                        >
                          <Clock className="w-4 h-4" />
                          <span>طلبك قيد المراجعة لدى أمين المكتبة</span>
                        </Button>
                      ) : (
                        <Button
                          onClick={() => handleOpenRequest(book)}
                          className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md shadow-blue-600/20"
                        >
                          <Lock className="w-3.5 h-3.5 text-blue-200" />
                          <span>طلب شراء / فتح الكتاب ({book.price > 0 ? `${book.price} EGP` : 'طلب مجاني'})</span>
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </main>

      {/* Request Book Dialog */}
      <RequestBookDialog
        isOpen={isRequestDialogOpen}
        setIsOpen={setIsRequestDialogOpen}
        book={selectedBookForRequest}
      />

      {/* Protected Secure Reader Modal */}
      {activeReadingBook && (
        <ProtectedBookReader
          book={activeReadingBook}
          studentId={activeStudentId || 'student'}
          studentName={studentName}
          studentBarcode={studentBarcode}
          onOfflineSavedChange={refreshSavedOfflineBooks}
          onClose={() => setActiveReadingBook(null)}
        />
      )}
    </div>
  );
}
