'use client';

import type { LibraryBook } from '@/lib/library-types';

const DB_NAME = 'mol5saty_offline_library_v1';
const DB_VERSION = 2;
const BOOKS_STORE = 'books';
const BLOBS_STORE = 'blobs';
const ANNOTATIONS_STORE = 'annotations';

const ALLOWED_PROXY_HOSTS = [
  'res.cloudinary.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
];

export interface SavedOfflineBookRecord {
  bookId: string;
  studentId: string;
  book: LibraryBook;
  savedAt: number;
  totalBytes: number;
  assetCount: number;
  cachedCount: number;
}

interface StoredBlobRecord {
  url: string;
  bookId: string;
  blob: Blob;
  contentType: string;
  savedAt: number;
}

export interface PageStrokePoint {
  x: number;
  y: number;
}

export interface PageAnnotationStroke {
  id: string;
  tool: 'highlighter' | 'pencil';
  color: string;
  width: number; // normalized fraction of canvas width
  opacity: number;
  points: PageStrokePoint[];
}

export interface DocumentAnnotationsRecord {
  docKey: string;
  studentId: string;
  bookId: string;
  resourceKey: string;
  pages: Record<number, PageAnnotationStroke[]>;
  updatedAt: number;
}

function isBrowserIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isBrowserIndexedDbAvailable()) {
      reject(new Error('IndexedDB is not available in this browser'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BOOKS_STORE)) {
        db.createObjectStore(BOOKS_STORE, { keyPath: 'bookId' });
      }
      if (!db.objectStoreNames.contains(BLOBS_STORE)) {
        const blobStore = db.createObjectStore(BLOBS_STORE, { keyPath: 'url' });
        blobStore.createIndex('by_bookId', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains(ANNOTATIONS_STORE)) {
        const annStore = db.createObjectStore(ANNOTATIONS_STORE, { keyPath: 'docKey' });
        annStore.createIndex('by_bookId', 'bookId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline library vault'));
  });
}

function isValidHttpUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim().toLowerCase();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

function looksLikePdf(url: string, explicitType?: string): boolean {
  if (explicitType === 'pdf') return true;
  const clean = url.split('?')[0].split('#')[0].toLowerCase().trim();
  return (
    clean.endsWith('.pdf') ||
    clean.includes('.pdf/') ||
    url.toLowerCase().includes('/raw/upload/') ||
    url.toLowerCase().includes('application/pdf')
  );
}

