'use client';

import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { Button } from './ui/button';
import { Settings, WifiOff, Sun, Moon, Compass, BookOpen, LogIn } from 'lucide-react';
import { useUser, useAuth, useDoc, useMemoFirebase, useStudent } from '@/firebase';
import { doc } from 'firebase/firestore';
import type { Teacher } from '@/lib/types';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { useFirestore } from '@/firebase';
import { useState, useEffect } from 'react';
import { Logo } from '@/components/icons';
import { useOnlineStatus } from '@/hooks/use-online-status';
import { cn } from '@/lib/utils';
import { InstallPwaButton } from './InstallPwaButton';
import { isStudentEmail, getStudentBarcodeFromEmail, clearAllStudentAuthSessions, performFullLogout } from '@/lib/auth-helpers';
import { findProfessorByCode, getStudentConnectedProfessors, getStudentConnectedProfessorCodes, normalizeImagePath, DEFAULT_CUSTOM_PROFESSOR_IMAGE } from '@/lib/professors-registry';
import { useTranslation } from 'react-i18next';
import { applyThemeMode, syncDomThemeFromStorage } from '@/lib/theme-sync';

function UserProfile() {
    const { i18n } = useTranslation();
    const isArabic = i18n.language !== 'en';
    const { user, isUserLoading } = useUser();
    const firestore = useFirestore();
    const [studentId, setStudentId] = useState<string | null>(null);
    const [assistantTeacherName, setAssistantTeacherName] = useState<string | null>(null);
    const [cachedStudent, setCachedStudent] = useState<any>(null);

    useEffect(() => {
        try {
            const sid = localStorage.getItem('viewingStudentId');
            setStudentId(sid);
            setAssistantTeacherName(localStorage.getItem('assistantTeacherName'));
            
            if (sid) {
                const stored = localStorage.getItem('cached_student_profile_' + sid) || 
                               localStorage.getItem('student_profile_offline_' + sid);
                if (stored) {
                    try {
                        setCachedStudent(JSON.parse(stored));
                    } catch (e) {}
                }
            }
        } catch(e) {
            console.error('Error accessing localStorage:', e);
        }
    }, [user]);

    const isLibrarian = typeof window !== 'undefined' && localStorage.getItem('is_librarian') === 'true';
    const hasLocalTeacherSession = !isLibrarian && typeof window !== 'undefined' && (
        localStorage.getItem('teacher_session') === 'true' ||
        !!localStorage.getItem('teacherId')
    );
    const hasLocalStudentSession = !isLibrarian && typeof window !== 'undefined' && (
        !!localStorage.getItem('viewingStudentId') ||
        !!localStorage.getItem('studentBarcode')
    );

    const isFirebaseTeacher = !isLibrarian && !!(user && !user.isAnonymous && (!user.email || !isStudentEmail(user.email)));
    const isFirebaseStudent = !isLibrarian && !!(user && (user.isAnonymous || (user.email && isStudentEmail(user.email))));

    // Strict priority hierarchy: Librarian is separate from Teacher/Student; Teacher overrides stale student localStorage
    const isTeacher = !isLibrarian && (isFirebaseTeacher || hasLocalTeacherSession);
    const isAssistant = !isLibrarian && !isTeacher && !!assistantTeacherName;
    const isStudent = !isLibrarian && !isTeacher && !isAssistant && (isFirebaseStudent || !!studentId || hasLocalStudentSession);
    
    // Purge stale student/assistant localStorage keys if actively authenticated as a teacher
    useEffect(() => {
        if (isTeacher && typeof window !== 'undefined') {
            try {
                clearAllStudentAuthSessions();
                setStudentId(null);
                setCachedStudent(null);
            } catch (e) {}
        }
    }, [isTeacher]);
    
    const userId = user?.uid || (typeof window !== 'undefined' ? localStorage.getItem('teacherId') : null) || studentId;

    const teacherRef = useMemoFirebase(() => {
        if (!firestore || !isTeacher || !userId) return null;
        return doc(firestore, 'teachers', userId);
    }, [firestore, isTeacher, userId]);
    const { data: teacher, isLoading: isTeacherLoading } = useDoc<Teacher>(teacherRef);
    
    const canFetchStudent = isStudent && firestore && !!user && userId === user.uid;
    const studentRef = useMemoFirebase(() => {
        if (!canFetchStudent || !userId) return null;
        return doc(firestore, 'students', userId);
    }, [firestore, canFetchStudent, userId]);
    const { data: cloudStudent, isLoading: isStudentLoading } = useDoc<any>(studentRef);

    const student = cloudStudent || cachedStudent;

    const isLoading = isUserLoading && !user && !hasLocalTeacherSession && !hasLocalStudentSession;

    const [studentAvatarImg, setStudentAvatarImg] = useState<string | null>(null);
    const [studentAvatarEmoji, setStudentAvatarEmoji] = useState<string>('🎓');

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const sid = userId || 'default';
            const savedImg = localStorage.getItem('student_custom_avatar_img_' + sid) || localStorage.getItem('student_custom_avatar_img');
            const savedEmoji = localStorage.getItem('student_avatar_emoji_' + sid) || localStorage.getItem('student_avatar_emoji') || '🎓';
            if (savedImg) setStudentAvatarImg(savedImg);
            if (savedEmoji) setStudentAvatarEmoji(savedEmoji);
        }
    }, [userId]);

    if (isLoading) {
        return (
            <div className="flex items-center gap-3">
                <Skeleton className="h-10 w-10 rounded-xl bg-slate-200 dark:bg-slate-800" />
                <div className="space-y-1.5 hidden sm:block">
                    <Skeleton className="h-4 w-28 bg-slate-200 dark:bg-slate-800" />
                    <Skeleton className="h-3 w-20 bg-slate-200 dark:bg-slate-800" />
                </div>
            </div>
        );
    }

    let name = isArabic ? 'زائر' : 'Guest';
    let detail = isArabic ? 'غير مسجل الدخول' : 'Not Logged In';
    let pfpUrl: string | undefined = undefined;

    if (isLibrarian) {
        name = isArabic ? 'أمين المكتبة' : 'Librarian';
        detail = isArabic ? 'لوحة أمين المكتبة' : 'Librarian Portal';
    } else if (isAssistant) {
        name = isArabic ? 'مساعد الأستاذ' : 'Assistant';
        detail = assistantTeacherName
            ? (isArabic ? `مساعد: ${assistantTeacherName}` : `Assisting: ${assistantTeacherName}`)
            : (isArabic ? 'وضع المساعد' : 'Assistant Mode');
    } else if (isStudent) {
        name = student?.name || user?.displayName || (user?.email ? `${isArabic ? 'طالب' : 'Student'} [${getStudentBarcodeFromEmail(user.email)}]` : (isArabic ? 'طالب جامعي' : 'University Scholar'));
        const faculty = student?.facultyLabel || student?.facultyCategory;
        const uni = student?.university;
        detail = faculty ? `${faculty}` : (uni ? `${uni}` : (isArabic ? 'طالب ملخصاتي' : 'Mol5saty Scholar'));
    } else if (isTeacher) {
        let cachedTeacherName = '';
        let cachedTeacherEmail = '';
        let cachedTeacherPfp = '';
        if (typeof window !== 'undefined') {
            try {
                const accs = JSON.parse(localStorage.getItem('teacher_accounts') || '[]');
                const found = accs.find((a: any) => a.id === userId) || accs[0];
                if (found) {
                    cachedTeacherName = found.name;
                    cachedTeacherEmail = found.email;
                    cachedTeacherPfp = found.profilePictureUrl;
                }
            } catch (e) {}
        }
        name = teacher?.name || cachedTeacherName || user?.displayName || (user?.email ? user.email.split('@')[0] : (isArabic ? 'الأستاذ' : 'Professor'));
        detail = teacher?.email || cachedTeacherEmail || user?.email || (isArabic ? 'حساب المعلم' : 'Teacher Account');
        pfpUrl = teacher?.profilePictureUrl || cachedTeacherPfp || (typeof window !== 'undefined' && userId ? localStorage.getItem(`custom_teacher_avatar_${userId}`) : undefined) || undefined;
    } else if (user) {
        name = user.displayName || user.email?.split('@')[0] || (isArabic ? 'مستخدم' : 'User');
        detail = user.email || (isArabic ? 'تم تسجيل الدخول' : 'Logged In');
        pfpUrl = user.photoURL || undefined;
    }

    return (
        <div className="flex items-center gap-3">
            {isLibrarian ? (
                <Link href="/librarian" className="flex items-center gap-2.5 group transition-transform hover:opacity-95" title={isArabic ? 'العودة للوحة أمين المكتبة' : 'Open Librarian Portal'}>
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm border border-blue-500/40 group-hover:bg-blue-700 transition-colors">
                        <BookOpen className="w-5 h-5" />
                    </div>
                    <div className="hidden sm:block text-start">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">{name}</p>
                        <p className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold mt-0.5 truncate max-w-[140px]">{detail}</p>
                    </div>
                </Link>
            ) : isStudent ? (
                <Link href="/profile" className="flex items-center gap-2.5 group transition-transform hover:opacity-95" title={isArabic ? 'عرض الملف الشخصي للطالب' : 'View Student Profile'}>
                    {/* Modern Academic Scholar Icon / Avatar */}
                    <div 
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 dark:bg-[#131C2E] border border-blue-200 dark:border-[#1E293B] shadow-xs text-base select-none overflow-hidden group-hover:border-[#3B82F6] transition-colors" 
                        role="img" 
                        aria-label="avatar"
                    >
                        {studentAvatarImg ? (
                            <img src={studentAvatarImg} alt="Avatar" className="w-full h-full object-cover" />
                        ) : (
                            <span className="text-lg leading-none">{studentAvatarEmoji}</span>
                        )}
                    </div>
                    <div className="hidden xs:block text-start">
                        <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                            {name}
                        </p>
                        <p className="text-[10px] text-blue-600 dark:text-amber-400 font-semibold tracking-wide mt-0.5 max-w-[160px] truncate">
                            {detail}
                        </p>
                    </div>
                </Link>
            ) : isTeacher ? (
                <Link href="/profile" className="flex items-center gap-2.5 group transition-transform hover:opacity-95" title={isArabic ? 'عرض الملف الأكاديمي للأستاذ' : 'View Teacher Profile'}>
                    <Avatar className="h-10 w-10 shadow-sm border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] flex items-center justify-center overflow-hidden rounded-xl group-hover:border-[#3B82F6] transition-colors">
                        {pfpUrl ? (
                            <AvatarImage src={pfpUrl} />
                        ) : (
                            <AvatarFallback className="bg-blue-100 dark:bg-blue-950 text-blue-600 dark:text-blue-300 font-bold">{name.charAt(0)}</AvatarFallback>
                        )}
                    </Avatar>
                    <div className="hidden sm:block text-start">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">{name}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[140px]">{detail}</p>
                    </div>
                </Link>
            ) : isAssistant ? (
                <Link href="/assistant/dashboard" className="flex items-center gap-2.5 group transition-transform hover:opacity-95">
                    <Avatar className="h-10 w-10 shadow-sm border border-slate-200 dark:border-[#1E293B] bg-white dark:bg-[#131C2E] flex items-center justify-center overflow-hidden rounded-xl">
                        <AvatarFallback className="bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 font-bold">{name.charAt(0)}</AvatarFallback>
                    </Avatar>
                    <div className="hidden sm:block text-start">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight">{name}</p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[140px]">{detail}</p>
                    </div>
                </Link>
            ) : (
                <Link
                    href="/login"
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-blue-500/30 bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-all shadow-xs cursor-pointer group"
                    title={isArabic ? 'تسجيل الدخول إلى حسابك' : 'Sign in to your account'}
                >
                    <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs group-hover:scale-105 transition-transform">
                        <LogIn className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-start pr-0.5">
                        <p className="text-xs font-bold leading-none text-blue-900 dark:text-blue-100">{isArabic ? 'تسجيل الدخول' : 'Sign In'}</p>
                        <p className="text-[9px] text-blue-600/80 dark:text-blue-400 font-medium mt-0.5">{isArabic ? 'حسابك الأكاديمي' : 'Your Account'}</p>
                    </div>
                </Link>
            )}
        </div>
    );
}

