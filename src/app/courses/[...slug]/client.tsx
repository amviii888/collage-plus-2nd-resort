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
    const { t } = useTranslation();

    const ratingRef = useMemoFirebase(() => {
        if (!firestore || !user?.uid || !courseId || !teacherId) return null;
        return doc(firestore, `teachers/${teacherId}/courses/${courseId}/ratings`, user.uid);
    }, [firestore, teacherId, courseId, user?.uid]);

    const { data: userRating, isLoading: isRatingLoading } = useDoc<CourseRating>(ratingRef);
    const [isSubmitting, setIsSubmitting] = useState(false);
    
    const handleRate = async (rating: number) => {
        if (!user || !firestore || !teacherId || !courseId) {
            toast({ title: t("You must be logged in to rate."), variant: "destructive" });
            return;
        }
        setIsSubmitting(true);
        const courseRef = doc(firestore, `teachers/${teacherId}/courses`, courseId);

        try {
            await runTransaction(firestore, async (transaction) => {
                const courseDoc = await transaction.get(courseRef);
                if (!courseDoc.exists()) {
                    throw new Error("Course not found");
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
             toast({ title: t("Thank you for your feedback!"), description: `${t('You rated this course')} ${rating} ${t('star(s).')}` });
        } catch (e: any) {
            console.error("Course rating submission failed: ", e);
            toast({ title: t("Rating Failed"), description: e.message, variant: "destructive" });
        } finally {
            setIsSubmitting(false);
        }
    };
    
    if (isUserLoading || !user?.isAnonymous) {
        return null;
    }
    
    return (
        <div className="flex flex-col items-center gap-2">
            <h3 className="text-sm font-medium text-text-secondary">{t('Rate this course', {lng: 'ar'})}</h3>
            {isRatingLoading ? (
                <Skeleton className="h-7 w-40 bg-zinc-800" />
            ) : (
                <div className="flex items-center gap-1">
                    {[...Array(5)].map((_, index) => {
                        const ratingValue = index + 1;
                        return (
                        <button
                            key={ratingValue}
                            onClick={() => handleRate(ratingValue)}
                            disabled={isSubmitting}
                            className="transition-colors disabled:cursor-not-allowed text-muted-foreground/50 hover:text-brand-gold"
                        >
                            <Star
                            className={cn("h-7 w-7 transition-all", ratingValue <= (userRating?.rating || 0) ? 'fill-amber-400 text-amber-400' : 'fill-muted-foreground/20')}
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
    const { t } = useTranslation();

    const allVideos = useMemo(() => units?.flatMap((unit) => unit.videos) || [], [units]);
    const progress = allVideos.length > 0 ? (watchedVideoIds.size / allVideos.length) * 100 : 0;
    
    // Determine the default open unit based on the current video
    const defaultOpenUnit = useMemo(() => {
        if (!units || !currentVideoId) return [];
        const unit = units.find((u) => u.videos.some((v) => v.id === currentVideoId));
        return unit ? [unit.id] : [];
    }, [units, currentVideoId]);

    return (
        <div className="flex flex-col h-full bg-background/50">
            <div className="p-4 border-b border-border">
                <h3 className="font-semibold text-lg">{t('Course Content', {lng: 'ar'})}</h3>
                <div className="space-y-1 mt-2">
                    <Label className="text-xs">{t('Your Progress', {lng: 'ar'})}</Label>
                    <Progress value={progress} />
                    <p className="text-xs text-muted-foreground text-right">{Math.round(progress)}% complete</p>
                </div>
            </div>
            <ScrollArea className="flex-grow">
               <Accordion type="multiple" defaultValue={defaultOpenUnit} className="w-full p-2">
                 {units?.map((unit, unitIndex) => {
                    const isUnitUnlocked = hasFullAccess || !isCourseLocked || unlockedUnitIds.has(unit.id);
                    return (
                    <AccordionItem value={unit.id} key={unit.id} className="border-b border-border/60">
                        <AccordionTrigger className="font-semibold hover:no-underline py-3 px-2">
                            <div className="flex items-center justify-between gap-2 w-full pr-2">
                                <span className="text-left">{unit.title}</span>
                                {!isUnitUnlocked ? (
                                    <Badge variant="outline" className="bg-amber-500/10 text-amber-400 border-amber-500/30 text-[10px] font-bold shrink-0 flex items-center gap-1">
                                        <Lock className="w-3 h-3" /> Locked Unit
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-[10px] shrink-0">
                                        {unit.videos?.length || 0} Lessons
                                    </Badge>
                                )}
                            </div>
                        </AccordionTrigger>
                        <AccordionContent>
                           <div className="space-y-1 pl-4 pr-1">
                                {!isUnitUnlocked && (
                                    <div className="p-3 mb-2 rounded-xl bg-amber-500/5 border border-amber-500/20 text-center space-y-2">
                                        <p className="text-xs text-amber-300/90">
                                            This unit is locked. Unlock this unit to access all its {unit.videos?.length || 0} lessons.
                                        </p>
                                        <Button 
                                            size="sm" 
                                            onClick={() => onUnlockUnit(unit.id)}
                                            className="h-8 bg-amber-500 hover:bg-amber-600 text-black font-bold text-xs rounded-xl w-full"
                                        >
                                            <Lock className="w-3.5 h-3.5 mr-1.5" /> Unlock Unit
                                        </Button>
                                    </div>
                                )}

                                {Boolean((unit.attachmentPages && unit.attachmentPages.length > 0) || unit.attachmentUrl) && isUnitUnlocked && (
                                    <div className="mb-2.5 p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
                                        <Button 
                                            type="button" 
                                            size="sm" 
                                            variant="outline"
                                            onClick={() => onOpenUnitMaterials?.(unit)}
                                            className="w-full h-8 text-xs font-bold gap-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 rounded-xl cursor-pointer"
                                        >
                                            <BookOpen className="w-3.5 h-3.5 text-emerald-500" />
                                            <span className="truncate">عرض مذكرات وسلايدات {unit.title}</span>
                                            {unit.attachmentPages && unit.attachmentPages.length > 0 && (
                                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 shrink-0">
                                                    {unit.attachmentPages.length} صفحة
                                                </span>
                                            )}
                                        </Button>
                                    </div>
                                )}

                                {unit.videos.map((video: Video, videoIndex: number) => {
                                    const isWatched = watchedVideoIds.has(video.id);
                                    const isActive = video.id === currentVideoId;
                                    return (
                                        <div key={video.id} className={cn("p-2 rounded-lg hover:bg-muted/80 transition-colors", !isUnitUnlocked && "opacity-60")}>
                                            <button
                                                onClick={() => {
                                                    if (!isUnitUnlocked) {
                                                        onUnlockUnit(unit.id);
                                                    } else {
                                                        setCurrentVideoId(video.id);
                                                    }
                                                }}
                                                className={cn("w-full text-left flex items-start gap-3 cursor-pointer", isActive ? "font-bold text-primary" : "text-foreground")}
                                            >
                                                <span className="text-sm font-mono mt-1">{String(videoIndex + 1).padStart(2, '0')}</span>
                                                <span className="flex-grow flex items-center gap-1.5">
                                                    {video.title}
                                                    {!isUnitUnlocked && <Lock className="w-3 h-3 text-amber-400 shrink-0 inline ml-1" />}
                                                </span>
                                            </button>
                                            {isUnitUnlocked && (
                                                <div className="pl-8 mt-2">
                                                    <Button 
                                                        size="sm" 
                                                        variant={isWatched ? 'secondary' : 'outline'} 
                                                        className="h-8 w-full cursor-pointer" 
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleMarkAsComplete(video.id);
                                                        }}
                                                    >
                                                        <CheckCircle className={cn("mr-2 h-4 w-4", isWatched ? "text-emerald-500" : "text-muted-foreground")} />
                                                        {isWatched ? t('Completed', {lng: 'ar'}) : t('Mark as Complete', {lng: 'ar'})}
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
                <div className="p-4 border-t border-border mt-auto">
                    <Alert className="bg-muted/50 border-border">
                        <Info className="h-4 w-4 text-primary" />
                        <AlertTitle className="text-foreground">{t('Note from your teacher', {lng: 'ar'})}</AlertTitle>
                        <AlertDescription className="whitespace-pre-wrap text-muted-foreground">{videoNote}</AlertDescription>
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
    const { t } = useTranslation();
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
            // 1. Standard Player.js spec (value must be number/primitive, e.g. 45 for seek)
            cw.postMessage(JSON.stringify({
                context: 'player.js',
                method: method,
                value: value
            }), '*');

            // 2. Multi-protocol fallbacks for Bunny Stream, Plyr, and HTML5 video containers
            if (method === 'setCurrentTime' || method === 'seek') {
                const targetSec = typeof value === 'number' ? value : (Array.isArray(value) ? value[0] : 0);
                cw.postMessage(JSON.stringify({ context: 'player.js', method: 'setCurrentTime', value: targetSec }), '*');
                cw.postMessage(JSON.stringify({ context: 'player.js', method: 'seek', value: targetSec }), '*');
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
                cw.postMessage(JSON.stringify({ context: 'player.js', method: 'setPlaybackRate', value: rate }), '*');
                cw.postMessage(JSON.stringify({ method: 'setPlaybackRate', value: rate }), '*');
                cw.postMessage(JSON.stringify({ method: 'playbackRate', value: rate }), '*');
                cw.postMessage(JSON.stringify({ event: 'command', func: 'setPlaybackRate', args: [rate] }), '*');
            }
        } catch (err) {}
    }, []);

    const applyPlaybackSpeed = useCallback((speed: number) => {
        sendPlayerCommand('setPlaybackRate', speed);
        sendPlayerCommand('playbackRate', speed);
        const videoEl = playerContainerRef.current?.querySelector('video');
        if (videoEl) {
            try {
                videoEl.playbackRate = speed;
            } catch {}
        }
    }, [sendPlayerCommand]);

    const handleSpeedChange = useCallback((speed: number) => {
        pendingSpeedRef.current = speed;
        setPlaybackSpeed(speed);
        applyPlaybackSpeed(speed);
        scheduleControlsHide();
    }, [applyPlaybackSpeed, scheduleControlsHide]);

    useEffect(() => {
        setIsPlaying(false);
        setHasStarted(false);
        setCurrentTime(0);
        setDuration(0);
        setShowControls(true);
    }, [currentVideoId]);

    const togglePlayPause = useCallback(() => {
        const next = !isPlaying;
        setIsPlaying(next);
        setHasStarted(true);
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
                if (evtName === 'ready' || data.context === 'player.js') {
                    sendPlayerCommand('addEventListener', 'play');
                    sendPlayerCommand('addEventListener', 'pause');
                    sendPlayerCommand('addEventListener', 'timeupdate');
                    sendPlayerCommand('addEventListener', 'ended');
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
                return prev + 1;
            });
        }, 1000);
        return () => clearInterval(interval);
    }, [isPlaying, duration]);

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
            
            toast({ title: isAlreadyWatched ? "Progress Reset" : "Progress Saved!" });
        } catch (e: any) {
            console.error("Failed to update watch history:", e);
            toast({ title: "Error saving progress", variant: "destructive"});
        }
    };
    
    const isLoadingInitialData = isCourseLoading || isTeacherLoading;
    const isLoading = isLoadingInitialData || isHistoryLoading || isUserLoading;

    if (isLoadingInitialData) {
        return <div className='h-screen w-full flex items-center justify-center'><p>Loading...</p></div>;
    }

    if (!displayCourse) {
        return <div className='h-screen w-full flex items-center justify-center'><p>Course not found.</p></div>;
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
                        <span>العودة إلى ملف المعلم</span>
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
                        <div className="w-full aspect-video bg-black flex flex-col items-center justify-center text-center p-4">
                            <Lock className="w-16 h-16 text-emerald-400 mb-4 animate-pulse" />
                            <h2 className="text-2xl font-bold text-white">
                                {isViewsExhausted 
                                    ? 'انتهت عدد المشاهدات المتاحة لك لهذا المحتوى' 
                                    : activeVideoUnit ? `الوحدة مغلقة: ${activeVideoUnit.title}` : 'هذا الكورس مغلق برمز وصول'}
                            </h2>
                            <p className="text-muted-foreground mt-2 max-w-md text-xs sm:text-sm">
                                {isViewsExhausted 
                                    ? 'لقد استنفدت جميع المشاهدات المسموح بها كود الوصول الخاص بك. يرجى الحصول على كود وصول جديد من الأستاذ لتجديد المشاهدة.' 
                                    : 'يتطلب فتح هذا المحتوى إدخال كود وصول (Share Code) المكون من أرقام وحروف الصادر من الأستاذ.'}
                            </p>
                             <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
                                {unlockedUnitIdsSet.size > 0 && (
                                    <Button 
                                        onClick={handleSwitchToUnlockedUnits}
                                        className="font-bold text-xs sm:text-sm h-11 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-black shadow-lg shadow-emerald-500/20 flex items-center gap-2"
                                    >
                                        <Layers className="w-4 h-4" />
                                        <span>مشاهدة الوحدات المفتوحة لك (View Unlocked Units)</span>
                                    </Button>
                                )}
                                <Button 
                                    onClick={() => { setSelectedUnitForUnlock(undefined); setUnlockOpen(true); }}
                                    className="font-bold text-xs sm:text-sm h-12 px-7 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-black shadow-xl shadow-emerald-500/20 flex items-center gap-2.5 active:scale-95 transition-all"
                                >
                                    <KeyRound className="w-5 h-5 text-black" />
                                    <span>إدخال كود الوصول لتفعيل الكورس (Redeem Code)</span>
                                </Button>
                             </div>
                        </div>
                    ) : (
                        <div className="flex flex-col">
                            {/* Watch Now Bar */}
                            <div className="flex items-center justify-between px-4 py-2.5 bg-[#0F172A] border-b border-[#1E293B] text-xs text-slate-300">
                                <div className="flex items-center gap-2">
                                    <span className="flex h-2.5 w-2.5 rounded-full bg-amber-400 animate-pulse" />
                                    <span className="font-bold text-amber-400">مشاهدة المحاضرة الآن</span>
                                    <span className="text-slate-600">|</span>
                                    <span className="font-medium text-white truncate max-w-[200px] sm:max-w-md">{currentVideo?.title}</span>
                                </div>
                                {displayCourse.price && displayCourse.price > 0 ? (
                                    <Badge variant="outline" className="border-blue-500/40 text-blue-300 bg-blue-500/10 font-mono text-[10px]">
                                        {hasFullAccess ? 'مفتوح بالكامل' : `وحدة مفعلة (${activeVideoUnit?.title || 'الوحدة'})`}
                                    </Badge>
                                ) : (
                                    <Badge variant="outline" className="border-amber-500/40 text-amber-400 bg-amber-500/10 font-mono text-[10px]">
                                        مجاني
                                    </Badge>
                                )}
                            </div>
                            <div 
                                ref={playerContainerRef}
                                className={cn(
                                    "relative w-full aspect-video bg-black flex-shrink-0 overflow-hidden select-none protected-media no-capture group",
                                    isPlayerFullscreen && "fixed inset-0 z-[2147483646] w-screen h-screen aspect-auto"
                                )}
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

                                        {/* Quick-Action Controls Bar: auto-hides after 3s idle while playing, softer resting opacity */}
                                        <div 
                                            className={cn(
                                                "absolute bottom-3 left-3 right-3 z-50 flex flex-col gap-2 select-none transition-all duration-300",
                                                (showControls || !isPlaying || isSpeedMenuOpen)
                                                    ? "opacity-100 translate-y-0 pointer-events-auto"
                                                    : "opacity-0 translate-y-2 pointer-events-none"
                                            )}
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
                                                className="flex items-center gap-2.5 bg-[#0F172A]/65 hover:bg-[#0F172A]/95 backdrop-blur-md px-3.5 py-1.5 rounded-xl border border-[#1E293B]/80 shadow-xl transition-colors"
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
                                                    title="شريط تقدم الفيديو"
                                                />
                                                <span className="text-[11px] font-mono text-slate-300 font-medium min-w-[40px] text-end tabular-nums">
                                                    {duration > 0 ? formatFormattedTime(duration) : '--:--'}
                                                </span>
                                            </div>

                                            {/* Buttons & Speed Controls Row */}
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-1 sm:gap-2 bg-[#0F172A]/65 hover:bg-[#0F172A]/95 backdrop-blur-md px-3 py-1.5 rounded-xl border border-[#1E293B]/80 text-xs text-slate-200 shadow-xl transition-colors">
                                                    {/* Play / Pause button */}
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            togglePlayPause();
                                                        }}
                                                        className="flex items-center gap-1 font-bold text-white hover:text-blue-400 transition-colors cursor-pointer px-1.5 py-1 rounded-lg hover:bg-white/5"
                                                        title={isPlaying ? "إيقاف مؤقت" : "تشغيل"}
                                                    >
                                                        {isPlaying ? (
                                                            <Pause className="w-4 h-4 text-blue-400" />
                                                        ) : (
                                                            <Play className="w-4 h-4 text-blue-400 fill-blue-400" />
                                                        )}
                                                        <span className="hidden sm:inline text-xs">{isPlaying ? "إيقاف" : "تشغيل"}</span>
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

                                                {/* Protected Fullscreen Toggle Button (soft resting opacity) */}
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        togglePlayerFullscreen();
                                                    }}
                                                    className="bg-[#0F172A]/65 hover:bg-[#0F172A]/95 text-blue-300 hover:text-white border border-blue-500/40 backdrop-blur-md px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xl transition-all active:scale-95 cursor-pointer"
                                                    title="تفعيل العرض بالشاشة الكاملة مع العلامة المائية للحماية"
                                                >
                                                    {isPlayerFullscreen ? (
                                                        <>
                                                            <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
                                                            <span>خروج</span>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
                                                            <span>شاشة كاملة محمية</span>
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
                                            className="font-bold text-xs gap-1.5 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer shadow-xs bg-emerald-500/5 px-3 py-2 rounded-xl transition-all hover:scale-105"
                                        >
                                            <BookOpen className="mr-1.5 h-4 w-4 text-emerald-500" />
                                            <span>{t('عرض مذكرات وملخصات المحاضرة المحمية', {lng: 'ar'})}</span>
                                            {displayCourse.attachmentPages && displayCourse.attachmentPages.length > 0 && (
                                                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 font-mono font-bold">
                                                    {displayCourse.attachmentPages.length} {displayCourse.attachmentPages.length === 1 ? 'صفحة' : 'صفحات'}
                                                </span>
                                            )}
                                        </Button>
                                    )}
                                </div>
                            )}
                            <div>
                                <h3 className="font-semibold mb-2">{t('About this course', {lng: 'ar'})}</h3>
                                <p className="text-sm text-muted-foreground">{description}</p>
                            </div>
                            {(displayCourse.testId || displayCourse.homeworkId) && (
                                <div className="flex items-center gap-4 pt-4 border-t border-border">
                                    {displayCourse.testId && (
                                        <Button asChild>
                                            <Link href={`/test?id=${displayCourse.testId}`}><FileText className="mr-2 h-4 w-4"/> Go to Test</Link>
                                        </Button>
                                    )}
                                    {displayCourse.homeworkId && (
                                        <Button variant="secondary" onClick={() => setIsHomeworkOpen(true)}>
                                            <ClipboardList className="mr-2 h-4 w-4" /> View Homework
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="lg:hidden border-t border-b">
                           <CourseContentList {...courseContentProps} />
                        </div>
                        <div className='p-6'>
                            <Separator/>
                            {courseId && teacherId && (
                                <CourseComments 
                                    courseId={courseId} 
                                    teacherId={teacherId} 
                                    isLocked={Boolean(displayCourse.locked && !hasAccess)}
                                    onUnlockRequest={() => setUnlockOpen(true)}
                                />
                            )}
                        </div>
                        <div className="p-6 border-t border-border bg-card/50">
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
                            <DialogTitle>{homework.title || "Homework"}</DialogTitle>
                            <DialogDescription>
                                {homework.planName} {homework.grade ? `- ${homework.grade}` : ''}
                                {(() => {
                                  const expDate = toJsDate(homework.expiresAt);
                                  return expDate ? <p className="text-destructive text-sm mt-1">Expires: {format(expDate, "PPP")}</p> : null;
                                })()}
                            </DialogDescription>
                        </DialogHeader>
                        <div className="py-4 space-y-4 max-h-[60vh] overflow-y-auto">
                            <p className="whitespace-pre-wrap">{homework.content}</p>
                            {homework.resourceLink && (
                                <Button asChild variant="outline" className="mt-4 w-full">
                                    <Link href={homework.resourceLink} target="_blank" rel="noopener noreferrer"><Download className="mr-2 h-4 w-4"/> View Resource</Link>
                                </Button>
                            )}
                            
                            <div className="pt-4 border-t border-border">
                                <Button 
                                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                                    onClick={() => {
                                        if (!user?.uid) {
                                            toast({ title: "Please sign in to submit homework", variant: "destructive" });
                                            return;
                                        }
                                        const hwKey = `claimed_homework_xp_${user.uid}_${homework.id}`;
                                        if (localStorage.getItem(hwKey) === 'true') {
                                            toast({ title: "Already Submitted", description: "You have already completed this homework and received your +15 XP!" });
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

                                        toast({ title: "📝 Homework Completed! (+15 XP)", description: "Great job! You earned +15 XP for finishing your assignment." });
                                        setIsHomeworkOpen(false);
                                    }}
                                >
                                    <CheckCircle className="mr-2 h-4 w-4" />
                                    Submit & Claim Homework (+15 XP)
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
