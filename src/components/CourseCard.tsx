
'use client';

import { useMemo, useState, useEffect, memo } from 'react';
import Image from 'next/image';
import { Lock, PlayCircle, Star, Eye, CheckCircle, Layers } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import type { Course, Teacher } from '@/lib/types';
import { useUser, useDoc, useMemoFirebase, useFirestore } from '@/firebase';
import { doc } from 'firebase/firestore';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { Progress } from './ui/progress';
import { getGlowClass } from '@/lib/subjects';
import { useTranslation } from 'react-i18next';

interface CourseCardProps {
  course: Course;
  teacher: Teacher | null;
  progress?: number;
  layout?: 'grid' | 'list';
}

const CourseCardComponent = ({ course, teacher, progress, layout = 'grid' }: CourseCardProps) => {
  const { user } = useUser();
  const { t } = useTranslation();
  const firestore = useFirestore();
  const [accessTick, setAccessTick] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onRefresh = () => setAccessTick((v) => v + 1);
    window.addEventListener('course_access_updated', onRefresh);
    return () => window.removeEventListener('course_access_updated', onRefresh);
  }, []);

  const isOwner = user && !user.isAnonymous && user.uid === course.teacherId;

  const activeStudentId = typeof window !== 'undefined' ? (localStorage.getItem('viewingStudentId') || user?.uid) : user?.uid;

  const accessRef = useMemoFirebase(() => {
    const targetUid = activeStudentId || user?.uid;
    if (!firestore || !targetUid) return null;
    return doc(firestore, `students/${targetUid}/courseAccess`, course.id);
  }, [firestore, user?.uid, activeStudentId, course.id]);

  const { data: courseAccessDoc } = useDoc(accessRef);

  // Also check local cache for immediate feedback
  const localAccess = useMemo(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem(`student_course_access_${course.id}`);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }, [course.id, accessTick]);

  const effectiveAccess = courseAccessDoc || localAccess;

  const viewLimitInfo = useMemo(() => {
    if (!course.locked || isOwner) return null;
    const rawLimit = Number(effectiveAccess?.viewLimit ?? course.viewLimit ?? 3);
    const viewLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(3, Math.max(1, Math.round(rawLimit))) : 3;
    const usedViews = Number(effectiveAccess?.viewCount ?? 0);
    const hasUnlockedRecord = Boolean(
      effectiveAccess && (
        effectiveAccess.fullAccess ||
        effectiveAccess.granted ||
        (Array.isArray(effectiveAccess.unlockedUnitIds) && effectiveAccess.unlockedUnitIds.length > 0)
      )
    );
    const remainingViews = Math.max(0, viewLimit - usedViews);
    return { viewLimit, remainingViews, hasUnlockedRecord };
  }, [course.locked, course.viewLimit, isOwner, effectiveAccess]);

  const hasAccess = useMemo(() => {
    if (isOwner || !course.locked) return true;
    if (effectiveAccess) {
      const rawLimit = Number(effectiveAccess.viewLimit ?? course.viewLimit ?? 3);
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(3, Math.max(1, Math.round(rawLimit))) : 3;
      if ((effectiveAccess.viewCount ?? 0) >= limit) return false;
      if (effectiveAccess.fullAccess) return true;
      if (effectiveAccess.unlockedUnitIds && effectiveAccess.unlockedUnitIds.length > 0) return true;
      return (effectiveAccess.viewCount ?? 0) < limit;
    }
    return false;
  }, [isOwner, course.locked, course.viewLimit, effectiveAccess]);

  const hasOnlyUnitAccess = useMemo(() => {
    if (isOwner || !course.locked) return false;
    return !!(effectiveAccess && !effectiveAccess.fullAccess && effectiveAccess.unlockedUnitIds && effectiveAccess.unlockedUnitIds.length > 0);
  }, [isOwner, course.locked, effectiveAccess]);

  const isLockedForUser = course.locked && !hasAccess;
  const isCompleted = progress !== undefined && progress >= 95;
  const primarySubject = course.subjects?.[0];

  const renderRemainingViewsLine = (compact = false) => {
    if (!viewLimitInfo) return null;
    const isZero = viewLimitInfo.hasUnlockedRecord && viewLimitInfo.remainingViews === 0;
    return (
      <div
        className={cn(
          "flex items-center gap-1.5 font-bold tabular-nums rounded-lg border px-2 py-1",
          compact ? "text-[10px] sm:text-[11px] w-full" : "text-[11px]",
          viewLimitInfo.hasUnlockedRecord
            ? isZero
              ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/50"
              : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900/50"
            : "bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800"
        )}
      >
        <Eye className={cn("w-3 h-3 shrink-0", isZero ? "text-rose-500" : "text-amber-500")} />
        <span className="truncate">
          {viewLimitInfo.hasUnlockedRecord
            ? `المشاهدات المتبقية: ${viewLimitInfo.remainingViews} من ${viewLimitInfo.viewLimit}`
            : `المشاهدات المتاحة: ${viewLimitInfo.viewLimit}`}
        </span>
      </div>
    );
  };

  const renderActionButton = (compact = false) => {
    if (isOwner) {
      return (
        <div className={cn(
          "w-full text-center font-bold rounded-xl bg-slate-800 hover:bg-slate-700 text-white transition-all flex items-center justify-center gap-1.5 border border-slate-700 shadow-sm",
          compact ? "py-2 px-2 text-[11px] sm:text-xs sm:py-2.5" : "py-2.5 px-4 text-xs"
        )}>
          <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span className="truncate">معاينة وإدارة</span>
        </div>
      );
    }
    if (isLockedForUser) {
      return (
        <div className={cn(
          "w-full text-center font-bold rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-black transition-all flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/25",
          compact ? "py-2 px-2 text-[11px] sm:text-xs sm:py-2.5" : "py-2.5 px-4 text-xs"
        )}>
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {course.price && course.price > 0
              ? `فتح الكورس (${course.price} EGP)`
              : 'طلب فتح الكورس'}
          </span>
        </div>
      );
    }
    if (hasOnlyUnitAccess) {
      return (
        <div className={cn(
          "w-full text-center font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white transition-all flex items-center justify-center gap-1.5 shadow-md shadow-emerald-500/25 group-hover:scale-[1.01]",
          compact ? "py-2 px-2 text-[11px] sm:text-xs sm:py-2.5" : "py-2.5 px-4 text-xs"
        )}>
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">الوحدات المفتوحة</span>
        </div>
      );
    }
    return (
      <div className={cn(
        "w-full text-center font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white transition-all flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/25 group-hover:scale-[1.01]",
        compact ? "py-2 px-2 text-[11px] sm:text-xs sm:py-2.5" : "py-2.5 px-4 text-xs"
      )}>
        <PlayCircle className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">مشاهدة المحاضرات</span>
      </div>
    );
  };

  if (layout === 'list') {
    return (
      <Link href={`/courses/${course.teacherId}/${course.id}`} className="block group h-full">
        <Card
          className={cn(
            "group relative flex h-full flex-col sm:flex-row overflow-hidden rounded-2xl border-2 border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0e172a] shadow-sm hover:shadow-xl dark:shadow-none hover:border-blue-500 dark:hover:border-blue-500/60 transition-all duration-300",
            primarySubject && `hover:${getGlowClass(primarySubject)}`
          )}
        >
          {/* Wide Side Thumbnail */}
          <div className="relative w-full sm:w-64 md:w-72 shrink-0 border-b sm:border-b-0 sm:border-e border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-slate-900">
            <div className="aspect-video sm:h-full w-full overflow-hidden">
              <Image
                src={course.thumbnailUrl}
                alt={course.title}
                width={600}
                height={400}
                className={cn("h-full w-full object-cover transition-transform duration-300 group-hover:scale-105", isCompleted && "grayscale")}
              />
            </div>
            {isCompleted && (
              <div className="absolute inset-0 bg-emerald-500/30 flex items-center justify-center">
                <CheckCircle className="h-12 w-12 text-white" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
            <div className="absolute top-2.5 left-2.5 z-10 flex items-center gap-1.5">
              {course.price && course.price > 0 ? (
                <Badge className="bg-emerald-500 text-black font-mono font-black text-[11px] shadow-md px-2 py-0.5 rounded-lg border border-emerald-400">
                  {course.price} EGP
                </Badge>
              ) : (
                <Badge className="bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 font-bold text-[10px] backdrop-blur-md px-2 py-0.5 rounded-lg">
                  مجاني
                </Badge>
              )}
            </div>
            <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1">
              {course.locked ? (
                <Badge className="bg-amber-500 text-black font-bold text-[10px] flex items-center gap-1 shadow-md px-2 py-0.5 rounded-lg">
                  <Lock className="w-3 h-3" />
                  <span>{course.lockMode === 'requests_only' ? 'طلبات' : course.lockMode === 'codes_only' ? 'كود' : 'محمي'}</span>
                </Badge>
              ) : (
                <Badge className="bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 font-semibold text-[10px] backdrop-blur-sm px-2 py-0.5 rounded-lg">
                  مفتوح
                </Badge>
              )}
            </div>
            {progress !== undefined && progress > 0 && (
              <Progress value={progress} className="absolute bottom-0 h-1.5 w-full rounded-none bg-slate-200 dark:bg-zinc-700" />
            )}
          </div>

          {/* Spacious Horizontal Details */}
          <div className="flex flex-1 flex-col justify-between p-4 sm:p-5 gap-3 bg-white dark:bg-[#0e172a]">
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <CardTitle className="line-clamp-2 text-base sm:text-lg font-extrabold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                  {t(course.title)}
                </CardTitle>
                {course.averageRating && course.averageRating > 0 && (
                  <div className="flex items-center gap-1 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-bold text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700">
                    <Star className="h-3 w-3 text-amber-400 fill-amber-400" />
                    <span>{course.averageRating.toFixed(1)}</span>
                  </div>
                )}
              </div>
              {course.description && (
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                  {course.description}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {course.grades?.slice(0, 3).map(grade => (
                  <Badge key={grade} variant="outline" className="text-[10px] font-bold border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800/60 text-slate-700 dark:text-zinc-300">
                    {t(grade)}
                  </Badge>
                ))}
                {primarySubject && (
                  <Badge variant="secondary" className="text-[10px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/50">
                    {t(primarySubject)}
                  </Badge>
                )}
                {renderRemainingViewsLine(false)}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
              {teacher && (
                <div className="inline-flex items-center gap-2 min-w-0">
                  <Avatar className="h-7 w-7 border border-slate-200 dark:border-slate-700 shrink-0">
                    <AvatarImage src={teacher.profilePictureUrl} />
                    <AvatarFallback className="bg-blue-600 text-white text-[10px] font-bold">{teacher.name.charAt(0)}</AvatarFallback>
                  </Avatar>
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 truncate">{teacher.name}</span>
                </div>
              )}
              <div className="sm:w-52 shrink-0">
                {renderActionButton(false)}
              </div>
            </div>
          </div>
        </Card>
      </Link>
    );
  }

  return (
    <Link href={`/courses/${course.teacherId}/${course.id}`} className="block group h-full">
      <Card
        className={cn(
          "group relative flex h-full flex-col overflow-hidden rounded-2xl border-2 border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0e172a] shadow-sm hover:shadow-xl dark:shadow-none hover:border-blue-500 dark:hover:border-blue-500/60 transition-all duration-300",
          primarySubject && `hover:${getGlowClass(primarySubject)}`
        )}
      >
        <CardHeader className="relative p-0 border-b border-slate-200 dark:border-zinc-800">
          <div className="aspect-video w-full overflow-hidden bg-slate-100 dark:bg-slate-900">
            <Image
              src={course.thumbnailUrl}
              alt={course.title}
              width={600}
              height={400}
              className={cn("h-full w-full object-cover transition-transform duration-300 group-hover:scale-105", isCompleted && "grayscale")}
            />
          </div>
          {isCompleted && (
            <div className="absolute inset-0 bg-emerald-500/30 flex items-center justify-center">
              <CheckCircle className="h-12 w-12 sm:h-16 sm:w-16 text-white" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
          
          {/* Top-Left: Price Badge */}
          <div className="absolute top-2 left-2 sm:top-3 sm:left-3 z-10 flex items-center gap-1">
            {course.price && course.price > 0 ? (
              <Badge className="bg-emerald-500 hover:bg-emerald-600 text-black font-mono font-black text-[10px] sm:text-[11px] shadow-lg shadow-black/50 px-1.5 sm:px-2.5 py-0.5 rounded-lg border border-emerald-400">
                {course.price} EGP
              </Badge>
            ) : (
              <Badge className="bg-emerald-500/25 text-emerald-200 border border-emerald-500/40 font-bold text-[9px] sm:text-[10px] backdrop-blur-md px-1.5 sm:px-2 py-0.5 rounded-lg">
                مجاني
              </Badge>
            )}
          </div>

          {/* Top-Right: Lock Status & Rating Badge */}
          <div className="absolute top-2 right-2 sm:top-3 sm:right-3 flex items-center gap-1 z-10">
            {course.locked ? (
              <Badge className="bg-amber-500 hover:bg-amber-600 text-black font-bold text-[9px] sm:text-[10px] flex items-center gap-0.5 sm:gap-1 shadow-md px-1.5 sm:px-2 py-0.5 rounded-lg">
                <Lock className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                <span>
                  {course.lockMode === 'requests_only' 
                    ? 'طلبات' 
                    : course.lockMode === 'codes_only' 
                    ? 'كود' 
                    : 'محمي'}
                </span>
              </Badge>
            ) : (
              <Badge className="bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 font-semibold text-[9px] sm:text-[10px] backdrop-blur-sm px-1.5 sm:px-2 py-0.5 rounded-lg">
                مفتوح
              </Badge>
            )}

            {course.averageRating && course.averageRating > 0 && (
              <div className="hidden sm:flex items-center gap-1 rounded-lg bg-black/60 px-2 py-0.5 text-xs font-bold text-white border border-white/20 backdrop-blur-sm">
                <Star className="h-3 w-3 text-amber-400 fill-amber-400" />
                <span>{course.averageRating.toFixed(1)}</span>
              </div>
            )}
          </div>
          <div className="absolute bottom-2 sm:bottom-3 left-0 right-0 px-2.5 sm:px-4 z-10">
            {teacher && (
              <div className="inline-flex items-center gap-1.5 sm:gap-2 transition-transform duration-200 group-hover:scale-105 max-w-full">
                <Avatar className="h-5 w-5 sm:h-7 sm:w-7 border-2 border-white shadow-sm shrink-0">
                  <AvatarImage src={teacher.profilePictureUrl} />
                  <AvatarFallback className="bg-blue-600 text-white text-[9px] sm:text-[10px] font-bold">{teacher.name.charAt(0)}</AvatarFallback>
                </Avatar>
                <span className="text-[11px] sm:text-xs font-bold text-white drop-shadow-md truncate">{teacher.name}</span>
              </div>
            )}
          </div>
          {progress !== undefined && progress > 0 && (
            <Progress value={progress} className="absolute bottom-0 h-1.5 w-full rounded-none bg-slate-200 dark:bg-zinc-700" />
          )}
        </CardHeader>
        <CardContent className="flex flex-col p-2.5 sm:p-4 flex-grow bg-white dark:bg-[#0e172a]">
          <div className='space-y-1 flex-grow'>
            <CardTitle className="line-clamp-2 text-xs sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors leading-snug">
              {t(course.title)}
            </CardTitle>
          </div>
        </CardContent>
        <CardFooter className="flex flex-col items-start gap-2 sm:gap-3 p-2.5 sm:p-4 pt-1 bg-white dark:bg-[#0e172a] border-t border-slate-100 dark:border-zinc-800/80">
            <div className="flex w-full items-center justify-between gap-1 flex-wrap">
              <div className="flex flex-wrap gap-1">
                {course.grades?.slice(0, 2).map(grade => (
                  <Badge key={grade} variant="outline" className="text-[9px] sm:text-[10px] font-bold border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800/60 text-slate-700 dark:text-zinc-300 px-1.5 py-0">
                    {t(grade)}
                  </Badge>
                ))}
              </div>
              {primarySubject && (
                <Badge variant="secondary" className="text-[9px] sm:text-[10px] font-bold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/50 px-1.5 py-0">
                  {t(primarySubject)}
                </Badge>
              )}
            </div>
            {renderRemainingViewsLine(true)}
            {/* Action Button: Watch Now or Unlock & Buy */}
            {renderActionButton(true)}
        </CardFooter>
      </Card>
    </Link>
  );
}

export const CourseCard = memo(CourseCardComponent);

    