export function Header() {
    const { i18n } = useTranslation();
    const isArabic = i18n.language !== 'en';
    const pathname = usePathname();
    const isOnline = useOnlineStatus();
    const [isDarkMode, setIsDarkMode] = useState(true);
    const { user } = useUser();
    const auth = useAuth();
    const [hasSession, setHasSession] = useState(false);
    const [activeProfBranding, setActiveProfBranding] = useState<any>(null);
    const [libraryIconPath, setLibraryIconPath] = useState<string | null>(null);

    const [isStudentSession, setIsStudentSession] = useState(false);
    const [isAssistantSession, setIsAssistantSession] = useState(false);

    const [isLibraryUnlocked, setIsLibraryUnlocked] = useState(false);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const checkUnlocked = () => {
                const unlocked = localStorage.getItem('library_unlocked') === 'true' ||
                                 sessionStorage.getItem('library_unlocked') === 'true' ||
                                 localStorage.getItem('is_librarian') === 'true' ||
                                 localStorage.getItem('admin_session') === 'true';
                setIsLibraryUnlocked(unlocked);
            };
            checkUnlocked();

            const savedIcon = localStorage.getItem('library_custom_icon_path');
            if (savedIcon) setLibraryIconPath(savedIcon);
            const onLibIconChange = () => {
                setLibraryIconPath(localStorage.getItem('library_custom_icon_path'));
            };
            window.addEventListener('library_icon_updated', onLibIconChange);
            window.addEventListener('library_unlocked_changed', checkUnlocked);
            window.addEventListener('storage', checkUnlocked);
            return () => {
                window.removeEventListener('library_icon_updated', onLibIconChange);
                window.removeEventListener('library_unlocked_changed', checkUnlocked);
                window.removeEventListener('storage', checkUnlocked);
            };
        }
    }, []);

    const [hasLocalTeacherSession, setHasLocalTeacherSession] = useState(false);
    const [isLibrarianSession, setIsLibrarianSession] = useState(false);

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const syncLocalSessions = () => {
            const lib = localStorage.getItem('is_librarian') === 'true';
            const sid = localStorage.getItem('viewingStudentId') ||
                        localStorage.getItem('student_barcode') ||
                        localStorage.getItem('offline_student_id') ||
                        localStorage.getItem('app_student_auth_session');
            const asst = localStorage.getItem('assistantTeacherName') ||
                         localStorage.getItem('assistantForTeacherId');
            const teacherSess = !lib && (
                localStorage.getItem('teacher_session') === 'true' ||
                !!localStorage.getItem('teacherId')
            );
            const admin = localStorage.getItem('admin-session');
            const realUser = !!(user && !user.isAnonymous);
            setIsLibrarianSession(lib);
            setIsStudentSession(!lib && !!sid);
            setIsAssistantSession(!lib && !!asst);
            setHasLocalTeacherSession(teacherSess);
            setHasSession(!!(realUser || sid || asst || teacherSess || admin || lib));
        };
        syncLocalSessions();
        window.addEventListener('storage', syncLocalSessions);
        window.addEventListener('library_unlocked_changed', syncLocalSessions);
        return () => {
            window.removeEventListener('storage', syncLocalSessions);
            window.removeEventListener('library_unlocked_changed', syncLocalSessions);
        };
    }, [pathname, user]);

    const isLibrarian = isLibrarianSession || pathname.startsWith('/librarian');
    const isTeacher = !isLibrarian && (!!(user && !user.isAnonymous && (!user.email || !isStudentEmail(user.email))) || hasLocalTeacherSession);
    const isStudentUser = !isLibrarian && !isTeacher && !!(user && (user.isAnonymous || (user.email && isStudentEmail(user.email))));
    const isStudent = !isLibrarian && !isTeacher && (isStudentUser || isStudentSession);

    useEffect(() => {
        if (isTeacher && typeof window !== 'undefined') {
            try {
                const hasAnyStudentKey = !!(
                    localStorage.getItem('viewingStudentId') ||
                    localStorage.getItem('student_barcode') ||
                    localStorage.getItem('studentBarcode') ||
                    localStorage.getItem('student_logged_in') ||
                    localStorage.getItem('app_student_auth_session') ||
                    localStorage.getItem('offline_student_id')
                );
                if (hasAnyStudentKey) {
                    clearAllStudentAuthSessions();
                }
                setActiveProfBranding(null);
            } catch (e) {}
        }
    }, [isTeacher]);

    useEffect(() => {
        if (typeof window !== 'undefined') {
            const updateBranding = () => {
                if (isTeacher || !isStudent) {
                    setActiveProfBranding(null);
                    return;
                }

                const sid = localStorage.getItem('viewingStudentId') || user?.uid || '';
                const connectedCodes = getStudentConnectedProfessorCodes(sid);
                const connectedProfs = getStudentConnectedProfessors(sid);
                const manualIcon = (
                    (sid ? localStorage.getItem('student_app_icon_manual_' + sid) : null) ||
                    localStorage.getItem('app_active_selected_icon_manual') ||
                    ''
                ).trim().toLowerCase();

                // 1. If the student explicitly chose the default app icon in customization settings
                if (manualIcon === 'default') {
                    setActiveProfBranding(null);
                    return;
                }

                // 2. If the student explicitly picked a specific teacher icon in customization settings
                if (manualIcon) {
                    const chosenProf =
                        connectedProfs.find((p) => p.code.toLowerCase() === manualIcon) ||
                        findProfessorByCode(manualIcon);
                    setActiveProfBranding(chosenProf || null);
                    return;
                }

                // 3. Multiple teachers connected with no manual override -> show the normal app name/logo
                if (connectedCodes.length > 1 || connectedProfs.length > 1) {
                    setActiveProfBranding(null);
                    return;
                }

                // 4. Single teacher connected -> show that teacher's branding
                if (connectedProfs.length === 1) {
                    setActiveProfBranding(connectedProfs[0]);
                    return;
                }

                const activeCode = localStorage.getItem('active_connected_professor_code');
                if (activeCode) {
                    const prof = findProfessorByCode(activeCode);
                    if (prof) {
                        setActiveProfBranding(prof);
                        return;
                    }
                }
                setActiveProfBranding(null);
            };

            updateBranding();
            window.addEventListener('app_branding_changed', updateBranding);
            window.addEventListener('app_icon_changed', updateBranding);
            window.addEventListener('connected_professors_updated', updateBranding);
            window.addEventListener('admin_teacher_codes_updated', updateBranding);
            window.addEventListener('storage', updateBranding);
            return () => {
                window.removeEventListener('app_branding_changed', updateBranding);
                window.removeEventListener('app_icon_changed', updateBranding);
                window.removeEventListener('connected_professors_updated', updateBranding);
                window.removeEventListener('admin_teacher_codes_updated', updateBranding);
                window.removeEventListener('storage', updateBranding);
            };
        }
    }, [user, isTeacher, isStudent]);

    useEffect(() => {
        const syncTheme = () => {
            setIsDarkMode(syncDomThemeFromStorage() === 'dark');
        };
        syncTheme();
        window.addEventListener('app_theme_changed', syncTheme);
        window.addEventListener('storage', syncTheme);
        return () => {
            window.removeEventListener('app_theme_changed', syncTheme);
            window.removeEventListener('storage', syncTheme);
        };
    }, []);

    const toggleDarkLight = () => {
        const next = !isDarkMode;
        setIsDarkMode(next);
        applyThemeMode(next ? 'dark' : 'light', true);
    };

    return (
        <header className="sticky top-0 z-50 w-full border-b border-slate-200/90 dark:border-[#1E293B] bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-xl shadow-xs transition-colors duration-200">
            <div className="container mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between max-w-7xl">
                {/* Brand & User Profile */}
                <div className="flex items-center gap-4 sm:gap-6">
                    <Link href={isLibrarian ? '/librarian' : '/'} className="flex items-center gap-2.5 transition-transform hover:scale-105 active:scale-95 group">
                        {isStudent && !isTeacher && activeProfBranding ? (
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-blue-500/30 bg-blue-50 dark:bg-slate-900 p-0.5 shadow-md shadow-blue-500/20 flex items-center justify-center overflow-hidden">
                                    {normalizeImagePath(activeProfBranding.appIconPath || activeProfBranding.avatarUrl) ? (
                                        <img 
                                            src={normalizeImagePath(activeProfBranding.appIconPath || activeProfBranding.avatarUrl)} 
                                            alt={activeProfBranding.name} 
                                            className="w-full h-full object-cover rounded-[9px]" 
                                            onError={(e) => {
                                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                                            }}
                                        />
                                    ) : (
                                        <span className="font-black text-sm text-blue-600 dark:text-blue-400">
                                            {(activeProfBranding.name || 'أ').trim().charAt(0)}
                                        </span>
                                    )}
                                </div>
                                <div className="flex flex-col text-start">
                                    <span className="font-extrabold text-xs sm:text-sm text-slate-900 dark:text-white leading-tight group-hover:text-[#2563EB] dark:group-hover:text-[#3B82F6] transition-colors">
                                        {activeProfBranding.appNameAr || activeProfBranding.name}
                                    </span>
                                    <span className="text-[9px] font-bold text-[#D97706] dark:text-[#F59E0B] tracking-wider font-mono uppercase">
                                        CODE [{activeProfBranding.code}]
                                    </span>
                                </div>
                            </div>
                        ) : (
                            <Logo width={36} height={36} showText={true} />
                        )}
                    </Link>
                    
                    <div className="h-6 w-px bg-slate-200 dark:bg-[#1E293B] hidden sm:block" />
                    
                    <UserProfile />
                </div>

                {/* Right Quick Controls: Dark/Light Mode Switcher & Settings */}
                <div className="flex items-center gap-2 sm:gap-3">
                    {/* Library Link next to teachers in Top Bar - strictly hidden until code library123 is entered */}
                    {isLibrarian ? (
                        <Link
                            href="/librarian"
                            className="inline-flex items-center gap-1.5 sm:gap-2 px-3 py-2 rounded-xl text-xs font-bold text-white bg-[#2563EB] hover:bg-blue-700 transition-all shadow-xs"
                            title={isArabic ? 'العودة للوحة أمين المكتبة' : 'Back to Librarian Portal'}
                        >
                            <BookOpen className="w-4 h-4" />
                            <span>{isArabic ? 'لوحة أمين المكتبة' : 'Librarian Portal'}</span>
                        </Link>
                    ) : (
                        <>
                            {isStudent && !isTeacher && (
                                <Link
                                    href="/library"
                                    className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-[#D97706] dark:hover:text-[#F59E0B] bg-slate-50 dark:bg-[#131C2E] border border-slate-200 dark:border-[#1E293B] hover:border-[#F59E0B]/50 transition-all shadow-xs"
                                    title={isArabic ? 'المكتبة الأكاديمية' : 'Academic Library'}
                                >
                                    {libraryIconPath ? (
                                        <img 
                                            src={normalizeImagePath(libraryIconPath)} 
                                            alt="Library" 
                                            className="w-4 h-4 object-contain rounded" 
                                            onError={(e) => {
                                                (e.currentTarget as HTMLElement).style.display = 'none';
                                            }}
                                        />
                                    ) : (
                                        <BookOpen className="w-4 h-4 text-[#D97706] dark:text-[#F59E0B]" />
                                    )}
                                    <span>{isArabic ? 'المكتبة' : 'Library'}</span>
                                </Link>
                            )}

                            <Link
                                href="/discover"
                                className="hidden md:inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-[#2563EB] dark:hover:text-[#3B82F6] bg-slate-50 dark:bg-[#131C2E] border border-slate-200 dark:border-[#1E293B] hover:border-[#3B82F6]/50 transition-all shadow-xs"
                            >
                                <Compass className="w-4 h-4 text-[#2563EB] dark:text-[#3B82F6]" />
                                <span>{isArabic ? 'استكشاف المنصة' : 'Discover'}</span>
                            </Link>
                        </>
                    )}

                    {/* Dark / Light Mode Toggle Button */}
                    <button
                        onClick={toggleDarkLight}
                        type="button"
                        aria-label={isArabic ? 'تبديل الوضع الليلي والنهاري' : 'Toggle Dark/Light Mode'}
                        className="h-10 w-10 rounded-xl border border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#131C2E] hover:bg-slate-100 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all hover:scale-105 active:scale-95 shadow-xs cursor-pointer"
                        title={isDarkMode ? (isArabic ? 'التبديل للوضع النهاري' : 'Switch to Light Mode') : (isArabic ? 'التبديل للوضع الليلي' : 'Switch to Dark Mode')}
                    >
                        {isDarkMode ? (
                            <Sun className="w-4 h-4 text-[#F59E0B]" />
                        ) : (
                            <Moon className="w-4 h-4 text-[#2563EB]" />
                        )}
                    </button>

                    {!isLibrarian && <InstallPwaButton />}

                    {isLibrarian ? null : !hasSession && !isTeacher && !isStudent && !isAssistantSession ? (
                        <Link
                            href="/login"
                            className="relative z-10 inline-flex items-center gap-1.5 px-3 sm:px-4 h-10 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold shadow-md shadow-blue-500/25 transition-all active:scale-95 shrink-0 whitespace-nowrap cursor-pointer"
                            title={isArabic ? 'تسجيل الدخول' : 'Sign In'}
                        >
                            <LogIn className="w-4 h-4 shrink-0" />
                            <span>{isArabic ? 'تسجيل الدخول' : 'Sign In'}</span>
                        </Link>
                    ) : (
                        <Button asChild variant="ghost" size="icon" className="h-10 w-10 rounded-xl hover:bg-blue-50 dark:hover:bg-[#1E293B] text-slate-700 dark:text-slate-300 hover:text-[#2563EB] dark:hover:text-[#3B82F6] transition-colors">
                            <Link href="/settings" title={isArabic ? 'الإعدادات' : 'Settings'}>
                                <Settings className="w-5 h-5" />
                            </Link>
                        </Button>
                    )}
                </div>
            </div>

            {!isOnline && (
                <div className="w-full bg-rose-600 text-white text-xs py-1.5 px-4 flex items-center justify-center gap-2 font-medium">
                    <WifiOff className="w-3.5 h-3.5" />
                    <span>{isArabic ? 'أنت غير متصل بالإنترنت حالياً. قد لا تتوفر بعض الميزات.' : 'You are offline. Some features may be unavailable.'}</span>
                </div>
            )}
        </header>
    );
}
