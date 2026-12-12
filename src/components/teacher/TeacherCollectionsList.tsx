'use client';
import { useState, useMemo } from 'react';
import { useCollection, useFirestore, useMemoFirebase } from '@/firebase';
import { collection, query } from 'firebase/firestore';
import type { CourseCollection } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { CollectionCard } from '@/components/CollectionCard';
import { Library, Search, ArrowUpDown, Layers, Sparkles } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTranslation } from 'react-i18next';

export default function TeacherCollectionsList({ teacherId }: { teacherId: string }) {
  const { t } = useTranslation();
  const firestore = useFirestore();
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'coursesCount' | 'title'>('newest');

  const collectionsQuery = useMemoFirebase(() => {
    if (!firestore || !teacherId) return null;
    return query(collection(firestore, 'teachers', teacherId, 'courseCollections'));
  }, [firestore, teacherId]);

  const { data: collections, isLoading: areCollectionsLoading } = useCollection<CourseCollection>(collectionsQuery);

  const filteredAndSortedCollections = useMemo(() => {
    if (!collections) return [];

    let result = collections.filter(c => {
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      const titleMatch = (c.title || '').toLowerCase().includes(q);
      const descMatch = (c.description || '').toLowerCase().includes(q);
      return titleMatch || descMatch;
    });

    result.sort((a, b) => {
      if (sortBy === 'coursesCount') {
        return (b.courseIds?.length || 0) - (a.courseIds?.length || 0);
      }
      if (sortBy === 'title') {
        return (a.title || '').localeCompare(b.title || '');
      }
      // default: newest
      const aTime = a.createdAt ? (typeof a.createdAt === 'string' ? new Date(a.createdAt).getTime() : (a.createdAt as any).seconds * 1000) : 0;
      const bTime = b.createdAt ? (typeof b.createdAt === 'string' ? new Date(b.createdAt).getTime() : (b.createdAt as any).seconds * 1000) : 0;
      return bTime - aTime;
    });

    return result;
  }, [collections, searchQuery, sortBy]);

  if (areCollectionsLoading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-5">
        <Skeleton className="h-72 sm:h-80 w-full rounded-2xl" />
        <Skeleton className="h-72 sm:h-80 w-full rounded-2xl" />
        <Skeleton className="h-72 sm:h-80 w-full rounded-2xl" />
        <Skeleton className="h-72 sm:h-80 w-full rounded-2xl" />
      </div>
    );
  }
  
  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Filtering and Sorting Bar */}
      <div className="p-3 sm:p-4 rounded-2xl bg-slate-50 dark:bg-[#0F172A]/80 border border-slate-200 dark:border-[#1E293B] flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث في سلاسل ومجموعات الدكتور..."
            className="h-10 ps-9 rounded-xl bg-white dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs"
          />
        </div>

        {/* Sorting & Counter */}
        <div className="flex items-center gap-2 flex-wrap justify-between md:justify-end">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#2563EB]/10 dark:bg-[#2563EB]/15 text-[#2563EB] dark:text-[#3B82F6] text-xs font-bold border border-[#2563EB]/25 tabular-nums">
            <Layers className="w-3.5 h-3.5" />
            <span>{filteredAndSortedCollections.length} مجموعة</span>
          </div>

          <Select value={sortBy} onValueChange={(val: any) => setSortBy(val)}>
            <SelectTrigger className="h-10 w-[160px] text-xs rounded-xl bg-white dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white">
              <ArrowUpDown className="w-3.5 h-3.5 me-1 text-[#F59E0B]" />
              <SelectValue placeholder="الترتيب حسب" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest">الأحدث إضافة</SelectItem>
              <SelectItem value="coursesCount">الأكثر كورسات</SelectItem>
              <SelectItem value="title">الأبجدي (أ - ي)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Grid of collections */}
      {filteredAndSortedCollections.length > 0 ? (
        <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-5">
          {filteredAndSortedCollections.map(collection => (
            <CollectionCard key={collection.id} collection={collection} />
          ))}
        </div>
      ) : (
        <div className="col-span-full min-h-[300px] flex flex-col items-center justify-center p-8 border-2 border-dashed border-slate-300 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0F172A]/60 rounded-3xl text-center">
          <Library className="w-16 h-16 text-slate-400 dark:text-slate-600 mb-3" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">لا توجد مجموعات مطابقة</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm">
            {searchQuery ? 'لم يتم العثور على سلاسل تناسب البحث المحدد.' : 'لم يقم الدكتور بنشر أي مجموعات أو سلاسل محاضرات بعد.'}
          </p>
        </div>
      )}
    </div>
  );
}
