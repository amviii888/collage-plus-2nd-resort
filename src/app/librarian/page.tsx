'use client';

import { useState, useMemo, useEffect } from 'react';
import { 
  BookOpen, 
  Plus, 
  Trash2, 
  Edit3, 
  CheckCircle, 
  XCircle, 
  Clock, 
  UploadCloud, 
  Users, 
  DollarSign, 
  ShieldCheck, 
  ExternalLink, 
  Lock, 
  Unlock, 
  Search, 
  CloudRain, 
  Settings, 
  Eye, 
  FileText, 
  LogOut, 
  KeyRound, 
  Copy, 
  Check, 
  Library,
  Sun,
  Moon,
  Download,
  Layers,
  ImageIcon,
  EyeOff,
  Save,
  QrCode,
  Sliders,
  RefreshCw,
  BarChart3
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { uploadFileToCloudinary, uploadMultiplePagesToCloudinary } from '@/lib/cloudinary';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogFooter 
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useUser, useAuth, useCollection, useMemoFirebase } from '@/firebase';
import { 
  collection, 
  doc, 
  getDoc,
  getDocs,
  setDoc, 
  deleteDoc, 
  updateDoc, 
  serverTimestamp, 
  query, 
  orderBy, 
  where 
} from 'firebase/firestore';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import type {
  LibraryBook,
  LibraryRequest,
  BookUnit,
  BookUnitFile,
  LibrarySettings,
  LibraryReaderSecurityConfig,
} from '@/lib/library-types';
import { DEFAULT_LIBRARY_READER_SECURITY } from '@/lib/library-types';
import { Switch } from '@/components/ui/switch';
import { normalizeImagePath } from '@/lib/professors-registry';
import { FolderOpen, Shield } from 'lucide-react';
import Link from 'next/link';
import { fetchSessionRole } from '@/lib/admin-client';
import { ProtectedBookReader } from '@/components/library/ProtectedBookReader';
import { LibrarianFinancialAnalysis } from '@/components/librarian/LibrarianFinancialAnalysis';
import { QRCodeSVG } from 'qrcode.react';
import { AppCache } from '@/lib/cache';

