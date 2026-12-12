'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Lock, KeyRound, CheckCircle, Smartphone, LogOut, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useUser, useAuth } from '@/firebase';
import { EmailAuthProvider, reauthenticateWithCredential, signInWithEmailAndPassword } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { performFullLogout } from '@/lib/auth-helpers';

const PUBLIC_ROUTES = [
  '/login',
  '/teacher-signup',
  '/student-signup',
  '/signup-options',
  '/terms',
  '/terms-of-service',
  '/terms-and-conditions',
  '/privacy',
  '/privacy-policy',
  '/support',
  '/delete-account',
  '/copyright',
  '/meet-the-devs',
  '/offline',
  '/forgot-password',
  '/parent-login',
  '/assistant-login',
  '/student-login',
];

const UNLOCK_STORAGE_KEY = 'mol5saty_app_unlocked';
const WEB_UNLOCK_LEASE_KEY = 'mol5saty_biometric_unlocked_at';
const WEB_UNLOCK_UID_KEY = 'mol5saty_biometric_unlocked_uid';
const WEB_UNLOCK_LEASE_MS = 12 * 60 * 60 * 1000; // 12 hours across browser tab switches

export function BiometricAppLock() {
  const pathname = usePathname();
  const router = useRouter();
  const { i18n } = useTranslation();
  const isArabic = i18n.language === 'ar';
  const { user, isUserLoading } = useUser();
  const auth = useAuth();

  const [isLocked, setIsLocked] = useState(false);
  const [isStudentSession, setIsStudentSession] = useState(false);
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);
  const [scanSuccess, setScanSuccess] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showInputText, setShowInputText] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const unlockedInMemoryRef = useRef<boolean>(false);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getCurrentUnlockActor = useCallback(() => {
    if (typeof window === 'undefined') return '';
    return (
      auth?.currentUser?.uid ||
      user?.uid ||
      localStorage.getItem('teacherId') ||
      localStorage.getItem('viewingStudentId') ||
      localStorage.getItem('student_barcode') ||
      'active'
    );
  }, [auth, user]);

  const isSessionUnlocked = useCallback(() => {
    if (unlockedInMemoryRef.current) return true;
    if (typeof window === 'undefined') return false;
    try {
      if (sessionStorage.getItem(UNLOCK_STORAGE_KEY) === 'true') {
        unlockedInMemoryRef.current = true;
        return true;
      }
      // On web browsers, switching tabs or mobile tab discard resets per-tab sessionStorage.
      // Honor the browser-wide lease so switching tabs never re-locks.
      let native = false;
      try {
        native = Capacitor.isNativePlatform();
      } catch {}
      if (!native) {
        const leaseTs = Number(localStorage.getItem(WEB_UNLOCK_LEASE_KEY) || '0');
        const leaseUid = localStorage.getItem(WEB_UNLOCK_UID_KEY) || '';
        const currentActor = getCurrentUnlockActor();
        const actorMatches = !leaseUid || !currentActor || leaseUid === currentActor || currentActor === 'active';
        if (leaseTs > 0 && Date.now() - leaseTs < WEB_UNLOCK_LEASE_MS && actorMatches) {
          unlockedInMemoryRef.current = true;
          sessionStorage.setItem(UNLOCK_STORAGE_KEY, 'true');
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }, [getCurrentUnlockActor]);

  const markSessionUnlocked = useCallback(() => {
    unlockedInMemoryRef.current = true;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(UNLOCK_STORAGE_KEY, 'true');
        localStorage.setItem(WEB_UNLOCK_LEASE_KEY, String(Date.now()));
        const actor = getCurrentUnlockActor();
        if (actor) {
          localStorage.setItem(WEB_UNLOCK_UID_KEY, actor);
        }
      } catch {}
    }
  }, [getCurrentUnlockActor]);

  const isExemptRoute = useCallback(() => {
    if (!pathname) return true;
    const clean = pathname.endsWith('/') && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
    if (PUBLIC_ROUTES.includes(clean)) return true;
    if (
      pathname.startsWith('/terms') ||
      pathname.startsWith('/privacy') ||
      pathname.startsWith('/support') ||
      pathname.startsWith('/delete-account') ||
      pathname.startsWith('/forgot-password')
    ) {
      return true;
    }
    return false;
  }, [pathname]);

  const hasActiveSession = useCallback(() => {
    if (typeof window === 'undefined') return false;
    const activeFbUser = auth?.currentUser || user;
    if (activeFbUser && !activeFbUser.isAnonymous) return true;
    const hasStudent = !!(
      localStorage.getItem('viewingStudentId') ||
      localStorage.getItem('student_barcode') ||
      localStorage.getItem('studentBarcode') ||
      localStorage.getItem('app_student_auth_session') ||
      localStorage.getItem('student_logged_in') ||
      localStorage.getItem('offline_student_id')
    );
    const hasTeacher = localStorage.getItem('teacher_session') === 'true' || !!localStorage.getItem('teacherId');
    const hasParent = !!localStorage.getItem('parentForStudentBarcode');
    const hasAssistant = !!localStorage.getItem('assistantTeacherName') || !!localStorage.getItem('assistantForTeacherId');
    return hasStudent || hasTeacher || hasParent || hasAssistant;
  }, [auth, user]);

  useEffect(() => {
    return () => {
      if (unlockTimerRef.current) {
        clearTimeout(unlockTimerRef.current);
      }
    };
  }, []);

  // Determine whether the active session is a student (has student code) vs teacher/other
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isTeacher = localStorage.getItem('teacher_session') === 'true' || !!localStorage.getItem('teacherId');
    const hasStudentCode = !!(
      localStorage.getItem('student_barcode') ||
      localStorage.getItem('studentBarcode') ||
      localStorage.getItem('studentCode') ||
      localStorage.getItem('app_student_auth_session') ||
      localStorage.getItem('viewingStudentId')
    );
    const activeEmail = auth?.currentUser?.email || user?.email || '';
    const isStudentByEmail =
      activeEmail.endsWith('@mol5saty.student') || activeEmail.endsWith('@universe.student');
    setIsStudentSession((!isTeacher && hasStudentCode) || isStudentByEmail);
  }, [auth, user, isLocked]);

  // Determine initial lock state on app launch (never re-locks on tab switches)
  useEffect(() => {
    if (typeof window === 'undefined' || isUserLoading) return;

    if (unlockedInMemoryRef.current) {
      setIsLocked(false);
      return;
    }

    if (isExemptRoute() || !hasActiveSession()) {
      setIsLocked(false);
      return;
    }

    if (isSessionUnlocked()) {
      setIsLocked(false);
      return;
    }

    setIsLocked(true);
  }, [isUserLoading, isExemptRoute, hasActiveSession, isSessionUnlocked]);

  // Student Code (for students) & Account Password (for both students and teachers)
  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = passcodeInput.trim();
    if (!val) {
      setErrorMessage(
        isStudentSession
          ? isArabic
            ? 'يرجى إدخال كود الطالب أو كلمة المرور'
            : 'Please enter your Student Code or Password'
          : isArabic
          ? 'يرجى إدخال كلمة المرور الخاصة بحسابك'
          : 'Please enter your account password'
      );
      return;
    }

    setErrorMessage(null);
    setIsVerifyingPasscode(true);

    try {
      if (typeof window !== 'undefined') {
        const studentCodeCandidates = Array.from(
          new Set(
            [
              localStorage.getItem('student_barcode'),
              localStorage.getItem('studentBarcode'),
              localStorage.getItem('studentCode'),
              localStorage.getItem('app_student_auth_session'),
              localStorage.getItem('viewingStudentId'),
              (() => {
                const email = auth?.currentUser?.email || user?.email || '';
                if (email.endsWith('@mol5saty.student') || email.endsWith('@universe.student')) {
                  return email.split('@')[0];
                }
                return '';
              })(),
            ]
              .map((v) => (v || '').trim())
              .filter((v) => v.length >= 4)
          )
        );

        const primaryStudentCode = studentCodeCandidates[0] || '';

        // Clean up legacy insecure plaintext password keys if present
        localStorage.removeItem('mol5saty_last_valid_password');
        localStorage.removeItem('teacher_password');
        localStorage.removeItem('assistantPassword');
        localStorage.removeItem('student_password');

        let isMatched = false;
        let rateLimited = false;

        // 1. Check exact Student Code match (for students)
        if (
          isStudentSession &&
          studentCodeCandidates.some((sc) => val.toUpperCase() === sc.toUpperCase())
        ) {
          isMatched = true;
        }

        const activeFbUser = auth?.currentUser || user;

        // 2. Reauthenticate active Firebase user with password (works for both students & teachers)
        if (!isMatched && activeFbUser && activeFbUser.email) {
          try {
            const cred = EmailAuthProvider.credential(activeFbUser.email, val);
            await reauthenticateWithCredential(activeFbUser, cred);
            isMatched = true;
          } catch (reauthErr: any) {
            if (reauthErr?.code === 'auth/too-many-requests') {
              rateLimited = true;
            }
          }
        }

        // 3. Fallback: signInWithEmailAndPassword across known session emails
        if (!isMatched && !rateLimited && auth) {
          const emailOptions = Array.from(
            new Set(
              [
                activeFbUser?.email,
                user?.email,
                primaryStudentCode ? `${primaryStudentCode}@mol5saty.student` : null,
                primaryStudentCode ? `${primaryStudentCode}@universe.student` : null,
              ].filter(Boolean) as string[]
            )
          );

          for (const testEmail of emailOptions) {
            try {
              await signInWithEmailAndPassword(auth, testEmail, val);
              isMatched = true;
              break;
            } catch (signInErr: any) {
              if (signInErr?.code === 'auth/too-many-requests') {
                rateLimited = true;
                break;
              }
            }
          }
        }

        if (isMatched) {
          markSessionUnlocked();
          setErrorMessage(null);
          setScanSuccess(true);
          if (unlockTimerRef.current) clearTimeout(unlockTimerRef.current);
          unlockTimerRef.current = setTimeout(() => {
            setIsLocked(false);
            setPasscodeInput('');
            setScanSuccess(false);
          }, 180);
          return;
        } else if (rateLimited) {
          setErrorMessage(
            isArabic
              ? 'محاولات كثيرة جداً. يرجى الانتظار قليلاً أو تسجيل الخروج والدخول مجدداً.'
              : 'Too many attempts. Please wait a moment or sign out and log in again.'
          );
          return;
        } else {
          setErrorMessage(
            isStudentSession
              ? isArabic
                ? 'كود الطالب أو كلمة المرور غير صحيحة. يمكنك أيضاً تسجيل الخروج وإعادة الدخول.'
                : 'Incorrect student code or password. You can also sign out and log back in.'
              : isArabic
              ? 'كلمة المرور غير صحيحة. يمكنك أيضاً تسجيل الخروج وإعادة الدخول.'
              : 'Incorrect password. You can also sign out and log back in.'
          );
          return;
        }
      }
    } finally {
      setIsVerifyingPasscode(false);
    }
  };

  const handleSignOutEscape = async () => {
    try {
      await performFullLogout(auth);
    } catch {}
    markSessionUnlocked();
    setIsLocked(false);
    setPasscodeInput('');
    setErrorMessage(null);
    router.replace('/login');
  };

  if (!isLocked || isExemptRoute() || !hasActiveSession()) {
    return null;
  }

  return (
    <AnimatePresence>
      <motion.div
        key="app-code-password-lock-modal"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className={`fixed inset-0 z-[2147483646] flex flex-col items-center justify-center bg-[#05070d]/96 backdrop-blur-2xl text-foreground p-4 sm:p-6 select-none overflow-y-auto overflow-x-hidden ${
          scanSuccess ? 'pointer-events-none' : ''
        }`}
        style={{ direction: isArabic ? 'rtl' : 'ltr' }}
      >
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 50% 25%, rgba(16, 185, 129, 0.14), transparent 55%), radial-gradient(circle at 80% 80%, rgba(59, 130, 246, 0.08), transparent 50%)',
          }}
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="relative w-full max-w-[380px] rounded-[2rem] bg-[#0b101b]/95 border border-white/[0.1] p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-2xl flex flex-col items-center text-center space-y-5 my-auto overflow-hidden"
        >
          <div className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none" />

          {/* Clean Lock Icon Header */}
          <div
            className={`w-16 h-16 rounded-2xl flex items-center justify-center transition-all duration-300 ${
              scanSuccess
                ? 'bg-emerald-500/20 border border-emerald-400/70 text-emerald-400'
                : 'bg-emerald-500/12 border border-emerald-500/30 text-emerald-400'
            }`}
          >
            {scanSuccess ? (
              <CheckCircle className="w-8 h-8 text-emerald-400" />
            ) : (
              <Lock className="w-8 h-8 text-emerald-400" />
            )}
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl font-black text-white tracking-tight">
              {isArabic ? 'تأكيد الدخول للتطبيق' : 'Unlock Mol5saty'}
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed max-w-[290px] mx-auto">
              {scanSuccess ? (
                <span className="text-emerald-400 font-bold">
                  {isArabic ? 'تم التحقق بنجاح، جاري الدخول...' : 'Verified. Opening session...'}
                </span>
              ) : isStudentSession ? (
                isArabic
                  ? 'أدخل كود الطالب أو كلمة المرور الخاصة بحسابك للمتابعة.'
                  : 'Enter your Student Code or account password to continue.'
              ) : isArabic ? (
                'أدخل كلمة المرور الخاصة بحسابك للمتابعة.'
              ) : (
                'Enter your account password to continue.'
              )}
            </p>
          </div>

          {errorMessage && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="w-full rounded-2xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-[11px] text-rose-300 font-medium flex items-start gap-2.5 text-start"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMessage}</span>
            </motion.div>
          )}

          <form onSubmit={handlePasscodeSubmit} className="w-full space-y-3 text-start">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
              <KeyRound className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                {isStudentSession
                  ? isArabic
                    ? 'كود الطالب أو كلمة المرور'
                    : 'Student Code or Password'
                  : isArabic
                  ? 'كلمة المرور'
                  : 'Password'}
              </span>
            </div>

            <div className="relative">
              <input
                type={showInputText ? 'text' : 'password'}
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder={
                  isStudentSession
                    ? isArabic
                      ? 'أدخل كود الطالب أو كلمة المرور'
                      : 'Student Code or Password'
                    : isArabic
                    ? 'أدخل كلمة المرور'
                    : 'Enter your password'
                }
                className="w-full h-11 px-3.5 pe-10 rounded-xl bg-white/[0.06] border border-white/[0.14] text-white text-sm placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/70"
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowInputText((prev) => !prev)}
                className="absolute inset-y-0 end-2.5 flex items-center text-zinc-400 hover:text-white cursor-pointer"
                aria-label={showInputText ? 'Hide' : 'Show'}
              >
                {showInputText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="submit"
              disabled={isVerifyingPasscode || scanSuccess}
              className="w-full h-11 px-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:brightness-110 disabled:opacity-60 text-white text-sm font-bold shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
            >
              {isVerifyingPasscode
                ? isArabic
                  ? 'جاري التحقق...'
                  : 'Verifying...'
                : isArabic
                ? 'دخول للتطبيق'
                : 'Unlock App'}
            </button>
          </form>

          <button
            type="button"
            onClick={handleSignOutEscape}
            className="w-full py-2 px-3 rounded-xl text-[11px] text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>{isArabic ? 'تسجيل الخروج والعودة لصفحة الدخول' : 'Sign out & switch account'}</span>
          </button>

          <div className="flex items-center justify-center gap-2 text-[10px] text-zinc-500 font-mono pt-2 border-t border-white/[0.06] w-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/80" />
            <Smartphone className="w-3 h-3 text-zinc-500" />
            <span>MOL5SATY SECURE ACCESS</span>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
