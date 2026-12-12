'use client';

import { useState, useMemo, useEffect } from 'react';
import { useCollection, useMemoFirebase, useFirestore } from '@/firebase';
import { collection, query, where, getDocs, doc, collectionGroup, limit, getDoc } from 'firebase/firestore';
import type { Course, Teacher, CourseAccess, WatchHistory, CourseRequest } from '@/lib/types';
import { Skeleton } from '@/components/ui/skeleton';
import { CourseCard } from '@/components/CourseCard';
import { Sparkles, Clock, CheckCircle, Hourglass, Layers, BookOpen, AlertCircle, ArrowRight, Library } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export default function StudentCourses({ studentId }: { studentId: string }) {
    const firestore = useFirestore();
    const { t, i18n } = useTranslation();
    const isArabic = i18n.language !== 'en';

    const courseAccessQuery = useMemoFirebase(
        () => {
            if (!firestore || !studentId) return null;
            return collection(firestore, `students/${studentId}/courseAccess`);
        },
        [firestore, studentId]
    );
    const { data: courseAccess, isLoading: isAccessLoading } = useCollection<CourseAccess>(courseAccessQuery);

    const watchHistoryQuery = useMemoFirebase(
        () => {
            if (!firestore || !studentId) return null;
            return collection(firestore, `students/${studentId}/watchHistory`);
        },
        [firestore, studentId]
    );
    const { data: watchHistory, isLoading: isHistoryLoading } = useCollection<WatchHistory>(watchHistoryQuery);

    // Query pending course requests for this student
    const studentRequestsQuery = useMemoFirebase(
        () => {
            if (!firestore || !studentId) return null;
            return collection(firestore, `students/${studentId}/course_requests`);
        },
        [firestore, studentId]
    );
    const { data: cloudRequests, isLoading: isRequestsLoading } = useCollection<CourseRequest>(studentRequestsQuery);

    // Merge cloud requests with local cache for immediate feedback
    const pendingRequests = useMemo(() => {
        const localList: CourseRequest[] = [];
        if (typeof window !== 'undefined') {
            try {
                const stored = localStorage.getItem(`student_local_course_requests_${studentId}`);
                if (stored) {
                    const parsed = JSON.parse(stored);
                    if (Array.isArray(parsed)) localList.push(...parsed);
                }
            } catch (e) {}
        }

        const map = new Map<string, CourseRequest>();
        (cloudRequests || []).forEach(r => map.set(r.id, r));
        localList.forEach(r => {
            if (!map.has(r.id)) map.set(r.id, r);
        });

        const all = Array.from(map.values());
        return all.filter(r => (r.status || 'pending') === 'pending');
    }, [cloudRequests, studentId]);

    const [courses, setCourses] = useState<(Course & { teacher?: Teacher; progress?: number; access?: CourseAccess })[]>([]);
    const [isLoadingCourses, setIsLoadingCourses] = useState(false);

    useEffect(() => {
        if (!firestore) {
            setCourses([]);
            return;
        }

        const accessItems = courseAccess || [];

        // Check if there are local unlocked course accesses
        const localAccessItems: CourseAccess[] = [];
        if (typeof window !== 'undefined') {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith('student_course_access_')) {
                    try {
                        const parsed = JSON.parse(localStorage.getItem(key) || '{}');
                        if (parsed.courseId && !accessItems.some(a => a.courseId === parsed.courseId)) {
                            localAccessItems.push(parsed);
                        }
                    } catch (e) {}
                }
            }
        }

        const combinedAccess = [...accessItems, ...localAccessItems];

        if (combinedAccess.length === 0) {
            setIsLoadingCourses(false);
            setCourses([]);
            return;
        }

        const fetchCourseDetails = async () => {
            setIsLoadingCourses(true);
            const coursePromises = combinedAccess.map(async (access) => {
                try {
                    const courseRef = doc(firestore, 'teachers', access.teacherId, 'courses', access.courseId);
                    const courseSnap = await getDoc(courseRef);
                    
                    if (courseSnap.exists()) {
                        const courseData = { ...courseSnap.data(), id: courseSnap.id } as Course;
                        
                        // Check if views are exhausted (strict 1..3 cap)
                        const rawCourseLimit = Number(access.viewLimit ?? courseData.viewLimit ?? 3);
                        const clampedCourseLimit = Number.isFinite(rawCourseLimit) && rawCourseLimit > 0 ? Math.min(3, Math.max(1, Math.round(rawCourseLimit))) : 3;
                        if (courseData.locked && (access.viewCount || 0) >= clampedCourseLimit) {
                            return null;
                        }
                        
                        const teacherRef = doc(firestore, 'teachers', courseData.teacherId);
                        const teacherSnap = await getDoc(teacherRef);

                        let teacherData: Teacher | undefined = undefined;
                        if (teacherSnap.exists()) {
                            teacherData = { ...teacherSnap.data(), id: teacherSnap.id } as Teacher;
                        }
                        
                        const history = watchHistory?.find(h => h.id === courseData.id);
                        let progress = 0;
                        const totalVideos = courseData.units?.flatMap(u => u.videos).length || courseData.videos?.length || 0;
                        if (history && totalVideos > 0 && history.watchedVideoIds) {
                            progress = (history.watchedVideoIds.length / totalVideos) * 100;
                        }

                        return { ...courseData, teacher: teacherData, progress, access };
                    }
                } catch (e) {
                    console.error("Error fetching course detail: ", e);
                }
                return null;
            });
            const resolvedCourses = (await Promise.all(coursePromises)).filter(
                (c): c is NonNullable<typeof c> => c !== null
            );
            setCourses(resolvedCourses as any);
            setIsLoadingCourses(false);
        };

        fetchCourseDetails();
    }, [courseAccess, watchHistory, firestore]);

    const isLoading = isAccessLoading || isLoadingCourses || isHistoryLoading;

    if (isLoading) {
        return (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <Skeleton className="h-64 rounded-2xl bg-slate-200 dark:bg-[#131C2E]" />
                <Skeleton className="h-64 rounded-2xl bg-slate-200 dark:bg-[#131C2E]" />
            </div>
        );
    }

    const hasAnyContent = courses.length > 0 || pendingRequests.length > 0;

    if (!hasAnyContent) {
        return (
            <div className="text-center py-12 px-4 rounded-3xl border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] backdrop-blur-md space-y-4">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-[#2563EB]/10 border border-[#2563EB]/25 flex items-center justify-center text-[#3B82F6]">
                    <Sparkles className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                    <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        {isArabic ? 'لا توجد مقررات مفعّلة أو طلبات حالياً' : t('No Unlocked Courses or Requests')}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                        {isArabic
                            ? 'استخدم كود تفعيل من أستاذ المادة، أو أرسل طلب انضمام لأي مقرر أو وحدة للبدء في الدراسة.'
                            : t('Use a share code from your professor, or request access to any course or unit to start studying.')}
                    </p>
                </div>
                <Button asChild size="sm" className="bg-[#2563EB] hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-500/20">
                    <Link href="/discover">{isArabic ? 'تصفح الأساتذة والمقررات' : 'Browse Professors & Courses'}</Link>
                </Button>
            </div>
        );
    }

    return (
        <div className="space-y-8">
            {/* 1. Pending Requests Section (طلب قيد المراجعة) */}
            {pendingRequests.length > 0 && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] animate-pulse" />
                            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                <Hourglass className="w-4 h-4 text-[#F59E0B]" />
                                <span>{isArabic ? 'طلبات قيد المراجعة' : 'Pending Requests'}</span>
                            </h3>
                        </div>
                        <Badge variant="outline" className="bg-[#F59E0B]/10 border-[#F59E0B]/30 text-[#D97706] dark:text-[#F59E0B] font-bold text-[11px] px-2.5 py-0.5 tabular-nums">
                            {isArabic ? `${pendingRequests.length} طلب قيد الانتظار` : `${pendingRequests.length} pending`}
                        </Badge>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {pendingRequests.map((req) => (
                            <div 
                                key={req.id}
                                className="p-4 sm:p-5 rounded-2xl border border-[#F59E0B]/30 bg-white dark:bg-[#131C2E] text-slate-900 dark:text-white relative overflow-hidden space-y-3 shadow-md"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="space-y-1">
                                        <Badge className="bg-[#F59E0B]/15 text-[#D97706] dark:text-[#F59E0B] border border-[#F59E0B]/35 text-[10px] font-bold">
                                            ⏳ {isArabic ? 'قيد المراجعة' : 'Pending Review'}
                                        </Badge>
                                        <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white line-clamp-1">
                                            {req.requestType === 'collection' ? (req.collectionTitle || (isArabic ? 'باقة مقررات' : 'Course Collection')) : (req.courseTitle || (isArabic ? 'مقرر دراسي' : 'Course'))}
                                        </h4>
                                    </div>
                                    {req.requestType === 'unit' ? (
                                        <Badge className="bg-[#2563EB]/15 text-[#2563EB] dark:text-[#3B82F6] border border-[#3B82F6]/30 text-[10px] flex items-center gap-1 shrink-0 font-bold">
                                            <Layers className="w-3 h-3" />
                                            {isArabic ? 'طلب وحدة' : 'Unit Request'}
                                        </Badge>
                                    ) : req.requestType === 'collection' ? (
                                        <Badge className="bg-[#F59E0B]/15 text-[#D97706] dark:text-[#F59E0B] border border-[#F59E0B]/30 text-[10px] flex items-center gap-1 shrink-0 font-bold">
                                            <Library className="w-3 h-3" />
                                            {isArabic ? 'باقة مقررات' : 'Collection'}
                                        </Badge>
                                    ) : (
                                        <Badge className="bg-[#2563EB]/15 text-[#2563EB] dark:text-[#3B82F6] border border-[#3B82F6]/30 text-[10px] flex items-center gap-1 shrink-0 font-bold">
                                            <BookOpen className="w-3 h-3" />
                                            {isArabic ? 'الكورس كاملاً' : 'Full Course'}
                                        </Badge>
                                    )}
                                </div>

                                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-[#1E293B] text-xs space-y-1 text-slate-600 dark:text-slate-300">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-slate-500 dark:text-slate-400">{isArabic ? 'نوع الطلب:' : 'Scope:'}</span>
                                        <span className="font-bold text-[#D97706] dark:text-[#F59E0B]">
                                            {req.requestType === 'unit' 
                                                ? (isArabic ? `الوحدة المطلوبة: ${req.unitTitle || (req.unitIndex ? `الوحدة ${req.unitIndex}` : 'وحدة دراسية')}` : `Unit: ${req.unitTitle || (req.unitIndex ? `Unit ${req.unitIndex}` : 'Study Unit')}`)
                                                : req.requestType === 'collection'
                                                ? (isArabic ? `باقة مقررات: ${req.collectionTitle || 'مجموعة تعليمية'}` : `Collection: ${req.collectionTitle || 'Study Bundle'}`)
                                                : (isArabic ? 'الكورس الأكاديمي بالكامل' : 'Full Academic Course')
                                            }
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200 dark:border-[#1E293B]">
                                        <span>{isArabic ? 'الحالة: بانتظار موافقة أستاذ المادة' : 'Status: Awaiting professor approval'}</span>
                                        <span className="text-[#3B82F6] font-mono text-[10px]">{isArabic ? 'متاح كود أو تفعيل' : 'Code or approval'}</span>
                                    </div>
                                </div>

                                {req.requestType === 'collection' && req.collectionId && req.teacherId ? (
                                    <Button asChild size="sm" variant="outline" className="w-full h-8 text-xs font-bold rounded-xl border-[#3B82F6]/40 bg-[#2563EB]/10 hover:bg-[#2563EB]/20 text-[#2563EB] dark:text-blue-200 flex items-center justify-center gap-1.5">
                                        <Link href={`/collections/${req.teacherId}/${req.collectionId}`}>
                                            <span>{isArabic ? 'معاينة صفحة الباقة' : 'View Collection'}</span>
                                            <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                                        </Link>
                                    </Button>
                                ) : req.courseId && req.teacherId ? (
                                    <Button asChild size="sm" variant="outline" className="w-full h-8 text-xs font-bold rounded-xl border-[#F59E0B]/40 bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 text-[#D97706] dark:text-amber-200 flex items-center justify-center gap-1.5">
                                        <Link href={`/courses/${req.teacherId}/${req.courseId}`}>
                                            <span>{isArabic ? 'معاينة صفحة المقرر' : 'View Course'}</span>
                                            <ArrowRight className="w-3 h-3 rtl:rotate-180" />
                                        </Link>
                                    </Button>
                                ) : null}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* 2. Unlocked Courses & Units Section */}
            {courses.length > 0 && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" />
                            <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                                <Sparkles className="w-4 h-4 text-[#3B82F6]" />
                                <span>{isArabic ? 'المقررات والوحدات المفتوحة' : 'Unlocked Courses & Units'}</span>
                            </h3>
                        </div>
                        <Badge variant="outline" className="bg-[#2563EB]/10 border-[#3B82F6]/30 text-[#2563EB] dark:text-[#3B82F6] font-bold text-[11px] px-2.5 py-0.5 tabular-nums">
                            {isArabic ? `${courses.length} مقرر متاح` : `${courses.length} unlocked`}
                        </Badge>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                        {courses.map((course) => {
                            const isFullAccess = course.access?.fullAccess;
                            const hasUnitAccess = course.access?.unlockedUnitIds && course.access.unlockedUnitIds.length > 0;
                            const rawLim = Number(course.access?.viewLimit ?? course.viewLimit ?? 3);
                            const viewLimit = Number.isFinite(rawLim) && rawLim > 0 ? Math.min(3, Math.max(1, Math.round(rawLim))) : 3;
                            const viewCount = course.access?.viewCount || 0;
                            const remainingViews = Math.max(0, viewLimit - viewCount);

                            return (
                                <div key={course.id} className="relative group flex flex-col">
                                    <CourseCard 
                                        course={course} 
                                        teacher={course.teacher || null} 
                                        progress={course.progress || 0} 
                                    />
                                    
                                    {/* Overlay Status Bar */}
                                    <div className="mt-2 p-2.5 rounded-xl bg-[#131C2E] border border-[#1E293B] text-xs flex items-center justify-between text-slate-200">
                                        <div className="flex items-center gap-1.5">
                                            {isFullAccess ? (
                                                <Badge className="bg-blue-500/20 text-blue-300 border border-blue-500/40 text-[10px] font-bold">
                                                    🔓 مفتوح بالكامل
                                                </Badge>
                                            ) : hasUnitAccess ? (
                                                <Badge className="bg-blue-500/20 text-blue-300 border border-blue-500/40 text-[10px] font-bold flex items-center gap-1">
                                                    <Layers className="w-3 h-3" />
                                                    وحدات مفعّلة ({course.access?.unlockedUnitIds?.length || 1})
                                                </Badge>
                                            ) : (
                                                <Badge className="bg-slate-800 text-slate-300 text-[10px]">
                                                    متاح
                                                </Badge>
                                            )}
                                        </div>

                                        <span className="font-mono text-[11px] text-[#F59E0B] font-bold tabular-nums">
                                            المشاهدات: {remainingViews} من {viewLimit}
                                        </span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
}
