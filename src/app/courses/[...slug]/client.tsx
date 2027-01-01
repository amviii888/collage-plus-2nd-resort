'use client';

import { useUser, useFirestore, useDoc, useMemoFirebase, useStudent, useCollection } from '@/firebase';
import { doc, runTransaction, serverTimestamp, setDoc, arrayUnion, Timestamp, increment, updateDoc, collection, query, where } from 'firebase/firestore';
import type { Course, CourseRating, Teacher, WatchHistory, Video, CourseAccess, Unit, CourseRequest } from '@/lib/types';
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Star, Download, FileText, Info, User, BookOpen, Clock, CheckCircle, ArrowLeft, Lock, ClipboardList, ShoppingCart, KeyRound, Play, Pause, ShieldCheck, Layers, Maximize2, Minimize2, RotateCcw, RotateCw, Volume2, VolumeX, Gauge, Settings2, Loader2 } from 'lucide-react';
import { cn, toJsDate } from '@/lib/utils';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { UnlockCourseDialog } from '@/components/UnlockCourseDialog';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { format } from 'date-fns';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import Hls from 'hls.js';
import { parseVideoSource, isBunnyStreamUrl, type ParsedVideoSource } from '@/lib/bunnyStream';
import { DynamicWatermark } from '@/components/security/DynamicWatermark';
import { ProtectedBookReader } from '@/components/library/ProtectedBookReader';
import { CourseComments } from '@/components/CourseComments';

function CourseRatingSection({ courseId, teacherId }: { courseId: string, teacherId: string }) {
    const { user, isUserLoading } = useUser();
    const firestore = useFirestore();
    const { toast } = useToast();
    const { t, i18n } = useTranslation();
    const isArabic = i18n.language !== 'en';

    const ratingRef = useMemoFirebase(() => {
        if (!firestore || !user?.uid || !courseId || !teacherId) return null;
        return doc(firestore, `teachers/${teacherId}/courses/${courseId}/ratings`, user.uid);
    }, [firestore, teacherId, courseId, user?.uid]);

    const { data: userRating, isLoading: isRatingLoading } = useDoc<CourseRating>(ratingRef);
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    const handleRate = async (rating: number) => {
        if (!user || !firestore || !teacherId || !courseId) {
            toast({ title: isArabic ? 'يجب تسجيل الدخول للتقييم.' : t('You must be logged in to rate.'), variant: 'destructive' });
            return;
        }
        setIsSubmitting(true);
        const courseRef = doc(firestore, `teachers/${teacherId}/courses`, courseId);

        try {
            await runTransaction(firestore, async (transaction) => {
                const courseDoc = await transaction.get(courseRef);
                if (!courseDoc.exists()) {
                    throw new Error('Course not found');
                }

                const currentCourseData = courseDoc.data() as Course;
                const studentRatingRef = doc(firestore, `teachers/${teacherId}/courses/${courseId}/ratings`, user.uid);
                const studentRatingDoc = await transaction.get(studentRatingRef);

                let newTotalRating = currentCourseData.totalRating || 0;
                let newRatingCount = currentCourseData.ratingCount || 0;

                if (studentRatingDoc.exists()) {
                    const oldRating = studentRatingDoc.data().rating;
                    newTotalRating = newTotalRating - oldRating + rating;
                    transaction.update(studentRatingRef, { rating, createdAt: serverTimestamp() });
                } else {
                    newTotalRating = newTotalRating + rating;
                    newRatingCount = newRatingCount + 1;
                    transaction.set(studentRatingRef, { rating, createdAt: serverTimestamp() });
                }
                
                const newAverageRating = newTotalRating / newRatingCount;

                transaction.update(courseRef, {
                    totalRating: newTotalRating,
                    ratingCount: newRatingCount,
                    averageRating: newAverageRating
                });
            });
             toast({
                title: isArabic ? 'شكراً لتقييمك!' : t('Thank you for your feedback!'),
                description: isArabic ? `تم تقييم هذا المقرر بـ ${rating} نجوم.` : `${t('You rated this course')} ${rating} ${t('star(s).')}`
             });
        } catch (e: any) {
            console.error('Course rating submission failed: ', e);
            toast({ title: isArabic ? 'فشل إرسال التقييم' : t('Rating Failed'), description: e.message, variant: 'destructive' });
        } finally {
            setIsSubmitting(false);
        }
    };
    
    if (isUserLoading || !user?.isAnonymous) {
        return null;
    }
    
    return (
        <div className="flex flex-col items-center gap-2">
            <h3 className="text-sm font-medium text-slate-300">{isArabic ? 'قيّم هذا المقرر' : 'Rate this course'}</h3>
            {isRatingLoading ? (
                <Skeleton className="h-7 w-40 bg-[#131C2E]" />
            ) : (
                <div className="flex items-center gap-1">
                    {[...Array(5)].map((_, index) => {
                        const ratingValue = index + 1;
                        return (
                        <button
                            key={ratingValue}
                            onClick={() => handleRate(ratingValue)}
                            disabled={isSubmitting}
                            className="transition-colors disabled:cursor-not-allowed text-slate-500 hover:text-[#F59E0B] cursor-pointer"
                        >
                            <Star
                            className={cn("h-7 w-7 transition-all", ratingValue <= (userRating?.rating || 0) ? 'fill-[#F59E0B] text-[#F59E0B]' : 'fill-slate-700/40')}
                            />
                        </button>
                        );
                    })}
                </div>
            )}
        </div>
    )
}

const PLAYBACK_SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const ALLOWED_QUALITY_OPTIONS = [720, 480] as const;
type VideoQualityOption = (typeof ALLOWED_QUALITY_OPTIONS)[number];

let bunnyPlayerJsPromise: Promise<any> | null = null;
function loadBunnyPlayerJs(): Promise<any> {
    if (typeof window === 'undefined') return Promise.resolve(null);
    if ((window as any).playerjs?.Player) return Promise.resolve((window as any).playerjs);
    if (bunnyPlayerJsPromise) return bunnyPlayerJsPromise;

    bunnyPlayerJsPromise = new Promise((resolve) => {
        const existing = document.querySelector('script[data-bunny-playerjs="true"]') as HTMLScriptElement | null;
        if (existing) {
            if ((window as any).playerjs?.Player) {
                resolve((window as any).playerjs);
                return;
            }
            existing.addEventListener('load', () => resolve((window as any).playerjs || null), { once: true });
            existing.addEventListener('error', () => resolve(null), { once: true });
            return;
        }
        const script = document.createElement('script');
        script.src = 'https://assets.mediadelivery.net/playerjs/playerjs-latest.min.js';
        script.async = true;
        script.dataset.bunnyPlayerjs = 'true';
        script.onload = () => resolve((window as any).playerjs || null);
        script.onerror = () => resolve(null);
        document.head.appendChild(script);
    });
    return bunnyPlayerJsPromise;
}

let youtubeIframeApiPromise: Promise<any> | null = null;
function loadYouTubeIframeApi(): Promise<any> {
    if (typeof window === 'undefined') return Promise.resolve(null);
    if ((window as any).YT?.Player) return Promise.resolve((window as any).YT);
    if (youtubeIframeApiPromise) return youtubeIframeApiPromise;

    youtubeIframeApiPromise = new Promise((resolve) => {
        const w = window as any;
        const prevReady = w.onYouTubeIframeAPIReady;
        w.onYouTubeIframeAPIReady = () => {
            if (typeof prevReady === 'function') {
                try { prevReady(); } catch {}
            }
            resolve(w.YT || null);
        };

        if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
            const script = document.createElement('script');
            script.src = 'https://www.youtube.com/iframe_api';
            script.async = true;
            script.onerror = () => resolve(null);
            document.head.appendChild(script);
        }

        // Poll fallback in case YT finished loading right before callback assignment
        const start = Date.now();
        const timer = setInterval(() => {
            if (w.YT?.Player) {
                clearInterval(timer);
                resolve(w.YT);
            } else if (Date.now() - start > 10000) {
                clearInterval(timer);
                resolve(w.YT || null);
            }
        }, 150);
    });
    return youtubeIframeApiPromise;
}

function getVideoEmbedUrl(url: string): string | null {
    if (!url || typeof url !== 'string') {
        return null;
    }
    const parsed = parseVideoSource(url);
    let resultUrl: string | null = parsed?.embedUrl || null;

    if (!resultUrl) {
        try {
            const urlObj = new URL(url);
            if (urlObj.hostname.includes('youtube.com') || urlObj.hostname === 'youtu.be') {
                const videoId = urlObj.hostname === 'youtu.be'
                    ? urlObj.pathname.slice(1)
                    : urlObj.searchParams.get('v');
                if (videoId) resultUrl = `https://www.youtube-nocookie.com/embed/${videoId}?fs=0&modestbranding=1&rel=0&iv_load_policy=3&controls=1&enablejsapi=1&playsinline=1`;
            } else if (urlObj.hostname.includes('drive.google.com')) {
                const match = url.match(/file\/d\/([^/]+)/);
                if (match && match[1]) {
                    resultUrl = `https://drive.google.com/file/d/${match[1]}/preview`;
                }
            }
        } catch(e) {
            console.warn("Could not construct URL:", url, e);
        }
    }

    if (resultUrl && (resultUrl.includes('youtube.com/embed') || resultUrl.includes('youtube-nocookie.com/embed'))) {
        try {
            const u = new URL(resultUrl);
            u.searchParams.set('enablejsapi', '1');
            u.searchParams.set('playsinline', '1');
            if (typeof window !== 'undefined' && window.location?.origin) {
                u.searchParams.set('origin', window.location.origin);
            }
            return u.toString();
        } catch {}
    }

    return resultUrl;
}