function canUsePdfProxy(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && ALLOWED_PROXY_HOSTS.includes(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function fetchAssetBlob(url: string, isPdf: boolean): Promise<Blob> {
  const fetchUrl =
    isPdf && canUsePdfProxy(url)
      ? `/api/library/pdf-proxy?url=${encodeURIComponent(url)}`
      : url;

  const res = await fetch(fetchUrl, { method: 'GET', cache: 'force-cache' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    throw new Error(`Unexpected response content-type: ${contentType}`);
  }
  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Empty asset response');
  }
  const blobType = (blob.type || contentType).toLowerCase();
  if (blobType.includes('text/html') || blobType.includes('application/json')) {
    throw new Error(`Invalid cached blob type: ${blobType}`);
  }
  if (isPdf && blob.type !== 'application/pdf') {
    return new Blob([blob], { type: 'application/pdf' });
  }
  return blob;
}

async function putBlobRecord(record: StoredBlobRecord): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BLOBS_STORE, 'readwrite');
    tx.objectStore(BLOBS_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function getBlobRecord(url: string): Promise<StoredBlobRecord | null> {
  if (!isBrowserIndexedDbAvailable() || !url) return null;
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(BLOBS_STORE, 'readonly');
      const req = tx.objectStore(BLOBS_STORE).get(url.trim());
      req.onsuccess = () => resolve((req.result as StoredBlobRecord) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

/**
 * Retrieve raw Blob directly from IndexedDB for in-app PDF canvas rendering.
 */
export async function getOfflineAssetBlob(originalUrl?: string): Promise<Blob | null> {
  if (!originalUrl) return null;
  const record = await getBlobRecord(originalUrl.trim());
  if (!record || !record.blob || record.blob.size === 0) return null;
  return record.blob;
}

/**
 * Retrieve a local Blob URL from IndexedDB if this PDF or image is cached offline.
 * Caller is responsible for revoking the returned object URL when done.
 */
export async function getOfflineAssetObjectUrl(originalUrl?: string): Promise<string | null> {
  const blob = await getOfflineAssetBlob(originalUrl);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

/**
 * Evict a single corrupted or broken asset blob from IndexedDB so the reader can self-heal.
 */
export async function removeOfflineAssetBlob(originalUrl?: string): Promise<void> {
  if (!isBrowserIndexedDbAvailable() || !originalUrl) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(BLOBS_STORE, 'readwrite');
      tx.objectStore(BLOBS_STORE).delete(originalUrl.trim());
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Quietly cache a single PDF or image in IndexedDB when opened online,
 * so reopening it later offline works seamlessly inside the protected reader.
 */
export async function cacheSingleAssetInBackground(
  url: string,
  bookId: string,
  isPdf: boolean
): Promise<boolean> {
  if (!isBrowserIndexedDbAvailable() || !isValidHttpUrl(url)) return false;
  const cleanUrl = url.trim();
  try {
    const existing = await getBlobRecord(cleanUrl);
    if (existing && existing.blob && existing.blob.size > 0) return true;
    const blob = await fetchAssetBlob(cleanUrl, isPdf);
    if (!blob || blob.size === 0) return false;
    await putBlobRecord({
      url: cleanUrl,
      bookId,
      blob,
      contentType: blob.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
      savedAt: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Save an entire unlocked book (cover, pages, unit PDFs & unit images) into IndexedDB
 * for protected offline reading inside the app — never downloaded as an unprotected file.
 */
export async function saveBookForOfflineReading(
  book: LibraryBook,
  studentId: string,
  onProgress?: (completed: number, total: number) => void
): Promise<SavedOfflineBookRecord> {
  if (!isBrowserIndexedDbAvailable()) {
    throw new Error('المتصفح الحالي لا يدعم الحفظ المحلي للكتب بدون إنترنت.');
  }

  // Collect all unique asset URLs attached to this book
  const assetMap = new Map<string, boolean>(); // url -> isPdf
  const addAsset = (url?: string, explicitType?: string) => {
    if (!url || !isValidHttpUrl(url)) return;
    const clean = url.trim();
    if (!assetMap.has(clean)) {
      assetMap.set(clean, looksLikePdf(clean, explicitType));
    }
  };

  addAsset(book.coverUrl, 'image');
  addAsset(book.pdfUrl, 'pdf');
  if (Array.isArray(book.pages)) {
    book.pages.forEach((p) => addAsset(p, 'image'));
  }
  if (Array.isArray(book.units)) {
    book.units.forEach((u) => {
      u.files?.forEach((f) => {
        addAsset(f.fileUrl, f.fileType);
        if (Array.isArray(f.pages)) {
          f.pages.forEach((p) => addAsset(p, 'image'));
        }
      });
    });
  }

  const entries = Array.from(assetMap.entries());
  const total = entries.length;
  let cachedCount = 0;
  let totalBytes = 0;

  for (let i = 0; i < total; i++) {
    const [url, isPdf] = entries[i];
    try {
      let existing = await getBlobRecord(url);
      if (existing && existing.blob && existing.blob.size > 0) {
        cachedCount++;
        totalBytes += existing.blob.size;
      } else {
        const blob = await fetchAssetBlob(url, isPdf);
        if (blob && blob.size > 0) {
          existing = {
            url,
            bookId: book.id,
            blob,
            contentType: blob.type || (isPdf ? 'application/pdf' : 'image/jpeg'),
            savedAt: Date.now(),
          };
          await putBlobRecord(existing);
          cachedCount++;
          totalBytes += blob.size;
        }
      }
    } catch {
      // Skip unreachable asset without aborting the entire book save
    }
    if (onProgress) {
      onProgress(i + 1, total);
    }
  }

  const record: SavedOfflineBookRecord = {
    bookId: book.id,
    studentId: studentId || 'student',
    book,
    savedAt: Date.now(),
    totalBytes,
    assetCount: total,
    cachedCount,
  };

  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BOOKS_STORE, 'readwrite');
    tx.objectStore(BOOKS_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return record;
}

export async function getSavedOfflineBooks(studentId?: string): Promise<SavedOfflineBookRecord[]> {
  if (!isBrowserIndexedDbAvailable()) return [];
  try {
    const db = await openVaultDb();
    const all = await new Promise<SavedOfflineBookRecord[]>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE, 'readonly');
      const req = tx.objectStore(BOOKS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as SavedOfflineBookRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    const filtered = studentId
      ? all.filter((r) => !r.studentId || r.studentId === studentId || r.studentId === 'student')
      : all;
    return filtered.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  } catch {
    return [];
  }
}

export async function isBookSavedOffline(bookId: string): Promise<boolean> {
  if (!isBrowserIndexedDbAvailable() || !bookId) return false;
  try {
    const db = await openVaultDb();
    const found = await new Promise<SavedOfflineBookRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(BOOKS_STORE, 'readonly');
      const req = tx.objectStore(BOOKS_STORE).get(bookId);
      req.onsuccess = () => resolve(req.result as SavedOfflineBookRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    return Boolean(found);
  } catch {
    return false;
  }
}

export async function removeSavedOfflineBook(bookId: string): Promise<void> {
  if (!isBrowserIndexedDbAvailable() || !bookId) return;
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([BOOKS_STORE, BLOBS_STORE], 'readwrite');
    tx.objectStore(BOOKS_STORE).delete(bookId);

    const blobStore = tx.objectStore(BLOBS_STORE);
    const index = blobStore.index('by_bookId');
    const cursorReq = index.openCursor(IDBKeyRange.only(bookId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function formatOfflineBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Persist student PDF/page highlights & pencil strokes locally in IndexedDB.
 */
export async function saveDocumentAnnotations(record: DocumentAnnotationsRecord): Promise<void> {
  if (!isBrowserIndexedDbAvailable() || !record.docKey) return;
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(ANNOTATIONS_STORE, 'readwrite');
    tx.objectStore(ANNOTATIONS_STORE).put({
      ...record,
      updatedAt: Date.now(),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Retrieve saved highlights & pencil strokes for a specific book resource.
 */
export async function getDocumentAnnotations(docKey: string): Promise<DocumentAnnotationsRecord | null> {
  if (!isBrowserIndexedDbAvailable() || !docKey) return null;
  try {
    const db = await openVaultDb();
    return await new Promise<DocumentAnnotationsRecord | null>((resolve, reject) => {
      const tx = db.transaction(ANNOTATIONS_STORE, 'readonly');
      const req = tx.objectStore(ANNOTATIONS_STORE).get(docKey);
      req.onsuccess = () => resolve((req.result as DocumentAnnotationsRecord) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

/**
 * Summarize saved highlight/drawing counts per bookId for the student profile "My PDFs" list.
 */
export async function getBookAnnotationSummary(
  studentId?: string
): Promise<Record<string, { strokeCount: number; updatedAt: number }>> {
  if (!isBrowserIndexedDbAvailable()) return {};
  try {
    const db = await openVaultDb();
    const all = await new Promise<DocumentAnnotationsRecord[]>((resolve, reject) => {
      const tx = db.transaction(ANNOTATIONS_STORE, 'readonly');
      const req = tx.objectStore(ANNOTATIONS_STORE).getAll();
      req.onsuccess = () => resolve((req.result as DocumentAnnotationsRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    const summary: Record<string, { strokeCount: number; updatedAt: number }> = {};
    for (const rec of all) {
      if (studentId && rec.studentId && rec.studentId !== studentId && rec.studentId !== 'student') {
        continue;
      }
      const pagesObj = rec.pages || {};
      let count = 0;
      for (const pageStrokes of Object.values(pagesObj)) {
        if (Array.isArray(pageStrokes)) count += pageStrokes.length;
      }
      if (count <= 0) continue;
      const existing = summary[rec.bookId];
      if (!existing) {
        summary[rec.bookId] = { strokeCount: count, updatedAt: rec.updatedAt || 0 };
      } else {
        existing.strokeCount += count;
        existing.updatedAt = Math.max(existing.updatedAt, rec.updatedAt || 0);
      }
    }
    return summary;
  } catch {
    return {};
  }
}

