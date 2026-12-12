'use client';

import { useUser, useFirestore, useDoc, useMemoFirebase, useStudent, useCollection } from '@/firebase';
import { doc, runTransaction, serverTimestamp, setDoc, arrayUnion, Timestamp, increment, updateDoc, collection, query, where } from 'firebase/firestore';
import type { Course, CourseRating, Teacher, WatchHistory, Video, CourseAccess, Unit, CourseRequest } from '@/lib/types';
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Star, Download, FileText, Info, User, BookOpen, Clock, CheckCircle, ArrowLeft, Lock, ClipboardList, ShoppingCart, KeyRound, Play, Pause, ShieldCheck, Layers, Maximize2, Minimize2, RotateCcw, RotateCw, Volume2, VolumeX, Gauge } from 'lucide-react';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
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

function getVideoEmbedUrl(url: string): string | null {
    if (!url || typeof url !== 'string') {
        return null;
    }
    const parsed = parseVideoSource(url);
    if (parsed?.embedUrl) {
        return parsed.embedUrl;
    }
    try {
        const urlObj = new URL(url);
        if (urlObj.hostname.includes('youtube.com') || urlObj.hostname === 'youtu.be') {
            const videoId = urlObj.hostname === 'youtu.be'
                ? urlObj.pathname.slice(1)
                : urlObj.searchParams.get('v');
            if (videoId) return `https://www.youtube-nocookie.com/embed/${videoId}?fs=0&modestbranding=1&rel=0&iv_load_policy=3&controls=1`;
        }
        if (urlObj.hostname.includes('drive.google.com')) {
            const match = url.match(/file\/d\/([^/]+)/);
            if (match && match[1]) {
                return `https://drive.google.com/file/d/${match[1]}/preview`;
            }
        }
    } catch(e) {
        console.warn("Could not construct URL:", url, e);
    }
    return null;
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
        <div className="flex flex-col h-full bg-[#0F172A] border-s border-[#1E293B]">
            <div className="p-4 border-b border-[#1E293B]">
                <h3 className="font-bold text-lg text-white">{isArabic ? 'محتوى المقرر' : 'Course Content'}</h3>
                <div className="space-y-1.5 mt-2">
                    <Label className="text-xs text-slate-400">{isArabic ? 'نسبة الإنجاز' : 'Your Progress'}</Label>
                    <Progress value={progress} />
                    <p className="text-xs text-slate-400 text-end tabular-nums">
                        {isArabic ? `تم إنجاز ${Math.round(progress)}%` : `${Math.round(progress)}% complete`}
                    </p>
                </div>
            </div>
            <ScrollArea className="flex-grow">
               <Accordion type="multiple" defaultValue={defaultOpenUnit} className="w-full p-2">
                 {units?.map((unit) => {
                    const isUnitUnlocked = hasFullAccess || !isCourseLocked || unlockedUnitIds.has(unit.id);
                    return (
                    <AccordionItem value={unit.id} key={unit.id} className="border-b border-[#1E293B]">
                        <AccordionTrigger className="font-semibold hover:no-underline py-3 px-2 text-slate-100">
                            <div className="flex items-center justify-between gap-2 w-full pe-2">
                                <span className="text-start">{unit.title}</span>
                                {!isUnitUnlocked ? (
                                    <Badge variant="outline" className="bg-[#F59E0B]/10 text-[#F59E0B] border-[#F59E0B]/30 text-[10px] font-bold shrink-0 flex items-center gap-1">
                                        <Lock className="w-3 h-3" /> {isArabic ? 'وحدة مغلقة' : 'Locked Unit'}
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="bg-[#2563EB]/15 text-[#3B82F6] border-[#3B82F6]/30 text-[10px] shrink-0 tabular-nums">
                                        {isArabic ? `${unit.videos?.length || 0} دروس` : `${unit.videos?.length || 0} Lessons`}
                                    </Badge>
                                )}
                            </div>
                        </AccordionTrigger>
                        <AccordionContent>
                           <div className="space-y-1 ps-3 pe-1">
                                {!isUnitUnlocked && (
                                    <div className="p-3 mb-2 rounded-xl bg-[#F59E0B]/5 border border-[#F59E0B]/25 text-center space-y-2">
                                        <p className="text-xs text-amber-200/90">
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
                                        <div key={video.id} className={cn("p-2 rounded-xl hover:bg-[#131C2E] transition-colors", isActive && "bg-[#131C2E] border border-[#3B82F6]/30", !isUnitUnlocked && "opacity-60")}>
                                            <button
                                                onClick={() => {
                                                    if (!isUnitUnlocked) {
                                                        onUnlockUnit(unit.id);
                                                    } else {
                                                        setCurrentVideoId(video.id);
                                                    }
                                                }}
                                                className={cn("w-full text-start flex items-start gap-3 cursor-pointer", isActive ? "font-bold text-[#3B82F6]" : "text-slate-200")}
                                            >
                                                <span className="text-sm font-mono mt-0.5 tabular-nums text-slate-400">{String(videoIndex + 1).padStart(2, '0')}</span>
                                                <span className="flex-grow flex items-center gap-1.5">
                                                    {video.title}
                                                    {!isUnitUnlocked && <Lock className="w-3 h-3 text-[#F59E0B] shrink-0 inline ms-1" />}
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
                                                                ? "bg-[#2563EB]/20 text-blue-300 border border-[#3B82F6]/40 hover:bg-[#2563EB]/30"
                                                                : "bg-[#0F172A] border-[#1E293B] text-slate-300 hover:bg-[#131C2E]"
                                                        )}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleMarkAsComplete(video.id);
                                                        }}
                                                    >
                                                        <CheckCircle className={cn("me-2 h-3.5 w-3.5", isWatched ? "text-[#3B82F6]" : "text-slate-500")} />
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
                <div className="p-4 border-t border-[#1E293B] mt-auto">
                    <Alert className="bg-[#131C2E] border-[#1E293B]">
                        <Info className="h-4 w-4 text-[#F59E0B]" />
                        <AlertTitle className="text-white font-bold">{isArabic ? 'ملاحظة من أستاذ المادة' : 'Note from your teacher'}</AlertTitle>
                        <AlertDescription className="whitespace-pre-wrap text-slate-300 text-xs mt-1">{videoNote}</AlertDescription>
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
    const [isPlayerFullscreen, setIsPlayerFullscreen] = useState(false);
    const [isPlaying, setIsPlaying] = useState(false);
    const [hasStarted, setHasStarted] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [isMuted, setIsMuted] = useState(false);
    const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
    const pendingSpeedRef = useRef<number>(1);
    const playerReadyRef = useRef<boolean>(false);
    const speedRetryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
    const [showControls, setShowControls] = useState(true);
    const [isSpeedMenuOpen, setIsSpeedMenuOpen] = useState(false);
    const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const scheduleControlsHide = useCallback(() => {
        setShowControls(true);
        if (hideControlsTimerRef.current) {
            clearTimeout(hideControlsTimerRef.current);
            hideControlsTimerRef.current = null;
        }
        if (isPlaying && !isSpeedMenuOpen) {
            hideControlsTimerRef.current = setTimeout(() => {
                setShowControls(false);
            }, 3000);
        }
    }, [isPlaying, isSpeedMenuOpen]);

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
        if (!iframeRef.current?.contentWindow) return;
        try {
            const cw = iframeRef.current.contentWindow;
            // 1. Standard Player.js spec with explicit version for Bunny Stream / Plyr compatibility
            cw.postMessage(JSON.stringify({
                context: 'player.js',
                version: '0.0.11',
                method: method,
                value: value
            }), '*');

            // 2. Multi-protocol fallbacks for Bunny Stream, Plyr, YouTube, and HTML5 containers
            if (method === 'setCurrentTime' || method === 'seek') {
                const targetSec = typeof value === 'number' ? value : (Array.isArray(value) ? value[0] : 0);
                cw.postMessage(JSON.stringify({ context: 'player.js', version: '0.0.11', method: 'setCurrentTime', value: targetSec }), '*');
                cw.postMessage(JSON.stringify({ context: 'player.js', version: '0.0.11', method: 'seek', value: targetSec }), '*');
                cw.postMessage(JSON.stringify({ event: 'command', func: 'seekTo', args: [targetSec, true] }), '*');
                cw.postMessage(JSON.stringify({ method: 'setCurrentTime', value: targetSec }), '*');
                cw.postMessage(JSON.stringify({ method: 'seek', value: targetSec }), '*');
            } else if (method === 'play' || method === 'pause') {
                cw.postMessage(JSON.stringify({ event: 'command', func: method }), '*');
                cw.postMessage(JSON.stringify({ method: method }), '*');
            } else if (method === 'mute' || method === 'unmute') {
                cw.postMessage(JSON.stringify({ method: method }), '*');
            } else if (method === 'setPlaybackRate' || method === 'playbackRate') {
                const rate = Number(value) || 1;
                cw.postMessage(JSON.stringify({ context: 'player.js', version: '0.0.11', method: 'setPlaybackRate', value: rate }), '*');
                cw.postMessage(JSON.stringify({ context: 'player.js', version: '0.0.11', method: 'playbackRate', value: rate }), '*');
                cw.postMessage(JSON.stringify({ method: 'setPlaybackRate', value: rate }), '*');
                cw.postMessage(JSON.stringify({ method: 'playbackRate', value: rate }), '*');
                cw.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [rate] }), '*');
            }
        } catch (err) {}
    }, []);

    const clearSpeedRetryTimers = useCallback(() => {
        speedRetryTimersRef.current.forEach(t => clearTimeout(t));
        speedRetryTimersRef.current = [];
    }, []);

    const dispatchSpeedOnce = useCallback((speed: number) => {
        sendPlayerCommand('setPlaybackRate', speed);
        const videoEl = playerContainerRef.current?.querySelector('video');
        if (videoEl) {
            try {
                videoEl.playbackRate = speed;
            } catch {}
        }
    }, [sendPlayerCommand]);

    const applyPlaybackSpeed = useCallback((speed: number) => {
        clearSpeedRetryTimers();
        dispatchSpeedOnce(speed);
        // Short retry sync ensures Bunny Stream Player.js / Plyr locks speed after buffering/ready handshake
        const t1 = setTimeout(() => dispatchSpeedOnce(speed), 150);
        const t2 = setTimeout(() => dispatchSpeedOnce(speed), 450);
        speedRetryTimersRef.current = [t1, t2];
    }, [clearSpeedRetryTimers, dispatchSpeedOnce]);

    useEffect(() => {
        return () => clearSpeedRetryTimers();
    }, [clearSpeedRetryTimers]);

    const handleSpeedChange = useCallback((speed: number) => {
        pendingSpeedRef.current = speed;
        setPlaybackSpeed(speed);
        applyPlaybackSpeed(speed);
        scheduleControlsHide();
    }, [applyPlaybackSpeed, scheduleControlsHide]);

    const handleIframeLoad = useCallback(() => {
        playerReadyRef.current = true;
        sendPlayerCommand('addEventListener', 'ready');
        sendPlayerCommand('addEventListener', 'play');
        sendPlayerCommand('addEventListener', 'pause');
        sendPlayerCommand('addEventListener', 'timeupdate');
        sendPlayerCommand('addEventListener', 'seeked');
        sendPlayerCommand('addEventListener', 'ended');
        sendPlayerCommand('addEventListener', 'ratechange');
        if (pendingSpeedRef.current !== 1) {
            applyPlaybackSpeed(pendingSpeedRef.current);
        }
    }, [sendPlayerCommand, applyPlaybackSpeed]);

    useEffect(() => {
        playerReadyRef.current = false;
        clearSpeedRetryTimers();
        setIsPlaying(false);
        setHasStarted(false);
        setCurrentTime(0);
        setDuration(0);
        setShowControls(true);
    }, [currentVideoId, clearSpeedRetryTimers]);

    const togglePlayPause = useCallback(() => {
        const next = !isPlaying;
        setIsPlaying(next);
        setHasStarted(true);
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
    }, [isPlaying, sendPlayerCommand, applyPlaybackSpeed, scheduleControlsHide]);

    const handleSkipBackward = useCallback(() => {
        const target = Math.max(0, currentTime - 10);
        setCurrentTime(target);
        sendPlayerCommand('setCurrentTime', target);
        sendPlayerCommand('seek', target);
        scheduleControlsHide();
    }, [currentTime, sendPlayerCommand, scheduleControlsHide]);

    const handleSkipForward = useCallback(() => {
        const target = duration > 0 ? Math.min(duration, currentTime + 10) : currentTime + 10;
        setCurrentTime(target);
        sendPlayerCommand('setCurrentTime', target);
        sendPlayerCommand('seek', target);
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

                const evtName = data.event || data.method || data.type;
                if (evtName === 'ready' || (data.context === 'player.js' && !playerReadyRef.current)) {
                    playerReadyRef.current = true;
                    sendPlayerCommand('addEventListener', 'play');
                    sendPlayerCommand('addEventListener', 'pause');
                    sendPlayerCommand('addEventListener', 'timeupdate');
                    sendPlayerCommand('addEventListener', 'seeked');
                    sendPlayerCommand('addEventListener', 'ended');
                    sendPlayerCommand('addEventListener', 'ratechange');
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                }
                if (evtName === 'play' || evtName === 'playing') {
                    setIsPlaying(true);
                    setHasStarted(true);
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                } else if (evtName === 'seeked') {
                    if (pendingSpeedRef.current !== 1) {
                        applyPlaybackSpeed(pendingSpeedRef.current);
                    }
                } else if (evtName === 'pause' || evtName === 'ended') {
                    setIsPlaying(false);
                } else if (evtName === 'ratechange' || evtName === 'playbackRate') {
                    const reportedRate = Number(data.value?.playbackRate ?? data.value ?? data.playbackRate);
                    if (reportedRate && [0.75, 1, 1.25, 1.5, 1.75, 2].includes(reportedRate)) {
                        pendingSpeedRef.current = reportedRate;
                        setPlaybackSpeed(reportedRate);
                    }
                } else if (evtName === 'timeupdate' || evtName === 'progress') {
                    const sec = typeof data.value?.seconds === 'number' ? data.value.seconds 
                        : (typeof data.value?.currentTime === 'number' ? data.value.currentTime
                        : (typeof data.value === 'number' ? data.value
                        : (typeof data.seconds === 'number' ? data.seconds
                        : (typeof data.currentTime === 'number' ? data.currentTime
                        : (typeof data.time === 'number' ? data.time : 0)))));
                    const dur = typeof data.value?.duration === 'number' ? data.value.duration 
                        : (typeof data.duration === 'number' ? data.duration 
                        : (typeof data.timeDuration === 'number' ? data.timeDuration : 0));
                    if (sec) setCurrentTime(sec);
                    if (dur) setDuration(dur);
                }
            } catch {}
        };

        window.addEventListener('message', handlePlayerMessage);
        return () => window.removeEventListener('message', handlePlayerMessage);
    }, [sendPlayerCommand, applyPlaybackSpeed]);

    useEffect(() => {
        if (!isPlaying) return;
        const interval = setInterval(() => {
            setCurrentTime(prev => {
                if (duration > 0 && prev >= duration) return duration;
                return prev + (playbackSpeed || 1);
            });
        }, 1000);
        return () => clearInterval(interval);
    }, [isPlaying, duration, playbackSpeed]);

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

    const currentVideo = useMemo(() => flatVideos.find(v => v.id === currentVideoId) || flatVideos[0] || null, [flatVideos, currentVideoId]);
    const embedUrl = getVideoEmbedUrl(currentVideo?.url || '');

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
        <div className="flex flex-col min-h-screen bg-[#090D16] text-slate-100">
            <header className="flex-shrink-0 h-16 flex items-center px-4 border-b border-[#1E293B] bg-[#0F172A]/95 backdrop-blur-md z-20">
                <Button variant="ghost" asChild className="text-slate-200 hover:text-white hover:bg-[#131C2E]">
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
                                    "relative w-full aspect-video bg-black flex-shrink-0 overflow-hidden select-none protected-media no-capture group",
                                    isPlayerFullscreen && "fixed inset-0 z-[2147483646] w-screen h-screen aspect-auto"
                                )}
                                onPointerMove={scheduleControlsHide}
                                onMouseMove={scheduleControlsHide}
                                onMouseEnter={scheduleControlsHide}
                                onTouchStart={scheduleControlsHide}
                                onContextMenu={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    return false;
                                }}
                                onDragStart={(e) => e.preventDefault()}
                                style={{ userSelect: 'none', WebkitUserSelect: 'none' }}
                            >
                                {embedUrl ? (
                                    <>
                                        {/* Native Video Player - Interactive with direct playback & controls */}
                                        <iframe
                                            ref={iframeRef}
                                            onLoad={handleIframeLoad}
                                            className="relative z-10 w-full h-full pointer-events-auto"
                                            width="100%"
                                            height="100%"
                                            src={embedUrl}
                                            title={title}
                                            frameBorder="0"
                                            referrerPolicy="strict-origin-when-cross-origin"
                                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; fullscreen"
                                            allowFullScreen
                                            disablepictureinpicture="true"
                                            data-disable-pip="true"
                                            tabIndex={0}
                                        ></iframe>

                                        {/* Anti-PiP Mouse Shield: Offset bottom so controls overlay receives touch/clicks */}
                                        <div 
                                            className="absolute top-0 inset-x-0 bottom-24 z-20 pointer-events-auto cursor-pointer"
                                            onClick={togglePlayPause}
                                            onDoubleClick={togglePlayerFullscreen}
                                            onContextMenu={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                return false;
                                            }}
                                        />

                                        {/* Quick-Action Controls Bar: auto-hides after 3s idle while playing, ~55% resting opacity */}
                                        <div 
                                            className={cn(
                                                "absolute bottom-3 left-3 right-3 z-50 flex flex-col gap-2 select-none transition-all duration-300",
                                                (showControls || !isPlaying || isSpeedMenuOpen)
                                                    ? "opacity-75 hover:opacity-100 focus-within:opacity-100 translate-y-0 pointer-events-auto"
                                                    : "opacity-0 translate-y-2 pointer-events-none"
                                            )}
                                            onPointerMove={scheduleControlsHide}
                                            onMouseMove={scheduleControlsHide}
                                            onTouchStart={scheduleControlsHide}
                                            onContextMenu={(e) => {
                                                e.preventDefault();
                                                e.stopPropagation();
                                                return false;
                                            }}
                                        >
                                            {/* Scrubbable Timeline Progress Bar */}
                                            <div 
                                                className="flex items-center gap-2.5 bg-[#0F172A]/55 hover:bg-[#0F172A]/95 backdrop-blur-md px-3.5 py-1.5 rounded-xl border border-[#1E293B]/75 shadow-xl transition-colors"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <span className="text-[11px] font-mono text-amber-400 font-bold min-w-[40px] tabular-nums">
                                                    {formatFormattedTime(currentTime)}
                                                </span>
                                                <input
                                                    type="range"
                                                    min={0}
                                                    max={duration > 0 ? Math.floor(duration) : 100}
                                                    value={Math.floor(currentTime) || 0}
                                                    onChange={(e) => {
                                                        const newTime = Number(e.target.value);
                                                        setCurrentTime(newTime);
                                                        sendPlayerCommand('setCurrentTime', newTime);
                                                        sendPlayerCommand('seek', newTime);
                                                        scheduleControlsHide();
                                                    }}
                                                    onMouseDown={(e) => e.stopPropagation()}
                                                    onTouchStart={(e) => e.stopPropagation()}
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="flex-1 h-1.5 accent-blue-500 bg-slate-800 rounded-lg cursor-pointer transition-all hover:h-2"
                                                    title={isArabic ? 'شريط تقدم الفيديو' : 'Video timeline'}
                                                />
                                                <span className="text-[11px] font-mono text-slate-300 font-medium min-w-[40px] text-end tabular-nums">
                                                    {duration > 0 ? formatFormattedTime(duration) : '--:--'}
                                                </span>
                                            </div>

                                            {/* Buttons & Speed Controls Row */}
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-1 sm:gap-2 bg-[#0F172A]/55 hover:bg-[#0F172A]/95 backdrop-blur-md px-3 py-1.5 rounded-xl border border-[#1E293B]/75 text-xs text-slate-200 shadow-xl transition-colors">
                                                    {/* Play / Pause button */}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            togglePlayPause();
                                                        }}
                                                        className="flex items-center gap-1 font-bold text-white hover:text-blue-400 transition-colors cursor-pointer px-1.5 py-1 rounded-lg hover:bg-white/5"
                                                        title={isPlaying ? (isArabic ? 'إيقاف مؤقت' : 'Pause') : (isArabic ? 'تشغيل' : 'Play')}
                                                    >
                                                        {isPlaying ? (
                                                            <Pause className="w-4 h-4 text-blue-400" />
                                                        ) : (
                                                            <Play className="w-4 h-4 text-blue-400 fill-blue-400" />
                                                        )}
                                                        <span className="hidden sm:inline text-xs">{isPlaying ? (isArabic ? 'إيقاف' : 'Pause') : (isArabic ? 'تشغيل' : 'Play')}</span>
                                                    </button>

                                                    <span className="text-slate-700">|</span>

                                                    {/* -10s Skip Backward */}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleSkipBackward();
                                                        }}
                                                        className="flex items-center gap-1 font-medium hover:text-white transition-colors cursor-pointer px-1.5 py-1 rounded-lg hover:bg-white/5 text-slate-300"
                                                        title="رجوع 10 ثواني للخلف"
                                                    >
                                                        <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                                                        <span className="text-[11px] font-mono font-bold tabular-nums">-10s</span>
                                                    </button>

                                                    {/* +10s Skip Forward */}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleSkipForward();
                                                        }}
                                                        className="flex items-center gap-1 font-medium hover:text-white transition-colors cursor-pointer px-1.5 py-1 rounded-lg hover:bg-white/5 text-slate-300"
                                                        title="تقديم 10 ثواني للأمام"
                                                    >
                                                        <RotateCw className="w-3.5 h-3.5 text-blue-400" />
                                                        <span className="text-[11px] font-mono font-bold tabular-nums">+10s</span>
                                                    </button>

                                                    <span className="text-slate-700">|</span>

                                                    {/* Volume Mute Toggle */}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            toggleMute();
                                                        }}
                                                        className="flex items-center gap-1 font-medium hover:text-white transition-colors cursor-pointer px-1.5 py-1 rounded-lg hover:bg-white/5 text-slate-300"
                                                        title={isMuted ? "تشغيل الصوت" : "كتم الصوت"}
                                                    >
                                                        {isMuted ? (
                                                            <VolumeX className="w-3.5 h-3.5 text-red-400" />
                                                        ) : (
                                                            <Volume2 className="w-3.5 h-3.5 text-slate-300" />
                                                        )}
                                                    </button>

                                                    <span className="text-slate-700">|</span>

                                                    {/* Playback Speed Dropdown Selector */}
                                                    <DropdownMenu open={isSpeedMenuOpen} onOpenChange={(open) => { setIsSpeedMenuOpen(open); if (open) setShowControls(true); }}>
                                                        <DropdownMenuTrigger asChild>
                                                            <button
                                                                type="button"
                                                                onClick={(e) => e.stopPropagation()}
                                                                className="flex items-center gap-1.5 font-bold text-amber-400 hover:text-amber-300 transition-colors cursor-pointer px-2 py-1 rounded-lg hover:bg-white/5 text-xs font-mono tabular-nums"
                                                                title="تغيير سرعة عرض الفيديو"
                                                            >
                                                                <Gauge className="w-3.5 h-3.5 text-amber-400" />
                                                                <span>{playbackSpeed}x</span>
                                                            </button>
                                                        </DropdownMenuTrigger>
                                                        <DropdownMenuContent align="center" className="bg-[#131C2E] border-[#1E293B] text-slate-200 min-w-[110px] p-1 rounded-xl shadow-2xl z-[2147483647]">
                                                            {[0.75, 1, 1.25, 1.5, 1.75, 2].map((spd) => (
                                                                <DropdownMenuItem
                                                                    key={spd}
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        handleSpeedChange(spd);
                                                                    }}
                                                                    className={cn(
                                                                        "cursor-pointer text-xs font-mono font-bold flex items-center justify-between p-2 rounded-lg tabular-nums",
                                                                        playbackSpeed === spd ? "bg-blue-500/20 text-blue-300" : "hover:bg-[#0F172A] text-slate-300"
                                                                    )}
                                                                >
                                                                    <span>{spd}x</span>
                                                                    {playbackSpeed === spd && <span className="text-[10px] text-amber-400 font-sans">نشط</span>}
                                                                </DropdownMenuItem>
                                                            ))}
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                </div>

                                                {/* Protected Fullscreen Toggle Button (~55% resting opacity) */}
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        togglePlayerFullscreen();
                                                    }}
                                                    className="bg-[#0F172A]/55 hover:bg-[#0F172A]/95 text-blue-300 hover:text-white border border-blue-500/35 backdrop-blur-md px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xl transition-all active:scale-95 cursor-pointer"
                                                    title={isArabic ? 'تفعيل العرض بالشاشة الكاملة مع العلامة المائية للحماية' : 'Toggle protected fullscreen'}
                                                >
                                                    {isPlayerFullscreen ? (
                                                        <>
                                                            <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
                                                            <span>{isArabic ? 'خروج' : 'Exit'}</span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
                                                            <span>{isArabic ? 'شاشة كاملة محمية' : 'Protected Fullscreen'}</span>
                                                        </>
                                                    )}
                                                </button>
                                            </div>
                                        </div>

                                        {/* Dynamic Ultra Watermark: Always visible outside auto-hidden controls wrapper */}
                                        <DynamicWatermark 
                                            studentId={activeStudentId || user?.uid || 'viewer'} 
                                            teacherId={teacherId}
                                            config={teacher?.watermarkConfig}
                                            isVideoPlaying={isPlaying}
                                            enableQrStamp={currentVideo?.enableQrStamp ?? displayCourse?.enableQrStamp ?? true}
                                            enableAudioTts={currentVideo?.enableAudioTts ?? displayCourse?.enableAudioTts ?? true}
                                            enableVisualWatermark={currentVideo?.enableVisualWatermark ?? displayCourse?.enableVisualWatermark ?? true}
                                        />
                                    </>
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center text-destructive-foreground bg-destructive">رابط الفيديو غير صالح</div>
                                )}
                            </div>

                            {/* Dedicated External Progress & Seek Bar Controller Bar (Always accessible right below player) */}
                            <div className="p-3 bg-[#0F172A] border-b border-[#1E293B] flex flex-col gap-2">
                                <div className="flex items-center gap-3">
                                    <span className="text-xs font-mono font-bold text-amber-400 min-w-[45px] tabular-nums">
                                        {formatFormattedTime(currentTime)}
                                    </span>
                                    <input
                                        type="range"
                                        min={0}
                                        max={duration > 0 ? Math.floor(duration) : 100}
                                        value={Math.floor(currentTime) || 0}
                                        onChange={(e) => {
                                            const newTime = Number(e.target.value);
                                            setCurrentTime(newTime);
                                            sendPlayerCommand('setCurrentTime', newTime);
                                            sendPlayerCommand('seek', newTime);
                                        }}
                                        className="flex-1 h-2 accent-blue-500 bg-slate-800 rounded-lg cursor-pointer transition-all hover:h-2.5"
                                        title="شريط تقدم الفيديو"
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
                                            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-white" />}
                                            <span>{isPlaying ? 'إيقاف' : 'تشغيل'}</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={handleSkipBackward}
                                            className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-slate-200 font-mono font-bold hover:text-white flex items-center gap-1 cursor-pointer tabular-nums"
                                        >
                                            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                                            <span>-10s</span>
                                        </button>

                                        <button
                                            type="button"
                                            onClick={handleSkipForward}
                                            className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-slate-200 font-mono font-bold hover:text-white flex items-center gap-1 cursor-pointer tabular-nums"
                                        >
                                            <RotateCw className="w-3.5 h-3.5 text-blue-400" />
                                            <span>+10s</span>
                                        </button>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        <DropdownMenu>
                                            <DropdownMenuTrigger asChild>
                                                <button
                                                    type="button"
                                                    className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-amber-400 font-mono font-bold hover:text-amber-300 flex items-center gap-1 cursor-pointer tabular-nums"
                                                >
                                                    <Gauge className="w-3.5 h-3.5" />
                                                    <span>{playbackSpeed}x</span>
                                                </button>
                                            </DropdownMenuTrigger>
                                            <DropdownMenuContent align="end" className="bg-[#131C2E] border-[#1E293B] text-slate-200 min-w-[110px] p-1 rounded-xl shadow-2xl z-50">
                                                {[0.75, 1, 1.25, 1.5, 1.75, 2].map((spd) => (
                                                    <DropdownMenuItem
                                                        key={spd}
                                                        onClick={() => handleSpeedChange(spd)}
                                                        className={cn(
                                                            "cursor-pointer text-xs font-mono font-bold flex items-center justify-between p-2 rounded-lg tabular-nums",
                                                            playbackSpeed === spd ? "bg-blue-500/20 text-blue-300" : "hover:bg-[#0F172A] text-slate-300"
                                                        )}
                                                    >
                                                        <span>{spd}x</span>
                                                        {playbackSpeed === spd && <span className="text-[10px] text-amber-400 font-sans">نشط</span>}
                                                    </DropdownMenuItem>
                                                ))}
                                            </DropdownMenuContent>
                                        </DropdownMenu>

                                        <button
                                            type="button"
                                            onClick={togglePlayerFullscreen}
                                            className="px-2.5 py-1.5 rounded-lg bg-[#131C2E] border border-[#1E293B] text-slate-200 font-bold hover:text-white flex items-center gap-1 cursor-pointer"
                                        >
                                            <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
                                            <span className="hidden sm:inline">شاشة كاملة</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {hasAccess && displayCourse.locked && effectiveCourseAccess && (() => {
                        const effectiveLimit = clampCourseViewLimit(effectiveCourseAccess.viewLimit ?? displayCourse.viewLimit);
                        const remainingViews = Math.max(0, effectiveLimit - (effectiveCourseAccess.viewCount || 0));
                        return (
                            <Alert className="m-4 md:m-6 bg-[#131C2E] border-[#1E293B] text-slate-100">
                                <Info className="h-4 w-4 !text-amber-400" />
                                <AlertTitle className="font-bold text-white tabular-nums">
                                    {effectiveCourseAccess.fullAccess 
                                        ? `مشاهدات محددة للكورس كامل (${effectiveLimit} مشاهدات كحد أقصى)` 
                                        : `وصول مخصص للوحدة (${effectiveLimit} مشاهدات مسموحة)`}
                                </AlertTitle>
                                <AlertDescription className="text-slate-300 tabular-nums">
                                    متبقي لديك {remainingViews} مشاهدات من أصل {effectiveLimit} المحددة من أستاذ المادة.
                                </AlertDescription>
                            </Alert>
                        );
                    })()}

                     <div className="flex-grow">
                        <div className="p-6 space-y-6 text-text-primary">
                            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">{title}</h1>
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
                                            className="font-bold text-xs gap-1.5 border-[#F59E0B]/40 text-[#F59E0B] hover:bg-[#F59E0B]/15 cursor-pointer shadow-xs bg-[#F59E0B]/10 px-3 py-2 rounded-xl transition-all hover:scale-105"
                                        >
                                            <BookOpen className="me-1.5 h-4 w-4 text-[#F59E0B]" />
                                            <span>{isArabic ? 'عرض مذكرات وملخصات المحاضرة المحمية' : 'View Protected Lecture Notes'}</span>
                                            {displayCourse.attachmentPages && displayCourse.attachmentPages.length > 0 && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#F59E0B]/20 text-amber-300 font-mono font-bold tabular-nums">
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
                                <h3 className="font-semibold mb-2 text-white">{isArabic ? 'عن هذا المقرر' : 'About this course'}</h3>
                                <p className="text-sm text-slate-400 leading-relaxed">{description}</p>
                            </div>
                            {(displayCourse.testId || displayCourse.homeworkId) && (
                                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-[#1E293B]">
                                    {displayCourse.testId && (
                                        <Button asChild className="bg-[#2563EB] hover:bg-blue-700 text-white rounded-xl font-bold text-xs">
                                            <Link href={`/test?id=${displayCourse.testId}`}><FileText className="me-2 h-4 w-4"/> {isArabic ? 'الذهاب للاختبار' : 'Go to Test'}</Link>
                                        </Button>
                                    )}
                                    {displayCourse.homeworkId && (
                                        <Button variant="outline" onClick={() => setIsHomeworkOpen(true)} className="border-[#1E293B] bg-[#131C2E] hover:bg-[#1E293B] text-slate-200 rounded-xl font-bold text-xs cursor-pointer">
                                            <ClipboardList className="me-2 h-4 w-4 text-[#F59E0B]" /> {isArabic ? 'عرض الواجب المنزلي' : 'View Homework'}
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="lg:hidden border-t border-b border-[#1E293B]">
                           <CourseContentList {...courseContentProps} />
                        </div>
                        <div className='p-6'>
                            <Separator className="bg-[#1E293B]" />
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