const CourseContentList = ({ 
    units, 
    currentVideoId, 
    setCurrentVideoId, 
    watchedVideoIds, 
    handleMarkAsComplete, 
    videoNote,
    isCourseLocked,
    hasFullAccess,
    unlockedUnitIds,
    onUnlockUnit,
    onOpenUnitMaterials
}: { 
    units: Unit[], 
    currentVideoId: string | null, 
    setCurrentVideoId: (id: string) => void, 
    watchedVideoIds: Set<string>, 
    handleMarkAsComplete: (id: string) => void, 
    videoNote: string | undefined,
    isCourseLocked: boolean,
    hasFullAccess: boolean,
    unlockedUnitIds: Set<string>,
    onUnlockUnit: (unitId: string) => void,
    onOpenUnitMaterials?: (unit: Unit) => void
}) => {
    const { t, i18n } = useTranslation();
    const isArabic = i18n.language !== 'en';

    const allVideos = useMemo(() => units?.flatMap((unit) => unit.videos) || [], [units]);
    const progress = allVideos.length > 0 ? (watchedVideoIds.size / allVideos.length) * 100 : 0;
    
    // Determine the default open unit based on the current video
    const defaultOpenUnit = useMemo(() => {
        if (!units || !currentVideoId) return [];
        const unit = units.find((u) => u.videos.some((v) => v.id === currentVideoId));
        return unit ? [unit.id] : [];
    }, [units, currentVideoId]);

    return (
        <div className="flex flex-col h-full bg-white dark:bg-[#0F172A] border-s border-slate-200 dark:border-[#1E293B] transition-colors">
            <div className="p-4 border-b border-slate-200 dark:border-[#1E293B]">
                <h3 className="font-bold text-lg text-slate-900 dark:text-white">{isArabic ? 'محتوى المقرر' : 'Course Content'}</h3>
                <div className="space-y-1.5 mt-2">
                    <Label className="text-xs text-slate-600 dark:text-slate-400">{isArabic ? 'نسبة الإنجاز' : 'Your Progress'}</Label>
                    <Progress value={progress} />
                    <p className="text-xs text-slate-600 dark:text-slate-400 text-end tabular-nums">
                        {isArabic ? `تم إنجاز ${Math.round(progress)}%` : `${Math.round(progress)}% complete`}
                    </p>
                </div>
            </div>
            <ScrollArea className="flex-grow">
               <Accordion type="multiple" defaultValue={defaultOpenUnit} className="w-full p-2">
                 {units?.map((unit) => {
                    const isUnitUnlocked = hasFullAccess || !isCourseLocked || unlockedUnitIds.has(unit.id);
                    return (
                    <AccordionItem value={unit.id} key={unit.id} className="border-b border-slate-200 dark:border-[#1E293B]">
                        <AccordionTrigger className="font-semibold hover:no-underline py-3 px-2 text-slate-900 dark:text-slate-100">
                            <div className="flex items-center justify-between gap-2 w-full pe-2">
                                <span className="text-start">{unit.title}</span>
                                {!isUnitUnlocked ? (
                                    <Badge variant="outline" className="bg-[#F59E0B]/10 text-[#D97706] dark:text-[#F59E0B] border-[#F59E0B]/30 text-[10px] font-bold shrink-0 flex items-center gap-1">
                                        <Lock className="w-3 h-3" /> {isArabic ? 'وحدة مغلقة' : 'Locked Unit'}
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="bg-[#2563EB]/10 dark:bg-[#2563EB]/15 text-[#2563EB] dark:text-[#3B82F6] border-[#3B82F6]/30 text-[10px] shrink-0 tabular-nums">
                                        {isArabic ? `${unit.videos?.length || 0} دروس` : `${unit.videos?.length || 0} Lessons`}
                                    </Badge>
                                )}
                            </div>
                        </AccordionTrigger>
                        <AccordionContent>
                           <div className="space-y-1 ps-3 pe-1">
                                {!isUnitUnlocked && (
                                    <div className="p-3 mb-2 rounded-xl bg-amber-50 dark:bg-[#F59E0B]/5 border border-amber-200 dark:border-[#F59E0B]/25 text-center space-y-2">
                                        <p className="text-xs text-amber-900 dark:text-amber-200/90">
                                            {isArabic
                                                ? `هذه الوحدة مغلقة. قم بتفعيل الوحدة للوصول إلى جميع دروسها (${unit.videos?.length || 0}).`
                                                : `This unit is locked. Unlock this unit to access all ${unit.videos?.length || 0} lessons.`}
                                        </p>
                                        <Button 
                                            size="sm" 
                                            onClick={() => onUnlockUnit(unit.id)}
                                            className="h-8 bg-[#F59E0B] hover:bg-[#D97706] text-slate-950 font-bold text-xs rounded-xl w-full cursor-pointer"
                                        >
                                            <Lock className="w-3.5 h-3.5 me-1.5" /> {isArabic ? 'فتح الوحدة' : 'Unlock Unit'}
                                        </Button>
                                    </div>
                                )}

                                {Boolean((unit.attachmentPages && unit.attachmentPages.length > 0) || unit.attachmentUrl) && isUnitUnlocked && (
                                    <div className="mb-2.5 p-2 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/25">
                                        <Button 
                                            type="button" 
                                            size="sm" 
                                            variant="outline"
                                            onClick={() => onOpenUnitMaterials?.(unit)}
                                            className="w-full h-8 text-xs font-bold gap-1.5 border-[#F59E0B]/40 text-[#F59E0B] bg-[#F59E0B]/10 hover:bg-[#F59E0B]/20 rounded-xl cursor-pointer"
                                        >
                                            <BookOpen className="w-3.5 h-3.5 text-[#F59E0B]" />
                                            <span className="truncate">{isArabic ? `عرض مذكرات وسلايدات ${unit.title}` : `View notes for ${unit.title}`}</span>
                                            {unit.attachmentPages && unit.attachmentPages.length > 0 && (
                                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[#F59E0B]/20 text-amber-300 shrink-0 tabular-nums">
                                                    {isArabic ? `${unit.attachmentPages.length} صفحة` : `${unit.attachmentPages.length}p`}
                                                </span>
                                            )}
                                        </Button>
                                    </div>
                                )}

                                {unit.videos.map((video: Video, videoIndex: number) => {
                                    const isWatched = watchedVideoIds.has(video.id);
                                    const isActive = video.id === currentVideoId;
                                    return (
                                        <div key={video.id} className={cn("p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-[#131C2E] transition-colors", isActive && "bg-blue-50 dark:bg-[#131C2E] border border-[#3B82F6]/30", !isUnitUnlocked && "opacity-60")}>
                                            <button
                                                onClick={() => {
                                                    if (!isUnitUnlocked) {
                                                        onUnlockUnit(unit.id);
                                                    } else {
                                                        setCurrentVideoId(video.id);
                                                    }
                                                }}
                                                className={cn("w-full text-start flex items-start gap-3 cursor-pointer", isActive ? "font-bold text-[#2563EB] dark:text-[#3B82F6]" : "text-slate-800 dark:text-slate-200")}
                                            >
                                                <span className="text-sm font-mono mt-0.5 tabular-nums text-slate-500 dark:text-slate-400">{String(videoIndex + 1).padStart(2, '0')}</span>
                                                <span className="flex-grow flex items-center gap-1.5">
                                                    {video.title}
                                                    {!isUnitUnlocked && <Lock className="w-3 h-3 text-[#D97706] dark:text-[#F59E0B] shrink-0 inline ms-1" />}
                                                </span>
                                            </button>
                                            {isUnitUnlocked && (
                                                <div className="ps-8 mt-2">
                                                    <Button 
                                                        size="sm" 
                                                        variant={isWatched ? 'secondary' : 'outline'} 
                                                        className={cn(
                                                            "h-8 w-full cursor-pointer text-xs rounded-xl",
                                                            isWatched
                                                                ? "bg-blue-50 dark:bg-[#2563EB]/20 text-[#2563EB] dark:text-blue-300 border border-[#3B82F6]/40 hover:bg-blue-100 dark:hover:bg-[#2563EB]/30"
                                                                : "bg-slate-50 dark:bg-[#0F172A] border-slate-200 dark:border-[#1E293B] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#131C2E]"
                                                        )}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleMarkAsComplete(video.id);
                                                        }}
                                                    >
                                                        <CheckCircle className={cn("me-2 h-3.5 w-3.5", isWatched ? "text-[#2563EB] dark:text-[#3B82F6]" : "text-slate-500")} />
                                                        {isWatched ? (isArabic ? 'مكتمل' : 'Completed') : (isArabic ? 'تحديد كمكتمل' : 'Mark as Complete')}
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                           </div>
                        </AccordionContent>
                    </AccordionItem>
                    );
                 })}
               </Accordion>
            </ScrollArea>
            {videoNote && (
                <div className="p-4 border-t border-slate-200 dark:border-[#1E293B] mt-auto">
                    <Alert className="bg-slate-50 dark:bg-[#131C2E] border-slate-200 dark:border-[#1E293B]">
                        <Info className="h-4 w-4 text-[#D97706] dark:text-[#F59E0B]" />
                        <AlertTitle className="text-slate-900 dark:text-white font-bold">{isArabic ? 'ملاحظة من أستاذ المادة' : 'Note from your teacher'}</AlertTitle>
                        <AlertDescription className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 text-xs mt-1">{videoNote}</AlertDescription>
                    </Alert>
                </div>
            )}
        </div>
    );
}

function VideoWatermark({ studentId }: { studentId: string }) {
    const { student } = useStudent(studentId);
    const [corner, setCorner] = useState(0);

    useEffect(() => {
        const interval = setInterval(() => {
            setCorner(prev => (prev + 1) % 4);
        }, 10 * 60 * 1000); // Rotate corners every 10 minutes

        return () => clearInterval(interval);
    }, []);

    const displayCode = student?.barcodeId || studentId;
    const displayName = student?.name || 'Student';

    // Positions: 0 = top-left, 1 = top-right, 2 = bottom-left, 3 = bottom-right
    const positionClasses = [
        "top-4 left-4",
        "top-4 right-4",
        "bottom-16 left-4",
        "bottom-16 right-4"
    ];

    return (
        <div 
            className={cn(
                "absolute z-50 pointer-events-none select-none font-mono text-[11px] md:text-sm font-bold uppercase tracking-wider text-white/50 bg-black/40 backdrop-blur-[1px] px-2.5 py-1.5 rounded-md border border-white/10 transition-all duration-1000 ease-in-out",
                positionClasses[corner]
            )}
            style={{
                textShadow: '1px 1px 2px rgba(0,0,0,0.8), -1px -1px 2px rgba(0,0,0,0.8)'
            }}
        >
            <span className="opacity-95">{displayName}</span>
            <span className="mx-2 text-white/20">|</span>
            <span className="text-amber-400/80">{displayCode}</span>
        </div>
    );
}

// Main component
export default function CoursePlayerClient({ teacherId, courseId }: { teacherId: string, courseId: string }) {
    const { t, i18n } = useTranslation();
    const isArabic = i18n.language !== 'en';
    const { user, isUserLoading } = useUser();
    const firestore = useFirestore();
    const { toast } = useToast();
    const { student: currentStudentProfile } = useStudent(user?.uid);

    const [isUnlockOpen, setUnlockOpen] = useState(false);
    const [isHomeworkOpen, setIsHomeworkOpen] = useState(false);
    const [isAttachmentReaderOpen, setIsAttachmentReaderOpen] = useState(false);
    const [optimisticViewDelta, setOptimisticViewDelta] = useState(0);
    const viewCountIncremented = useRef(false);
    
    // Realtime data hooks
    const { data: course, isLoading: isCourseLoading } = useDoc<Course>(useMemoFirebase(() => {
        if (!firestore) return null;
        return doc(firestore, `teachers/${teacherId}/courses/${courseId}`);
    }, [firestore, teacherId, courseId]));

    // Homework Hook
    const homeworkRef = useMemoFirebase(() => {
        if (!firestore || !teacherId || !course?.homeworkId) return null;
        return doc(firestore, `teachers/${teacherId}/homework`, course.homeworkId);
    }, [firestore, teacherId, course?.homeworkId]);
    const { data: homework } = useDoc<any>(homeworkRef);
    
    const { data: teacher, isLoading: isTeacherLoading } = useDoc<Teacher>(useMemoFirebase(() => {
        if (!firestore) return null;
        return doc(firestore, `teachers`, teacherId);
    }, [firestore, teacherId]));

    const activeStudentId = typeof window !== 'undefined' 
        ? (localStorage.getItem('viewingStudentId') || user?.uid) 
        : user?.uid;

    const { data: courseAccess, isLoading: isAccessLoading } = useDoc<CourseAccess>(useMemoFirebase(() => {
        const targetId = activeStudentId || user?.uid;
        if (!firestore || !targetId || !courseId) return null;
        return doc(firestore, `students/${targetId}/courseAccess/${courseId}`);
    }, [firestore, activeStudentId, user?.uid, courseId]));

    // Check local storage fallback for immediate client response
    const [localAccessTick, setLocalAccessTick] = useState(0);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const onAccessUpdated = () => {
            setLocalAccessTick(prev => prev + 1);
        };
        window.addEventListener('storage', onAccessUpdated);
        window.addEventListener('course_access_updated', onAccessUpdated);
        return () => {
            window.removeEventListener('storage', onAccessUpdated);
            window.removeEventListener('course_access_updated', onAccessUpdated);
        };
    }, []);

    const localCachedAccess = useMemo(() => {
        if (typeof window === 'undefined') return null;
        try {
            const raw = localStorage.getItem(`student_course_access_${courseId}`);
            return raw ? JSON.parse(raw) : null;
        } catch(e) {
            return null;
        }
    }, [courseId, localAccessTick]);

    const effectiveCourseAccess = courseAccess || localCachedAccess;

    // Query pending requests for this student and course
    const studentRequestsQuery = useMemoFirebase(() => {
        const targetId = activeStudentId || user?.uid;
        if (!firestore || !teacherId || !targetId || !courseId) return null;
        return query(
            collection(firestore, `teachers/${teacherId}/course_requests`),
            where('studentId', '==', targetId),
            where('courseId', '==', courseId),
            where('status', '==', 'pending')
        );
    }, [firestore, teacherId, activeStudentId, user?.uid, courseId]);
    const { data: pendingRequests } = useCollection<CourseRequest>(studentRequestsQuery);

    const isFullCoursePending = useMemo(() => {
        return pendingRequests?.some(r => r.requestType === 'course') || false;
    }, [pendingRequests]);

    const isUnitPending = (unitId: string) => {
        return pendingRequests?.some(r => r.requestType === 'unit' && r.unitId === unitId) || false;
    };
    
    const displayCourse = course;

    const units = useMemo(() => {
        const currentCourse = course;
        if (currentCourse?.units && currentCourse.units.length > 0) return currentCourse.units;
        // Backward compatibility for old `videos` structure
        if (currentCourse?.videos && currentCourse.videos.length > 0) return [{ id: 'legacy-unit', title: currentCourse.title, videos: currentCourse.videos }];
        // Backward compatibility for old `videoUrl` structure
        if (currentCourse?.videoUrl) return [{ id: 'legacy-unit', title: currentCourse.title, videos: [{ id: 'legacy-video', title: currentCourse.title, url: currentCourse.videoUrl }] }];
        return [];
    }, [course]);

    const flatVideos = useMemo(() => units.flatMap(unit => unit.videos), [units]);
    const [currentVideoId, setCurrentVideoId] = useState<string | null>(null);

    const isOwner = user && !user.isAnonymous && user.uid === teacherId;
    const [selectedUnitForUnlock, setSelectedUnitForUnlock] = useState<string | undefined>(undefined);

    // Fullscreen state & container ref for forcing watermark on top in video fullscreen mode
    const playerContainerRef = useRef<HTMLDivElement>(null);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
    const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
    const handleVideoNodeRef = useCallback((el: HTMLVideoElement | null) => {
        nativeVideoRef.current = el;
        setVideoElement(el);
    }, []);
    const hlsInstanceRef = useRef<Hls | null>(null);
    const ytContainerRef = useRef<HTMLDivElement | null>(null);
    const [ytHostElement, setYtHostElement] = useState<HTMLDivElement | null>(null);
    const handleYtContainerRef = useCallback((el: HTMLDivElement | null) => {
        ytContainerRef.current = el;
        setYtHostElement(el);
    }, []);
    const ytPlayerRef = useRef<any>(null);
    const ytReadyRef = useRef<boolean>(false);
    const bunnyPlayerRef = useRef<any>(null);
    const speedMenuRef = useRef<HTMLDivElement>(null);
    const qualityMenuRef = useRef<HTMLDivElement>(null);
    const [useBunnyIframeFallback, setUseBunnyIframeFallback] = useState(false);
    const [hlsLoadSourceFallbackDirect, setHlsLoadSourceFallbackDirect] = useState(false);
    const [isPlayerFullscreen, setIsPlayerFullscreen] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [hasStarted, setHasStarted] = useState(false);
    const wantToPlayRef = useRef<boolean>(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isMuted, setIsMuted] = useState(false);
    const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
    const pendingSpeedRef = useRef<number>(1);
    const lastSpeedSetAtRef = useRef<number>(0);
    const playerReadyRef = useRef<boolean>(false);
    const speedRetryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
    const [showControls, setShowControls] = useState(true);
    const [isSpeedMenuOpen, setIsSpeedMenuOpen] = useState(false);
    const [isQualityMenuOpen, setIsQualityMenuOpen] = useState(false);
    const [selectedQuality, setSelectedQuality] = useState<VideoQualityOption>(720);
    const selectedQualityRef = useRef<VideoQualityOption>(720);
    const [availableQualities, setAvailableQualities] = useState<VideoQualityOption[]>([]);
    const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isSeekingRef = useRef<boolean>(false);
    const [isSeekingActive, setIsSeekingActive] = useState(false);
    const [seekPreviewTime, setSeekPreviewTime] = useState<number | null>(null);
    const seekPreviewTimeRef = useRef<number | null>(null);
    const lastSeekAtRef = useRef<number>(0);
    const lastRealTimeUpdateRef = useRef<number>(0);
    const hasConfirmedIframePlayRef = useRef<boolean>(false);
    const lastExternalSpeedFixRef = useRef<number>(0);
    const bunnyIframeSupportsSpeedRef = useRef<boolean>(true);
    const speedHintShownRef = useRef<boolean>(false);

    const currentVideo = useMemo(() => flatVideos.find(v => v.id === currentVideoId) || flatVideos[0] || null, [flatVideos, currentVideoId]);
    const parsedVideo = useMemo<ParsedVideoSource | null>(() => parseVideoSource(currentVideo?.url || ''), [currentVideo?.url]);
    const embedUrl = useMemo(() => getVideoEmbedUrl(currentVideo?.url || ''), [currentVideo?.url]);
    const isDirectVideo = parsedVideo?.provider === 'direct';
    const isYouTubeVideo = Boolean(parsedVideo?.provider === 'youtube' || embedUrl?.includes('youtube.com/embed') || embedUrl?.includes('youtube-nocookie.com/embed'));
    const youtubeVideoId = useMemo(() => {
        if (parsedVideo?.provider === 'youtube' && parsedVideo.videoId) return parsedVideo.videoId;
        if (!embedUrl) return null;
        const m = embedUrl.match(/\/embed\/([^?&/]+)/);
        return m?.[1] || null;
    }, [parsedVideo, embedUrl]);
    const isBunnyVideo = Boolean(parsedVideo?.provider === 'bunny' || embedUrl?.includes('mediadelivery.net'));
    const bunnyHlsProxyUrl = useMemo(() => {
        if (!isBunnyVideo || !parsedVideo?.videoId) return null;
        let cdnParam = '';
        if (parsedVideo.hlsUrl) {
            try {
                const host = new URL(parsedVideo.hlsUrl).hostname;
                if (/^[a-z0-9-]+\.b-cdn\.net$/i.test(host)) {
                    cdnParam = `&cdn=${encodeURIComponent(host)}`;
                }
            } catch {}
        }
        const libParam = parsedVideo.libraryId ? `&lib=${encodeURIComponent(parsedVideo.libraryId)}` : '';
        return `/api/stream/hls?videoId=${encodeURIComponent(parsedVideo.videoId)}&path=playlist.m3u8${cdnParam}${libParam}`;
    }, [isBunnyVideo, parsedVideo?.videoId, parsedVideo?.hlsUrl, parsedVideo?.libraryId]);
    const useNativeVideo = Boolean(
        isDirectVideo || (isBunnyVideo && (bunnyHlsProxyUrl || parsedVideo?.hlsUrl) && !useBunnyIframeFallback)
    );
    const nativeMediaUrl = (hlsLoadSourceFallbackDirect && parsedVideo?.hlsUrl)
        ? parsedVideo.hlsUrl
        : (bunnyHlsProxyUrl || parsedVideo?.hlsUrl || embedUrl || '');
    const activeIframeSrc = useMemo(() => {
        if (!embedUrl) return '';
        if (isBunnyVideo && useBunnyIframeFallback && wantToPlayRef.current) {
            try {
                const u = new URL(embedUrl);
                u.searchParams.set('autoplay', 'true');
                return u.toString();
            } catch {
                return embedUrl.replace('autoplay=false', 'autoplay=true');
            }
        }
        return embedUrl;
    }, [embedUrl, isBunnyVideo, useBunnyIframeFallback]);
    const iframeOrigin = useMemo(() => {
        if (!embedUrl) return '*';
        try {
            return new URL(embedUrl).origin;
        } catch {
            return '*';
        }
    }, [embedUrl]);

    // Close inline speed / quality popovers on outside click or Escape
    useEffect(() => {
        if (!isSpeedMenuOpen && !isQualityMenuOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            if (isSpeedMenuOpen && speedMenuRef.current && !speedMenuRef.current.contains(e.target as Node)) {
                setIsSpeedMenuOpen(false);
            }
            if (isQualityMenuOpen && qualityMenuRef.current && !qualityMenuRef.current.contains(e.target as Node)) {
                setIsQualityMenuOpen(false);
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setIsSpeedMenuOpen(false);
                setIsQualityMenuOpen(false);
            }
        };
        document.addEventListener('pointerdown', onPointerDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [isSpeedMenuOpen, isQualityMenuOpen]);

    const scheduleControlsHide = useCallback(() => {
        setShowControls(true);
        if (hideControlsTimerRef.current) {
            clearTimeout(hideControlsTimerRef.current);
            hideControlsTimerRef.current = null;
        }
        if (isPlaying && !isSpeedMenuOpen && !isQualityMenuOpen) {
            hideControlsTimerRef.current = setTimeout(() => {
                setShowControls(false);
            }, 3000);
        }
    }, [isPlaying, isSpeedMenuOpen, isQualityMenuOpen]);

    useEffect(() => {
        if (!isPlaying || isSpeedMenuOpen) {
            if (hideControlsTimerRef.current) {
                clearTimeout(hideControlsTimerRef.current);
                hideControlsTimerRef.current = null;
            }
            setShowControls(true);
            return;
        }
        scheduleControlsHide();
        return () => {
            if (hideControlsTimerRef.current) {
                clearTimeout(hideControlsTimerRef.current);
                hideControlsTimerRef.current = null;
            }
        };
    }, [isPlaying, isSpeedMenuOpen, scheduleControlsHide]);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        window.dispatchEvent(new CustomEvent('mol5saty_video_play_state', { detail: { isPlaying } }));
    }, [isPlaying]);

    const formatFormattedTime = (totalSeconds: number) => {
        if (!totalSeconds || isNaN(totalSeconds) || totalSeconds < 0) return '00:00';
        const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
        const s = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    const sendPlayerCommand = useCallback((method: string, value: any = null) => {
        // 1. Native HTML5 <video> element control (Direct MP4/WebM AND Bunny Stream HLS via hls.js)
        const nativeVid = nativeVideoRef.current;
        if (useNativeVideo && nativeVid) {
            try {
                if (method === 'play') {
                    nativeVid.defaultPlaybackRate = pendingSpeedRef.current || 1;
                    nativeVid.playbackRate = pendingSpeedRef.current || 1;
                    const playPromise = nativeVid.play();
                    if (playPromise && typeof playPromise.catch === 'function') {
                        playPromise.catch(() => {
                            // Keep wantToPlayRef active if video is still buffering so onCanPlay/onLoadedData resumes it automatically
                            if (nativeVid.readyState >= 3) {
                                setIsBuffering(false);
                            }
                        });
                    }
                } else if (method === 'pause') {
                    nativeVid.pause();
                } else if (method === 'mute') {
                    nativeVid.muted = true;
                } else if (method === 'unmute') {
                    nativeVid.muted = false;
                } else if (method === 'setCurrentTime' || method === 'seek') {
                    const targetSec = typeof value === 'number' ? value : (Array.isArray(value) ? value[0] : 0);
                    nativeVid.currentTime = Math.max(0, Number(targetSec) || 0);
                } else if (method === 'setPlaybackRate') {
                    const rate = Number(value) || 1;
                    nativeVid.defaultPlaybackRate = rate;
                    nativeVid.playbackRate = rate;
                }
            } catch {}
            return;
        }

        // 2. Official YouTube IFrame Player API instance
        const ytPlayer = ytPlayerRef.current;
        if (isYouTubeVideo && ytPlayer && ytReadyRef.current) {
            try {
                if (method === 'play') {
                    ytPlayer.playVideo?.();
                } else if (method === 'pause') {
                    ytPlayer.pauseVideo?.();
                } else if (method === 'mute') {
                    ytPlayer.mute?.();
                } else if (method === 'unmute') {
                    ytPlayer.unMute?.();
                } else if (method === 'setCurrentTime' || method === 'seek') {
                    const targetSec = typeof value === 'number' ? value : (Array.isArray(value) ? value[0] : 0);
                    ytPlayer.seekTo?.(Math.max(0, Number(targetSec) || 0), true);
                } else if (method === 'setPlaybackRate') {
                    const rate = Number(value) || 1;
                    try {
                        const avail = ytPlayer.getAvailablePlaybackRates?.();
                        if (Array.isArray(avail) && avail.length > 0) {
                            const closest = avail.reduce((prev: number, curr: number) =>
                                Math.abs(curr - rate) < Math.abs(prev - rate) ? curr : prev
                            );
                            ytPlayer.setPlaybackRate?.(closest);
                        } else {
                            ytPlayer.setPlaybackRate?.(rate);
                        }
                    } catch {
                        ytPlayer.setPlaybackRate?.(rate);
                    }
                }
                return;
            } catch {}
        }

        // 3. Bunny Stream official Player.js SDK instance (iframe fallback mode)
        const bunnyPlayer = bunnyPlayerRef.current;
        let sentViaBunnySdk = false;
        if (isBunnyVideo && !useNativeVideo && bunnyPlayer) {
            try {
                if (playerReadyRef.current) {
                    bunnyPlayer.isReady = true;
                    bunnyPlayer.loaded = true;
                }
                if (method === 'play') {
                    bunnyPlayer.play?.();
                    sentViaBunnySdk = true;
                } else if (method === 'pause') {
                    bunnyPlayer.pause?.();
                    sentViaBunnySdk = true;
                } else if (method === 'mute') {
                    bunnyPlayer.mute?.();
                    sentViaBunnySdk = true;
                } else if (method === 'unmute') {
                    bunnyPlayer.unmute?.();
                    sentViaBunnySdk = true;
                } else if (method === 'setCurrentTime' || method === 'seek') {
                    const targetSec = typeof value === 'number' ? value : (Array.isArray(value) ? value[0] : 0);
                    bunnyPlayer.setCurrentTime?.(targetSec);
                    sentViaBunnySdk = true;
                } else if (method === 'setPlaybackRate') {
                    const rate = Number(value) || 1;
                    if (typeof bunnyPlayer.setPlaybackRate === 'function') {
                        bunnyPlayer.setPlaybackRate(rate);
                        sentViaBunnySdk = Boolean(bunnyPlayer.isReady);
                    } else if (typeof bunnyPlayer.send === 'function') {
                        bunnyPlayer.send({ method: 'setPlaybackRate', value: rate });
                        sentViaBunnySdk = Boolean(bunnyPlayer.isReady);
                    }
                }
            } catch {}
        }

        // 4. Direct iframe postMessage fallback
        if (!iframeRef.current?.contentWindow) return;
        try {
            const cw = iframeRef.current.contentWindow;
            const target = iframeOrigin || '*';

            if (isYouTubeVideo) {
                if (method === 'play') {
                    cw.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), target);
                } else if (method === 'pause') {
                    cw.postMessage(JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }), target);
                } else if (method === 'mute') {
                    cw.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: [] }), target);
                } else if (method === 'unmute') {
                    cw.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), target);
                } else if (method === 'setCurrentTime' || method === 'seek') {
                    const targetSec = typeof value === 'number' ? value : (Array.isArray(value) ? value[0] : 0);
                    cw.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [targetSec, true] }), target);
                } else if (method === 'setPlaybackRate') {
                    const rate = Number(value) || 1;
                    cw.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [rate] }), target);
                }
                return;
            }

            if (method === 'setPlaybackRate') {
                if (!sentViaBunnySdk) {
                    const rate = Number(value) || 1;
                    cw.postMessage(JSON.stringify({
                        context: 'player.js',
                        version: '0.0.11',
                        method: 'setPlaybackRate',
                        value: rate,
                    }), target);
                }
            } else if (method === 'setCurrentTime' || method === 'seek') {
                if (!sentViaBunnySdk) {
                    const targetSec = typeof value === 'number' ? value : (Array.isArray(value) ? value[0] : 0);
                    cw.postMessage(JSON.stringify({
                        context: 'player.js',
                        version: '0.0.11',
                        method: 'setCurrentTime',
                        value: targetSec,
                    }), target);
                }
            } else if (!sentViaBunnySdk) {
                cw.postMessage(JSON.stringify({
                    context: 'player.js',
                    version: '0.0.11',
                    method,
                    value,
                }), target);
            }
        } catch (err) {}
    }, [useNativeVideo, isBunnyVideo, isYouTubeVideo, iframeOrigin]);

    const clearSpeedRetryTimers = useCallback(() => {
        speedRetryTimersRef.current.forEach(t => clearTimeout(t));
        speedRetryTimersRef.current = [];
    }, []);

    const dispatchSpeedOnce = useCallback((speed: number) => {
        sendPlayerCommand('setPlaybackRate', speed);
        const videoEl = nativeVideoRef.current || (playerContainerRef.current?.querySelector('video') as HTMLVideoElement | null);
        if (videoEl) {
            try {
                videoEl.defaultPlaybackRate = speed;
                videoEl.playbackRate = speed;
            } catch {}
        }
    }, [sendPlayerCommand]);

    const applyPlaybackSpeed = useCallback((speed: number) => {
        clearSpeedRetryTimers();
        dispatchSpeedOnce(speed);
        const t1 = setTimeout(() => dispatchSpeedOnce(pendingSpeedRef.current || speed), useNativeVideo ? 120 : 250);
        const t2 = setTimeout(() => dispatchSpeedOnce(pendingSpeedRef.current || speed), useNativeVideo ? 400 : 750);
        speedRetryTimersRef.current = [t1, t2];
    }, [clearSpeedRetryTimers, dispatchSpeedOnce, useNativeVideo]);

    useEffect(() => {
        return () => clearSpeedRetryTimers();
    }, [clearSpeedRetryTimers]);

    useEffect(() => {
        const vid = nativeVideoRef.current;
        if (useNativeVideo && vid) {
            try {
                vid.defaultPlaybackRate = playbackSpeed;
                vid.playbackRate = playbackSpeed;
            } catch {}
        }
    }, [playbackSpeed, useNativeVideo, videoElement, currentVideoId]);

    const handleSpeedChange = useCallback((speed: number) => {
        pendingSpeedRef.current = speed;
        lastSpeedSetAtRef.current = Date.now();
        lastExternalSpeedFixRef.current = Date.now();
        setPlaybackSpeed(speed);
        setIsSpeedMenuOpen(false);
        if (useNativeVideo && nativeVideoRef.current) {
            try {
                nativeVideoRef.current.defaultPlaybackRate = speed;
                nativeVideoRef.current.playbackRate = speed;
            } catch {}
        }
        applyPlaybackSpeed(speed);
        if (isBunnyVideo && !useNativeVideo && speed !== 1 && !speedHintShownRef.current) {
            setTimeout(() => {
                if (!bunnyIframeSupportsSpeedRef.current && !speedHintShownRef.current) {
                    speedHintShownRef.current = true;
                    toast({
                        title: isArabic ? 'تغيير السرعة من إعدادات المشغل' : 'Change Speed in Player Settings',
                        description: isArabic
                            ? 'للفيديوهات المحمية بتشفير DRM، اضغط على أيقونة الترس (⚙️) داخل الفيديو لاختيار السرعة.'
                            : 'For DRM-protected videos, tap the gear icon (⚙️) inside the video player to set speed.',
                    });
                }
            }, 450);
        }
        scheduleControlsHide();
    }, [useNativeVideo, isBunnyVideo, applyPlaybackSpeed, scheduleControlsHide, toast, isArabic]);

    const applyHlsQuality = useCallback((hls: Hls | null, quality: VideoQualityOption, isInitialStartup = false) => {
        if (!hls || !Array.isArray(hls.levels) || hls.levels.length === 0) return;

        // Strictly cap selectable HLS levels to 720p max and pick exact or closest level to 720 or 480
        let bestIdx = -1;
        let bestDiff = Infinity;
        hls.levels.forEach((lvl, idx) => {
            const h = Number(lvl.height || 0);
            if (h > 720) return;
            const diff = Math.abs(h - quality);
            if (h === quality) {
                bestIdx = idx;
                bestDiff = -1;
            } else if (diff < bestDiff) {
                bestDiff = diff;
                bestIdx = idx;
            }
        });

        // Fallback if stream only provides higher levels
        if (bestIdx < 0) {
            hls.levels.forEach((lvl, idx) => {
                const h = Number(lvl.height || 0);
                const diff = Math.abs(h - quality);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    bestIdx = idx;
                }
            });
        }

        if (bestIdx >= 0) {
            hls.autoLevelCapping = bestIdx;
            if (isInitialStartup) {
                // Set start/load level BEFORE startLoad() so HLS fetches only the target quality once with zero buffer flush
                hls.startLevel = bestIdx;
                hls.loadLevel = bestIdx;
                hls.nextLevel = bestIdx;
            } else {
                hls.nextLevel = bestIdx;
                hls.currentLevel = bestIdx;
            }
        }

        const vid = nativeVideoRef.current;
        if (vid) {
            const targetRate = pendingSpeedRef.current || 1;
            try {
                vid.defaultPlaybackRate = targetRate;
                if (Math.abs(vid.playbackRate - targetRate) > 0.01) {
                    vid.playbackRate = targetRate;
                }
            } catch {}
        }
    }, []);

    const buildSafariQualityUrl = useCallback((baseUrl: string, q: VideoQualityOption) => {
        if (!baseUrl.includes('/api/stream/hls')) return baseUrl;
        const cleaned = baseUrl.replace(/([?&])q=(480|720)/g, '').replace(/[?&]$/, '');
        return `${cleaned}${cleaned.includes('?') ? '&' : '?'}q=${q}`;
    }, []);

    const handleQualityChange = useCallback((quality: VideoQualityOption) => {
        selectedQualityRef.current = quality;
        setSelectedQuality(quality);
        setIsQualityMenuOpen(false);

        if (hlsInstanceRef.current) {
            applyHlsQuality(hlsInstanceRef.current, quality);
        } else if (useNativeVideo && nativeVideoRef.current && nativeMediaUrl.includes('/api/stream/hls')) {
            // Native Safari / iOS HLS source switch via &q=480|720 without losing position or speed
            const vid = nativeVideoRef.current;
            const wasPlaying = !vid.paused && !vid.ended;
            const savedTime = vid.currentTime || 0;
            const targetRate = pendingSpeedRef.current || 1;
            const nextSrc = buildSafariQualityUrl(nativeMediaUrl, quality);
            if (vid.getAttribute('src') !== nextSrc) {
                const restoreOnLoaded = () => {
                    try {
                        if (savedTime > 0 && Number.isFinite(vid.duration) && savedTime < vid.duration) {
                            vid.currentTime = savedTime;
                        }
                        vid.defaultPlaybackRate = targetRate;
                        vid.playbackRate = targetRate;
                        if (wasPlaying) {
                            vid.play().catch(() => {});
                        }
                    } catch {}
                };
                vid.addEventListener('loadedmetadata', restoreOnLoaded, { once: true });
                vid.src = nextSrc;
                vid.load();
            }
        } else if (isBunnyVideo && useBunnyIframeFallback) {
            try {
                iframeRef.current?.contentWindow?.postMessage(
                    { event: 'setQuality', quality: `${quality}p` },
                    iframeOrigin
                );
            } catch {}
        }

        scheduleControlsHide();
    }, [applyHlsQuality, buildSafariQualityUrl, useNativeVideo, nativeMediaUrl, isBunnyVideo, useBunnyIframeFallback, iframeOrigin, scheduleControlsHide]);

    // Attach HLS.js / native source for Bunny Stream & direct videos so playbackRate & quality work everywhere
    useEffect(() => {
        if (!useNativeVideo || !nativeMediaUrl || !videoElement) return;
        const videoEl = videoElement;

        if (hlsInstanceRef.current) {
            hlsInstanceRef.current.destroy();
            hlsInstanceRef.current = null;
        }

        const isHls = nativeMediaUrl.toLowerCase().includes('.m3u8');
        if (isHls) {
            if (Hls.isSupported()) {
                let recoveredMediaError = false;
                let retriedNetworkError = false;
                const hls = new Hls({
                    enableWorker: false,
                    autoStartLoad: false,
                    startFragPrefetch: true,
                    lowLatencyMode: false,
                    maxBufferLength: 15,
                    maxMaxBufferLength: 45,
                    backBufferLength: 30,
                    capLevelToPlayerSize: false,
                    startLevel: -1,
                });
                hlsInstanceRef.current = hls;

                hls.on(Hls.Events.MEDIA_ATTACHED, () => {
                    hls.loadSource(nativeMediaUrl);
                });
                hls.attachMedia(videoEl);

                hls.on(Hls.Events.MANIFEST_PARSED, () => {
                    try {
                        const rate = pendingSpeedRef.current || 1;
                        videoEl.defaultPlaybackRate = rate;
                        videoEl.playbackRate = rate;
                    } catch {}

                    setAvailableQualities([720, 480]);
                    applyHlsQuality(hls, selectedQualityRef.current, true);
                    hls.startLoad(0);

                    if (wantToPlayRef.current && videoEl.paused) {
                        videoEl.play().catch(() => {});
                    }
                });

                hls.on(Hls.Events.FRAG_BUFFERED, () => {
                    if (wantToPlayRef.current && videoEl.paused && videoEl.readyState >= 2) {
                        videoEl.play().catch(() => {});
                    } else if (!videoEl.paused && videoEl.readyState >= 2) {
                        setIsBuffering(false);
                    }
                });

                hls.on(Hls.Events.LEVEL_SWITCHED, () => {
                    try {
                        const targetRate = pendingSpeedRef.current || 1;
                        if (Math.abs(videoEl.playbackRate - targetRate) > 0.01) {
                            videoEl.defaultPlaybackRate = targetRate;
                            videoEl.playbackRate = targetRate;
                        }
                    } catch {}
                });

                hls.on(Hls.Events.ERROR, (_event, data) => {
                    if (!data.fatal) return;
                    const httpStatus = Number((data as any)?.response?.code || 0);
                    const isAuthOrMissing = httpStatus === 401 || httpStatus === 403 || httpStatus === 404 || httpStatus === 422;

                    if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recoveredMediaError) {
                        recoveredMediaError = true;
                        hls.recoverMediaError();
                        return;
                    }
                    if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !retriedNetworkError && !isAuthOrMissing) {
                        retriedNetworkError = true;
                        hls.startLoad();
                        return;
                    }

                    hls.destroy();
                    if (hlsInstanceRef.current === hls) {
                        hlsInstanceRef.current = null;
                    }

                    // If the server HLS proxy explicitly returned 401/403/404, Bunny CDN requires the embed player
                    // (e.g. MediaCage DRM or still encoding) — jump directly to the Bunny iframe without stalling.
                    if (isAuthOrMissing && isBunnyVideo) {
                        setIsBuffering(false);
                        setAvailableQualities([720, 480]);
                        setUseBunnyIframeFallback(true);
                        return;
                    }

                    if (!hlsLoadSourceFallbackDirect && parsedVideo?.hlsUrl && nativeMediaUrl !== parsedVideo.hlsUrl) {
                        setHlsLoadSourceFallbackDirect(true);
                        return;
                    }

                    setIsBuffering(false);
                    if (isBunnyVideo) {
                        setAvailableQualities([720, 480]);
                        setUseBunnyIframeFallback(true);
                    }
                });

                return () => {
                    hls.destroy();
                    if (hlsInstanceRef.current === hls) {
                        hlsInstanceRef.current = null;
                    }
                };
            } else if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
                setAvailableQualities([720, 480]);
                const safariUrl = buildSafariQualityUrl(nativeMediaUrl, selectedQualityRef.current);
                videoEl.src = safariUrl;
                const rate = pendingSpeedRef.current || 1;
                videoEl.defaultPlaybackRate = rate;
                videoEl.playbackRate = rate;
                const onErr = () => {
                    if (!hlsLoadSourceFallbackDirect && parsedVideo?.hlsUrl && nativeMediaUrl !== parsedVideo.hlsUrl) {
                        setHlsLoadSourceFallbackDirect(true);
                        return;
                    }
                    setIsBuffering(false);
                    if (isBunnyVideo) {
                        setAvailableQualities([720, 480]);
                        setUseBunnyIframeFallback(true);
                    }
                };
                videoEl.addEventListener('error', onErr);
                return () => {
                    videoEl.removeEventListener('error', onErr);
                };
            } else if (isBunnyVideo) {
                setIsBuffering(false);
                setAvailableQualities([720, 480]);
                setUseBunnyIframeFallback(true);
            }
        } else {
            videoEl.src = nativeMediaUrl;
            videoEl.load();
            const rate = pendingSpeedRef.current || 1;
            videoEl.defaultPlaybackRate = rate;
            videoEl.playbackRate = rate;
        }
    }, [videoElement, useNativeVideo, nativeMediaUrl, isBunnyVideo, hlsLoadSourceFallbackDirect, parsedVideo?.hlsUrl, applyHlsQuality, buildSafariQualityUrl]);

    // Safety watchdog: never allow the "Loading video..." spinner to freeze forever at 00:00
    useEffect(() => {
        if (!isBuffering || isPlaying) return;

        const timeoutMs = useNativeVideo
            ? (isBunnyVideo ? 6500 : 12000)
            : (isYouTubeVideo ? 5000 : 2500);

        const timer = setTimeout(() => {
            if (useNativeVideo && isBunnyVideo) {
                const vid = nativeVideoRef.current;
                if (!vid || (vid.readyState < 2 && vid.currentTime === 0)) {
                    setIsBuffering(false);
                    setAvailableQualities([720, 480]);
                    setUseBunnyIframeFallback(true);
                }
                return;
            }
            if (!useNativeVideo && !isYouTubeVideo && !hasConfirmedIframePlayRef.current) {
                setIsBuffering(false);
                return;
            }
            if (isYouTubeVideo) {
                setIsBuffering(false);
            }
        }, timeoutMs);

        return () => clearTimeout(timer);
    }, [isBuffering, isPlaying, useNativeVideo, isBunnyVideo, isYouTubeVideo]);

    // Mount official YouTube IFrame Player API when playing YouTube videos
    useEffect(() => {
        if (!isYouTubeVideo || !youtubeVideoId || !ytHostElement) return;
        let cancelled = false;
        ytReadyRef.current = false;

        loadYouTubeIframeApi().then((YT) => {
            if (cancelled || !YT?.Player || !ytHostElement) return;
            try {
                if (ytPlayerRef.current) {
                    ytPlayerRef.current.destroy?.();
                    ytPlayerRef.current = null;
                }
                ytHostElement.innerHTML = '';
                const mountNode = document.createElement('div');
                mountNode.style.width = '100%';
                mountNode.style.height = '100%';
                ytHostElement.appendChild(mountNode);

                const player = new YT.Player(mountNode, {
                    width: '100%',
                    height: '100%',
                    videoId: youtubeVideoId,
                    host: 'https://www.youtube-nocookie.com',
                    playerVars: {
                        autoplay: 0,
                        controls: 0,
                        disablekb: 1,
                        fs: 0,
                        iv_load_policy: 3,
                        modestbranding: 1,
                        playsinline: 1,
                        rel: 0,
                        enablejsapi: 1,
                        origin: typeof window !== 'undefined' ? window.location.origin : undefined,
                    },
                    events: {
                        onReady: (e: any) => {
                            if (cancelled) return;
                            ytReadyRef.current = true;
                            try {
                                const dur = e.target.getDuration?.();
                                if (typeof dur === 'number' && dur > 0) setDuration(dur);
                                e.target.setPlaybackRate?.(pendingSpeedRef.current || 1);
                                if (wantToPlayRef.current) {
                                    e.target.playVideo?.();
                                }
                            } catch {}
                        },
                        onStateChange: (e: any) => {
                            if (cancelled) return;
                            const st = e.data;
                            if (st === 1) {
                                setIsPlaying(true);
                                setIsBuffering(false);
                                setHasStarted(true);
                                try {
                                    const dur = e.target.getDuration?.();
                                    if (typeof dur === 'number' && dur > 0) setDuration(dur);
                                    const targetRate = pendingSpeedRef.current || 1;
                                    if (Math.abs((e.target.getPlaybackRate?.() || 1) - targetRate) > 0.01) {
                                        e.target.setPlaybackRate?.(targetRate);
                                    }
                                } catch {}
                            } else if (st === 3) {
                                setIsBuffering(true);
                            } else if (st === 2 || st === 0 || st === -1) {
                                wantToPlayRef.current = false;
                                setIsPlaying(false);
                                setIsBuffering(false);
                            }
                        },
                        onPlaybackRateChange: (e: any) => {
                            if (cancelled) return;
                            const r = Number(e.data);
                            const targetRate = pendingSpeedRef.current || 1;
                            if (Date.now() - lastSpeedSetAtRef.current < 600) return;
                            // Never let YouTube reset user's chosen speed on its own; re-assert targetRate instead
                            if (Math.abs(r - targetRate) > 0.01 && Date.now() - lastExternalSpeedFixRef.current > 500) {
                                lastExternalSpeedFixRef.current = Date.now();
                                try {
                                    e.target?.setPlaybackRate?.(targetRate);
                                } catch {}
                            }
                        },
                        onError: () => {
                            if (cancelled) return;
                            wantToPlayRef.current = false;
                            setIsPlaying(false);
                            setIsBuffering(false);
                        },
                    },
                });
                ytPlayerRef.current = player;
            } catch {}
        });

        return () => {
            cancelled = true;
            ytReadyRef.current = false;
            try {
                ytPlayerRef.current?.destroy?.();
            } catch {}
            ytPlayerRef.current = null;
        };
    }, [ytHostElement, isYouTubeVideo, youtubeVideoId]);

    // Poll YouTube player currentTime & duration accurately ONLY while YouTube is truly playing (state === 1)
    useEffect(() => {
        if (!isYouTubeVideo || !isPlaying) return;
        const timer = setInterval(() => {
            const p = ytPlayerRef.current;
            if (!p || !ytReadyRef.current || isSeekingRef.current) return;
            if (Date.now() - lastSeekAtRef.current < 700) return;
            try {
                if (p.getPlayerState?.() !== 1) return;
                const cur = p.getCurrentTime?.();
                const dur = p.getDuration?.();
                if (typeof cur === 'number' && !isNaN(cur)) setCurrentTime(cur);
                if (typeof dur === 'number' && dur > 0) setDuration(dur);
            } catch {}
        }, 250);
        return () => clearInterval(timer);
    }, [isYouTubeVideo, isPlaying]);

    // Attach official Bunny Player.js SDK to Bunny iframes (used only when in iframe fallback mode)
    const initBunnyPlayer = useCallback(async () => {
        if (!isBunnyVideo || useNativeVideo || !iframeRef.current) return;
        const playerjs = await loadBunnyPlayerJs();
        if (!playerjs?.Player || !iframeRef.current) return;

        if (bunnyPlayerRef.current && bunnyPlayerRef.current.__iframeEl === iframeRef.current) {
            if (pendingSpeedRef.current !== 1) {
                applyPlaybackSpeed(pendingSpeedRef.current);
            }
            return;
        }

        try {
            const player = new playerjs.Player(iframeRef.current);
            player.__iframeEl = iframeRef.current;
            // Ensure post-load initialization does not stall inside Player.js send() queue
            player.loaded = true;
            bunnyPlayerRef.current = player;

            const bindPlayerListeners = () => {
                if (player.__listenersBound) return;
                player.__listenersBound = true;

                player.on('play', () => {
                    hasConfirmedIframePlayRef.current = true;
                    setIsPlaying(true);
                    setIsBuffering(false);
                    setHasStarted(true);
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                });

                player.on('pause', () => {
                    hasConfirmedIframePlayRef.current = false;
                    wantToPlayRef.current = false;
                    setIsPlaying(false);
                    setIsBuffering(false);
                });

                player.on('ended', () => {
                    hasConfirmedIframePlayRef.current = false;
                    wantToPlayRef.current = false;
                    setIsPlaying(false);
                    setIsBuffering(false);
                });

                player.on('error', () => {
                    setIsBuffering(false);
                });

                player.on('seeked', () => {
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                });

                player.on('timeupdate', (val: any) => {
                    lastRealTimeUpdateRef.current = Date.now();
                    if (typeof val?.seconds === 'number' && !isNaN(val.seconds)) {
                        if (val.seconds > 0) {
                            hasConfirmedIframePlayRef.current = true;
                            setIsBuffering(false);
                            setHasStarted(true);
                        }
                        if (!isSeekingRef.current && Date.now() - lastSeekAtRef.current >= 700) {
                            setCurrentTime(val.seconds);
                        }
                    }
                    if (typeof val?.duration === 'number' && val.duration > 0) setDuration(val.duration);
                });

                player.on('playbackratechange', (val: any) => {
                    const reportedRate = Number(val?.playbackRate ?? val?.value ?? val);
                    if (!reportedRate || isNaN(reportedRate)) return;
                    const targetRate = pendingSpeedRef.current || 1;
                    // If the player reset back to 1x right after a seek/start, re-assert our speed
                    if (Date.now() - lastSpeedSetAtRef.current < 800) return;
                    if (Date.now() - lastSeekAtRef.current < 1200 && Math.abs(reportedRate - 1) < 0.01 && Math.abs(targetRate - 1) > 0.01) {
                        if (Date.now() - lastExternalSpeedFixRef.current > 500) {
                            lastExternalSpeedFixRef.current = Date.now();
                            applyPlaybackSpeed(targetRate);
                        }
                        return;
                    }
                    // Otherwise respect the user's speed choice made directly inside Bunny's player gear menu
                    if (Math.abs(reportedRate - targetRate) > 0.01) {
                        pendingSpeedRef.current = reportedRate;
                        setPlaybackSpeed(reportedRate);
                    }
                });
            };

            // Bind immediately so events work even if Bunny iframe emitted "ready" before Player.js finished loading
            bindPlayerListeners();

            // Request Bunny's Receiver to re-emit its ready event in case it fired before Player() attached
            try {
                iframeRef.current.contentWindow?.postMessage(JSON.stringify({
                    context: 'player.js',
                    version: '0.0.11',
                    method: 'addEventListener',
                    value: 'ready',
                }), iframeOrigin || '*');
            } catch {}

            player.on('ready', () => {
                playerReadyRef.current = true;
                player.isReady = true;
                player.loaded = true;
                if (typeof player.supports === 'function') {
                    try {
                        bunnyIframeSupportsSpeedRef.current = Boolean(player.supports('method', 'setPlaybackRate'));
                    } catch {}
                }
                bindPlayerListeners();
                try {
                    player.getDuration?.((d: number) => {
                        if (typeof d === 'number' && d > 0) setDuration(d);
                    });
                } catch {}

                if (pendingSpeedRef.current !== 1) {
                    applyPlaybackSpeed(pendingSpeedRef.current);
                }
                if (wantToPlayRef.current) {
                    try {
                        player.play?.();
                    } catch {}
                }
            });
        } catch {}
    }, [isBunnyVideo, useNativeVideo, iframeOrigin, applyPlaybackSpeed]);

    // Preload Bunny Player.js script when falling back to Bunny iframe
    useEffect(() => {
        if (isBunnyVideo && !useNativeVideo) {
            loadBunnyPlayerJs().then(() => {
                if (iframeRef.current) {
                    initBunnyPlayer();
                }
            });
        }
    }, [isBunnyVideo, useNativeVideo, embedUrl, initBunnyPlayer]);

    const handleIframeLoad = useCallback(() => {
        playerReadyRef.current = true;
        if (isBunnyVideo && !useNativeVideo) {
            initBunnyPlayer();
        } else if (!isYouTubeVideo) {
            sendPlayerCommand('addEventListener', 'ready');
            sendPlayerCommand('addEventListener', 'play');
            sendPlayerCommand('addEventListener', 'pause');
            sendPlayerCommand('addEventListener', 'timeupdate');
            sendPlayerCommand('addEventListener', 'seeked');
            sendPlayerCommand('addEventListener', 'ended');
            sendPlayerCommand('addEventListener', 'playbackratechange');
        }
        if (pendingSpeedRef.current !== 1) {
            applyPlaybackSpeed(pendingSpeedRef.current);
        }
    }, [isBunnyVideo, useNativeVideo, isYouTubeVideo, initBunnyPlayer, sendPlayerCommand, applyPlaybackSpeed]);

    useEffect(() => {
        playerReadyRef.current = false;
        bunnyPlayerRef.current = null;
        hasConfirmedIframePlayRef.current = false;
        bunnyIframeSupportsSpeedRef.current = true;
        speedHintShownRef.current = false;
        lastRealTimeUpdateRef.current = 0;
        lastSeekAtRef.current = 0;
        isSeekingRef.current = false;
        setIsSeekingActive(false);
        seekPreviewTimeRef.current = null;
        setSeekPreviewTime(null);
        setUseBunnyIframeFallback(false);
        setHlsLoadSourceFallbackDirect(false);
        selectedQualityRef.current = 720;
        setSelectedQuality(720);
        setAvailableQualities([]);
        clearSpeedRetryTimers();
        wantToPlayRef.current = false;
        setIsPlaying(false);
        setIsBuffering(false);
        setHasStarted(false);
        setCurrentTime(0);
        setDuration(0);
        setShowControls(true);
        setIsSpeedMenuOpen(false);
        setIsQualityMenuOpen(false);
    }, [currentVideoId, clearSpeedRetryTimers]);

    const togglePlayPause = useCallback(() => {
        const nativeVid = nativeVideoRef.current;
        const currentlyActive = (useNativeVideo && nativeVid)
            ? (!nativeVid.paused || wantToPlayRef.current)
            : (isYouTubeVideo && ytPlayerRef.current && ytReadyRef.current)
                ? (ytPlayerRef.current.getPlayerState?.() === 1 || wantToPlayRef.current)
                : (isPlaying || wantToPlayRef.current);

        const next = !currentlyActive;
        wantToPlayRef.current = next;

        if (useNativeVideo && nativeVid) {
            if (next) {
                setHasStarted(true);
                if (nativeVid.readyState < 3) {
                    setIsBuffering(true);
                }
                if (hlsInstanceRef.current) {
                    try { hlsInstanceRef.current.startLoad(); } catch {}
                }
            } else {
                setIsBuffering(false);
            }
        } else {
            if (next) {
                setHasStarted(true);
                setIsBuffering(true);
            } else {
                setIsPlaying(false);
                setIsBuffering(false);
            }
        }

        if (next && typeof window !== 'undefined') {
            // Prime speechSynthesis inside the user Play tap so iOS/Android allows watermark TTS
            try {
                if ('speechSynthesis' in window && window.speechSynthesis.paused) {
                    window.speechSynthesis.resume();
                }
                window.dispatchEvent(new Event('mol5saty_tts_unlock'));
            } catch {}
        }
        sendPlayerCommand(next ? 'play' : 'pause');
        if (next && pendingSpeedRef.current !== 1) {
            applyPlaybackSpeed(pendingSpeedRef.current);
        }
        scheduleControlsHide();
    }, [useNativeVideo, isYouTubeVideo, isPlaying, sendPlayerCommand, applyPlaybackSpeed, scheduleControlsHide]);

    const handleSkipBackward = useCallback(() => {
        const target = Math.max(0, currentTime - 10);
        lastSeekAtRef.current = Date.now();
        setCurrentTime(target);
        sendPlayerCommand('setCurrentTime', target);
        scheduleControlsHide();
    }, [currentTime, sendPlayerCommand, scheduleControlsHide]);

    const handleSkipForward = useCallback(() => {
        const target = duration > 0 ? Math.min(duration, currentTime + 10) : currentTime + 10;
        lastSeekAtRef.current = Date.now();
        setCurrentTime(target);
        sendPlayerCommand('setCurrentTime', target);
        scheduleControlsHide();
    }, [currentTime, duration, sendPlayerCommand, scheduleControlsHide]);

    const toggleMute = useCallback(() => {
        const next = !isMuted;
        setIsMuted(next);
        sendPlayerCommand(next ? 'mute' : 'unmute');
        scheduleControlsHide();
    }, [isMuted, sendPlayerCommand, scheduleControlsHide]);

    useEffect(() => {
        const handlePlayerMessage = (e: MessageEvent) => {
            try {
                let data = e.data;
                if (typeof data === 'string') {
                    try { data = JSON.parse(data); } catch { return; }
                }
                if (!data || typeof data !== 'object') return;

                // Handle YouTube iframe JS API messages
                if (data.event === 'infoDelivery' && data.info && typeof data.info === 'object') {
                    if (!isSeekingRef.current && Date.now() - lastSeekAtRef.current >= 700 && typeof data.info.currentTime === 'number' && !isNaN(data.info.currentTime)) {
                        setCurrentTime(data.info.currentTime);
                    }
                    if (typeof data.info.duration === 'number' && data.info.duration > 0) setDuration(data.info.duration);
                    if (typeof data.info.playbackRate === 'number' && !isNaN(data.info.playbackRate)) {
                        const targetRate = pendingSpeedRef.current || 1;
                        if (Date.now() - lastSpeedSetAtRef.current > 600 && Math.abs(data.info.playbackRate - targetRate) > 0.01 && Date.now() - lastExternalSpeedFixRef.current > 500) {
                            lastExternalSpeedFixRef.current = Date.now();
                            applyPlaybackSpeed(targetRate);
                        }
                    }
                    if (typeof data.info.playerState === 'number') {
                        if (data.info.playerState === 1) {
                            setIsPlaying(true);
                            setIsBuffering(false);
                            setHasStarted(true);
                        } else if (data.info.playerState === 2 || data.info.playerState === 0 || data.info.playerState === -1) {
                            setIsPlaying(false);
                            setIsBuffering(false);
                        }
                    }
                    return;
                }
                if (data.event === 'onPlaybackRateChange' && typeof data.info === 'number') {
                    if (Date.now() - lastSpeedSetAtRef.current < 600) return;
                    const r = Number(data.info);
                    const targetRate = pendingSpeedRef.current || 1;
                    if (Math.abs(r - targetRate) > 0.01 && Date.now() - lastExternalSpeedFixRef.current > 500) {
                        lastExternalSpeedFixRef.current = Date.now();
                        applyPlaybackSpeed(targetRate);
                    }
                    return;
                }

                const evtName = data.event || data.method || data.type;
                if (evtName === 'error' && data.context === 'player.js') {
                    const errMsg = String(data.value?.msg || data.value || '').toLowerCase();
                    if (errMsg.includes('setplaybackrate') || errMsg.includes('playbackrate')) {
                        bunnyIframeSupportsSpeedRef.current = false;
                    }
                }
                if (evtName === 'ready' || (data.context === 'player.js' && !playerReadyRef.current)) {
                    playerReadyRef.current = true;
                    if (Array.isArray(data.value?.methods)) {
                        bunnyIframeSupportsSpeedRef.current = data.value.methods.includes('setPlaybackRate');
                    }
                    if (bunnyPlayerRef.current) {
                        bunnyPlayerRef.current.isReady = true;
                        bunnyPlayerRef.current.loaded = true;
                    }
                    if (!bunnyPlayerRef.current) {
                        sendPlayerCommand('addEventListener', 'play');
                        sendPlayerCommand('addEventListener', 'pause');
                        sendPlayerCommand('addEventListener', 'timeupdate');
                        sendPlayerCommand('addEventListener', 'seeked');
                        sendPlayerCommand('addEventListener', 'ended');
                        sendPlayerCommand('addEventListener', 'playbackratechange');
                    }
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                }
                if (evtName === 'play' || evtName === 'playing') {
                    hasConfirmedIframePlayRef.current = true;
                    setIsPlaying(true);
                    setIsBuffering(false);
                    setHasStarted(true);
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                } else if (evtName === 'seeked') {
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                } else if (evtName === 'pause' || evtName === 'ended') {
                    hasConfirmedIframePlayRef.current = false;
                    wantToPlayRef.current = false;
                    setIsPlaying(false);
                    setIsBuffering(false);
                } else if (evtName === 'playbackratechange' || evtName === 'ratechange' || evtName === 'playbackRate') {
                    const reportedRate = Number(data.value?.playbackRate ?? data.value ?? data.playbackRate);
                    if (!reportedRate || isNaN(reportedRate)) return;
                    const targetRate = pendingSpeedRef.current || 1;
                    if (Date.now() - lastSpeedSetAtRef.current < 800) return;
                    if (Date.now() - lastSeekAtRef.current < 1200 && Math.abs(reportedRate - 1) < 0.01 && Math.abs(targetRate - 1) > 0.01) {
                        if (Date.now() - lastExternalSpeedFixRef.current > 500) {
                            lastExternalSpeedFixRef.current = Date.now();
                            applyPlaybackSpeed(targetRate);
                        }
                    } else if (Math.abs(reportedRate - targetRate) > 0.01) {
                        pendingSpeedRef.current = reportedRate;
                        setPlaybackSpeed(reportedRate);
                    }
                } else if (evtName === 'timeupdate' || evtName === 'progress') {
                    lastRealTimeUpdateRef.current = Date.now();
                    const rawSec = typeof data.value?.seconds === 'number' ? data.value.seconds
                        : (typeof data.value?.currentTime === 'number' ? data.value.currentTime
                        : (typeof data.value === 'number' ? data.value
                        : (typeof data.seconds === 'number' ? data.seconds
                        : (typeof data.currentTime === 'number' ? data.currentTime
                        : (typeof data.time === 'number' ? data.time : null)))));
                    const dur = typeof data.value?.duration === 'number' ? data.value.duration
                        : (typeof data.duration === 'number' ? data.duration
                        : (typeof data.timeDuration === 'number' ? data.timeDuration : 0));
                    if (typeof rawSec === 'number' && !isNaN(rawSec) && rawSec >= 0) {
                        if (rawSec > 0) {
                            hasConfirmedIframePlayRef.current = true;
                            setIsBuffering(false);
                            setHasStarted(true);
                        }
                        if (!isSeekingRef.current && Date.now() - lastSeekAtRef.current >= 700) {
                            setCurrentTime(rawSec);
                        }
                    }
                    if (dur > 0) setDuration(dur);
                }
            } catch {}
        };

        window.addEventListener('message', handlePlayerMessage);
        return () => window.removeEventListener('message', handlePlayerMessage);
    }, [sendPlayerCommand, applyPlaybackSpeed]);

    // Ensure seek drag always commits & clears even if pointer/touch releases outside the range slider
    const commitSeekTime = useCallback((targetSec: number) => {
        const clamped = Math.max(0, duration > 0 ? Math.min(duration, targetSec) : targetSec);
        isSeekingRef.current = false;
        setIsSeekingActive(false);
        seekPreviewTimeRef.current = null;
        setSeekPreviewTime(null);
        lastSeekAtRef.current = Date.now();
        setCurrentTime(clamped);
        sendPlayerCommand('setCurrentTime', clamped);
    }, [duration, sendPlayerCommand]);

    useEffect(() => {
        if (!isSeekingActive || typeof window === 'undefined') return;
        const finishOutsideSeek = () => {
            if (!isSeekingRef.current) return;
            const target = seekPreviewTimeRef.current;
            if (target !== null) {
                commitSeekTime(target);
            } else {
                isSeekingRef.current = false;
                setIsSeekingActive(false);
                setSeekPreviewTime(null);
            }
        };
        window.addEventListener('pointerup', finishOutsideSeek);
        window.addEventListener('touchend', finishOutsideSeek);
        window.addEventListener('pointercancel', finishOutsideSeek);
        window.addEventListener('blur', finishOutsideSeek);
        return () => {
            window.removeEventListener('pointerup', finishOutsideSeek);
            window.removeEventListener('touchend', finishOutsideSeek);
            window.removeEventListener('pointercancel', finishOutsideSeek);
            window.removeEventListener('blur', finishOutsideSeek);
        };
    }, [isSeekingActive, commitSeekTime]);

    // Poll real Bunny Player.js currentTime when in iframe fallback mode (never fabricate synthetic progress ticks)
    useEffect(() => {
        if (!isPlaying || useNativeVideo || isYouTubeVideo) return;
        const interval = setInterval(() => {
            if (isSeekingRef.current || Date.now() - lastSeekAtRef.current < 700) return;
            if (bunnyPlayerRef.current && typeof bunnyPlayerRef.current.getCurrentTime === 'function') {
                try {
                    bunnyPlayerRef.current.getCurrentTime((sec: number) => {
                        if (!isSeekingRef.current && Date.now() - lastSeekAtRef.current >= 700 && typeof sec === 'number' && !isNaN(sec) && sec >= 0) {
                            lastRealTimeUpdateRef.current = Date.now();
                            setCurrentTime(sec);
                        }
                    });
                } catch {}
            }
        }, 500);
        return () => clearInterval(interval);
    }, [isPlaying, useNativeVideo, isYouTubeVideo]);

    useEffect(() => {
        const handleFsChange = () => {
            if (typeof document !== 'undefined') {
                const activeFs = document.fullscreenElement || (document as any).webkitFullscreenElement;
                if (activeFs && activeFs.tagName === 'IFRAME' && playerContainerRef.current) {
                    // An iframe bypassed container fullscreen! Transfer to container fullscreen immediately
                    try {
                        const exitPromise = document.exitFullscreen ? document.exitFullscreen() : Promise.resolve();
                        exitPromise.then(() => {
                            playerContainerRef.current?.requestFullscreen().catch(() => {});
                        }).catch(() => {});
                    } catch {}
                }
                setIsPlayerFullscreen(!!activeFs);
            }
        };

        const handleKeyDown = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

            if (e.key === 'f' || e.key === 'F') {
                if (!e.ctrlKey && !e.metaKey) togglePlayerFullscreen();
            } else if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
                e.preventDefault();
                togglePlayPause();
            } else if (e.key === 'ArrowLeft' || e.key === 'j' || e.key === 'J') {
                e.preventDefault();
                handleSkipBackward();
            } else if (e.key === 'ArrowRight' || e.key === 'l' || e.key === 'L') {
                e.preventDefault();
                handleSkipForward();
            } else if (e.key === 'm' || e.key === 'M') {
                e.preventDefault();
                toggleMute();
            }
        };

        document.addEventListener('fullscreenchange', handleFsChange);
        document.addEventListener('webkitfullscreenchange', handleFsChange);
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('fullscreenchange', handleFsChange);
            document.removeEventListener('webkitfullscreenchange', handleFsChange);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [togglePlayPause, handleSkipBackward, handleSkipForward, toggleMute]);

    const togglePlayerFullscreen = () => {
        if (typeof document === 'undefined') return;
        const activeFs = document.fullscreenElement || (document as any).webkitFullscreenElement;
        if (activeFs) {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            } else if ((document as any).webkitExitFullscreen) {
                (document as any).webkitExitFullscreen();
            }
        } else if (playerContainerRef.current) {
            const container = playerContainerRef.current as any;
            if (container.requestFullscreen) {
                container.requestFullscreen().catch(() => {});
            } else if (container.webkitRequestFullscreen) {
                container.webkitRequestFullscreen();
            }
        }
    };
    
    const clampCourseViewLimit = (val?: number | null) => Math.min(3, Math.max(1, Number(val) || 3));

    // Check if user has full access to the entire course (strict 1..3 view cap)
    const hasFullAccess = useMemo(() => {
        const currentCourse = course;
        if (!currentCourse) return false;
        if (isOwner || !currentCourse?.locked) return true;
        
        if (effectiveCourseAccess) {
            if (effectiveCourseAccess.fullAccess || effectiveCourseAccess.granted) {
                const limit = clampCourseViewLimit(effectiveCourseAccess.viewLimit ?? currentCourse?.viewLimit);
                return (effectiveCourseAccess.viewCount ?? 0) < limit;
            }
        }
        return false;
    }, [course, isOwner, effectiveCourseAccess]);

    // Check if views are exhausted (strict 1..3 view cap)
    const isViewsExhausted = useMemo(() => {
        if (!effectiveCourseAccess || isOwner || !course?.locked) return false;
        const limit = clampCourseViewLimit(effectiveCourseAccess.viewLimit ?? course?.viewLimit);
        return (effectiveCourseAccess.viewCount ?? 0) >= limit;
    }, [effectiveCourseAccess, isOwner, course]);

    // Unlocked unit IDs
    const unlockedUnitIdsSet = useMemo(() => {
        if (!course?.locked) {
            return new Set((units || []).map(u => u.id));
        }
        if (isViewsExhausted) {
            // View limit reached! All units are locked
            return new Set<string>();
        }
        if (hasFullAccess) {
            return new Set((units || []).map(u => u.id));
        }
        const uIds = effectiveCourseAccess?.unlockedUnitIds || [];
        return new Set(uIds);
    }, [hasFullAccess, isViewsExhausted, course, units, effectiveCourseAccess]);

    // Initialize or adapt current video to an unlocked unit video
    useEffect(() => {
        if (flatVideos.length > 0) {
            if (!currentVideoId) {
                // If user has specific unlocked units, pick the first video from an unlocked unit!
                const firstUnlockedVideo = flatVideos.find(v => {
                    const u = units.find(unit => unit.videos.some(vid => vid.id === v.id));
                    return u && (hasFullAccess || unlockedUnitIdsSet.has(u.id));
                });
                setCurrentVideoId(firstUnlockedVideo ? firstUnlockedVideo.id : flatVideos[0].id);
            } else {
                // If current video is from a locked unit, but user has another unlocked unit, auto-switch to unlocked unit
                const currentUnit = units.find(u => u.videos.some(v => v.id === currentVideoId));
                if (currentUnit && !hasFullAccess && !unlockedUnitIdsSet.has(currentUnit.id) && unlockedUnitIdsSet.size > 0) {
                    const availableVideo = flatVideos.find(v => {
                        const u = units.find(unit => unit.videos.some(vid => vid.id === v.id));
                        return u && unlockedUnitIdsSet.has(u.id);
                    });
                    if (availableVideo) {
                        setCurrentVideoId(availableVideo.id);
                    }
                }
            }
        }
    }, [flatVideos, currentVideoId, units, hasFullAccess, unlockedUnitIdsSet]);

    // currentVideo and embedUrl are computed above with video provider state

    const { data: history, isLoading: isHistoryLoading } = useDoc<WatchHistory>(useMemoFirebase(() => {
        const targetId = activeStudentId || user?.uid;
        if (!firestore || !targetId) return null;
        return doc(firestore, `students/${targetId}/watchHistory`, courseId);
    }, [firestore, activeStudentId, user?.uid, courseId]));

    const watchedVideoIds = useMemo(() => new Set(history?.watchedVideoIds || []), [history]);

    // Check which unit the current video belongs to
    const activeVideoUnit = useMemo(() => {
        if (!units || !currentVideoId) return null;
        return units.find(u => u.videos.some(v => v.id === currentVideoId)) || null;
    }, [units, currentVideoId]);

    const hasAccess = useMemo(() => {
        if (hasFullAccess) return true;
        if (!activeVideoUnit) return false;
        return unlockedUnitIdsSet.has(activeVideoUnit.id);
    }, [hasFullAccess, activeVideoUnit, unlockedUnitIdsSet]);

    const handleUnlockUnit = (unitId: string) => {
        setSelectedUnitForUnlock(unitId);
        setUnlockOpen(true);
    };

    const handleSwitchToUnlockedUnits = () => {
        const availableVideo = flatVideos.find(v => {
            const u = units.find(unit => unit.videos.some(vid => vid.id === v.id));
            return u && unlockedUnitIdsSet.has(u.id);
        });
        if (availableVideo) {
            setCurrentVideoId(availableVideo.id);
            setUnlockOpen(false);
        }
    };

    useEffect(() => {
        const currentCourse = course;
        if (!isCourseLoading && !isAccessLoading && currentCourse?.locked) {
            // Only auto-open if student has ZERO access (neither full nor any unit)
            const hasAnyAccess = hasFullAccess || unlockedUnitIdsSet.size > 0;
            if (!hasAnyAccess && user && !isOwner) {
                setUnlockOpen(true);
            } else {
                setUnlockOpen(false);
            }
        } else {
            setUnlockOpen(false);
        }

        // Grant 20 XP for free / public course access (once per course)
        if (currentCourse && !currentCourse.locked && user?.uid) {
            const xpClaimedKey = `claimed_course_xp_${user.uid}_${courseId}`;
            const hasClaimed = localStorage.getItem(xpClaimedKey) === 'true';
            if (!hasClaimed) {
                localStorage.setItem(xpClaimedKey, 'true');
                if (firestore) {
                    try {
                        const studentRef = doc(firestore, 'students', user.uid);
                        updateDoc(studentRef, {
                            xp: increment(20),
                            [`claimedCourseXp.${courseId}`]: true
                        }).catch(() => {});
                    } catch (e) {}
                }
                const curXp = parseInt(localStorage.getItem('student-xp-' + user.uid) || '0', 10);
                localStorage.setItem('student-xp-' + user.uid, (curXp + 20).toString());

                toast({
                    title: "🎉 Free Course Access (+20 XP)",
                    description: "You earned 20 XP for exploring this course!",
                });
            }
        }
    }, [isCourseLoading, isAccessLoading, course, hasAccess, user, courseId, firestore, toast]);


    useEffect(() => {
        // Log course viewer analytics for teacher
        if (!firestore || !user?.uid || !teacherId || !courseId || !course) return;

        let unitTitle = '';
        let lessonTitle = '';
        let uIdx = 1;
        let lIdx = 1;

        if (course.units && course.units.length > 0) {
            let found = false;
            for (let u = 0; u < course.units.length; u++) {
                const unit = course.units[u];
                if (unit.videos) {
                    for (let v = 0; v < unit.videos.length; v++) {
                        if (unit.videos[v].id === currentVideoId) {
                            unitTitle = unit.title || `Unit ${u + 1}`;
                            lessonTitle = unit.videos[v].title || `Lesson ${v + 1}`;
                            uIdx = u + 1;
                            lIdx = v + 1;
                            found = true;
                            break;
                        }
                    }
                }
                if (found) break;
            }
            if (!found && course.units[0]) {
                unitTitle = course.units[0].title || 'Unit 1';
                lessonTitle = course.units[0].videos?.[0]?.title || 'Lesson 1';
            }
        }

        const studentCode = currentStudentProfile?.barcodeId || (user.email?.includes('@universe.student') ? user.email.split('@')[0] : '');
        const displayName = currentStudentProfile?.name || user.displayName || (studentCode ? `Student (${studentCode})` : (user.email?.split('@')[0] || 'Student'));
        const viewerRef = doc(firestore, `teachers/${teacherId}/courses/${courseId}/viewers`, user.uid);
        
        setDoc(viewerRef, {
            studentId: user.uid,
            studentName: displayName,
            studentCode: studentCode,
            studentEmail: user.email || '',
            lastWatchedVideoId: currentVideoId || '',
            lastWatchedUnitTitle: unitTitle,
            lastWatchedLessonTitle: lessonTitle,
            lastWatchedUnitIndex: uIdx,
            lastWatchedLessonIndex: lIdx,
            lastWatchedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
        }, { merge: true }).catch(() => {});
    }, [firestore, user, teacherId, courseId, currentVideoId, course, currentStudentProfile]);

    useEffect(() => {
        // Increment the view count when a student visits/enters this course
        const targetStudentId = activeStudentId || user?.uid;
        if (!targetStudentId || isOwner || !firestore || !courseId || viewCountIncremented.current) {
            return;
        }

        // Only count view if this course is locked and has access granted/unlocked
        if (!course?.locked) {
            return;
        }

        const isGranted = Boolean(
            hasAccess ||
            hasFullAccess ||
            (effectiveCourseAccess && (
                effectiveCourseAccess.granted || 
                effectiveCourseAccess.fullAccess || 
                (effectiveCourseAccess.unlockedUnitIds && effectiveCourseAccess.unlockedUnitIds.length > 0)
            ))
        );

        if (!isGranted) {
            return;
        }

        viewCountIncremented.current = true;

        const accessRef = doc(firestore, `students/${targetStudentId}/courseAccess`, courseId);

        // Increment the view count in Firestore
        setDoc(accessRef, {
            courseId: courseId,
            teacherId: teacherId || '',
            viewCount: increment(1),
            lastViewedAt: serverTimestamp(),
        }, { merge: true }).then(() => {
            // Update local storage cache immediately so UI reflects the new viewCount
            try {
                const cacheKey = `student_course_access_${courseId}`;
                const raw = localStorage.getItem(cacheKey);
                const parsed = raw ? JSON.parse(raw) : (effectiveCourseAccess ? { ...effectiveCourseAccess } : {});
                parsed.viewCount = (parsed.viewCount || 0) + 1;
                localStorage.setItem(cacheKey, JSON.stringify(parsed));
            } catch(e) {}
        }).catch(e => {
            console.error("Failed to update view count in Firestore:", e);
            try {
                const cacheKey = `student_course_access_${courseId}`;
                const raw = localStorage.getItem(cacheKey);
                const parsed = raw ? JSON.parse(raw) : (effectiveCourseAccess ? { ...effectiveCourseAccess } : {});
                parsed.viewCount = (parsed.viewCount || 0) + 1;
                localStorage.setItem(cacheKey, JSON.stringify(parsed));
            } catch(err) {}
        });

        // Also increment course total views for teacher analytics
        if (teacherId) {
            const courseDocRef = doc(firestore, `teachers/${teacherId}/courses/${courseId}`);
            setDoc(courseDocRef, {
                viewCount: increment(1),
                totalViews: increment(1),
                updatedAt: serverTimestamp(),
            }, { merge: true }).catch(() => {});
        }
    }, [hasAccess, hasFullAccess, isOwner, firestore, courseId, activeStudentId, user?.uid, effectiveCourseAccess, teacherId, course?.locked]);

    const handleMarkAsComplete = async (videoId: string) => {
        const targetStudentId = activeStudentId || user?.uid;
        if (!firestore || !targetStudentId || !courseId) return;
        const isAlreadyWatched = watchedVideoIds.has(videoId);

        const historyRef = doc(firestore, `students/${targetStudentId}/watchHistory`, courseId);

        try {
            await setDoc(historyRef, { 
                id: courseId,
                watchedVideoIds: isAlreadyWatched 
                    ? Array.from(watchedVideoIds).filter(id => id !== videoId)
                    : arrayUnion(videoId),
                lastWatched: serverTimestamp(),
            }, { merge: true });

            if (teacherId) {
                const viewerRef = doc(firestore, `teachers/${teacherId}/courses/${courseId}/viewers`, targetStudentId);
                const updatedList = isAlreadyWatched 
                    ? Array.from(watchedVideoIds).filter(id => id !== videoId)
                    : Array.from(new Set([...Array.from(watchedVideoIds), videoId]));
                setDoc(viewerRef, {
                    watchedVideoIds: updatedList,
                    updatedAt: serverTimestamp(),
                }, { merge: true }).catch(() => {});
            }
            
            toast({
                title: isAlreadyWatched
                    ? (isArabic ? 'تم إلغاء تحديد الدرس كمكتمل' : 'Progress Reset')
                    : (isArabic ? 'تم حفظ تقدمك بنجاح!' : 'Progress Saved!')
            });
        } catch (e: any) {
            console.error("Failed to update watch history:", e);
            toast({ title: isArabic ? 'حدث خطأ أثناء حفظ التقدم' : 'Error saving progress', variant: "destructive"});
        }
    };
    
    const isLoadingInitialData = isCourseLoading || isTeacherLoading;
    const isLoading = isLoadingInitialData || isHistoryLoading || isUserLoading;

    if (isLoadingInitialData) {
        return <div className='h-screen w-full flex items-center justify-center bg-[#090D16] text-slate-300'><p>{isArabic ? 'جاري تحميل المقرر...' : 'Loading...'}</p></div>;
    }

    if (!displayCourse) {
        return <div className='h-screen w-full flex items-center justify-center bg-[#090D16] text-slate-300'><p>{isArabic ? 'لم يتم العثور على هذا المقرر.' : 'Course not found.'}</p></div>;
    }

    const { title, description, attachmentUrl, videoNote } = displayCourse;
    const courseContentProps = { 
        units, 
        currentVideoId, 
        setCurrentVideoId, 
        watchedVideoIds, 
        handleMarkAsComplete, 
        videoNote,
        isCourseLocked: Boolean(displayCourse.locked),
        hasFullAccess,
        unlockedUnitIds: unlockedUnitIdsSet,
        onUnlockUnit: handleUnlockUnit
    };
    
    const progress = flatVideos.length > 0 ? (watchedVideoIds.size / flatVideos.length) * 100 : 0;
    
    return (
        <div className="flex flex-col min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 transition-colors">
            <header className="flex-shrink-0 h-16 flex items-center px-4 border-b border-slate-200 dark:border-[#1E293B] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md z-20">
                <Button variant="ghost" asChild className="text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#131C2E]">
                    <Link href={`/teacher?id=${teacherId}`} className="flex items-center">
                        <ArrowLeft className="me-2 h-4 w-4 rtl:rotate-180" />
                        <span>{isArabic ? 'العودة إلى ملف الأستاذ' : 'Back to Professor Profile'}</span>
                    </Link>
                </Button>
             </header>

            <UnlockCourseDialog 
                isOpen={isUnlockOpen}
                setIsOpen={setUnlockOpen}
                courseId={courseId}
                teacherId={teacherId}
                targetUnitId={selectedUnitForUnlock}
            />

            <div className="lg:grid lg:grid-cols-3">
                {/* Main content: Video player and details */}
                <div className="lg:col-span-2 flex flex-col">
                    {displayCourse.locked && !hasAccess ? (
                        <div className="w-full aspect-video bg-[#090D16] border-b border-[#1E293B] flex flex-col items-center justify-center text-center p-6">
                            <div className="w-16 h-16 rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 flex items-center justify-center mb-4">
                                <Lock className="w-8 h-8 text-[#F59E0B] animate-pulse" />
                            </div>
                            <h2 className="text-xl sm:text-2xl font-bold text-white">
                                {isViewsExhausted 
                                    ? 'انتهى عدد المشاهدات المتاحة لك لهذا المحتوى' 
                                    : activeVideoUnit ? `الوحدة مغلقة: ${activeVideoUnit.title}` : 'هذا المقرر مغلق بكود تفعيل'}
                            </h2>
                            <p className="text-slate-400 mt-2 max-w-md text-xs sm:text-sm leading-relaxed">
                                {isViewsExhausted 
                                    ? 'لقد استنفدت جميع المشاهدات المسموح بها لهذا الكود. يرجى الحصول على كود وصول جديد من أستاذ المادة لتجديد المشاهدة.' 
                                    : 'يتطلب فتح هذا المحتوى إدخال كود التفعيل الصادر من أستاذ المادة أو إرسال طلب انضمام.'}
                            </p>
                             <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
                                {unlockedUnitIdsSet.size > 0 && (
                                    <Button 
                                        onClick={handleSwitchToUnlockedUnits}
                                        className="font-bold text-xs sm:text-sm h-11 px-5 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] text-slate-950 shadow-lg shadow-amber-500/20 flex items-center gap-2 cursor-pointer"
                                    >
                                        <Layers className="w-4 h-4" />
                                        <span>{isArabic ? 'مشاهدة الوحدات المفتوحة لك' : 'View Unlocked Units'}</span>
                                    </Button>
                                )}
                                <Button 
                                    onClick={() => { setSelectedUnitForUnlock(undefined); setUnlockOpen(true); }}
                                    className="font-bold text-xs sm:text-sm h-12 px-7 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white shadow-xl shadow-blue-600/25 flex items-center gap-2.5 active:scale-95 transition-all cursor-pointer"
                                >
                                    <KeyRound className="w-5 h-5 text-white" />
                                    <span>{isArabic ? 'إدخال كود التفعيل أو طلب الوصول' : 'Redeem Code or Request Access'}</span>
                                </Button>
                             </div>
                        </div>
                    ) : (
                        <div className="flex flex-col">
                            {/* Watch Now Bar */}
                            <div className="flex items-center justify-between px-4 py-2.5 bg-[#0F172A] border-b border-[#1E293B] text-xs text-slate-300">
                                <div className="flex items-center gap-2">
                                    <span className="flex h-2.5 w-2.5 rounded-full bg-amber-400 animate-pulse" />
                                    <span className="font-bold text-amber-400">{isArabic ? 'مشاهدة المحاضرة الآن' : 'Now Watching'}</span>
                                    <span className="text-slate-600">|</span>
                                    <span className="font-medium text-white truncate max-w-[200px] sm:max-w-md">{currentVideo?.title}</span>
                                </div>
                                {displayCourse.price && displayCourse.price > 0 ? (
                                    <Badge variant="outline" className="border-blue-500/40 text-blue-300 bg-blue-500/10 font-mono text-[10px]">
                                        {hasFullAccess ? (isArabic ? 'مفتوح بالكامل' : 'Full Access') : (isArabic ? `وحدة مفعلة (${activeVideoUnit?.title || 'الوحدة'})` : `Unit (${activeVideoUnit?.title || 'Unit'})`)}
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="border-amber-500/40 text-amber-400 bg-amber-500/10 font-mono text-[10px]">
                                        {isArabic ? 'مجاني' : 'Free'}
                                    </Badge>
                                )}
                            </div>
                            <div
                                ref={playerContainerRef}
                                className={cn(
                                    "flex flex-col w-full bg-black select-none protected-media no-capture",
                                    isPlayerFullscreen && "fixed inset-0 z-[2147483646] w-screen h-screen"
                                )}
                                onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    return false;
                                }}
                                onDragStart={(e) => e.preventDefault()}
                                style={{ userSelect: 'none', WebkitUserSelect: 'none' }}
                            >
                                <div 
                                    className={cn(
                                        "relative w-full bg-black flex-shrink-0 overflow-hidden select-none",
                                        isPlayerFullscreen ? "flex-1 min-h-0" : "aspect-video"
                                    )}
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        return false;
                                    }}
                                    onDragStart={(e) => e.preventDefault()}
                                >
                                    {embedUrl ? (
                                        <>
                                            {/* Native HTML5 Video (Direct MP4/WebM + Bunny Stream HLS via hls.js), Official YouTube API, or Protected Iframe Fallback */}
                                            {useNativeVideo ? (
                                                <video
                                                    ref={handleVideoNodeRef}
                                                    key={currentVideo?.id || 'native-video'}
                                                    className="relative z-10 w-full h-full object-contain bg-black"
                                                    playsInline
                                                    preload="auto"
                                                    controls={false}
                                                    controlsList="nodownload noplaybackrate"
                                                    disablePictureInPicture
                                                    onLoadedMetadata={(e) => {
                                                        const vid = e.currentTarget;
                                                        if (vid.duration && !isNaN(vid.duration)) setDuration(vid.duration);
                                                        vid.defaultPlaybackRate = pendingSpeedRef.current || 1;
                                                        vid.playbackRate = pendingSpeedRef.current || 1;
                                                    }}
                                                    onDurationChange={(e) => {
                                                        const vid = e.currentTarget;
                                                        if (vid.duration && !isNaN(vid.duration) && isFinite(vid.duration)) {
                                                            setDuration(vid.duration);
                                                        }
                                                    }}
                                                    onLoadedData={(e) => {
                                                        const vid = e.currentTarget;
                                                        const targetRate = pendingSpeedRef.current || 1;
                                                        vid.defaultPlaybackRate = targetRate;
                                                        vid.playbackRate = targetRate;
                                                        if (wantToPlayRef.current && vid.paused) {
                                                            vid.play().catch(() => {});
                                                        }
                                                    }}
                                                    onCanPlay={(e) => {
                                                        const vid = e.currentTarget;
                                                        const targetRate = pendingSpeedRef.current || 1;
                                                        if (Math.abs(vid.playbackRate - targetRate) > 0.01) {
                                                            vid.defaultPlaybackRate = targetRate;
                                                            vid.playbackRate = targetRate;
                                                        }
                                                        if (wantToPlayRef.current && vid.paused) {
                                                            vid.play().catch(() => {});
                                                        } else if (!vid.paused || !wantToPlayRef.current) {
                                                            setIsBuffering(false);
                                                        }
                                                    }}
                                                    onWaiting={(e) => {
                                                        const vid = e.currentTarget;
                                                        if (wantToPlayRef.current || (!vid.paused && !vid.ended)) {
                                                            setIsBuffering(true);
                                                        }
                                                    }}
                                                    onStalled={(e) => {
                                                        const vid = e.currentTarget;
                                                        if (wantToPlayRef.current || (!vid.paused && !vid.ended)) {
                                                            setIsBuffering(true);
                                                        }
                                                    }}
                                                    onSeeked={(e) => {
                                                        const vid = e.currentTarget;
                                                        const targetRate = pendingSpeedRef.current || 1;
                                                        vid.defaultPlaybackRate = targetRate;
                                                        vid.playbackRate = targetRate;
                                                        if (vid.readyState >= 3) {
                                                            setIsBuffering(false);
                                                        }
                                                    }}
                                                    onRateChange={(e) => {
                                                        if (Date.now() - lastSpeedSetAtRef.current < 600) return;
                                                        const vid = e.currentTarget;
                                                        const targetRate = pendingSpeedRef.current || 1;
                                                        if (Math.abs(vid.playbackRate - targetRate) > 0.01) {
                                                            vid.defaultPlaybackRate = targetRate;
                                                            vid.playbackRate = targetRate;
                                                        }
                                                    }}
                                                    onTimeUpdate={(e) => {
                                                        const vid = e.currentTarget;
                                                        if (!isSeekingRef.current && Date.now() - lastSeekAtRef.current >= 700 && !isNaN(vid.currentTime)) {
                                                            setCurrentTime(vid.currentTime || 0);
                                                            const actualPlaying = !vid.paused && !vid.ended;
                                                            setIsPlaying(prev => prev === actualPlaying ? prev : actualPlaying);
                                                            if (actualPlaying && (vid.readyState >= 2 || vid.currentTime > 0)) {
                                                                setIsBuffering(false);
                                                            }
                                                        }
                                                        if (vid.duration && !isNaN(vid.duration) && isFinite(vid.duration)) {
                                                            setDuration(vid.duration);
                                                        }
                                                    }}
                                                    onPlay={(e) => {
                                                        const vid = e.currentTarget;
                                                        wantToPlayRef.current = true;
                                                        setHasStarted(true);
                                                        if (vid.readyState >= 2) {
                                                            setIsPlaying(true);
                                                            setIsBuffering(false);
                                                        } else {
                                                            setIsBuffering(true);
                                                        }
                                                        vid.defaultPlaybackRate = pendingSpeedRef.current || 1;
                                                        vid.playbackRate = pendingSpeedRef.current || 1;
                                                    }}
                                                    onPlaying={(e) => {
                                                        const vid = e.currentTarget;
                                                        wantToPlayRef.current = true;
                                                        setIsPlaying(true);
                                                        setIsBuffering(false);
                                                        setHasStarted(true);
                                                        const targetRate = pendingSpeedRef.current || 1;
                                                        if (Math.abs(vid.playbackRate - targetRate) > 0.01) {
                                                            vid.defaultPlaybackRate = targetRate;
                                                            vid.playbackRate = targetRate;
                                                        }
                                                    }}
                                                    onPause={() => {
                                                        wantToPlayRef.current = false;
                                                        setIsPlaying(false);
                                                        setIsBuffering(false);
                                                    }}
                                                    onEnded={() => {
                                                        wantToPlayRef.current = false;
                                                        setIsPlaying(false);
                                                        setIsBuffering(false);
                                                    }}
                                                    onError={() => {
                                                        setIsBuffering(false);
                                                        if (isBunnyVideo) {
                                                            setAvailableQualities([720, 480]);
                                                            setUseBunnyIframeFallback(true);
                                                        }
                                                    }}
                                                />
                                            ) : isYouTubeVideo && youtubeVideoId ? (
                                                <div
                                                    ref={handleYtContainerRef}
                                                    key={youtubeVideoId}
                                                    className="relative z-10 w-full h-full bg-black [&>iframe]:w-full [&>iframe]:h-full"
                                                />
                                            ) : (
                                                <iframe
                                                    ref={iframeRef}
                                                    key={activeIframeSrc || embedUrl}
                                                    onLoad={handleIframeLoad}
                                                    className="relative z-10 w-full h-full pointer-events-auto"
                                                    width="100%"
                                                    height="100%"
                                                    src={activeIframeSrc || embedUrl}
                                                    title={title}
                                                    frameBorder="0"
                                                    referrerPolicy="strict-origin-when-cross-origin"
                                                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; fullscreen"
                                                    allowFullScreen
                                                    data-disable-pip="true"
                                                    tabIndex={0}
                                                ></iframe>
                                            )}

                                            {/* Full-Frame Security & Anti-PiP Shield for Native Video & YouTube.
                                                For cross-origin Bunny/Drive iframes, allow direct native click-through so browser autoplay policy never blocks unmuted Play! */}
                                            {(useNativeVideo || isYouTubeVideo) && (
                                                <div 
                                                    className="absolute inset-0 z-20 pointer-events-auto cursor-pointer"
                                                    onClick={togglePlayPause}
                                                    onDoubleClick={togglePlayerFullscreen}
                                                    onContextMenu={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        return false;
                                                    }}
                                                    onDragStart={(e) => e.preventDefault()}
                                                />
                                            )}

                                            {/* Pre-Play Centered Button & Active Buffering Indicator (eliminates silent black screen) */}
                                            {isBuffering ? (
                                                <div className="absolute inset-0 z-[25] pointer-events-none flex items-center justify-center bg-black/35 backdrop-blur-[1px]">
                                                    <div className="flex flex-col items-center gap-2.5 px-5 py-3.5 rounded-2xl bg-[#0F172A]/90 border border-slate-700/70 shadow-2xl">
                                                        <Loader2 className="w-7 h-7 text-blue-400 animate-spin" />
                                                        <span className="text-xs font-bold text-slate-200">
                                                            {isArabic ? 'جاري تحميل الفيديو...' : 'Loading video...'}
                                                        </span>
                                                    </div>
                                                </div>
                                            ) : (useNativeVideo || isYouTubeVideo) && !hasStarted && !isPlaying ? (
                                                <div className="absolute inset-0 z-[25] pointer-events-none flex items-center justify-center bg-gradient-to-t from-black/70 via-black/25 to-black/40">
                                                    <div className="flex flex-col items-center gap-3">
                                                        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#2563EB]/95 border-2 border-white/25 shadow-2xl shadow-blue-600/40 flex items-center justify-center">
                                                            <Play className="w-7 h-7 sm:w-8 sm:h-8 text-white fill-white ms-1" />
                                                        </div>
                                                        <span className="px-3.5 py-1 rounded-full bg-black/70 border border-white/15 text-xs font-bold text-white backdrop-blur-sm">
                                                            {isArabic ? 'اضغط لتشغيل المحاضرة' : 'Click to Play Lesson'}
                                                        </span>
                                                    </div>
                                                </div>
                                            ) : null}

                                            {/* Dynamic Ultra Watermark: Always visible over the video frame */}
                                            <DynamicWatermark 
                                                studentId={activeStudentId || user?.uid || 'viewer'} 
                                                teacherId={teacherId}
                                                config={teacher?.watermarkConfig}
                                                isVideoPlaying={isPlaying}
                                                sessionKey={currentVideo?.id || currentVideo?.url || courseId}
                                                enableQrStamp={currentVideo?.enableQrStamp ?? displayCourse?.enableQrStamp ?? true}
                                                enableAudioTts={currentVideo?.enableAudioTts ?? displayCourse?.enableAudioTts ?? true}
                                                enableVisualWatermark={currentVideo?.enableVisualWatermark ?? displayCourse?.enableVisualWatermark ?? true}
                                            />
                                        </>
                                    ) : (
                                        <div className="w-full h-full flex items-center justify-center text-destructive-foreground bg-destructive">رابط الفيديو غير صالح</div>
                                    )}
                                </div>

                                {/* Single Dedicated External Progress & Seek Controller Bar (Outside the video frame) */}
                                <div
                                    className="p-3 bg-[#0F172A] border-b border-[#1E293B] flex flex-col gap-2 shrink-0"
                                    onContextMenu={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        return false;
                                    }}
                                >
                                    <div className="flex items-center gap-3">
                                        <span className="text-xs font-mono font-bold text-amber-400 min-w-[45px] tabular-nums">
                                            {formatFormattedTime(seekPreviewTime !== null ? seekPreviewTime : currentTime)}
                                        </span>
                                        <input
                                            type="range"
                                            min={0}
                                            max={duration > 0 ? Math.floor(duration) : 0}
                                            disabled={duration <= 0}
                                            value={Math.min(
                                                duration > 0 ? Math.floor(duration) : 0,
                                                Math.floor(seekPreviewTime !== null ? seekPreviewTime : currentTime) || 0
                                            )}
                                            onPointerDown={() => {
                                                isSeekingRef.current = true;
                                                setIsSeekingActive(true);
                                            }}
                                            onTouchStart={() => {
                                                isSeekingRef.current = true;
                                                setIsSeekingActive(true);
                                            }}
                                            onChange={(e) => {
                                                const newTime = Number(e.target.value);
                                                if (isSeekingRef.current) {
                                                    seekPreviewTimeRef.current = newTime;
                                                    setSeekPreviewTime(newTime);
                                                } else {
                                                    commitSeekTime(newTime);
                                                }
                                            }}
                                            onPointerUp={(e) => {
                                                if (!isSeekingRef.current) return;
                                                const target = seekPreviewTimeRef.current !== null ? seekPreviewTimeRef.current : Number((e.currentTarget as HTMLInputElement).value);
                                                commitSeekTime(target);
                                            }}
                                            onTouchEnd={(e) => {
                                                if (!isSeekingRef.current) return;
                                                const target = seekPreviewTimeRef.current !== null ? seekPreviewTimeRef.current : Number((e.currentTarget as HTMLInputElement).value);
                                                commitSeekTime(target);
                                            }}
                                            onPointerCancel={() => {
                                                isSeekingRef.current = false;
                                                setIsSeekingActive(false);
                                                seekPreviewTimeRef.current = null;
                                                setSeekPreviewTime(null);
                                            }}
                                            className="flex-1 h-2 accent-blue-500 bg-slate-800 rounded-lg cursor-pointer transition-all hover:h-2.5 disabled:opacity-50"
                                            title={isArabic ? 'شريط تقدم الفيديو' : 'Video timeline'}
                                        />
                                        <span className="text-xs font-mono font-medium text-slate-400 min-w-[45px] text-end tabular-nums">
                                            {duration > 0 ? formatFormattedTime(duration) : '--:--'}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-2 text-xs">
                                        <div className="flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={togglePlayPause}
                                                className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                                            >
                                                {isBuffering && !isPlaying ? (
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                ) : isPlaying ? (
                                                    <Pause className="w-3.5 h-3.5" />
                                                ) : (
                                                    <Play className="w-3.5 h-3.5 fill-white" />
                                                )}
                                                <span>
                                                    {isBuffering && !isPlaying
                                                        ? (isArabic ? 'جاري التحميل...' : 'Loading...')
                                                        : isPlaying
                                                            ? (isArabic ? 'إيقاف' : 'Pause')
                                                            : (isArabic ? 'تشغيل' : 'Play')}
                                                </span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={handleSkipBackward}
                                                className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-slate-200 font-mono font-bold hover:text-white flex items-center gap-1 cursor-pointer tabular-nums"
                                                title={isArabic ? 'رجوع 10 ثواني للخلف' : 'Back 10s'}
                                            >
                                                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                                                <span>-10s</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={handleSkipForward}
                                                className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-slate-200 font-mono font-bold hover:text-white flex items-center gap-1 cursor-pointer tabular-nums"
                                                title={isArabic ? 'تقديم 10 ثواني للأمام' : 'Forward 10s'}
                                            >
                                                <RotateCw className="w-3.5 h-3.5 text-blue-400" />
                                                <span>+10s</span>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={toggleMute}
                                                className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-slate-200 hover:text-white flex items-center justify-center cursor-pointer"
                                                title={isMuted ? (isArabic ? 'تشغيل الصوت' : 'Unmute') : (isArabic ? 'كتم الصوت' : 'Mute')}
                                            >
                                                {isMuted ? (
                                                    <VolumeX className="w-3.5 h-3.5 text-red-400" />
                                                ) : (
                                                    <Volume2 className="w-3.5 h-3.5 text-slate-300" />
                                                )}
                                            </button>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            {/* Strict 2-Quality Selector (720p and 480p only) */}
                                            {(availableQualities.length > 0 || isBunnyVideo) && (
                                              <div ref={qualityMenuRef} className="relative">
                                                  <button
                                                      type="button"
                                                      onClick={() => {
                                                          setIsQualityMenuOpen(prev => !prev);
                                                          setIsSpeedMenuOpen(false);
                                                      }}
                                                      aria-expanded={isQualityMenuOpen}
                                                      aria-haspopup="menu"
                                                      className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-sky-400 font-mono font-bold hover:text-sky-300 hover:border-sky-500/40 flex items-center gap-1 cursor-pointer tabular-nums transition-colors"
                                                      title={isArabic ? 'تغيير جودة الفيديو (480p / 720p)' : 'Video quality (480p / 720p)'}
                                                  >
                                                      <Settings2 className="w-3.5 h-3.5" />
                                                      <span>{selectedQuality}p</span>
                                                  </button>

                                                  {isQualityMenuOpen && (
                                                      <div
                                                          role="menu"
                                                          className="absolute bottom-full end-0 mb-2 min-w-[132px] p-1.5 rounded-xl bg-[#131C2E] border border-[#1E293B] text-slate-200 shadow-2xl z-[90] flex flex-col gap-0.5"
                                                      >
                                                          {ALLOWED_QUALITY_OPTIONS.map((q) => (
                                                              <button
                                                                  key={q}
                                                                  type="button"
                                                                  role="menuitem"
                                                                  onClick={(e) => {
                                                                      e.stopPropagation();
                                                                      handleQualityChange(q);
                                                                  }}
                                                                  className={cn(
                                                                      "w-full cursor-pointer text-xs font-mono font-bold flex items-center justify-between px-2.5 py-2 rounded-lg tabular-nums transition-colors text-start",
                                                                      selectedQuality === q
                                                                          ? "bg-blue-600/25 text-blue-300 border border-blue-500/40"
                                                                          : "hover:bg-[#0F172A] text-slate-300"
                                                                  )}
                                                              >
                                                                  <span>{q}p{q === 720 ? ' HD' : ''}</span>
                                                                  {selectedQuality === q && (
                                                                      <span className="text-[10px] text-amber-400 font-sans">
                                                                          {isArabic ? 'نشط' : 'On'}
                                                                      </span>
                                                                  )}
                                                              </button>
                                                          ))}
                                                      </div>
                                                  )}
                                              </div>
                                            )}

                                            <div ref={speedMenuRef} className="relative">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setIsSpeedMenuOpen(prev => !prev);
                                                        setIsQualityMenuOpen(false);
                                                    }}
                                                    aria-expanded={isSpeedMenuOpen}
                                                    aria-haspopup="menu"
                                                    className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-amber-400 font-mono font-bold hover:text-amber-300 hover:border-amber-500/40 flex items-center gap-1 cursor-pointer tabular-nums transition-colors"
                                                    title={isArabic ? 'تغيير سرعة عرض الفيديو' : 'Playback speed'}
                                                >
                                                    <Gauge className="w-3.5 h-3.5" />
                                                    <span>{playbackSpeed}x</span>
                                                </button>

                                                {isSpeedMenuOpen && (
                                                    <div
                                                        role="menu"
                                                        className="absolute bottom-full end-0 mb-2 min-w-[128px] p-1.5 rounded-xl bg-[#131C2E] border border-[#1E293B] text-slate-200 shadow-2xl z-[90] flex flex-col gap-0.5"
                                                    >
                                                        {PLAYBACK_SPEED_OPTIONS.map((spd) => (
                                                            <button
                                                                key={spd}
                                                                type="button"
                                                                role="menuitem"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    handleSpeedChange(spd);
                                                                }}
                                                                className={cn(
                                                                    "w-full cursor-pointer text-xs font-mono font-bold flex items-center justify-between px-2.5 py-2 rounded-lg tabular-nums transition-colors text-start",
                                                                    playbackSpeed === spd
                                                                        ? "bg-blue-600/25 text-blue-300 border border-blue-500/40"
                                                                        : "hover:bg-[#0F172A] text-slate-300"
                                                                )}
                                                            >
                                                                <span>{spd}x</span>
                                                                {playbackSpeed === spd && (
                                                                    <span className="text-[10px] text-amber-400 font-sans">
                                                                        {isArabic ? 'نشط' : 'Active'}
                                                                    </span>
                                                                )}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>

                                            <button
                                                type="button"
                                                onClick={togglePlayerFullscreen}
                                                className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-slate-200 font-bold hover:text-white flex items-center gap-1 cursor-pointer"
                                                title={isArabic ? 'تفعيل العرض بالشاشة الكاملة مع العلامة المائية للحماية' : 'Toggle protected fullscreen'}
                                            >
                                                {isPlayerFullscreen ? (
                                                    <>
                                                        <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
                                                        <span className="hidden sm:inline">{isArabic ? 'خروج' : 'Exit'}</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
                                                        <span className="hidden sm:inline">{isArabic ? 'شاشة كاملة' : 'Fullscreen'}</span>
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {hasAccess && displayCourse.locked && effectiveCourseAccess && (() => {
                        const effectiveLimit = clampCourseViewLimit(effectiveCourseAccess.viewLimit ?? displayCourse.viewLimit);
                        const remainingViews = Math.max(0, effectiveLimit - (effectiveCourseAccess.viewCount || 0));
                        return (
                            <Alert className="m-4 md:m-6 bg-white dark:bg-[#131C2E] border-slate-200 dark:border-[#1E293B] text-slate-900 dark:text-slate-100">
                                <Info className="h-4 w-4 !text-[#D97706] dark:!text-amber-400" />
                                <AlertTitle className="font-bold text-slate-900 dark:text-white tabular-nums">
                                    {effectiveCourseAccess.fullAccess 
                                        ? `مشاهدات محددة للكورس كامل (${effectiveLimit} مشاهدات كحد أقصى)` 
                                        : `وصول مخصص للوحدة (${effectiveLimit} مشاهدات مسموحة)`}
                                </AlertTitle>
                                <AlertDescription className="text-slate-600 dark:text-slate-300 tabular-nums">
                                    متبقي لديك {remainingViews} مشاهدات من أصل {effectiveLimit} المحددة من أستاذ المادة.
                                </AlertDescription>
                            </Alert>
                        );
                    })()}

                     <div className="flex-grow">
                        <div className="p-6 space-y-6">
                            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
                            {teacher && (
                                <div className="flex justify-between items-center">
                                    <Link href={`/teacher?id=${teacher.id}`} className="flex items-center gap-3 group">
                                        <Avatar className="h-12 w-12 border-2 border-border">
                                            <AvatarImage src={teacher.profilePictureUrl} />
                                            <AvatarFallback>{teacher.name.charAt(0)}</AvatarFallback>
                                        </Avatar>
                                        <div>
                                            <p className="font-semibold text-base text-foreground group-hover:text-primary transition-colors">{teacher.name}</p>
                                            <div className="flex items-center gap-4 text-xs text-muted-foreground"><span>⭐ {teacher.averageRating?.toFixed(1) || 'N/A'}</span></div>
                                        </div>
                                    </Link>
                                    {Boolean((displayCourse.attachmentPages && displayCourse.attachmentPages.length > 0) || attachmentUrl) && (
                                        <Button 
                                            type="button" 
                                            size="sm" 
                                            variant="outline"
                                            onClick={() => setIsAttachmentReaderOpen(true)}
                                            className="font-bold text-xs gap-1.5 border-[#F59E0B]/40 text-[#D97706] dark:text-[#F59E0B] hover:bg-[#F59E0B]/15 cursor-pointer shadow-xs bg-[#F59E0B]/10 px-3 py-2 rounded-xl transition-all hover:scale-105"
                                        >
                                            <BookOpen className="me-1.5 h-4 w-4 text-[#D97706] dark:text-[#F59E0B]" />
                                            <span>{isArabic ? 'عرض مذكرات وملخصات المحاضرة المحمية' : 'View Protected Lecture Notes'}</span>
                                            {displayCourse.attachmentPages && displayCourse.attachmentPages.length > 0 && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#F59E0B]/20 text-amber-800 dark:text-amber-300 font-mono font-bold tabular-nums">
                                                    {isArabic
                                                        ? `${displayCourse.attachmentPages.length} ${displayCourse.attachmentPages.length === 1 ? 'صفحة' : 'صفحات'}`
                                                        : `${displayCourse.attachmentPages.length}p`}
                                                </span>
                                            )}
                                        </Button>
                                    )}
                                </div>
                            )}
                            <div>
                                <h3 className="font-semibold mb-2 text-slate-900 dark:text-white">{isArabic ? 'عن هذا المقرر' : 'About this course'}</h3>
                                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{description}</p>
                            </div>
                            {(displayCourse.testId || displayCourse.homeworkId) && (
                                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-slate-200 dark:border-[#1E293B]">
                                    {displayCourse.testId && (
                                        <Button asChild className="bg-[#2563EB] hover:bg-blue-700 text-white rounded-xl font-bold text-xs">
                                            <Link href={`/test?id=${displayCourse.testId}`}><FileText className="me-2 h-4 w-4"/> {isArabic ? 'الذهاب للاختبار' : 'Go to Test'}</Link>
                                        </Button>
                                    )}
                                    {displayCourse.homeworkId && (
                                        <Button variant="outline" onClick={() => setIsHomeworkOpen(true)} className="border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] hover:bg-slate-100 dark:hover:bg-[#1E293B] text-slate-800 dark:text-slate-200 rounded-xl font-bold text-xs cursor-pointer">
                                            <ClipboardList className="me-2 h-4 w-4 text-[#D97706] dark:text-[#F59E0B]" /> {isArabic ? 'عرض الواجب المنزلي' : 'View Homework'}
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="lg:hidden border-t border-b border-slate-200 dark:border-[#1E293B]">
                           <CourseContentList {...courseContentProps} />
                        </div>
                        <div className='p-6'>
                            <Separator className="bg-slate-200 dark:bg-[#1E293B]" />
                            {courseId && teacherId && (
                                <CourseComments 
                                    courseId={courseId} 
                                    teacherId={teacherId} 
                                    isLocked={Boolean(displayCourse.locked && !hasAccess)}
                                    onUnlockRequest={() => setUnlockOpen(true)}
                                />
                            )}
                        </div>
                        <div className="p-6 border-t border-[#1E293B] bg-[#0F172A]/60">
                            {courseId && teacherId && <CourseRatingSection courseId={courseId} teacherId={teacherId} />}
                        </div>
                    </div>
                </div>

                {/* Sidebar for Desktop View */}
                <div className="hidden lg:block lg:col-span-1">
                    <div>
                        <CourseContentList {...courseContentProps} />
                    </div>
                </div>
            </div>
            {homework && (
                <Dialog open={isHomeworkOpen} onOpenChange={setIsHomeworkOpen}>
                    <DialogContent>
                        <DialogHeader>
                            <DialogTitle>{homework.title || (isArabic ? 'الواجب المنزلي' : 'Homework')}</DialogTitle>
                            <DialogDescription>
                                {homework.planName} {homework.grade ? `- ${homework.grade}` : ''}
                                {(() => {
                                  const expDate = toJsDate(homework.expiresAt);
                                  return expDate ? <p className="text-rose-400 text-sm mt-1">{isArabic ? 'ينتهي في:' : 'Expires:'} {format(expDate, "PPP")}</p> : null;
                                })()}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="py-4 space-y-4 max-h-[60vh] overflow-y-auto">
                            <p className="whitespace-pre-wrap text-sm leading-relaxed">{homework.content}</p>
                            {homework.resourceLink && (
                                <Button asChild variant="outline" className="mt-4 w-full border-[#1E293B] bg-[#0F172A] hover:bg-[#1E293B]">
                                    <Link href={homework.resourceLink} target="_blank" rel="noopener noreferrer"><Download className="me-2 h-4 w-4 text-[#F59E0B]"/> {isArabic ? 'فتح الملف المرفق' : 'View Resource'}</Link>
                                </Button>
                            )}
                            
                            <div className="pt-4 border-t border-[#1E293B]">
                                <Button 
                                    className="w-full bg-[#2563EB] hover:bg-blue-700 text-white font-bold rounded-xl cursor-pointer"
                                    onClick={() => {
                                        if (!user?.uid) {
                                            toast({ title: isArabic ? 'يرجى تسجيل الدخول لتسليم الواجب' : 'Please sign in to submit homework', variant: "destructive" });
                                            return;
                                        }
                                        const hwKey = `claimed_homework_xp_${user.uid}_${homework.id}`;
                                        if (localStorage.getItem(hwKey) === 'true') {
                                            toast({
                                                title: isArabic ? 'تم التسليم مسبقاً' : 'Already Submitted',
                                                description: isArabic ? 'لقد أتممت هذا الواجب وحصلت على +15 نقطة بالفعل!' : 'You have already completed this homework and received your +15 XP!'
                                            });
                                            setIsHomeworkOpen(false);
                                            return;
                                        }

                                        localStorage.setItem(hwKey, 'true');
                                        if (firestore) {
                                            try {
                                                const studentRef = doc(firestore, 'students', user.uid);
                                                updateDoc(studentRef, { xp: increment(15) }).catch(() => {});
                                            } catch (e) {}
                                        }
                                        const curXp = parseInt(localStorage.getItem('student-xp-' + user.uid) || '0', 10);
                                        localStorage.setItem('student-xp-' + user.uid, (curXp + 15).toString());

                                        toast({
                                            title: isArabic ? '📝 تم إتمام الواجب! (+15 نقطة)' : '📝 Homework Completed! (+15 XP)',
                                            description: isArabic ? 'أحسنت! حصلت على +15 نقطة لإتمام الواجب.' : 'Great job! You earned +15 XP for finishing your assignment.'
                                        });
                                        setIsHomeworkOpen(false);
                                    }}
                                >
                                    <CheckCircle className="me-2 h-4 w-4" />
                                    {isArabic ? 'تسليم الواجب والحصول على (+15 نقطة)' : 'Submit & Claim Homework (+15 XP)'}
                                </Button>
                            </div>
                        </div>
                    </DialogContent>
                </Dialog>
            )}

            {/* Protected Document / Slides / Images Reader with Dynamic Watermark & Anti-Theft Protection */}
            {isAttachmentReaderOpen && Boolean((displayCourse.attachmentPages && displayCourse.attachmentPages.length > 0) || attachmentUrl) && teacher && (
                <ProtectedBookReader
                    book={{
                        id: `course_attach_${courseId}`,
                        title: `${title} - مذكرات وملخصات المحاضرة`,
                        author: teacher.name,
                        description: description || 'ملحقات ومذكرات المحاضرة المحمية رقمياً ضد التسريب والتصوير.',
                        price: 0,
                        category: 'مذكرات الكورس',
                        pages: displayCourse.attachmentPages && displayCourse.attachmentPages.length > 0 
                            ? displayCourse.attachmentPages 
                            : (attachmentUrl ? [attachmentUrl] : []),
                        pdfUrl: attachmentUrl || '',
                        allowDownload: false,
                    }}
                    studentId={activeStudentId || user?.uid || 'student'}
                    studentName={typeof window !== 'undefined' ? (JSON.parse(localStorage.getItem('mol5saty_active_student_profile') || '{}')?.name || user?.displayName || 'Student') : 'Student'}
                    studentBarcode={typeof window !== 'undefined' ? (localStorage.getItem('student_barcode') || '') : ''}
                    teacherId={teacherId || displayCourse.teacherId}
                    forceCanvasStamp={true}
                    onClose={() => setIsAttachmentReaderOpen(false)}
                />
            )}
        </div>
    );
}
