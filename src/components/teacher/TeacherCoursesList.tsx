'use client';
import { useState, useMemo, useEffect } from 'react';
import { collection, query } from 'firebase/firestore';
import { useFirestore, useCollection, useMemoFirebase } from '@/firebase';
import type { Course, Teacher } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { CourseCard } from '@/components/CourseCard';
import { BookOpen, Search, ArrowUpDown, Filter, LayoutGrid, List } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

const VIEW_STORAGE_KEY = 'mol5saty_teacher_courses_view';

export default function TeacherCoursesList({ teacher }: { teacher: Teacher }) {
  const { t, i18n } = useTranslation();
  const isArabic = i18n.language !== 'en';
  const firestore = useFirestore();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGrade, setSelectedGrade] = useState('all');
  const [selectedAccess, setSelectedAccess] = useState<'all' | 'free' | 'locked'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'views' | 'title'>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_STORAGE_KEY);
      if (saved === 'grid' || saved === 'list') {
        setViewMode(saved);
      }
    } catch {}
  }, []);

  const handleViewModeChange = (mode: 'grid' | 'list') => {
    setViewMode(mode);
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, mode);
    } catch {}
  };

  const coursesQuery = useMemoFirebase(() => {
    if (!firestore || !teacher.id) return null;
    return query(collection(firestore, 'teachers', teacher.id, 'courses'));
  }, [firestore, teacher.id]);
  const { data: courses, isLoading: areCoursesLoading } = useCollection<Course>(coursesQuery);

  const availableGrades = useMemo(() => {
    if (!courses) return [];
    const grades = new Set<string>();
    courses.forEach(c => {
      if (c.grade) grades.add(c.grade);
      else if (Array.isArray(c.grades)) c.grades.forEach(g => grades.add(g));
    });
    return Array.from(grades);
  }, [courses]);

  const filteredAndSortedCourses = useMemo(() => {
    if (!courses) return [];

    let result = courses.filter(c => {
      const matchesSearch = !searchQuery.trim() || 
        c.title?.toLowerCase().includes(searchQuery.toLowerCase()) || 
        c.description?.toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchesGrade = selectedGrade === 'all' || c.grade === selectedGrade || (Array.isArray(c.grades) && c.grades.includes(selectedGrade));

      const matchesAccess = selectedAccess === 'all' || 
        (selectedAccess === 'free' && !c.locked) || 
        (selectedAccess === 'locked' && c.locked);

      return matchesSearch && matchesGrade && matchesAccess;
    });

    result.sort((a, b) => {
      if (sortBy === 'views') {
        return (b.viewsCount ?? b.viewCount ?? 0) - (a.viewsCount ?? a.viewCount ?? 0);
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
  }, [courses, searchQuery, selectedGrade, selectedAccess, sortBy]);

  if (areCoursesLoading) {
    return (
        <div className="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-5">
            <Skeleton className="h-72 sm:h-88 w-full rounded-2xl" />
            <Skeleton className="h-72 sm:h-88 w-full rounded-2xl" />
            <Skeleton className="h-72 sm:h-88 w-full rounded-2xl" />
            <Skeleton className="h-72 sm:h-88 w-full rounded-2xl" />
        </div>
    )
  }
  
  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Filtering, Sorting & Layout Switcher Bar */}
      <div className="p-3 sm:p-4 rounded-2xl bg-slate-50 dark:bg-[#0F172A]/80 border border-slate-200 dark:border-[#1E293B] flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        {/* Search */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute start-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isArabic ? 'بحث في محاضرات وكورسات الدكتور...' : 'Search courses and lectures...'}
            className="h-10 ps-9 rounded-xl bg-white dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white text-xs"
          />
        </div>

        {/* Filter Controls + View Switcher */}
        <div className="flex items-center gap-2 flex-wrap justify-between sm:justify-end">
          <div className="flex items-center gap-2 flex-wrap">
            {availableGrades.length > 0 && (
              <Select value={selectedGrade} onValueChange={setSelectedGrade}>
                <SelectTrigger className="h-10 w-[130px] text-xs rounded-xl bg-white dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white">
                  <Filter className="w-3.5 h-3.5 me-1 text-[#F59E0B]" />
                  <SelectValue placeholder="الفرقة" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">كل الفرق</SelectItem>
                  {availableGrades.map(g => (
                    <SelectItem key={g} value={g}>{g}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}

            <Select value={selectedAccess} onValueChange={(v: any) => setSelectedAccess(v)}>
              <SelectTrigger className="h-10 w-[118px] text-xs rounded-xl bg-white dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white">
                <SelectValue placeholder="الحالة" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">الكل</SelectItem>
                <SelectItem value="free">مفتوح مجاني</SelectItem>
                <SelectItem value="locked">محمي بكود</SelectItem>
              </SelectContent>
            </Select>

            <Select value={sortBy} onValueChange={(v: any) => setSortBy(v)}>
              <SelectTrigger className="h-10 w-[128px] text-xs rounded-xl bg-white dark:bg-[#090D16] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-white">
                <ArrowUpDown className="w-3.5 h-3.5 me-1 text-[#3B82F6]" />
                <SelectValue placeholder="الترتيب" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">الأحدث نشرًا</SelectItem>
                <SelectItem value="views">الأكثر مشاهدة</SelectItem>
                <SelectItem value="title">الاسم أ-ي</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Layout View Mode Switcher (Tiles / Squares vs Rows / List) */}
          <div
            role="group"
            aria-label={isArabic ? 'طريقة عرض الكورسات' : 'Course layout view'}
            className="inline-flex items-center p-1 rounded-xl bg-slate-200/80 dark:bg-[#090D16] border border-slate-300/70 dark:border-[#1E293B] shrink-0"
          >
            <button
              type="button"
              onClick={() => handleViewModeChange('grid')}
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                viewMode === 'grid'
                  ? "bg-[#2563EB] text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              )}
              title={isArabic ? 'عرض شبكي (مربعات بجانب بعضها)' : 'Tiles / Grid view'}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{isArabic ? 'مربعات' : 'Tiles'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('list')}
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                viewMode === 'list'
                  ? "bg-[#2563EB] text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              )}
              title={isArabic ? 'عرض كصفوف أفقية واسعة' : 'List / Rows view'}
            >
              <List className="w-3.5 h-3.5" />
              <span>{isArabic ? 'قائمة' : 'List'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Courses Grid or List */}
      <div
        className={cn(
          viewMode === 'grid'
            ? "grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-5"
            : "grid grid-cols-1 xl:grid-cols-2 gap-4"
        )}
      >
          {filteredAndSortedCourses.length > 0 ? (
              filteredAndSortedCourses.map(course => (
                <CourseCard key={course.id} course={course} teacher={teacher} layout={viewMode} />
              ))
          ) : (
              <div className="col-span-full min-h-[280px] flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-[#1E293B] bg-slate-50/70 dark:bg-[#0F172A]/60 rounded-3xl p-8 text-center">
                  <BookOpen className="w-16 h-16 text-slate-400 dark:text-slate-600 mb-3" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">لم يتم العثور على كورسات مطابقة</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">جرّب تغيير كلمات البحث أو خيارات الفلترة أعلاه.</p>
              </div>
          )}
      </div>
    </div>
  );
}