export default function LibrarianPortalPage() {
  const { user, isUserLoading } = useUser();
  const auth = useAuth();
  const firestore = useFirestore();
  const { toast } = useToast();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isDark = mounted ? resolvedTheme !== 'light' : true;

  // Active Tab
  const [activeTab, setActiveTab] = useState<'books' | 'requests' | 'subscribers' | 'analytics' | 'settings'>('books');

  // Reader Security & Library Icon Settings state (access code lock removed since students enter directly)
  const [libraryIconPath, setLibraryIconPath] = useState('');
  const [readerSecurity, setReaderSecurity] = useState<LibraryReaderSecurityConfig>(DEFAULT_LIBRARY_READER_SECURITY);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  // Instant Book Preview modal state
  const [previewingBook, setPreviewingBook] = useState<LibraryBook | null>(null);

  // Book Delete Confirmation Modal state (replaces iframe-blocked window.confirm)
  const [deletingBookTarget, setDeletingBookTarget] = useState<{ id: string; title: string } | null>(null);
  const [isDeletingBook, setIsDeletingBook] = useState(false);

  // Book Modal state
  const [isBookModalOpen, setIsBookModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<LibraryBook | null>(null);
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookCategory, setBookCategory] = useState('الطب البشري');
  const [bookPrice, setBookPrice] = useState('150');
  const [bookDescription, setBookDescription] = useState('');
  const [bookPages, setBookPages] = useState('200');
  const [bookCoverUrl, setBookCoverUrl] = useState('');
  const [bookPdfUrl, setBookPdfUrl] = useState('');
  const [allowDownload, setAllowDownload] = useState(false);
  const [bookPagesList, setBookPagesList] = useState<string[]>([]);
  const [bookUnits, setBookUnits] = useState<BookUnit[]>([]);
  const [isSavingBook, setIsSavingBook] = useState(false);

  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);

  // Category dropdown + custom categories state
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = JSON.parse(localStorage.getItem('library_custom_categories') || '[]');
      if (Array.isArray(saved)) {
        setCustomCategories(saved.filter((c) => typeof c === 'string' && c.trim()));
      }
    } catch {}
  }, []);

  // Search & categorization filters
  const [searchBookQuery, setSearchBookQuery] = useState('');
  const [selectedBookCategoryFilter, setSelectedBookCategoryFilter] = useState('الكل');
  const [selectedBookAuthorFilter, setSelectedBookAuthorFilter] = useState('الكل');
  const [searchRequestQuery, setSearchRequestQuery] = useState('');

  // Server-verified Librarian authorization (zero hardcoded emails)
  const [isLibrarian, setIsLibrarian] = useState(false);
  const [isCheckingRole, setIsCheckingRole] = useState(true);
  const [firestoreRoleSynced, setFirestoreRoleSynced] = useState(true);

  useEffect(() => {
    if (isUserLoading) {
      setIsCheckingRole(true);
      return;
    }
    if (!user || user.isAnonymous) {
      setIsLibrarian(false);
      setFirestoreRoleSynced(false);
      setIsCheckingRole(false);
      return;
    }

    let cancelled = false;
    setIsCheckingRole(true);

    (async () => {
      try {
        const [role, userSnap, libSnap] = await Promise.all([
          fetchSessionRole(auth).catch(() => ({
            authenticated: true,
            uid: user.uid,
            isAdmin: false,
            isLibrarian: false,
            firestoreRoleSynced: false,
            hasAdminSession: false,
            needsPasskeySetup: false,
            roleCheckError: true,
          })),
          firestore ? getDoc(doc(firestore, 'users', user.uid)).catch(() => null) : Promise.resolve(null),
          firestore ? getDoc(doc(firestore, 'librarians', user.uid)).catch(() => null) : Promise.resolve(null),
        ]);

        if (cancelled) return;

        const docRole =
          userSnap && userSnap.exists() && typeof userSnap.data()?.role === 'string'
            ? userSnap.data()!.role.trim().toLowerCase()
            : '';
        const hasFirestoreLibrarian =
          docRole === 'librarian' || Boolean(libSnap && libSnap.exists() && libSnap.data()?.active !== false);
        const authorized = Boolean(role.isLibrarian || hasFirestoreLibrarian);
        const synced = Boolean(role.firestoreRoleSynced || hasFirestoreLibrarian);

        if (authorized && typeof window !== 'undefined') {
          localStorage.setItem('is_librarian', 'true');
          localStorage.setItem('library_unlocked', 'true');
          localStorage.removeItem('teacher_session');
          localStorage.removeItem('teacherId');
          window.dispatchEvent(new Event('library_unlocked_changed'));
        }

        setIsLibrarian(authorized);
        setFirestoreRoleSynced(synced);
      } finally {
        if (!cancelled) {
          setIsCheckingRole(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, isUserLoading, auth, firestore]);

  // 1. Fetch Books (only after librarian authorization is confirmed)
  const booksQuery = useMemoFirebase(() => {
    if (!firestore || !isLibrarian) return null;
    return collection(firestore, 'library_books');
  }, [firestore, isLibrarian]);
  const { data: remoteBooks, isLoading: isBooksLoading } = useCollection<LibraryBook>(booksQuery);

  // Optimistic local state for instant UI updates without waiting for page refresh
  const [localBooks, setLocalBooks] = useState<LibraryBook[]>([]);
  useEffect(() => {
    if (remoteBooks) {
      setLocalBooks(remoteBooks);
    }
  }, [remoteBooks]);
  const books = localBooks;

  const availableCategories = useMemo(() => {
    const defaults = [
      'الطب البشري',
      'العلوم الصحية والطبية',
      'الصيدلة',
      'طب الأسنان',
      'العلاج الطبيعي',
      'التمريض',
      'علوم الحاسب والبرمجة',
      'تكنولوجيا المعلومات',
      'الحاسبات والمعلومات',
      'الهندسة',
      'العلوم',
      'التجارة وإدارة الأعمال',
      'اللغات والترجمة',
      'عام',
    ];
    const fromBooks = localBooks.map((b) => (b.category || '').trim()).filter(Boolean);
    const merged = Array.from(
      new Set([
        ...defaults,
        ...customCategories,
        ...fromBooks,
        ...(bookCategory.trim() ? [bookCategory.trim()] : []),
      ])
    );
    return merged;
  }, [localBooks, customCategories, bookCategory]);

  const catalogCategories = useMemo(() => {
    const set = new Set<string>(['الكل']);
    localBooks.forEach((b) => {
      const cat = (b.category || '').trim();
      if (cat) set.add(cat);
    });
    return Array.from(set);
  }, [localBooks]);

  const catalogAuthors = useMemo(() => {
    const set = new Set<string>(['الكل']);
    localBooks.forEach((b) => {
      const author = (b.author || '').trim();
      if (author) set.add(author);
    });
    return Array.from(set);
  }, [localBooks]);

  const filteredBooksList = useMemo(() => {
    const q = searchBookQuery.trim().toLowerCase();
    return localBooks.filter((b) => {
      const matchesQuery =
        !q ||
        b.title.toLowerCase().includes(q) ||
        (b.author || '').toLowerCase().includes(q) ||
        (b.category || '').toLowerCase().includes(q) ||
        (b.description || '').toLowerCase().includes(q);
      const matchesCat =
        selectedBookCategoryFilter === 'الكل' || (b.category || '').trim() === selectedBookCategoryFilter;
      const matchesAuthor =
        selectedBookAuthorFilter === 'الكل' || (b.author || '').trim() === selectedBookAuthorFilter;
      return matchesQuery && matchesCat && matchesAuthor;
    });
  }, [localBooks, searchBookQuery, selectedBookCategoryFilter, selectedBookAuthorFilter]);

  const handleAddCustomCategory = () => {
    const clean = newCategoryName.trim();
    if (!clean) return;
    setBookCategory(clean);
    if (!customCategories.includes(clean)) {
      const updated = [...customCategories, clean];
      setCustomCategories(updated);
      try {
        localStorage.setItem('library_custom_categories', JSON.stringify(updated));
      } catch {}
    }
    setNewCategoryName('');
    setIsAddingCategory(false);
  };

  // 2. Fetch Requests (only after librarian authorization is confirmed)
  const requestsQuery = useMemoFirebase(() => {
    if (!firestore || !isLibrarian || !firestoreRoleSynced) return null;
    return query(collection(firestore, 'library_requests'));
  }, [firestore, isLibrarian, firestoreRoleSynced]);
  const { data: remoteRequests, isLoading: isRequestsLoading } = useCollection<LibraryRequest>(requestsQuery);

  const [localRequests, setLocalRequests] = useState<LibraryRequest[]>([]);
  useEffect(() => {
    if (remoteRequests) {
      setLocalRequests(remoteRequests);
    }
  }, [remoteRequests]);
  const requests = localRequests;

  const [isRefreshingRequests, setIsRefreshingRequests] = useState(false);
  const handleRefreshRequests = async () => {
    if (!firestore || isRefreshingRequests) return;
    setIsRefreshingRequests(true);
    try {
      const snap = await getDocs(collection(firestore, 'library_requests'));
      const fresh: LibraryRequest[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<LibraryRequest, 'id'>),
      }));
      setLocalRequests(fresh);
      AppCache.set('query_library_requests_[]_', fresh, 86_400_000);
      const pendingCount = fresh.filter((r) => r.status === 'pending').length;
      toast({
        title: 'تم تحديث الطلبات',
        description:
          pendingCount > 0
            ? `يوجد حالياً ${pendingCount} طلب معلق للمراجعة.`
            : 'لا توجد طلبات جديدة معلقة حالياً.',
      });
    } catch (err: any) {
      toast({
        variant: 'destructive',
        title: 'تعذر تحديث الطلبات',
        description: err?.message || 'حاول مرة أخرى',
      });
    } finally {
      setIsRefreshingRequests(false);
    }
  };

  // Load reader security & icon settings on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedIcon = localStorage.getItem('library_custom_icon_path') || '';
      setLibraryIconPath(savedIcon);
      try {
        const cachedSec = localStorage.getItem('library_reader_security_config');
        if (cachedSec) {
          setReaderSecurity({ ...DEFAULT_LIBRARY_READER_SECURITY, ...JSON.parse(cachedSec) });
        }
      } catch {}

      if (firestore && isLibrarian) {
        getDoc(doc(firestore, 'library_settings', 'access_config')).then(snap => {
          if (snap.exists()) {
            const data = snap.data();
            if (data.iconPath !== undefined) setLibraryIconPath(data.iconPath || '');
            if (data.readerSecurity && typeof data.readerSecurity === 'object') {
              const merged = { ...DEFAULT_LIBRARY_READER_SECURITY, ...data.readerSecurity };
              setReaderSecurity(merged);
              try {
                localStorage.setItem('library_reader_security_config', JSON.stringify(merged));
              } catch {}
            }
          }
        }).catch(() => {});
      }
    }
  }, [firestore, isLibrarian]);

  const handleSaveLibrarySettings = async () => {
    setIsSavingSettings(true);
    try {
      const cleanIcon = libraryIconPath.trim();
      if (typeof window !== 'undefined') {
        localStorage.setItem('library_custom_icon_path', cleanIcon);
        localStorage.setItem('library_is_locked_setting', 'false');
        localStorage.setItem('library_reader_security_config', JSON.stringify(readerSecurity));
        window.dispatchEvent(new Event('library_icon_updated'));
      }
      if (firestore) {
        await setDoc(doc(firestore, 'library_settings', 'access_config'), {
          iconPath: cleanIcon,
          isLocked: false,
          readerSecurity,
          updatedAt: serverTimestamp(),
          updatedBy: user?.email || 'librarian',
        }, { merge: true });
      }
      toast({
        title: '✅ تم حفظ إعدادات حماية القارئ بنجاح',
        description: 'سيتم تطبيق إعدادات العلامة المائية ورمز QR فوراً عند فتح أي كتاب.',
      });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'فشل حفظ الإعدادات', description: err.message });
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleLibrarianLogout = async () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('is_librarian');
    }
    if (auth) await signOut(auth);
    window.location.href = '/login';
  };

  // Units Management Helpers
  const handleAddUnit = () => {
    const newUnit: BookUnit = {
      id: `unit_${Date.now()}`,
      title: `الوحدة ${bookUnits.length + 1}`,
      description: '',
      files: [],
    };
    setBookUnits([...bookUnits, newUnit]);
  };

  const handleUpdateUnitTitle = (unitIndex: number, title: string) => {
    const updated = [...bookUnits];
    updated[unitIndex].title = title;
    setBookUnits(updated);
  };

  const handleRemoveUnit = (unitIndex: number) => {
    setBookUnits(bookUnits.filter((_, idx) => idx !== unitIndex));
  };

  const handleAddFileToUnit = (unitIndex: number) => {
    const updated = [...bookUnits];
    const unit = updated[unitIndex];
    const newFile: BookUnitFile = {
      id: `file_${Date.now()}`,
      title: `ملف / درس ${unit.files.length + 1}`,
      fileUrl: '',
      fileType: 'pdf',
    };
    unit.files = [...unit.files, newFile];
    setBookUnits(updated);
  };

  const handleUpdateUnitFile = (unitIndex: number, fileIndex: number, patch: Partial<BookUnitFile>) => {
    const updated = [...bookUnits];
    updated[unitIndex].files[fileIndex] = {
      ...updated[unitIndex].files[fileIndex],
      ...patch,
    };
    setBookUnits(updated);
  };

  const handleRemoveFileFromUnit = (unitIndex: number, fileIndex: number) => {
    const updated = [...bookUnits];
    updated[unitIndex].files = updated[unitIndex].files.filter((_, idx) => idx !== fileIndex);
    setBookUnits(updated);
  };

  const handleUploadUnitFile = async (e: React.ChangeEvent<HTMLInputElement>, unitIndex: number, fileIndex: number) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploadingFile(true);
      setUploadProgress('جاري الرفع السحابي...');
      const isImg = file.type.startsWith('image/');
      const uploadedUrl = await uploadFileToCloudinary(
        file,
        'library/units',
        (pct) => setUploadProgress(`جارٍ رفع ${file.name}... (${pct}%)`)
      );
      handleUpdateUnitFile(unitIndex, fileIndex, {
        fileUrl: uploadedUrl,
        fileType: isImg ? 'image' : 'pdf',
        title:
          bookUnits[unitIndex]?.files?.[fileIndex]?.title &&
          !bookUnits[unitIndex].files[fileIndex].title.startsWith('ملف / درس')
            ? bookUnits[unitIndex].files[fileIndex].title
            : file.name.replace(/\.[^/.]+$/, ''),
      });
      toast({ title: '✅ تم تحديث ملف الوحدة بنجاح' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'فشل رفع الملف', description: err.message });
    } finally {
      setIsUploadingFile(false);
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  // Direct multi-file upload into a unit (separate buttons for PDFs vs Images)
  const handleQuickUploadUnitFiles = async (
    e: React.ChangeEvent<HTMLInputElement>,
    unitIndex: number,
    kind: 'pdf' | 'image'
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const fileList = Array.from(files);
    try {
      setIsUploadingFile(true);
      const uploadedItems: BookUnitFile[] = [];

      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        setUploadProgress(`جارٍ رفع (${i + 1} / ${fileList.length}): ${file.name}...`);
        const isImg = kind === 'image' || file.type.startsWith('image/');
        const uploadedUrl = await uploadFileToCloudinary(
          file,
          isImg ? 'library/unit-images' : 'library/units'
        );
        uploadedItems.push({
          id: `file_${Date.now()}_${i}`,
          title: file.name.replace(/\.[^/.]+$/, ''),
          fileUrl: uploadedUrl,
          fileType: isImg ? 'image' : 'pdf',
        });
      }

      setBookUnits((prev) =>
        prev.map((u, idx) =>
          idx === unitIndex ? { ...u, files: [...u.files, ...uploadedItems] } : u
        )
      );
      toast({
        title:
          kind === 'image'
            ? `✅ تم رفع ${uploadedItems.length} صورة داخل الوحدة`
            : `✅ تم رفع ${uploadedItems.length} ملف PDF داخل الوحدة`,
      });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'فشل الرفع السحابي', description: err.message });
    } finally {
      setIsUploadingFile(false);
      setUploadProgress(null);
      e.target.value = '';
    }
  };

  // Open Create Book
  const handleOpenCreateBook = () => {
    setEditingBook(null);
    setBookTitle('');
    setBookAuthor('د. محمود الفقي');
    setBookCategory('الطب البشري');
    setBookPrice('150');
    setBookDescription('');
    setBookPages('200');
    setBookCoverUrl('');
    setBookPdfUrl('');
    setAllowDownload(false);
    setBookPagesList([]);
    setBookUnits([]);
    setIsBookModalOpen(true);
  };

  // Open Edit Book
  const handleOpenEditBook = (book: LibraryBook) => {
    setEditingBook(book);
    setBookTitle(book.title);
    setBookAuthor(book.author || '');
    setBookCategory(book.category || 'الطب البشري');
    setBookPrice(String(book.price || 0));
    setBookDescription(book.description || '');
    setBookPages(String(book.pageCount || 100));
    setBookCoverUrl(book.coverUrl || '');
    setBookPdfUrl(book.pdfUrl || '');
    setAllowDownload(!!book.allowDownload);
    setBookPagesList(book.pages || []);
    setBookUnits(book.units || []);
    setIsBookModalOpen(true);
  };

  // Save Book (Optimistic instant UI + background Firestore write)
  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookTitle.trim()) {
      toast({ variant: 'destructive', title: 'عنوان الكتاب مطلوب' });
      return;
    }
    if (!firestore) {
      toast({ variant: 'destructive', title: 'فشل حفظ الكتاب', description: 'Firestore unavailable' });
      return;
    }

    const previousBooks = localBooks;
    const isEditing = Boolean(editingBook);
    const targetRef = isEditing
      ? doc(firestore, 'library_books', editingBook!.id)
      : doc(collection(firestore, 'library_books'));
    const targetId = targetRef.id;

    const cleanBook: LibraryBook = {
      id: targetId,
      title: bookTitle.trim(),
      author: bookAuthor.trim() || 'المكتبة الأكاديمية',
      category: bookCategory.trim() || 'عام',
      price: parseFloat(bookPrice) || 0,
      description: bookDescription.trim(),
      pageCount: parseInt(bookPages, 10) || (bookPagesList.length > 0 ? bookPagesList.length : 100),
      coverUrl: bookCoverUrl.trim(),
      pdfUrl: bookPdfUrl.trim(),
      pages: bookPagesList,
      units: bookUnits,
      allowDownload: !!allowDownload,
      isAvailable: true,
    };

    const nextBooks = isEditing
      ? localBooks.map((b) => (b.id === targetId ? { ...b, ...cleanBook } : b))
      : [cleanBook, ...localBooks];

    // 1. Update UI & cache IMMEDIATELY and return librarian to Books tab
    setLocalBooks(nextBooks);
    AppCache.set('coll_library_books', nextBooks, 86_400_000);
    setIsBookModalOpen(false);
    setActiveTab('books');
    toast({
      title: isEditing ? '✅ تم تحديث الكتاب فوراً' : '🎉 تم نشر الكتاب في المكتبة فوراً',
    });

    // 2. Persist to Firestore in background (rollback only if server write fails)
    setIsSavingBook(true);
    try {
      const firestorePayload: any = {
        ...cleanBook,
        updatedAt: serverTimestamp(),
      };
      if (isEditing) {
        await updateDoc(targetRef, firestorePayload);
      } else {
        firestorePayload.createdAt = serverTimestamp();
        await setDoc(targetRef, firestorePayload);
      }
    } catch (err: any) {
      console.error('Error saving book:', err);
      setLocalBooks(previousBooks);
      AppCache.set('coll_library_books', previousBooks, 86_400_000);
      toast({ variant: 'destructive', title: 'فشل حفظ الكتاب على الخادم', description: err.message });
    } finally {
      setIsSavingBook(false);
    }
  };

  // Delete Book (opens iframe-safe React confirmation dialog)
  const handleDeleteBook = (bookId: string, title: string) => {
    setDeletingBookTarget({ id: bookId, title });
  };

  const confirmDeleteBook = async () => {
    if (!deletingBookTarget || !firestore || isDeletingBook) return;
    const { id: bookId, title } = deletingBookTarget;

    setIsDeletingBook(true);
    const previousBooks = localBooks;
    const nextBooks = localBooks.filter((b) => b.id !== bookId);
    setLocalBooks(nextBooks);
    AppCache.set('coll_library_books', nextBooks, 86_400_000);
    setDeletingBookTarget(null);
    toast({ title: `🗑️ تم حذف "${title}" من المكتبة` });

    try {
      await deleteDoc(doc(firestore, 'library_books', bookId));
    } catch (err: any) {
      setLocalBooks(previousBooks);
      AppCache.set('coll_library_books', previousBooks, 86_400_000);
      toast({ variant: 'destructive', title: 'فشل حذف الكتاب', description: err.message });
    } finally {
      setIsDeletingBook(false);
    }
  };

  // Grant Access to Request (Optimistic instant UI + background Firestore write)
  const handleGrantRequest = async (req: LibraryRequest) => {
    if (!firestore) return;

    const previousRequests = localRequests;
    const nextRequests: LibraryRequest[] = localRequests.map((r) =>
      r.id === req.id
        ? { ...r, status: 'granted', resolvedAt: new Date().toISOString(), resolvedBy: user?.email || 'librarian' }
        : r
    );

    // 1. Update UI immediately: removes from pending requests & moves to subscribers right away
    setLocalRequests(nextRequests);
    AppCache.set('query_library_requests_[]_', nextRequests, 86_400_000);

    try {
      const cacheKey = `unlocked_books_${req.studentId}`;
      const existing = JSON.parse(localStorage.getItem(cacheKey) || '[]');
      if (!existing.includes(req.bookId)) {
        existing.push(req.bookId);
        localStorage.setItem(cacheKey, JSON.stringify(existing));
      }
    } catch (e) {}

    toast({
      title: '✅ تم قبول الطلب ومنح الوصول فوراً!',
      description: `تم تفعيل كتاب (${req.bookTitle}) للطالب (${req.studentName}).`,
    });

    // 2. Persist to Firestore in background
    try {
      const accessRef = doc(firestore, `students/${req.studentId}/bookAccess`, req.bookId);
      const writes: Promise<any>[] = [
        setDoc(accessRef, {
          bookId: req.bookId,
          bookTitle: req.bookTitle,
          studentId: req.studentId,
          studentName: req.studentName,
          granted: true,
          grantedAt: serverTimestamp(),
          grantedBy: user?.email || 'librarian',
        }, { merge: true }),
      ];

      if (req.id && !req.id.startsWith('local_')) {
        writes.push(
          updateDoc(doc(firestore, 'library_requests', req.id), {
            status: 'granted',
            resolvedAt: serverTimestamp(),
            resolvedBy: user?.email || 'librarian',
          })
        );
      }

      await Promise.all(writes);
    } catch (err: any) {
      console.error('Error granting access:', err);
      setLocalRequests(previousRequests);
      AppCache.set('query_library_requests_[]_', previousRequests, 86_400_000);
      toast({ variant: 'destructive', title: 'فشل تفعيل الوصول على الخادم', description: err.message });
    }
  };

  // Reject Request (Optimistic instant UI + background Firestore write)
  const handleRejectRequest = async (req: LibraryRequest) => {
    if (!firestore) return;

    const previousRequests = localRequests;
    const nextRequests: LibraryRequest[] = localRequests.map((r) =>
      r.id === req.id
        ? { ...r, status: 'rejected', resolvedAt: new Date().toISOString(), resolvedBy: user?.email || 'librarian' }
        : r
    );

    setLocalRequests(nextRequests);
    AppCache.set('query_library_requests_[]_', nextRequests, 86_400_000);
    toast({ title: 'تم رفض طلب الكتاب' });

    try {
      if (req.id && !req.id.startsWith('local_')) {
        await updateDoc(doc(firestore, 'library_requests', req.id), {
          status: 'rejected',
          resolvedAt: serverTimestamp(),
          resolvedBy: user?.email || 'librarian',
        });
      }
    } catch (err: any) {
      setLocalRequests(previousRequests);
      AppCache.set('query_library_requests_[]_', previousRequests, 86_400_000);
      toast({ variant: 'destructive', title: 'فشل رفض الطلب على الخادم', description: err.message });
    }
  };

  // Cloudinary Direct Upload Handler (Images or PDF)
  const handleCloudinaryUpload = async (e: React.ChangeEvent<HTMLInputElement>, targetField: 'cover' | 'pdf') => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingFile(true);
    setUploadProgress(`جارٍ رفع ${file.name}... (0%)`);

    try {
      const url = await uploadFileToCloudinary(
        file,
        targetField === 'cover' ? 'library/covers' : 'library/books',
        (pct) => setUploadProgress(`جارٍ رفع ${file.name}... (${pct}%)`)
      );

      if (targetField === 'cover') {
        setBookCoverUrl(url);
      } else {
        setBookPdfUrl(url);
      }

      toast({
        title: '🎉 تم رفع الملف بنجاح!',
        description: `تم حفظ الملف وتجهيزه فوراً للكتاب.`,
      });
    } catch (err: any) {
      console.error('Upload error:', err);
      toast({
        variant: 'destructive',
        title: 'فشل الرفع',
        description: err.message || 'حدث خطأ أثناء الرفع.',
      });
    } finally {
      setIsUploadingFile(false);
      setUploadProgress(null);
    }
  };

  // Upload Multiple Page Images at once
  const handleUploadMultiplePages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;

    setIsUploadingFile(true);
    setUploadProgress(`جارٍ تجهيز ${files.length} صفحة للرفع...`);

    try {
      const urls = await uploadMultiplePagesToCloudinary(
        files,
        'library/pages',
        (completed, total, pct) => {
          setUploadProgress(`جارٍ رفع الصفحة ${completed} من أصل ${total} (${pct}%)...`);
        }
      );

      const newList = [...bookPagesList, ...urls];
      setBookPagesList(newList);
      setBookPages(String(newList.length));

      toast({
        title: '🎉 تم رفع جميع الصفحات بنجاح!',
        description: `تم حفظ ${urls.length} صفحة في السحابة.`,
      });
    } catch (err: any) {
      console.error('Multi-page upload error:', err);
      toast({
        variant: 'destructive',
        title: 'فشل رفع الصفحات',
        description: err.message || 'حدث خطأ أثناء رفع الصفحات إلى السحابة.',
      });
    } finally {
      setIsUploadingFile(false);
      setUploadProgress(null);
    }
  };

  // Filter requests
  const pendingRequests = useMemo(() => {
    return requests?.filter(r => r.status === 'pending') || [];
  }, [requests]);

  const resolvedRequests = useMemo(() => {
    return requests?.filter(r => r.status === 'granted') || [];
  }, [requests]);

  if (isUserLoading || isCheckingRole) {
    return (
      <div 
        className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-4"
        dir="rtl"
        style={{ fontFamily: "'Cairo', sans-serif" }}
      >
        <div className="text-center space-y-4">
          <div className="w-10 h-10 border-4 border-[#3B82F6] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-slate-400">جاري التحقق من صلاحيات أمين المكتبة...</p>
        </div>
      </div>
    );
  }

  // If Not Authorized as Librarian: Show clear access-denied gate without creating a redirect loop
  if (!isLibrarian) {
    return (
      <div 
        className="min-h-screen bg-[#090D16] text-slate-100 flex items-center justify-center p-4"
        dir="rtl"
        style={{ fontFamily: "'Cairo', sans-serif" }}
      >
        <Card className="w-full max-w-md bg-[#0F172A] border-[#1E293B] rounded-3xl p-6 sm:p-8 shadow-2xl relative overflow-hidden text-center space-y-4">
          <div className="w-16 h-16 rounded-3xl bg-red-600/10 border border-red-500/30 text-red-400 mx-auto flex items-center justify-center">
            <Lock className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-black text-white">منطقة أمين المكتبة المحمية</h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            فقط حساب أمين المكتبة المعتمد يُسمح له برفع ونشر الكتب وإدارة المكتبة.
            {user?.email ? ` (الحساب الحالي: ${user.email})` : ''}
          </p>
          <div className="space-y-2.5 pt-1">
            {user && !user.isAnonymous ? (
              <Button
                onClick={handleLibrarianLogout}
                className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs"
              >
                تسجيل الخروج والدخول بحساب أمين المكتبة
              </Button>
            ) : (
              <Button
                onClick={() => { window.location.href = '/login'; }}
                className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs"
              >
                الانتقال لصفحة تسجيل الدخول الرسمية
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => { window.location.href = '/library'; }}
              className="w-full h-10 rounded-xl border-[#1E293B] bg-transparent hover:bg-[#131C2E] text-slate-300 font-bold text-xs"
            >
              العودة إلى المكتبة
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // Authorized Librarian Dashboard
  return (
    <div 
      className="min-h-screen bg-slate-100 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 pb-24 selection:bg-[#2563EB] transition-colors duration-200"
      dir="rtl"
      style={{ fontFamily: "'Cairo', sans-serif" }}
    >
      {/* Top Navbar */}
      <header className="border-b border-slate-300 dark:border-[#1E293B] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl sticky top-0 z-30 px-4 sm:px-8 py-3.5 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-[#2563EB] text-white shadow-lg shadow-blue-600/25">
            <Library className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-black text-slate-950 dark:text-white flex items-center gap-2">
              <span>لوحة أمين المكتبة (Librarian Portal)</span>
              <span className="text-[10px] text-[#F59E0B] font-bold">
                · Librarian Access
              </span>
            </h1>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">
              إدارة الكتب والمراجع الرقمية ومراجعة طلبات وصول الطلاب
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <Button 
            size="sm" 
            variant="outline"
            onClick={() => setTheme(isDark ? 'light' : 'dark')}
            className="h-9 px-3 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] hover:bg-slate-100 dark:hover:bg-[#1E293B] text-slate-900 dark:text-slate-200 text-xs font-bold flex items-center gap-2 shadow-xs cursor-pointer"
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

          <Link href="/library" target="_blank">
            <Button 
              size="sm" 
              variant="outline"
              className="h-9 px-3 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5 text-[#3B82F6]" />
              <span>معاينة المكتبة</span>
            </Button>
          </Link>

          <Button 
            size="sm" 
            variant="ghost"
            onClick={handleLibrarianLogout}
            className="h-9 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/20 text-xs font-bold flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">خروج</span>
          </Button>
        </div>
      </header>

      {/* Main Container */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        {!firestoreRoleSynced && (
          <div className="mb-5 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs leading-relaxed">
            <div className="font-bold mb-1">تنبيه مزامنة صلاحية قاعدة البيانات (Firestore Role Sync)</div>
            <p>
              تم التحقق من حساب أمين المكتبة بنجاح، لكن مستند الصلاحية في قاعدة البيانات لم يتزامن بعد. لتفعيل الرفع والنشر، تأكد من ضبط مفاتيح Firebase Admin في أسرار الخادم أو تعيين <code className="font-mono font-bold">role: &quot;librarian&quot;</code> في مستند <code className="font-mono font-bold">users/{user?.uid}</code>.
            </p>
          </div>
        )}
        {/* Quick Action & Status Banner */}
        <div className="mb-6 p-5 sm:p-6 rounded-3xl bg-slate-50 dark:bg-[#131C2E] border border-slate-300 dark:border-[#1E293B] flex flex-col md:flex-row items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1 text-right w-full md:w-auto">
            <h2 className="text-lg sm:text-xl font-black text-slate-950 dark:text-white">
              مركز رفع الكتب والمذكرات وإدارة طلبات وصول الطلاب
            </h2>
            <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">
              ارفع صفحات متعددة مصورة أو ملف PDF كامل وحدد السعر وتصريح التحميل أو المعاينة المحمية فقط.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto shrink-0">
            <Button
              onClick={handleOpenCreateBook}
              className="flex-1 md:flex-none h-11 px-5 rounded-2xl bg-[#2563EB] hover:bg-blue-700 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/25 cursor-pointer"
            >
              <UploadCloud className="w-5 h-5" />
              <span>رفع كتاب جديد / صفحات متعددة</span>
            </Button>

            {pendingRequests.length > 0 && (
              <Button
                onClick={() => setActiveTab('requests')}
                className="h-11 px-4 rounded-2xl bg-[#D97706] hover:bg-amber-700 text-white font-black text-xs flex items-center gap-2 shadow-lg shadow-amber-500/20 cursor-pointer tabular-nums"
              >
                <Clock className="w-4 h-4" />
                <span>مراجعة {pendingRequests.length} طلب معلق</span>
              </Button>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between gap-3 overflow-x-auto pb-4 scrollbar-none">
          <div className="flex items-center gap-2 bg-slate-200/90 dark:bg-[#131C2E] p-1.5 rounded-2xl border border-slate-300 dark:border-[#1E293B]">
            <button
              onClick={() => setActiveTab('books')}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer tabular-nums ${
                activeTab === 'books'
                  ? 'bg-[#2563EB] text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>إدارة الكتب ({books?.length || 0})</span>
            </button>

            <button
              onClick={() => setActiveTab('requests')}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer relative ${
                activeTab === 'requests'
                  ? 'bg-[#2563EB] text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>طلبات الطلاب</span>
              {pendingRequests.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#F59E0B] text-black font-extrabold text-[10px] tabular-nums">
                  {pendingRequests.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('subscribers')}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer tabular-nums whitespace-nowrap ${
                activeTab === 'subscribers'
                  ? 'bg-[#2563EB] text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>الطلاب المشتركون ({resolvedRequests.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('analytics')}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'analytics'
                  ? 'bg-[#2563EB] text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>التحليل المالي</span>
            </button>

            <button
              onClick={() => setActiveTab('settings')}
              className={`px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                activeTab === 'settings'
                  ? 'bg-[#2563EB] text-white shadow-md shadow-blue-600/30'
                  : 'text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>حماية القارئ والعلامة المائية</span>
            </button>
          </div>

          {activeTab === 'books' && (
            <Button
              onClick={handleOpenCreateBook}
              className="h-10 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-black text-xs flex items-center gap-2 shadow-lg shadow-blue-600/20 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة كتاب جديد</span>
            </Button>
          )}
        </div>

        {/* TAB 1: BOOKS CATALOG */}
        {activeTab === 'books' && (
          <div className="space-y-5 pt-2">
            {/* Categorization & Filtering Bar (Search + Section + Author) */}
            {books && books.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-300/80 dark:border-[#1E293B] space-y-3 shadow-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={searchBookQuery}
                      onChange={(e) => setSearchBookQuery(e.target.value)}
                      placeholder="ابحث بالاسم أو المؤلف أو القسم..."
                      className="h-9 pr-9 text-xs bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] rounded-xl"
                    />
                  </div>
                  <select
                    value={selectedBookCategoryFilter}
                    onChange={(e) => setSelectedBookCategoryFilter(e.target.value)}
                    className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B] text-xs font-bold text-slate-900 dark:text-white outline-none cursor-pointer"
                  >
                    <option value="الكل">كل الأقسام ({catalogCategories.length - 1})</option>
                    {catalogCategories.filter((c) => c !== 'الكل').map((cat) => (
                      <option key={cat} value={cat}>القسم: {cat}</option>
                    ))}
                  </select>
                  <select
                    value={selectedBookAuthorFilter}
                    onChange={(e) => setSelectedBookAuthorFilter(e.target.value)}
                    className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B] text-xs font-bold text-slate-900 dark:text-white outline-none cursor-pointer"
                  >
                    <option value="الكل">كل المؤلفين ({catalogAuthors.length - 1})</option>
                    {catalogAuthors.filter((a) => a !== 'الكل').map((author) => (
                      <option key={author} value={author}>المؤلف: {author}</option>
                    ))}
                  </select>
                </div>

                {(selectedBookCategoryFilter !== 'الكل' || selectedBookAuthorFilter !== 'الكل' || searchBookQuery.trim()) && (
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                    <span className="tabular-nums">عرض {filteredBooksList.length} من أصل {books.length} كتاب</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchBookQuery('');
                        setSelectedBookCategoryFilter('الكل');
                        setSelectedBookAuthorFilter('الكل');
                      }}
                      className="text-[#2563EB] dark:text-[#3B82F6] hover:underline cursor-pointer"
                    >
                      إلغاء التصفية
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredBooksList.map((book) => (
                <Card 
                  key={book.id}
                  className="bg-white dark:bg-[#0F172A] border-slate-300/80 dark:border-[#1E293B] rounded-3xl overflow-hidden shadow-md flex flex-col justify-between"
                >
                  <div className="p-4 space-y-3">
                    {/* Cover Preview Thumbnail */}
                    {book.coverUrl && (
                      <div className="w-full h-36 rounded-2xl overflow-hidden border border-slate-200 dark:border-[#1E293B] bg-slate-100 dark:bg-[#090D16] mb-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={book.coverUrl} alt={book.title} className="w-full h-full object-cover" />
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="text-[10px] text-[#3B82F6] font-bold">
                          {book.category || 'عام'}
                        </span>
                        <h3 className="font-black text-sm text-slate-950 dark:text-white line-clamp-1">{book.title}</h3>
                        <p className="text-xs text-slate-700 dark:text-slate-300 font-bold">المؤلف: {book.author || 'المعتمد'}</p>
                      </div>
                      <div className="px-2.5 py-1 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 text-amber-800 dark:text-[#F59E0B] font-black text-xs shrink-0 tabular-nums">
                        {book.price > 0 ? `${book.price} EGP` : 'مجاني'}
                      </div>
                    </div>

                    <p className="text-xs text-slate-800 dark:text-slate-300 line-clamp-2 leading-relaxed font-medium">
                      {book.description || 'لا يوجد وصف مضاف لهذا الكتاب.'}
                    </p>

                    <div className="text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center gap-2 font-bold">
                      {book.units && book.units.length > 0 && (
                        <>
                          <span className="text-[#2563EB] dark:text-[#3B82F6] font-black tabular-nums">
                            {book.units.length} وحدة ({book.units.reduce((acc, u) => acc + (u.files?.length || 0), 0)} ملف)
                          </span>
                          <span>·</span>
                        </>
                      )}
                      {book.pages && book.pages.length > 0 && (
                        <>
                          <span className="text-amber-700 dark:text-[#F59E0B] font-black tabular-nums">
                            {book.pages.length} صورة
                          </span>
                          <span>·</span>
                        </>
                      )}
                      {book.pdfUrl && (!book.units || book.units.length === 0) && (
                        <>
                          <span className="text-[#2563EB] dark:text-[#3B82F6] font-black">PDF مرفق</span>
                          <span>·</span>
                        </>
                      )}
                      {book.allowDownload ? (
                        <span className="text-blue-700 dark:text-[#3B82F6] font-black flex items-center gap-0.5">
                          <Download className="w-3 h-3 inline" /> متاح للتحميل
                        </span>
                      ) : (
                        <span className="text-amber-700 dark:text-[#F59E0B] font-black flex items-center gap-0.5">
                          <EyeOff className="w-3 h-3 inline" /> معاينة محمية
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-50 dark:bg-[#131C2E] border-t border-slate-200 dark:border-[#1E293B] flex items-center justify-between gap-2">
                    <Button
                      size="sm"
                      onClick={() => setPreviewingBook(book)}
                      className="flex-1 h-8 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>معاينة</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleOpenEditBook(book)}
                      className="flex-1 h-8 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-900 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>تعديل</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDeleteBook(book.id, book.title)}
                      className="h-8 px-3 rounded-xl border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-500/20 text-xs font-black flex items-center gap-1 cursor-pointer shrink-0"
                      title="حذف الكتاب وملفاته"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </Button>
                  </div>
                </Card>
              ))}
            </div>

            {(!books || books.length === 0) && (
              <div className="text-center py-20 rounded-3xl border border-dashed border-[#1E293B] bg-[#0F172A] p-8 space-y-4">
                <BookOpen className="w-12 h-12 text-slate-600 mx-auto" />
                <h3 className="text-base font-bold text-slate-300">لا توجد كتب مضافة بعد في المكتبة</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  ابدأ بإضافة أول كتاب دراسي أو مرجع إلى المكتبة لإتاحته للطلاب.
                </p>
                <Button 
                  onClick={handleOpenCreateBook}
                  className="rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold"
                >
                  إضافة كتاب الآن
                </Button>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: REQUESTS */}
        {activeTab === 'requests' && (
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-black text-slate-900 dark:text-slate-200">
                طلبات الكتب المعلقة للمراجعة ({pendingRequests.length})
              </h2>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRefreshRequests}
                disabled={isRefreshingRequests}
                className="h-8 px-3 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#131C2E] text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6] ${isRefreshingRequests ? 'animate-spin' : ''}`} />
                <span>{isRefreshingRequests ? 'جارٍ التحديث...' : 'تحديث'}</span>
              </Button>
            </div>

            {pendingRequests.length === 0 ? (
              <div className="text-center py-16 rounded-3xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-8 space-y-2">
                <CheckCircle className="w-10 h-10 text-[#3B82F6] mx-auto" />
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-300">لا توجد طلبات جديدة معلقة</h3>
                <p className="text-xs text-slate-600 dark:text-slate-500">تمت مراجعة والرد على كافة طلبات وصول الكتب.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingRequests.map((req) => (
                  <Card 
                    key={req.id} 
                    className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-4 sm:p-5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm"
                  >
                    <div className="space-y-1.5 text-right">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-sm text-slate-950 dark:text-white">{req.studentName}</span>
                        <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400 font-bold">
                          · {req.studentBarcode || 'بدون كود'}
                        </span>
                      </div>

                      <div className="text-xs text-slate-800 dark:text-slate-200 flex flex-wrap items-center gap-3 font-bold">
                        <span className="text-blue-700 dark:text-[#3B82F6] font-black">كتاب: {req.bookTitle}</span>
                        <span>·</span>
                        <span className="text-amber-700 dark:text-[#F59E0B] font-black tabular-nums">{req.bookPrice} EGP</span>
                        <span>·</span>
                        <span className="font-mono text-slate-900 dark:text-slate-100 font-black tabular-nums">{req.studentPhone}</span>
                      </div>

                      {req.note && (
                        <p className="text-xs text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-[#131C2E] p-2.5 rounded-xl border border-slate-200 dark:border-[#1E293B] font-medium">
                          ملاحظة الطالب: {req.note}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                      <Button
                        size="sm"
                        onClick={() => handleGrantRequest(req)}
                        className="flex-1 sm:flex-none h-9 px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-black text-xs flex items-center gap-1.5 shadow-md shadow-blue-600/20 cursor-pointer"
                      >
                        <CheckCircle className="w-4 h-4" />
                        <span>قبول ومنح الوصول</span>
                      </Button>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleRejectRequest(req)}
                        className="h-9 px-3 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] text-slate-800 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 text-xs font-bold cursor-pointer"
                      >
                        رفض
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: SUBSCRIBERS / ACTIVE READERS */}
        {activeTab === 'subscribers' && (
          <div className="space-y-4 pt-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-black text-slate-900 dark:text-slate-200">
                سجل الاشتراكات المفعلة للكتب ({resolvedRequests.length})
              </h2>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleRefreshRequests}
                disabled={isRefreshingRequests}
                className="h-8 px-3 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#131C2E] text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] dark:text-[#3B82F6] ${isRefreshingRequests ? 'animate-spin' : ''}`} />
                <span>{isRefreshingRequests ? 'جارٍ التحديث...' : 'تحديث'}</span>
              </Button>
            </div>

            {resolvedRequests.length === 0 ? (
              <div className="text-center py-16 rounded-3xl border border-dashed border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-8 space-y-2">
                <Users className="w-10 h-10 text-slate-400 dark:text-slate-600 mx-auto" />
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-300">لا يوجد طلاب نشطون بعد</h3>
                <p className="text-xs text-slate-600 dark:text-slate-500">عند قبول طلبات الطلاب ستظهر تفاصيلهم وتاريخ تفعيل الكتب هنا.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {resolvedRequests.map((req) => (
                  <Card key={req.id} className="bg-white dark:bg-[#0F172A] border-slate-300/80 dark:border-[#1E293B] p-4 rounded-2xl flex items-center justify-between shadow-sm">
                    <div className="space-y-1 text-right">
                      <div className="font-extrabold text-sm text-slate-950 dark:text-white">{req.studentName}</div>
                      <div className="text-xs text-blue-700 dark:text-[#3B82F6] font-bold">{req.bookTitle}</div>
                      <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums">{req.studentPhone} · {req.studentBarcode}</div>
                    </div>
                    <Badge className="bg-blue-500/15 text-blue-800 dark:text-[#3B82F6] border-blue-500/30 text-[11px] font-bold">
                      مفعل وقيد القراءة
                    </Badge>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: FINANCIAL ANALYSIS (Local Analytics) */}
        {activeTab === 'analytics' && (
          <LibrarianFinancialAnalysis
            books={books || []}
            requests={requests || []}
          />
        )}

        {/* TAB 5: READER SECURITY, WATERMARK & QR CONTROLS */}
        {activeTab === 'settings' && (
          <div className="space-y-6 pt-2">
            {/* Live Interactive Reader Security Preview */}
            <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 sm:p-6 rounded-3xl shadow-sm text-right space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-slate-950 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
                    <span>معاينة حية لطبقة حماية القارئ (Live Protection Preview)</span>
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    عدّل الشفافية والمعلومات المعروضة أسفل هذه المعاينة لتتأكد أن الصور وملفات PDF واضحة ومقروءة بسهولة.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setReaderSecurity(DEFAULT_LIBRARY_READER_SECURITY)}
                  className="h-8 px-3 rounded-xl text-xs font-bold border-slate-300 dark:border-[#1E293B] cursor-pointer"
                >
                  استعادة الإعدادات المتوازنة
                </Button>
              </div>

              <div className="relative h-56 sm:h-64 w-full rounded-2xl overflow-hidden bg-[#090D16] border border-slate-800 flex items-center justify-center p-4">
                {/* Mock Sample Document Page */}
                <div className="w-full max-w-md bg-white text-slate-900 rounded-xl p-5 shadow-xl space-y-2.5 text-right select-none">
                  <div className="h-3.5 w-2/3 bg-slate-800 rounded" />
                  <div className="h-2 w-full bg-slate-300 rounded" />
                  <div className="h-2 w-11/12 bg-slate-300 rounded" />
                  <div className="h-2 w-4/5 bg-slate-300 rounded" />
                  <div className="pt-2 grid grid-cols-2 gap-2">
                    <div className="h-14 rounded-lg bg-blue-100 border border-blue-200 flex items-center justify-center text-[11px] font-bold text-blue-700">
                      مخطط / صورة توضيحية
                    </div>
                    <div className="h-14 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-[11px] font-bold text-amber-700">
                      ملخص المحاضرة
                    </div>
                  </div>
                </div>

                {/* Live Diagonal Preview */}
                {readerSecurity.showDiagonalWatermark && (() => {
                  const previewSize = Math.max(10, Math.min(36, readerSecurity.diagonalFontSize ?? 14));
                  const tileW = Math.max(360, previewSize * 26);
                  const tileH = Math.max(130, previewSize * 9);
                  return (
                    <div
                      className="absolute inset-0 pointer-events-none select-none overflow-hidden"
                      style={{ opacity: readerSecurity.diagonalOpacity }}
                      dir="ltr"
                    >
                      <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                        <defs>
                          <pattern id="librarian-preview-diag" width={tileW} height={tileH} patternUnits="userSpaceOnUse" patternTransform="rotate(-22)">
                            <text x="16" y={Math.round(tileH * 0.45)} fill="#ffffff" fontSize={previewSize} fontWeight="700" fontFamily="monospace" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.9)' }}>
                              {[
                                readerSecurity.diagonalShowName ? 'أحمد محمد' : '',
                                readerSecurity.diagonalShowCode ? 'ID: 91157' : '',
                                readerSecurity.diagonalShowPhone ? '01012345678' : '',
                                readerSecurity.customWatermarkText?.trim() || '',
                              ].filter(Boolean).join(' • ') || 'MOL5SATY'}
                            </text>
                          </pattern>
                        </defs>
                        <rect width="100%" height="100%" fill="url(#librarian-preview-diag)" />
                      </svg>
                    </div>
                  );
                })()}

                {/* Live Moving Badge Preview */}
                {readerSecurity.showMovingWatermark && (
                  <div
                    className="absolute top-3 left-3 pointer-events-none select-none px-2.5 py-1 rounded-xl bg-slate-950/80 border border-blue-400/40 text-right font-mono"
                    style={{ opacity: readerSecurity.movingOpacity }}
                  >
                    {readerSecurity.movingShowName && (
                      <div className="text-[10px] font-bold text-white">أحمد محمد</div>
                    )}
                    <div className="text-[9px] text-amber-300 font-bold">
                      {[
                        readerSecurity.movingShowCode ? 'ID: 91157' : '',
                        readerSecurity.movingShowPhone ? '01012345678' : '',
                      ].filter(Boolean).join(' • ')}
                    </div>
                  </div>
                )}

                {/* Live QR Stamp Preview */}
                {readerSecurity.showQrStamp && (
                  <div
                    className={`absolute pointer-events-none select-none p-1.5 rounded-xl bg-slate-950/85 border border-slate-700 flex items-center gap-2 ${
                      readerSecurity.qrPosition === 'top-right'
                        ? 'top-3 right-3'
                        : readerSecurity.qrPosition === 'top-left'
                        ? 'top-3 left-3'
                        : readerSecurity.qrPosition === 'bottom-right'
                        ? 'bottom-3 right-3'
                        : 'bottom-3 left-3'
                    }`}
                    style={{ opacity: readerSecurity.qrOpacity }}
                  >
                    <div className="bg-white p-0.5 rounded">
                      <QRCodeSVG value="91157" size={30} level="M" />
                    </div>
                    {(readerSecurity.qrShowName || readerSecurity.qrShowCode) && (
                      <div className="text-right font-mono leading-tight">
                        {readerSecurity.qrShowName && <div className="text-[10px] text-white font-bold">أحمد محمد</div>}
                        {readerSecurity.qrShowCode && <div className="text-[9px] text-slate-300">91157</div>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>

            {/* Controls Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* 1. Diagonal Watermark Controls */}
              <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm text-right space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E293B] pb-3">
                  <div>
                    <h4 className="text-sm font-black text-slate-950 dark:text-white">العلامة المائية المائلة (Diagonal Watermark)</h4>
                    <p className="text-[11px] text-slate-500">تتكرر بشكل خفيف ومائل فوق صفحات الكتب والصور.</p>
                  </div>
                  <Switch
                    checked={readerSecurity.showDiagonalWatermark}
                    onCheckedChange={(checked) =>
                      setReaderSecurity((prev) => ({ ...prev, showDiagonalWatermark: checked }))
                    }
                  />
                </div>

                {readerSecurity.showDiagonalWatermark && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-slate-700 dark:text-slate-300">درجة الوضوح / الشفافية (Opacity)</span>
                        <span className="font-mono text-[#2563EB] dark:text-[#3B82F6] tabular-nums">
                          {Math.round(readerSecurity.diagonalOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={60}
                        step={1}
                        value={Math.round(readerSecurity.diagonalOpacity * 100)}
                        onChange={(e) =>
                          setReaderSecurity((prev) => ({
                            ...prev,
                            diagonalOpacity: Number(e.target.value) / 100,
                          }))
                        }
                        className="w-full accent-[#2563EB] cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-slate-700 dark:text-slate-300">حجم خط العلامة المائية (Size)</span>
                        <span className="font-mono text-[#2563EB] dark:text-[#3B82F6] tabular-nums">
                          {readerSecurity.diagonalFontSize ?? 14}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={36}
                        step={1}
                        value={readerSecurity.diagonalFontSize ?? 14}
                        onChange={(e) =>
                          setReaderSecurity((prev) => ({
                            ...prev,
                            diagonalFontSize: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-[#2563EB] cursor-pointer"
                      />
                      <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                        <span>صغير (10px)</span>
                        <span>متوسط (18px)</span>
                        <span>كبير (36px)</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">البيانات المعروضة:</span>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { key: 'diagonalShowName', label: 'اسم الطالب' },
                          { key: 'diagonalShowCode', label: 'كود الطالب' },
                          { key: 'diagonalShowPhone', label: 'رقم الهاتف' },
                        ].map((item) => {
                          const active = Boolean((readerSecurity as any)[item.key]);
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() =>
                                setReaderSecurity((prev) => ({ ...prev, [item.key]: !active }))
                              }
                              className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                active
                                  ? 'bg-[#2563EB]/15 border-[#3B82F6] text-blue-700 dark:text-blue-300'
                                  : 'bg-slate-50 dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-500'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        نص إضافي مخصص (اختياري)
                      </Label>
                      <Input
                        value={readerSecurity.customWatermarkText || ''}
                        onChange={(e) =>
                          setReaderSecurity((prev) => ({ ...prev, customWatermarkText: e.target.value }))
                        }
                        placeholder="مثال: مكتبة ملخصاتي - ممنوع التداول"
                        className="h-9 text-xs bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] rounded-xl"
                      />
                    </div>
                  </div>
                )}
              </Card>

              {/* 2. Moving Watermark Controls */}
              <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm text-right space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E293B] pb-3">
                  <div>
                    <h4 className="text-sm font-black text-slate-950 dark:text-white">العلامة المائية المتحركة (Moving Watermark)</h4>
                    <p className="text-[11px] text-slate-500">شارة عائمة تتحرك بهدوء فوق المحتوى لتوثيق هوية القارئ.</p>
                  </div>
                  <Switch
                    checked={readerSecurity.showMovingWatermark}
                    onCheckedChange={(checked) =>
                      setReaderSecurity((prev) => ({ ...prev, showMovingWatermark: checked }))
                    }
                  />
                </div>

                {readerSecurity.showMovingWatermark && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-slate-700 dark:text-slate-300">الشفافية (Opacity)</span>
                        <span className="font-mono text-[#2563EB] dark:text-[#3B82F6] tabular-nums">
                          {Math.round(readerSecurity.movingOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={90}
                        step={1}
                        value={Math.round(readerSecurity.movingOpacity * 100)}
                        onChange={(e) =>
                          setReaderSecurity((prev) => ({
                            ...prev,
                            movingOpacity: Number(e.target.value) / 100,
                          }))
                        }
                        className="w-full accent-[#2563EB] cursor-pointer"
                      />
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">نمط الحركة:</span>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: 'corner_cycle', label: 'تنقل بالزوايا' },
                          { id: 'wandering', label: 'حركة حرة' },
                          { id: 'fixed', label: 'ثابتة' },
                        ].map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() =>
                              setReaderSecurity((prev) => ({
                                ...prev,
                                movingMovementType: mode.id as LibraryReaderSecurityConfig['movingMovementType'],
                              }))
                            }
                            className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                              readerSecurity.movingMovementType === mode.id
                                ? 'bg-[#2563EB]/15 border-[#3B82F6] text-blue-700 dark:text-blue-300'
                                : 'bg-slate-50 dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-500'
                            }`}
                          >
                            {mode.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">السرعة:</span>
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          { id: 'ultra_slow', label: 'بطيء جداً' },
                          { id: 'slow', label: 'هادئ' },
                          { id: 'normal', label: 'متوسط' },
                          { id: 'fast', label: 'سريع' },
                        ].map((sp) => (
                          <button
                            key={sp.id}
                            type="button"
                            onClick={() =>
                              setReaderSecurity((prev) => ({
                                ...prev,
                                movingSpeed: sp.id as LibraryReaderSecurityConfig['movingSpeed'],
                              }))
                            }
                            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer ${
                              readerSecurity.movingSpeed === sp.id
                                ? 'bg-[#2563EB]/15 border-[#3B82F6] text-blue-700 dark:text-blue-300'
                                : 'bg-slate-50 dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-500'
                            }`}
                          >
                            {sp.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">البيانات المعروضة:</span>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { key: 'movingShowName', label: 'اسم الطالب' },
                          { key: 'movingShowCode', label: 'كود الطالب' },
                          { key: 'movingShowPhone', label: 'رقم الهاتف' },
                        ].map((item) => {
                          const active = Boolean((readerSecurity as any)[item.key]);
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() =>
                                setReaderSecurity((prev) => ({ ...prev, [item.key]: !active }))
                              }
                              className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                active
                                  ? 'bg-[#2563EB]/15 border-[#3B82F6] text-blue-700 dark:text-blue-300'
                                  : 'bg-slate-50 dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-500'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </Card>

              {/* 3. QR Verification Stamp Controls */}
              <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm text-right space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E293B] pb-3">
                  <div>
                    <h4 className="text-sm font-black text-slate-950 dark:text-white flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-[#F59E0B]" />
                      <span>ختم رمز QR الأمني (QR Stamp)</span>
                    </h4>
                    <p className="text-[11px] text-slate-500">يظهر رمز QR مدمج في إحدى زوايا شاشة القارئ.</p>
                  </div>
                  <Switch
                    checked={readerSecurity.showQrStamp}
                    onCheckedChange={(checked) =>
                      setReaderSecurity((prev) => ({ ...prev, showQrStamp: checked }))
                    }
                  />
                </div>

                {readerSecurity.showQrStamp && (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-slate-700 dark:text-slate-300">الشفافية (Opacity)</span>
                        <span className="font-mono text-[#2563EB] dark:text-[#3B82F6] tabular-nums">
                          {Math.round(readerSecurity.qrOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={100}
                        step={5}
                        value={Math.round(readerSecurity.qrOpacity * 100)}
                        onChange={(e) =>
                          setReaderSecurity((prev) => ({
                            ...prev,
                            qrOpacity: Number(e.target.value) / 100,
                          }))
                        }
                        className="w-full accent-[#2563EB] cursor-pointer"
                      />
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">موقع ختم QR:</span>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { id: 'bottom-left', label: 'أسفل اليسار' },
                          { id: 'bottom-right', label: 'أسفل اليمين' },
                          { id: 'top-left', label: 'أعلى اليسار' },
                          { id: 'top-right', label: 'أعلى اليمين' },
                        ].map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() =>
                              setReaderSecurity((prev) => ({
                                ...prev,
                                qrPosition: pos.id as LibraryReaderSecurityConfig['qrPosition'],
                              }))
                            }
                            className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                              readerSecurity.qrPosition === pos.id
                                ? 'bg-[#2563EB]/15 border-[#3B82F6] text-blue-700 dark:text-blue-300'
                                : 'bg-slate-50 dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-500'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">البيانات بجانب QR:</span>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { key: 'qrShowName', label: 'اسم الطالب' },
                          { key: 'qrShowCode', label: 'كود الطالب' },
                        ].map((item) => {
                          const active = Boolean((readerSecurity as any)[item.key]);
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() =>
                                setReaderSecurity((prev) => ({ ...prev, [item.key]: !active }))
                              }
                              className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                active
                                  ? 'bg-[#2563EB]/15 border-[#3B82F6] text-blue-700 dark:text-blue-300'
                                  : 'bg-slate-50 dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-500'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </Card>

              {/* 4. Optional Library Icon */}
              <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm text-right space-y-4 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="border-b border-slate-200 dark:border-[#1E293B] pb-3">
                    <h4 className="text-sm font-black text-slate-950 dark:text-white">أيقونة المكتبة في الشريط العلوي (اختياري)</h4>
                    <p className="text-[11px] text-slate-500">تظهر للطلاب فقط بجانب زر المكتبة في الشريط العلوي.</p>
                  </div>

                  <div className="flex gap-2">
                    <Input
                      value={libraryIconPath}
                      onChange={(e) => setLibraryIconPath(e.target.value)}
                      placeholder="/icons/library.png أو رابط صورة سحابي"
                      className="h-10 bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs font-mono text-left rounded-xl flex-1"
                    />
                    <label className="h-10 px-3.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 shadow-xs">
                      <UploadCloud className="w-4 h-4" />
                      <span>رفع أيقونة</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const uploadedUrl = await uploadFileToCloudinary(file, 'library/icons');
                            setLibraryIconPath(uploadedUrl);
                            toast({ title: '✅ تم رفع أيقونة المكتبة' });
                          } catch (err: any) {
                            toast({ variant: 'destructive', title: 'فشل الرفع', description: err.message });
                          }
                        }}
                      />
                    </label>
                  </div>

                  {libraryIconPath && (
                    <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-100 dark:bg-[#131C2E] border border-slate-200 dark:border-[#1E293B]">
                      <div className="flex items-center gap-2.5">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={normalizeImagePath(libraryIconPath)}
                          alt="Library Icon"
                          className="w-8 h-8 object-contain rounded-lg"
                          onError={(e) => { (e.currentTarget as HTMLElement).style.display = 'none'; }}
                        />
                        <span className="text-xs text-[#3B82F6] font-bold">معاينة الأيقونة</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLibraryIconPath('')}
                        className="text-xs text-rose-500 hover:underline font-bold cursor-pointer"
                      >
                        إزالة
                      </button>
                    </div>
                  )}
                </div>

                {/* Save Button */}
                <div className="pt-4 border-t border-slate-200 dark:border-[#1E293B]">
                  <Button
                    onClick={handleSaveLibrarySettings}
                    disabled={isSavingSettings}
                    className="w-full h-11 px-6 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{isSavingSettings ? 'جارٍ الحفظ...' : 'حفظ إعدادات حماية القارئ والمكتبة'}</span>
                  </Button>
                </div>
              </Card>
            </div>
          </div>
        )}
      </div>

      {/* CREATE / EDIT BOOK MODAL */}
      <Dialog open={isBookModalOpen} onOpenChange={setIsBookModalOpen}>
        <DialogContent className="max-w-lg bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white rounded-3xl p-6 sm:p-7 shadow-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader className="text-right space-y-1">
            <DialogTitle className="text-lg font-black text-slate-950 dark:text-white">
              {editingBook ? 'تعديل بيانات الكتاب' : 'إضافة كتاب جديد للمكتبة'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveBook} className="space-y-4 pt-2">
            <div className="space-y-1.5 text-right">
              <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">عنوان الكتاب *</Label>
              <Input
                value={bookTitle}
                onChange={(e) => setBookTitle(e.target.value)}
                placeholder="مثال: أطلس الكيمياء الحيوية السريرية"
                required
                className="h-10 bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs rounded-xl font-bold"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5 text-right">
                <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">المؤلف / الدكتور</Label>
                <Input
                  value={bookAuthor}
                  onChange={(e) => setBookAuthor(e.target.value)}
                  placeholder="د. محمود الفقي"
                  className="h-10 bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs rounded-xl font-bold"
                />
              </div>

              <div className="space-y-1.5 text-right">
                <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">التصنيف / المادة</Label>
                {isAddingCategory ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      value={newCategoryName}
                      onChange={(e) => setNewCategoryName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomCategory();
                        }
                      }}
                      placeholder="اسم التصنيف الجديد..."
                      autoFocus
                      className="h-10 bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs rounded-xl font-bold flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleAddCustomCategory}
                      className="h-10 px-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold shrink-0 cursor-pointer"
                    >
                      حفظ
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setIsAddingCategory(false);
                        setNewCategoryName('');
                      }}
                      className="h-10 px-2 rounded-xl text-slate-500 text-xs cursor-pointer"
                    >
                      ×
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={bookCategory}
                      onChange={(e) => {
                        if (e.target.value === '__ADD_NEW__') {
                          setIsAddingCategory(true);
                        } else {
                          setBookCategory(e.target.value);
                        }
                      }}
                      className="h-10 flex-1 bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs rounded-xl font-bold px-3 outline-none focus:ring-2 focus:ring-[#2563EB]/40 cursor-pointer"
                    >
                      {availableCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value="__ADD_NEW__">+ إضافة تصنيف جديد...</option>
                    </select>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      onClick={() => setIsAddingCategory(true)}
                      className="h-10 w-10 rounded-xl border-slate-300 dark:border-[#1E293B] bg-slate-50 dark:bg-[#090D16] text-[#2563EB] shrink-0 cursor-pointer"
                      title="إضافة تصنيف مخصص"
                    >
                      <Plus className="w-4 h-4" />
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5 text-right">
                <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">السعر بالجنيه (EGP)</Label>
                <Input
                  type="number"
                  value={bookPrice}
                  onChange={(e) => setBookPrice(e.target.value)}
                  placeholder="150"
                  className="h-10 bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs font-mono rounded-xl font-bold tabular-nums"
                />
              </div>

              <div className="space-y-1.5 text-right">
                <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">عدد الصفحات</Label>
                <Input
                  type="number"
                  value={bookPages}
                  onChange={(e) => setBookPages(e.target.value)}
                  placeholder="240"
                  className="h-10 bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs font-mono rounded-xl font-bold tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5 text-right">
              <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">وصف الكتاب والمحتوى</Label>
              <Textarea
                value={bookDescription}
                onChange={(e) => setBookDescription(e.target.value)}
                placeholder="شرح مبسط ومصور لجميع أجزاء المنهج..."
                rows={3}
                className="bg-slate-50 dark:bg-[#090D16] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs rounded-xl resize-none font-normal"
              />
            </div>

            {/* Download vs Protected Preview Setting */}
            <div className="space-y-2 text-right">
              <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                نوع إتاحة الكتاب للطلاب (صلاحية التحميل)
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setAllowDownload(false)}
                  className={`p-3 rounded-2xl border text-right transition-all flex flex-col gap-1 cursor-pointer ${
                    !allowDownload
                      ? 'border-[#F59E0B] bg-amber-50/60 dark:bg-amber-500/10 text-amber-900 dark:text-amber-300 ring-2 ring-amber-500/20'
                      : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#090D16] text-slate-700 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <Lock className="w-3.5 h-3.5 text-[#F59E0B]" />
                    <span>للمعاينة والقراءة المحمية فقط (افتراضي)</span>
                  </div>
                  <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed font-normal">
                    الكتاب محمي من التحميل والنسخ؛ يُسمح للطلاب فقط بقراءته داخل عارض المكتبة المشفر.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setAllowDownload(true)}
                  className={`p-3 rounded-2xl border text-right transition-all flex flex-col gap-1 cursor-pointer ${
                    allowDownload
                      ? 'border-[#3B82F6] bg-blue-50/60 dark:bg-blue-500/10 text-blue-900 dark:text-blue-300 ring-2 ring-blue-500/20'
                      : 'border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#090D16] text-slate-700 dark:text-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-xs">
                    <Download className="w-3.5 h-3.5 text-[#3B82F6]" />
                    <span>متاح للتحميل كملف PDF</span>
                  </div>
                  <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-relaxed font-normal">
                    يُسمح للطالب بعد تفعيل الكتاب بتحميل نسخة PDF مباشرة على جهازه أو هاتفه.
                  </p>
                </button>
              </div>
            </div>

            {/* Cover image upload */}
            <div className="space-y-2 text-right">
              <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">صورة غلاف الكتاب</Label>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B]">
                <div className="flex items-center gap-2">
                  {bookCoverUrl ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={bookCoverUrl} alt="Cover" className="w-9 h-9 object-cover rounded-lg shadow-xs" />
                      <span className="text-xs text-[#3B82F6] font-bold">تم تعيين صورة الغلاف بنجاح</span>
                    </>
                  ) : (
                    <span className="text-xs text-slate-500">لم يتم اختيار غلاف بعد</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {bookCoverUrl && (
                    <button
                      type="button"
                      onClick={() => setBookCoverUrl('')}
                      className="text-xs text-rose-500 hover:underline font-bold"
                    >
                      إزالة
                    </button>
                  )}
                  <label className="h-9 px-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 shadow-xs">
                    <UploadCloud className="w-4 h-4" />
                    <span>{bookCoverUrl ? 'تغيير الغلاف' : 'رفع غلاف'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleCloudinaryUpload(e, 'cover')}
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* Main Direct PDF Attachment (if uploaded directly on book) */}
            <div className="space-y-2 text-right">
              <Label className="text-xs font-bold text-slate-800 dark:text-slate-200">ملف PDF الرئيسي للكتاب (اختياري)</Label>
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B]">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className={`w-4 h-4 shrink-0 ${bookPdfUrl ? 'text-[#3B82F6]' : 'text-slate-400'}`} />
                  <span className={`text-xs truncate ${bookPdfUrl ? 'text-[#3B82F6] font-bold' : 'text-slate-500'}`}>
                    {bookPdfUrl ? 'ملف PDF رئيسي مرفق وجاهز' : 'لا يوجد ملف PDF رئيسي (يمكنك استخدام الوحدات بالأسفل)'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {bookPdfUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setBookPdfUrl('')}
                      className="h-8 px-2.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف PDF</span>
                    </Button>
                  )}
                  <label className="h-8 px-3 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 shadow-xs">
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>{bookPdfUrl ? 'تغيير PDF' : 'رفع PDF'}</span>
                    <input
                      type="file"
                      accept="application/pdf"
                      className="hidden"
                      onChange={(e) => handleCloudinaryUpload(e, 'pdf')}
                    />
                  </label>
                </div>
              </div>
            </div>

            {/* 2. Multiple Book Pages (Images Only) */}
            <div className="space-y-2.5 text-right p-4 rounded-2xl bg-slate-100 dark:bg-[#131C2E] border border-slate-300 dark:border-[#1E293B]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-[#F59E0B]" />
                    <span>صفحات الكتاب (صور)</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    ارفع صور صفحات الكتاب دفعة واحدة لتظهر للطالب في قسم الصور المخصص.
                  </p>
                </div>
                <label className="h-9 px-3.5 rounded-xl bg-[#D97706] hover:bg-amber-700 text-white font-bold text-xs cursor-pointer flex items-center gap-1.5 shrink-0 shadow-xs">
                  <Plus className="w-3.5 h-3.5" />
                  <span>رفع صور الصفحات</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    className="hidden"
                    onChange={handleUploadMultiplePages}
                  />
                </label>
              </div>

              {bookPagesList.length > 0 && (
                <div className="pt-2 space-y-2">
                  <div className="text-[11px] font-bold text-[#F59E0B] flex items-center justify-between">
                    <span className="tabular-nums">الصور المرفوعة ({bookPagesList.length} صفحة):</span>
                    <button
                      type="button"
                      onClick={() => setBookPagesList([])}
                      className="text-red-500 hover:text-red-600 text-[10px] underline cursor-pointer"
                    >
                      مسح الكل
                    </button>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-36 overflow-y-auto p-1.5 bg-white dark:bg-[#090D16] rounded-xl border border-slate-200 dark:border-[#1E293B]">
                    {bookPagesList.map((url, idx) => (
                      <div key={idx} className="relative group aspect-square rounded-lg overflow-hidden border border-slate-200 dark:border-[#1E293B] bg-slate-100 dark:bg-[#0F172A]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={`Page ${idx + 1}`} className="w-full h-full object-cover" />
                        <span className="absolute bottom-0 inset-x-0 bg-black/70 text-white text-[9px] text-center font-mono py-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => setBookPagesList(prev => prev.filter((_, i) => i !== idx))}
                          className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center text-[10px] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 3. Units & Collections System (Clean Direct Uploads — No Raw Link Inputs) */}
            <div className="space-y-3 text-right p-4 rounded-2xl bg-slate-100 dark:bg-[#131C2E] border border-slate-300 dark:border-[#1E293B]">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-[#3B82F6]" />
                    <span>نظام الوحدات والمجموعات</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    قسّم الكتاب إلى وحدات أو فصول وارفع ملفات PDF أو صوراً مباشرة داخل كل وحدة.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleAddUnit}
                  className="h-9 px-3.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة وحدة</span>
                </Button>
              </div>

              {bookUnits.length > 0 && (
                <div className="space-y-3 pt-1">
                  {bookUnits.map((unit, uIdx) => (
                    <div key={unit.id || uIdx} className="p-3.5 rounded-xl bg-white dark:bg-[#090D16] border border-slate-200 dark:border-[#1E293B] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <Input
                          value={unit.title}
                          onChange={(e) => handleUpdateUnitTitle(uIdx, e.target.value)}
                          placeholder={`عنوان الوحدة ${uIdx + 1} (مثال: الوحدة الأولى: الكيمياء العضوية)`}
                          className="h-9 text-xs font-bold bg-slate-50 dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] rounded-xl"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleRemoveUnit(uIdx)}
                          className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-500/10 shrink-0 cursor-pointer"
                          title="حذف الوحدة"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>

                      {/* Direct separated upload buttons for PDFs vs Pictures inside this unit */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80 dark:border-[#1E293B]">
                        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 tabular-nums">
                          محتوى الوحدة ({unit.files.length})
                        </span>
                        <div className="flex items-center gap-1.5">
                          <label className="h-8 px-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-[11px] cursor-pointer flex items-center gap-1 shadow-xs">
                            <FileText className="w-3.5 h-3.5" />
                            <span>+ رفع ملف PDF</span>
                            <input
                              type="file"
                              multiple
                              accept="application/pdf"
                              className="hidden"
                              onChange={(e) => handleQuickUploadUnitFiles(e, uIdx, 'pdf')}
                            />
                          </label>
                          <label className="h-8 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] cursor-pointer flex items-center gap-1 shadow-xs">
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>+ رفع صور</span>
                            <input
                              type="file"
                              multiple
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => handleQuickUploadUnitFiles(e, uIdx, 'image')}
                            />
                          </label>
                        </div>
                      </div>

                      {unit.files.length === 0 ? (
                        <div className="text-[11px] text-slate-500 text-center py-3 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-dashed border-slate-200 dark:border-[#1E293B]">
                          اختر &quot;رفع ملف PDF&quot; أو &quot;رفع صور&quot; لإضافة المحتوى داخل هذه الوحدة.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {unit.files.map((file, fIdx) => {
                            const isImgItem =
                              file.fileType === 'image' ||
                              (/\.(jpe?g|png|webp|gif)$/i.test((file.fileUrl || '').split('?')[0]) &&
                                !file.fileUrl.toLowerCase().includes('.pdf'));
                            return (
                              <div
                                key={file.id || fIdx}
                                className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#131C2E] border border-slate-200 dark:border-[#1E293B] flex items-center gap-2.5"
                              >
                                {isImgItem && file.fileUrl ? (
                                  /* eslint-disable-next-line @next/next/no-img-element */
                                  <img
                                    src={file.fileUrl}
                                    alt={file.title}
                                    className="w-9 h-9 rounded-lg object-cover border border-slate-300 dark:border-slate-700 shrink-0"
                                  />
                                ) : (
                                  <div
                                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                      isImgItem
                                        ? 'bg-amber-500/15 text-amber-500'
                                        : 'bg-blue-500/15 text-blue-500'
                                    }`}
                                  >
                                    {isImgItem ? (
                                      <ImageIcon className="w-4 h-4" />
                                    ) : (
                                      <FileText className="w-4 h-4" />
                                    )}
                                  </div>
                                )}

                                <div className="flex-1 min-w-0 space-y-1">
                                  <Input
                                    value={file.title}
                                    onChange={(e) => handleUpdateUnitFile(uIdx, fIdx, { title: e.target.value })}
                                    placeholder="اسم الملف أو الصورة"
                                    className="h-8 text-[11px] bg-white dark:bg-[#090D16] font-bold rounded-lg"
                                  />
                                  <div className="flex items-center gap-2 text-[10px] font-bold">
                                    <span className={isImgItem ? 'text-amber-600 dark:text-amber-400' : 'text-blue-600 dark:text-blue-400'}>
                                      {isImgItem ? 'صورة' : 'ملف PDF'}
                                    </span>
                                    <span className="text-slate-400">·</span>
                                    <span className={file.fileUrl ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                                      {file.fileUrl ? 'تم الرفع وجاهز' : 'بانتظار الرفع'}
                                    </span>
                                  </div>
                                </div>

                                <label className="h-8 px-2.5 rounded-lg bg-slate-200 dark:bg-[#0F172A] hover:bg-slate-300 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-[10px] cursor-pointer flex items-center gap-1 shrink-0 border border-slate-300 dark:border-slate-700">
                                  <UploadCloud className="w-3.5 h-3.5" />
                                  <span>تغيير</span>
                                  <input
                                    type="file"
                                    accept="application/pdf,image/*"
                                    className="hidden"
                                    onChange={(e) => handleUploadUnitFile(e, uIdx, fIdx)}
                                  />
                                </label>

                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => handleRemoveFileFromUnit(uIdx, fIdx)}
                                  className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-500/10 shrink-0 cursor-pointer"
                                  title="حذف الملف"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isUploadingFile && (
              <div className="p-3 rounded-xl bg-blue-500/15 border border-blue-500/30 text-blue-800 dark:text-blue-300 text-xs text-center font-bold">
                {uploadProgress || 'جارٍ رفع الملف وحفظه...'}
              </div>
            )}

            <DialogFooter className="flex-row items-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsBookModalOpen(false)}
                className="flex-1 h-10 rounded-xl border-slate-300 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] text-slate-800 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1E293B] text-xs font-bold"
              >
                إلغاء
              </Button>
              <Button
                type="submit"
                disabled={isSavingBook || isUploadingFile}
                className="flex-1 h-10 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs"
              >
                {isSavingBook ? 'جارٍ الحفظ...' : editingBook ? 'حفظ التعديلات' : 'إضافة الكتاب'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {/* DELETE SINGLE BOOK CONFIRMATION MODAL (iframe-safe) */}
      <Dialog open={Boolean(deletingBookTarget)} onOpenChange={(open) => { if (!open) setDeletingBookTarget(null); }}>
        <DialogContent className="max-w-md bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white rounded-3xl p-6 shadow-2xl" dir="rtl">
          <DialogHeader className="text-right space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-red-500/15 border border-red-500/30 text-red-500 flex items-center justify-center">
              <Trash2 className="w-6 h-6" />
            </div>
            <DialogTitle className="text-base font-black text-slate-950 dark:text-white">
              تأكيد حذف الكتاب / ملفات الـ PDF
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            هل أنت متأكد من حذف <span className="font-black text-slate-950 dark:text-white">&quot;{deletingBookTarget?.title}&quot;</span> وكل ملفات الـ PDF والصور المرفوعة بداخله من المكتبة؟ لا يمكن التراجع عن هذا الإجراء.
          </p>
          <DialogFooter className="flex-row items-center gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingBookTarget(null)}
              className="flex-1 h-10 rounded-xl border-slate-300 dark:border-[#1E293B] text-xs font-bold cursor-pointer"
            >
              إلغاء
            </Button>
            <Button
              type="button"
              onClick={confirmDeleteBook}
              disabled={isDeletingBook}
              className="flex-1 h-10 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black cursor-pointer"
            >
              {isDeletingBook ? 'جارٍ الحذف...' : 'نعم، احذف الكتاب'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* LIVE BOOK PREVIEW MODAL FOR LIBRARIAN */}
      {previewingBook && (
        <ProtectedBookReader
          book={previewingBook}
          studentId={user?.uid || 'LIBRARIAN-PREVIEW'}
          studentName="معاينة أمين المكتبة"
          studentBarcode="LIB-PREVIEW"
          securityConfigOverride={readerSecurity}
          onClose={() => setPreviewingBook(null)}
        />
      )}
    </div>
  );
}
