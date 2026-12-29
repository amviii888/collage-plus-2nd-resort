
'use client';

import { Toaster } from '@/components/ui/toaster';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { Header } from '@/components/Header';
import { BottomNav } from '@/components/BottomNav';
import { Logo } from '@/components/icons';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import './../app/nav.css';
import { useUser } from '@/firebase';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ShieldAlert } from 'lucide-react';

import { ScreenProtectionGuard } from '@/components/security/ScreenProtectionGuard';
import { BiometricAppLock } from '@/components/security/BiometricAppLock';
import { GlobalStudentPassStamp } from '@/components/security/GlobalStudentPassStamp';
import { NotificationListener } from '@/components/NotificationListener';
import { DynamicBrandingManager } from '@/components/DynamicBrandingManager';
import { useOnlineStatus } from '@/hooks/use-online-status';
import { WifiOff } from 'lucide-react';

function UnauthorizedAccess() {
    const isArabic = i18n.language !== 'en';
    return (
        <div className="flex h-screen w-full items-center justify-center bg-slate-50 dark:bg-[#090D16] p-6 transition-colors">
            <Card className="w-full max-w-md text-center bg-white dark:bg-[#131C2E] border-slate-200 dark:border-[#1E293B] shadow-2xl rounded-3xl">
                <CardHeader>
                    <div className="mx-auto w-16 h-16 rounded-2xl bg-[#F59E0B]/15 border border-[#F59E0B]/30 flex items-center justify-center">
                        <ShieldAlert className="h-9 w-9 text-[#D97706] dark:text-[#F59E0B]" />
                    </div>
                    <CardTitle className="mt-4 text-2xl font-black text-slate-900 dark:text-slate-50">
                        {isArabic ? 'يلزم تسجيل الدخول' : 'Sign In Required'}
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {isArabic
                            ? 'يجب تسجيل الدخول للوصول إلى هذه الصفحة. يرجى تسجيل الدخول أو إنشاء حساب جديد للمتابعة.'
                            : 'You must be signed in to view this page. Please sign in or create an account to continue.'}
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                        <Button asChild size="lg" className="flex-1 bg-[#2563EB] hover:bg-blue-700 text-white font-bold rounded-xl">
                            <Link href="/login">{isArabic ? 'تسجيل الدخول' : 'Sign In'}</Link>
                        </Button>
                        <Button asChild size="lg" variant="outline" className="flex-1 border-slate-200 dark:border-[#1E293B] bg-slate-50 dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1E293B] rounded-xl">
                            <Link href="/signup-options">{isArabic ? 'إنشاء حساب' : 'Create Account'}</Link>
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}

export function ClientLayoutWrapper({ children }: { children: React.ReactNode }) {
  const isOnline = useOnlineStatus();
  const [direction, setDirection] = useState(i18n.dir(i18n.language));
  const pathname = usePathname();
  const { user, isUserLoading } = useUser();
  const [isClient, setIsClient] = useState(false);
  const [isStudentSession, setIsStudentSession] = useState(() => {
    if (typeof window !== 'undefined') {
      return !!(
        localStorage.getItem('viewingStudentId') || 
        localStorage.getItem('student_barcode') || 
        localStorage.getItem('app_student_auth_session')
      );
    }
    return false;
  });
  const [isParentSession, setIsParentSession] = useState(() => {
    if (typeof window !== 'undefined') {
      return !!localStorage.getItem('parentForStudentBarcode');
    }
    return false;
  });
  const [isAssistantSession, setIsAssistantSession] = useState(() => {
    if (typeof window !== 'undefined') {
      return !!(localStorage.getItem('assistantForTeacherId') || localStorage.getItem('assistantTeacherName'));
    }
    return false;
  });
  const router = useRouter();
  const [isLibrarianSession, setIsLibrarianSession] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('is_librarian') === 'true';
    }
    return false;
  });
  const [isTeacherSession, setIsTeacherSession] = useState(() => {
    if (typeof window !== 'undefined') {
      return !!(
        localStorage.getItem('teacher_session') === 'true' || 
        localStorage.getItem('teacherId')
      );
    }
    return false;
  });

  useEffect(() => {
    setIsClient(true);
    try {
        setIsStudentSession(!!(localStorage.getItem('viewingStudentId') || localStorage.getItem('student_barcode') || localStorage.getItem('app_student_auth_session')));
        setIsParentSession(!!localStorage.getItem('parentForStudentBarcode'));
        setIsAssistantSession(!!(localStorage.getItem('assistantForTeacherId') || localStorage.getItem('assistantTeacherName')));
        setIsLibrarianSession(localStorage.getItem('is_librarian') === 'true');
        setIsTeacherSession(
          localStorage.getItem('is_librarian') !== 'true' && (
            localStorage.getItem('teacher_session') === 'true' || 
            !!localStorage.getItem('teacherId')
          )
        );
    } catch(e) {
        setIsStudentSession(false);
        setIsParentSession(false);
        setIsAssistantSession(false);
        setIsLibrarianSession(false);
        setIsTeacherSession(false);
    }
  }, [pathname]);

  // Keep librarian strictly inside the Librarian Dashboard (and library preview / auth routes)
  useEffect(() => {
    if (!isClient || isUserLoading) return;
    if (!isLibrarianSession || !user || user.isAnonymous) return;
    const allowedForLibrarian =
      pathname.startsWith('/librarian') ||
      pathname.startsWith('/library') ||
      pathname.startsWith('/login') ||
      pathname.startsWith('/terms') ||
      pathname.startsWith('/privacy') ||
      pathname.startsWith('/support') ||
      pathname.startsWith('/offline');
    if (!allowedForLibrarian) {
      router.replace('/librarian');
    }
  }, [isClient, isUserLoading, isLibrarianSession, user, pathname, router]);

  useEffect(() => {
    const handleLanguageChange = (lng: string) => {
        const newDirection = i18n.dir(lng);
        document.documentElement.lang = lng;
        document.documentElement.dir = newDirection;
        setDirection(newDirection);
    };

    handleLanguageChange(i18n.language);
    i18n.on('languageChanged', handleLanguageChange);

    return () => {
      i18n.off('languageChanged', handleLanguageChange);
    };
  }, []);

  useEffect(() => {
    if ('serviceWorker' in navigator && typeof window !== 'undefined') {
      const registerSW = () => {
        try {
          navigator.serviceWorker.register('/sw.js', { scope: '/' })
            .then(async (reg) => {
              console.log('Service Worker registered successfully:', reg.scope);
              reg.update().catch(() => {});

              // Register Periodic Sync if supported
              if ('periodicSync' in reg) {
                try {
                  const status = await (navigator as any).permissions?.query({
                    name: 'periodic-background-sync',
                  });
                  if (status?.state === 'granted' || !status) {
                    await (reg as any).periodicSync.register('universe-sync-rosters', {
                      minInterval: 12 * 60 * 60 * 1000, // 12 hours
                    });
                    console.log('Periodic Sync registered');
                  }
                } catch (pe) {
                  // Non-fatal if unsupported
                }
              }

              // Register Background Sync if supported
              if ('sync' in reg) {
                try {
                  await (reg as any).sync.register('sync-offline-attendance');
                  console.log('Background Sync registered');
                } catch (se) {
                  // Non-fatal if unsupported
                }
              }
            })
            .catch((err) => {
              console.warn('Service Worker registration deferred/skipped:', err?.message || err);
            });

          // Listen for SW messages
          navigator.serviceWorker.addEventListener('message', (event) => {
            if (event.data?.type === 'TRIGGER_ONE_WAY_PUSH') {
              console.log('[App] Received background sync push signal from SW');
              window.dispatchEvent(new Event('online'));
            }
          });
        } catch (e) {
          console.warn('Service Worker initialization exception:', e);
        }
      };

      if (document.readyState === 'complete') {
        registerSW();
      } else {
        window.addEventListener('load', registerSW);
        return () => window.removeEventListener('load', registerSW);
      }
    }
  }, []);

  const publicRoutes = [
    '/', '/login', '/teacher-signup', '/student-signup', '/signup-options',
    '/terms', '/terms-of-service', '/terms-and-conditions',
    '/privacy', '/privacy-policy',
    '/support', '/delete-account',
    '/copyright', '/meet-the-devs', '/offline',
    '/parent-login', '/assistant-login', '/student-login', '/forgot-password'
  ];

  const noNavRoutes = [
    '/', '/login', '/teacher-signup', '/student-signup', '/admin/login',
    '/assistant-login', '/parent-login', '/signup-options', '/student-login',
    '/admin/canvas/login', '/admin/access', '/offline', '/forgot-password',
    '/librarian',
    '/terms', '/terms-of-service', '/terms-and-conditions',
    '/privacy', '/privacy-policy',
    '/support', '/delete-account',
    '/copyright', '/meet-the-devs'
  ];
  
  const cleanedPathname = pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;

  const isPublicRoute = publicRoutes.includes(cleanedPathname) || 
                        pathname.startsWith('/terms') ||
                        pathname.startsWith('/privacy') ||
                        pathname.startsWith('/support') ||
                        pathname.startsWith('/delete-account') ||
                        pathname.startsWith('/courses') ||
                        pathname.startsWith('/collections') ||
                        pathname.startsWith('/discover') ||
                        cleanedPathname === '/teacher';

  // Wait for isClient to prevent client-side hydration mismatch
  if (!isClient) {
      return null;
  }

  const isRealUser = !!user;
  const isAuthenticated = isRealUser || isStudentSession || isParentSession || isAssistantSession || isTeacherSession || isLibrarianSession;
  const isProtected = !isPublicRoute && !pathname.startsWith('/admin/');

  const showAuthSplash = isUserLoading && isProtected && !isAuthenticated;
  const isUnauthorized = !isAuthenticated && isProtected && !isUserLoading;

  if (isUnauthorized) {
    return <UnauthorizedAccess />;
  }

  const showNav = !noNavRoutes.includes(cleanedPathname) && !pathname.startsWith('/admin/') && !pathname.startsWith('/librarian');

  return (
    <I18nextProvider i18n={i18n}>
      {showAuthSplash && (
        <div className="fixed inset-0 z-[2147483645] flex h-screen w-full items-center justify-center bg-[#090D16] select-none" id="app-auth-splash">
          <div className="flex flex-col items-center gap-4 text-center z-10">
            <div className="w-16 h-16 rounded-2xl bg-[#2563EB]/15 border border-[#3B82F6]/30 flex items-center justify-center shadow-[0_0_30px_rgba(37,99,235,0.25)] animate-pulse">
              <Logo width={40} height={40} showText={false} className="rounded-lg shadow-sm" />
            </div>
            <div className="space-y-1">
              <p className="font-sans font-bold text-base tracking-wide text-slate-50">
                {i18n.language !== 'en' ? 'ملخصاتي' : 'Mol5saty'}
              </p>
              <p className="text-xs text-slate-400">
                {i18n.language !== 'en' ? 'جاري التحقق من الجلسة...' : 'Checking your session...'}
              </p>
            </div>
          </div>
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(37,99,235,0.1)_0%,transparent_60%)] pointer-events-none" />
        </div>
      )}
      <ScreenProtectionGuard />
      <BiometricAppLock />
      <GlobalStudentPassStamp />
      <NotificationListener />
      <DynamicBrandingManager />
      <div className="relative flex min-h-screen w-full flex-col bg-background text-foreground overflow-x-hidden screen-protected transition-colors">
        {!isOnline && (
          <div className="w-full bg-red-600/90 text-white text-xs font-semibold py-1.5 px-4 flex items-center justify-center gap-2 sticky top-0 z-[100] backdrop-blur-md shadow-md" id="pwa-offline-top-banner">
            <WifiOff className="w-3.5 h-3.5 text-white animate-pulse" />
            <span>
              {i18n.language === 'ar'
                ? "أنت حالياً بدون اتصال — بعض الميزات قد لا تكون متوفرة"
                : "Currently offline — some features might not be available"}
            </span>
          </div>
        )}
        {showNav && <Header />}
        <main className={cn(
          "flex-1",
          showNav ? "pb-24" : ""
        )}>
            {children}
        </main>
        {showNav && <BottomNav />}
        <Toaster />
      </div>
    </I18nextProvider>
  );
}
