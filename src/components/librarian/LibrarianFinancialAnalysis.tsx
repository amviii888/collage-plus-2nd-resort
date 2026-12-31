'use client';

import { useState, useMemo } from 'react';
import {
  TrendingUp,
  DollarSign,
  Clock,
  XCircle,
  BookOpen,
  Award,
  Calendar,
  Users,
  CheckCircle2,
  BarChart3,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import type { LibraryBook, LibraryRequest } from '@/lib/library-types';

type DateRangePreset = '7d' | 'this_week' | '30d' | 'this_month' | 'all' | 'custom';
type LedgerFilter = 'granted' | 'pending' | 'rejected' | 'all';

interface LibrarianFinancialAnalysisProps {
  books: LibraryBook[];
  requests: LibraryRequest[];
}

function parseFirestoreDate(value: any): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function') {
      try {
        const d = value.toDate();
        return d instanceof Date && !isNaN(d.getTime()) ? d : null;
      } catch {
        return null;
      }
    }
    if (typeof value.seconds === 'number') {
      return new Date(value.seconds * 1000);
    }
    if (typeof value._seconds === 'number') {
      return new Date(value._seconds * 1000);
    }
  }
  return null;
}

function resolveRequestDate(req: LibraryRequest): Date {
  // For completed/rejected requests, prefer resolvedAt so income lands on the date the librarian accepted it
  if (req.status === 'granted' || req.status === 'rejected') {
    const resolved = parseFirestoreDate(req.resolvedAt);
    if (resolved) return resolved;
  }
  const created = parseFirestoreDate(req.createdAt);
  if (created) return created;
  return new Date();
}

function toInputDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function LibrarianFinancialAnalysis({
  books,
  requests,
}: LibrarianFinancialAnalysisProps) {
  const [preset, setPreset] = useState<DateRangePreset>('30d');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toInputDateString(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => toInputDateString(new Date()));
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('granted');

  // Map bookId -> LibraryBook for fast author/category/price lookup
  const bookById = useMemo(() => {
    const map = new Map<string, LibraryBook>();
    books.forEach((b) => map.set(b.id, b));
    return map;
  }, [books]);

  // Compute active date boundaries
  const dateBounds = useMemo(() => {
    const now = new Date();
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (preset === 'all') {
      return { start: null as Date | null, end: null as Date | null };
    }

    if (preset === '7d') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
      return { start, end: endOfToday };
    }

    if (preset === 'this_week') {
      // Arabic academic week starts Saturday (day 6)
      const dayOfWeek = now.getDay(); // 0=Sun ... 6=Sat
      const daysSinceSaturday = (dayOfWeek + 1) % 7;
      const start = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - daysSinceSaturday,
        0,
        0,
        0,
        0
      );
      return { start, end: endOfToday };
    }

    if (preset === '30d') {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
      return { start, end: endOfToday };
    }

    if (preset === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return { start, end: endOfToday };
    }

    // Custom period
    const start = customStart ? new Date(`${customStart}T00:00:00`) : null;
    const end = customEnd ? new Date(`${customEnd}T23:59:59.999`) : null;
    return {
      start: start && !isNaN(start.getTime()) ? start : null,
      end: end && !isNaN(end.getTime()) ? end : null,
    };
  }, [preset, customStart, customEnd]);

  // Enrich and filter requests locally for the chosen period
  const enrichedRequests = useMemo(() => {
    return requests
      .map((req) => {
        const matchedBook = bookById.get(req.bookId);
        const price =
          typeof req.bookPrice === 'number' && !isNaN(req.bookPrice)
            ? req.bookPrice
            : matchedBook?.price || 0;
        const date = resolveRequestDate(req);
        return {
          ...req,
          effectivePrice: Math.max(0, price),
          effectiveDate: date,
          bookAuthor: matchedBook?.author?.trim() || 'غير محدد',
          bookCategory: matchedBook?.category?.trim() || 'عام',
          effectiveTitle: req.bookTitle || matchedBook?.title || 'كتاب غير معروف',
        };
      })
      .filter((item) => {
        if (dateBounds.start && item.effectiveDate < dateBounds.start) return false;
        if (dateBounds.end && item.effectiveDate > dateBounds.end) return false;
        return true;
      })
      .sort((a, b) => b.effectiveDate.getTime() - a.effectiveDate.getTime());
  }, [requests, bookById, dateBounds]);

  // Core Financial Metrics
  const analytics = useMemo(() => {
    const granted = enrichedRequests.filter((r) => r.status === 'granted');
    const pending = enrichedRequests.filter((r) => r.status === 'pending');
    const rejected = enrichedRequests.filter((r) => r.status === 'rejected');

    const realizedIncome = granted.reduce((sum, r) => sum + r.effectivePrice, 0);
    const potentialIncome = pending.reduce((sum, r) => sum + r.effectivePrice, 0);
    const rejectedValue = rejected.reduce((sum, r) => sum + r.effectivePrice, 0);

    const avgOrderValue = granted.length > 0 ? realizedIncome / granted.length : 0;
    const totalDecided = granted.length + rejected.length;
    const acceptanceRate = totalDecided > 0 ? Math.round((granted.length / totalDecided) * 100) : 0;
    const uniqueStudents = new Set(granted.map((r) => r.studentId || r.studentPhone || r.studentName)).size;

    // Top Selling Books (by granted sales)
    const bookStatsMap = new Map<
      string,
      {
        bookId: string;
        title: string;
        author: string;
        category: string;
        salesCount: number;
        revenue: number;
        pendingCount: number;
      }
    >();

    enrichedRequests.forEach((r) => {
      const key = r.bookId || r.effectiveTitle;
      const existing = bookStatsMap.get(key) || {
        bookId: key,
        title: r.effectiveTitle,
        author: r.bookAuthor,
        category: r.bookCategory,
        salesCount: 0,
        revenue: 0,
        pendingCount: 0,
      };
      if (r.status === 'granted') {
        existing.salesCount += 1;
        existing.revenue += r.effectivePrice;
      } else if (r.status === 'pending') {
        existing.pendingCount += 1;
      }
      bookStatsMap.set(key, existing);
    });

    const topBooks = Array.from(bookStatsMap.values())
      .filter((b) => b.salesCount > 0)
      .sort((a, b) => b.revenue - a.revenue || b.salesCount - a.salesCount);

    // Top Selling Authors (by granted sales)
    const authorStatsMap = new Map<
      string,
      {
        author: string;
        salesCount: number;
        revenue: number;
        bookIds: Set<string>;
      }
    >();

    granted.forEach((r) => {
      const key = r.bookAuthor || 'غير محدد';
      const existing = authorStatsMap.get(key) || {
        author: key,
        salesCount: 0,
        revenue: 0,
        bookIds: new Set<string>(),
      };
      existing.salesCount += 1;
      existing.revenue += r.effectivePrice;
      existing.bookIds.add(r.bookId || r.effectiveTitle);
      authorStatsMap.set(key, existing);
    });

    const topAuthors = Array.from(authorStatsMap.values())
      .map((a) => ({
        author: a.author,
        salesCount: a.salesCount,
        revenue: a.revenue,
        booksCount: a.bookIds.size,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.salesCount - a.salesCount);

    // Revenue Trend Buckets (Daily for short periods, Monthly for 'all' or > 45 days)
    const rangeDays =
      dateBounds.start && dateBounds.end
        ? Math.max(1, Math.ceil((dateBounds.end.getTime() - dateBounds.start.getTime()) / 86_400_000))
        : 90;
    const useMonthly = preset === 'all' || rangeDays > 45;

    const bucketsMap = new Map<string, { label: string; revenue: number; count: number; sortKey: string }>();

    if (!useMonthly && dateBounds.start && dateBounds.end) {
      // Pre-fill days so chart has continuous timeline
      const cursor = new Date(dateBounds.start);
      cursor.setHours(0, 0, 0, 0);
      const endDay = new Date(dateBounds.end);
      endDay.setHours(0, 0, 0, 0);
      let safety = 0;
      while (cursor <= endDay && safety < 46) {
        const key = toInputDateString(cursor);
        bucketsMap.set(key, {
          label: `${cursor.getDate()}/${cursor.getMonth() + 1}`,
          revenue: 0,
          count: 0,
          sortKey: key,
        });
        cursor.setDate(cursor.getDate() + 1);
        safety++;
      }
    }

    granted.forEach((r) => {
      const d = r.effectiveDate;
      const key = useMonthly
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
        : toInputDateString(d);
      const label = useMonthly
        ? d.toLocaleDateString('ar-EG', { month: 'short', year: '2-digit' })
        : `${d.getDate()}/${d.getMonth() + 1}`;

      const prev = bucketsMap.get(key) || { label, revenue: 0, count: 0, sortKey: key };
      prev.revenue += r.effectivePrice;
      prev.count += 1;
      bucketsMap.set(key, prev);
    });

    const trendBuckets = Array.from(bucketsMap.values()).sort((a, b) =>
      a.sortKey.localeCompare(b.sortKey)
    );
    const maxBucketRevenue = Math.max(1, ...trendBuckets.map((b) => b.revenue));

    return {
      granted,
      pending,
      rejected,
      realizedIncome,
      potentialIncome,
      rejectedValue,
      avgOrderValue,
      acceptanceRate,
      uniqueStudents,
      topBooks,
      topAuthors,
      trendBuckets,
      maxBucketRevenue,
    };
  }, [enrichedRequests, dateBounds, preset]);

  const ledgerRows = useMemo(() => {
    if (ledgerFilter === 'all') return enrichedRequests;
    return enrichedRequests.filter((r) => r.status === ledgerFilter);
  }, [enrichedRequests, ledgerFilter]);

  const presetButtons: { id: DateRangePreset; label: string }[] = [
    { id: '7d', label: 'آخر 7 أيام' },
    { id: 'this_week', label: 'هذا الأسبوع' },
    { id: '30d', label: 'آخر 30 يوماً' },
    { id: 'this_month', label: 'هذا الشهر' },
    { id: 'all', label: 'الكل' },
    { id: 'custom', label: 'فترة مخصصة' },
  ];

  return (
    <div className="space-y-6 pt-2 text-right">
      {/* Date Filter Bar */}
      <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-4 sm:p-5 rounded-3xl shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-slate-950 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#2563EB] dark:text-[#3B82F6]" />
              <span>التحليل المالي ومبيعات المكتبة</span>
            </h2>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
              يُحتسب الدخل فور قبول طلب الطالب — تحليلات فورية محلية بناءً على سجل الطلبات والأسعار.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-[#131C2E] p-1 rounded-xl border border-slate-200 dark:border-[#1E293B]">
            {presetButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setPreset(btn.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                  preset === btn.id
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {preset === 'custom' && (
          <div className="pt-3 border-t border-slate-200 dark:border-[#1E293B] flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              <Calendar className="w-4 h-4 text-[#2563EB]" />
              <span>من تاريخ:</span>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs font-mono"
              />
            </div>
            <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
              <span>إلى تاريخ:</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#090D16] border border-slate-300 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs font-mono"
              />
            </div>
          </div>
        )}
      </Card>

      {/* 4 Financial KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">الدخل المحقق (المقبول)</span>
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
            {formatMoney(analytics.realizedIncome)}{' '}
            <span className="text-xs font-bold">EGP</span>
          </div>
          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400 tabular-nums">
            {analytics.granted.length} عملية بيع مكتملة
          </div>
        </Card>

        <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">الدخل المحتمل (معلق)</span>
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            {formatMoney(analytics.potentialIncome)}{' '}
            <span className="text-xs font-bold">EGP</span>
          </div>
          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400 tabular-nums">
            {analytics.pending.length} طلب بانتظار المراجعة
          </div>
        </Card>

        <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">قيمة الطلبات المرفوضة</span>
            <div className="p-2 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
              <XCircle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-rose-700 dark:text-rose-400 font-mono tabular-nums">
            {formatMoney(analytics.rejectedValue)}{' '}
            <span className="text-xs font-bold">EGP</span>
          </div>
          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400 tabular-nums">
            {analytics.rejected.length} طلب مرفوض · نسبة القبول {analytics.acceptanceRate}%
          </div>
        </Card>

        <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-400">متوسط قيمة الطلب</span>
            <div className="p-2 rounded-xl bg-blue-500/15 text-blue-600 dark:text-blue-400">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-950 dark:text-white font-mono tabular-nums">
            {formatMoney(analytics.avgOrderValue)}{' '}
            <span className="text-xs font-bold">EGP</span>
          </div>
          <div className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1 tabular-nums">
            <Users className="w-3.5 h-3.5 text-[#3B82F6]" />
            <span>{analytics.uniqueStudents} طالب مشتري في الفترة</span>
          </div>
        </Card>
      </div>

      {/* Revenue Timeline Chart */}
      <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-black text-slate-950 dark:text-white">
              تطور الدخل المحقق خلال الفترة
            </h3>
            <p className="text-[11px] text-slate-500">
              توزيع المبيعات المقبولة (EGP) عبر الأيام أو الشهور
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            الإجمالي: {formatMoney(analytics.realizedIncome)} EGP
          </span>
        </div>

        {analytics.granted.length === 0 || analytics.trendBuckets.length === 0 ? (
          <div className="py-12 text-center rounded-2xl border border-dashed border-slate-200 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#090D16]">
            <BarChart3 className="w-8 h-8 text-slate-400 mx-auto mb-2" />
            <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
              لا توجد مبيعات مقبولة في الفترة المختارة بعد.
            </p>
          </div>
        ) : (
          <div className="w-full overflow-x-auto pb-2">
            <div className="min-w-[420px] h-48 flex items-end gap-1.5 sm:gap-2 pt-6 px-2 border-b border-slate-200 dark:border-[#1E293B]">
              {analytics.trendBuckets.map((bucket) => {
                const heightPct = Math.max(
                  bucket.revenue > 0 ? 8 : 2,
                  Math.round((bucket.revenue / analytics.maxBucketRevenue) * 100)
                );
                return (
                  <div
                    key={bucket.sortKey}
                    className="flex-1 min-w-[20px] h-full flex flex-col items-center justify-end group relative"
                  >
                    {bucket.revenue > 0 && (
                      <div className="mb-1 text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap tabular-nums">
                        {formatMoney(bucket.revenue)}
                      </div>
                    )}
                    <div
                      style={{ height: `${heightPct}%` }}
                      title={`${bucket.label}: ${formatMoney(bucket.revenue)} EGP (${bucket.count} مبيعة)`}
                      className={`w-full max-w-[34px] rounded-t-lg transition-all ${
                        bucket.revenue > 0
                          ? 'bg-gradient-to-t from-[#2563EB] to-[#3B82F6] group-hover:from-emerald-600 group-hover:to-emerald-400'
                          : 'bg-slate-200 dark:bg-[#131C2E]'
                      }`}
                    />
                    <span className="mt-1.5 text-[9px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-full tabular-nums">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      {/* Top Selling Books & Top Selling Authors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Top Selling Books */}
        <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E293B] pb-3">
            <h3 className="text-sm font-black text-slate-950 dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#2563EB]" />
              <span>الكتب الأكثر مبيعاً</span>
            </h3>
            <span className="text-[11px] font-bold text-slate-500 tabular-nums">
              {analytics.topBooks.length} كتاب مباع
            </span>
          </div>

          {analytics.topBooks.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 font-bold">
              ستظهر هنا الكتب الأكثر مبيعاً فور قبول طلبات الطلاب.
            </div>
          ) : (
            <div className="space-y-3">
              {analytics.topBooks.slice(0, 8).map((item, idx) => {
                const pct =
                  analytics.realizedIncome > 0
                    ? Math.round((item.revenue / analytics.realizedIncome) * 100)
                    : 0;
                return (
                  <div key={item.bookId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-300 font-mono font-black text-[10px] flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 dark:text-white truncate">
                            {item.title}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {item.author} · {item.category}
                          </div>
                        </div>
                      </div>
                      <div className="text-left shrink-0 font-mono tabular-nums">
                        <div className="font-black text-emerald-700 dark:text-emerald-400">
                          {formatMoney(item.revenue)} EGP
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {item.salesCount} مبيعة ({pct}%)
                        </div>
                      </div>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#131C2E] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#2563EB]"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        {/* Top Selling Authors */}
        <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E293B] pb-3">
            <h3 className="text-sm font-black text-slate-950 dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-[#F59E0B]" />
              <span>المؤلفون الأكثر مبيعاً</span>
            </h3>
            <span className="text-[11px] font-bold text-slate-500 tabular-nums">
              {analytics.topAuthors.length} مؤلف
            </span>
          </div>

          {analytics.topAuthors.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 font-bold">
              سيظهر هنا ترتيب المؤلفين الأعلى مبيعاً في الفترة المختارة.
            </div>
          ) : (
            <div className="space-y-3">
              {analytics.topAuthors.slice(0, 8).map((item, idx) => {
                const pct =
                  analytics.realizedIncome > 0
                    ? Math.round((item.revenue / analytics.realizedIncome) * 100)
                    : 0;
                return (
                  <div key={item.author} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono font-black text-[10px] flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 dark:text-white truncate">
                            {item.author}
                          </div>
                          <div className="text-[10px] text-slate-500 tabular-nums">
                            {item.booksCount} كتاب مباع · {item.salesCount} عملية بيع
                          </div>
                        </div>
                      </div>
                      <div className="text-left shrink-0 font-mono tabular-nums">
                        <div className="font-black text-amber-700 dark:text-amber-400">
                          {formatMoney(item.revenue)} EGP
                        </div>
                        <div className="text-[10px] text-slate-500">{pct}% من الإجمالي</div>
                      </div>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-[#131C2E] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#F59E0B]"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Transactions Ledger */}
      <Card className="bg-white dark:bg-[#0F172A] border-slate-300 dark:border-[#1E293B] p-5 rounded-3xl shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#1E293B] pb-3">
          <div>
            <h3 className="text-sm font-black text-slate-950 dark:text-white">
              سجل المعاملات والطلبات في الفترة ({ledgerRows.length})
            </h3>
          </div>
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#131C2E] p-1 rounded-xl border border-slate-200 dark:border-[#1E293B] text-[11px] font-bold">
            {[
              { id: 'granted', label: `مقبول (${analytics.granted.length})` },
              { id: 'pending', label: `معلق (${analytics.pending.length})` },
              { id: 'rejected', label: `مرفوض (${analytics.rejected.length})` },
              { id: 'all', label: `الكل (${enrichedRequests.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLedgerFilter(tab.id as LedgerFilter)}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer tabular-nums ${
                  ledgerFilter === tab.id
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {ledgerRows.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 font-bold">
            لا توجد معاملات مطابقة لهذا الفلتر في الفترة المختارة.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1E293B] text-slate-500 text-[11px]">
                  <th className="py-2.5 px-2 font-bold">الطالب</th>
                  <th className="py-2.5 px-2 font-bold">الكتاب</th>
                  <th className="py-2.5 px-2 font-bold">المؤلف</th>
                  <th className="py-2.5 px-2 font-bold">التاريخ</th>
                  <th className="py-2.5 px-2 font-bold">الحالة</th>
                  <th className="py-2.5 px-2 font-bold text-left">القيمة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E293B]/70">
                {ledgerRows.slice(0, 50).map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-[#131C2E]/60 transition-colors">
                    <td className="py-2.5 px-2 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      {row.studentName || 'طالب'}
                    </td>
                    <td className="py-2.5 px-2 font-bold text-slate-800 dark:text-slate-200 max-w-[220px] truncate">
                      {row.effectiveTitle}
                    </td>
                    <td className="py-2.5 px-2 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {row.bookAuthor}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                      {row.effectiveDate.toLocaleDateString('ar-EG')}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap font-bold text-[11px]">
                      {row.status === 'granted' ? (
                        <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>مكتمل</span>
                        </span>
                      ) : row.status === 'pending' ? (
                        <span className="text-amber-700 dark:text-amber-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>معلق</span>
                        </span>
                      ) : (
                        <span className="text-rose-700 dark:text-rose-400 flex items-center gap-1">
                          <XCircle className="w-3.5 h-3.5" />
                          <span>مرفوض</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-left font-mono font-black text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                      {formatMoney(row.effectivePrice)} EGP
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
