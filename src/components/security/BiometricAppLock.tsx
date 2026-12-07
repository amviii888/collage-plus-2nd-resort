'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Fingerprint, Lock, KeyRound, CheckCircle, ScanFace, Smartphone, RefreshCw, LogOut, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useUser, useAuth } from '@/firebase';
import { EmailAuthProvider, reauthenticateWithCredential, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { NativeBiometric, BiometricAuthError } from '@capgo/capacitor-native-biometric';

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
  '/student-login'
];

const UNLOCK_STORAGE_KEY = 'mol5saty_app_unlocked';

export function BiometricAppLock() {
  const pathname = usePathname();
  const router = useRouter();
  const { i18n } = useTranslation();
  const isArabic = i18n.language === 'ar';
  const { user, isUserLoading } = useUser();
  const auth = useAuth();

  const [isLocked, setIsLocked] = useState(false);
  const [deviceType, setDeviceType] = useState<'ios' | 'android' | 'other'>('other');
  const [isNativeApp, setIsNativeApp] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);
  const [scanSuccess, setScanSuccess] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPasscodeField, setShowPasscodeField] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const lastHiddenTimeRef = useRef<number | null>(null);
  const hasAutoTriggeredRef = useRef<boolean>(false);
  const isAuthenticatingRef = useRef<boolean>(false);
  const unlockedInMemoryRef = useRef<boolean>(false);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isSessionUnlocked = useCallback(() => {
    if (unlockedInMemoryRef.current) return true;
    if (typeof window === 'undefined') return false;
    try {
      return sessionStorage.getItem(UNLOCK_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }, []);

  const markSessionUnlocked = useCallback(() => {
    unlockedInMemoryRef.current = true;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(UNLOCK_STORAGE_KEY, 'true');
      } catch {}
    }
  }, []);

  const clearSessionUnlocked = useCallback(() => {
    unlockedInMemoryRef.current = false;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
      } catch {}
    }
  }, []);

  // Check if current route is public / exempt (auth & legal pages only; '/' locks when signed in so fingerprint runs right at app open)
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

  // Check if any real user session is actively logged in (ignore stale leftover caches like teacher_accounts)
  const hasActiveSession = useCallback(() => {
    if (typeof window === 'undefined') return false;
    const activeFbUser = auth?.currentUser || user;
    if (activeFbUser && !activeFbUser.isAnonymous) return true;
    const hasStudent = !!(
      localStorage.getItem('student_barcode') ||
      localStorage.getItem('studentBarcode') ||
      localStorage.getItem('app_student_auth_session')
    );
    const hasTeacher = localStorage.getItem('teacher_session') === 'true';
    const hasParent = !!localStorage.getItem('parentForStudentBarcode');
    return hasStudent || hasTeacher || hasParent;
  }, [auth, user]);

  // Clean up any pending unlock timer on unmount
  useEffect(() => {
    return () => {
      if (unlockTimerRef.current) {
        clearTimeout(unlockTimerRef.current);
      }
    };
  }, []);

  // Detect iOS vs Android and native Capacitor container
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    setDeviceType(isIOS ? 'ios' : isAndroid ? 'android' : 'other');
    try {
      setIsNativeApp(Capacitor.isNativePlatform());
    } catch {
      setIsNativeApp(false);
    }
  }, []);

  // Determine initial lock state when app opens (wait for auth hydration so user email is ready)
  useEffect(() => {
    if (typeof window === 'undefined' || isUserLoading) return;

    const biometricEnabled = localStorage.getItem('mol5saty_biometric_enabled') !== 'false';
    if (!biometricEnabled) {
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

  const completeBiometricUnlock = useCallback(() => {
    markSessionUnlocked();
    lastHiddenTimeRef.current = null;
    setErrorMessage(null);
    setScanSuccess(true);

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([40, 60]);
      } catch {}
    }

    if (unlockTimerRef.current) clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = setTimeout(() => {
      isAuthenticatingRef.current = false;
      setIsLocked(false);
      setIsAuthenticating(false);
      setScanSuccess(false);
    }, 180);
  }, [markSessionUnlocked]);

  // Trigger Native iOS Face ID / Android Fingerprint Sheet (Capacitor native first, then real WebAuthn)
  const handleAuthorizeAndUnlock = useCallback(async (fromUserGesture = true) => {
    if (isAuthenticatingRef.current) return;
    isAuthenticatingRef.current = true;
    setIsAuthenticating(true);
    setErrorMessage(null);

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([25, 40, 25]);
      } catch {}
    }

    let verified = false;

    try {
      const nativePlatform = typeof window !== 'undefined' && Capacitor.isNativePlatform();

      // 1. NATIVE CAPACITOR APP (Android APK / iOS IPA) -> Use hardware BiometricPrompt / FaceID
      if (nativePlatform) {
        const availability = await NativeBiometric.isAvailable({ useFallback: false }).catch(async () => {
          return await NativeBiometric.isAvailable({ useFallback: true });
        });

        if (!availability?.isAvailable) {
          const code = availability?.errorCode;
          if (code === BiometricAuthError.BIOMETRICS_NOT_ENROLLED) {
            setErrorMessage(
              isArabic
                ? 'لا توجد بصمة مسجلة في إعدادات الهاتف. أضف بصمتك في الجهاز أو افتح بكود الطالب / كلمة المرور.'
                : 'No fingerprint or Face ID is enrolled on this device. Enter your code or password below.'
            );
          } else {
            setErrorMessage(
              isArabic
                ? 'مستشعر البصمة غير متاح حالياً. استخدم كود الطالب أو كلمة المرور للدخول.'
                : 'Biometric sensor is unavailable right now. Use your Student Code or Password to unlock.'
            );
          }
          setShowPasscodeField(true);
          return;
        }

        await NativeBiometric.verifyIdentity({
          reason: isArabic ? 'يرجى تأكيد هويتك بالبصمة لفتح التطبيق' : 'Verify your fingerprint or Face ID to unlock',
          title: isArabic ? 'التحقق بالبصمة' : 'Fingerprint Verification',
          subtitle: isArabic ? 'حماية حسابك في ملخصاتي' : 'Mol5saty Security Lock',
          description: isArabic ? 'المس مستشعر البصمة أو انظر للكاميرا للمتابعة' : 'Touch the fingerprint sensor or use Face ID to continue',
          negativeButtonText: isArabic ? 'إلغاء' : 'Cancel',
          useFallback: true,
          fallbackTitle: isArabic ? 'استخدام رمز الجهاز' : 'Use Device Passcode',
          maxAttempts: 3,
        });

        verified = true;
      } else {
        // 2. MOBILE WEB / BROWSER / PWA -> Require real WebAuthn platform authenticator
        if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
          setErrorMessage(
            isArabic
              ? 'هذا المتصفح لا يدعم البصمة مباشرة. أدخل كود الطالب أو كلمة المرور للمتابعة.'
              : 'Hardware biometrics are not supported in this browser. Enter your Student Code or Password below.'
          );
          setShowPasscodeField(true);
          return;
        }

        const platformAvail = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
        if (!platformAvail) {
          setErrorMessage(
            isArabic
              ? 'البصمة غير مفعلة على هذا الجهاز أو في وضع التصفح الحالي. استخدم كود الطالب أو كلمة المرور.'
              : 'Device fingerprint / Face ID is unavailable in this browser context. Use your Student Code or Password.'
          );
          setShowPasscodeField(true);
          return;
        }

        const runCreateCredential = async (): Promise<boolean> => {
          const challenge = new Uint8Array(32);
          window.crypto.getRandomValues(challenge);
          const seed = (
            user?.uid ||
            user?.email ||
            localStorage.getItem('student_barcode') ||
            localStorage.getItem('teacherId') ||
            'mol5saty-user'
          ).slice(0, 32);
          const userIdBytes = new TextEncoder().encode(seed.padEnd(16, '0')).slice(0, 32);

          const credResult = (await navigator.credentials.create({
            publicKey: {
              challenge,
              rp: { name: 'Mol5saty University' },
              user: {
                id: userIdBytes,
                name: user?.email || 'student@mol5saty.edu',
                displayName: user?.displayName || 'Authorized User',
              },
              pubKeyCredParams: [
                { alg: -7, type: 'public-key' },
                { alg: -257, type: 'public-key' },
              ],
              authenticatorSelection: {
                authenticatorAttachment: 'platform',
                userVerification: 'required',
                residentKey: 'preferred',
              },
              timeout: 60000,
            },
          })) as PublicKeyCredential | null;

          if (credResult && credResult.rawId) {
            const rawIdStr = btoa(String.fromCharCode(...new Uint8Array(credResult.rawId)));
            localStorage.setItem('mol5saty_saved_biometric_cred_id', rawIdStr);
            localStorage.setItem('mol5saty_biometric_registered', 'true');
            return true;
          }
          return false;
        };

        const savedCredId = localStorage.getItem('mol5saty_saved_biometric_cred_id');
        const isRegistered = localStorage.getItem('mol5saty_biometric_registered') === 'true' && !!savedCredId;

        if (isRegistered && savedCredId) {
          const challenge = new Uint8Array(32);
          window.crypto.getRandomValues(challenge);
          let allowCredentialsList: PublicKeyCredentialDescriptor[] = [];
          try {
            const rawIdBytes = Uint8Array.from(atob(savedCredId), (c) => c.charCodeAt(0));
            allowCredentialsList = [{ id: rawIdBytes, type: 'public-key' }];
          } catch {
            localStorage.removeItem('mol5saty_saved_biometric_cred_id');
            localStorage.removeItem('mol5saty_biometric_registered');
          }

          if (allowCredentialsList.length > 0) {
            try {
              const assertion = await navigator.credentials.get({
                publicKey: {
                  challenge,
                  allowCredentials: allowCredentialsList,
                  userVerification: 'required',
                  timeout: 60000,
                },
              });
              if (assertion) {
                localStorage.setItem('mol5saty_biometric_registered', 'true');
                verified = true;
              }
            } catch (getErr: any) {
              // Stale credential (e.g. origin changed / key removed from phone) -> re-register once cleanly
              if (getErr?.name === 'InvalidStateError' || getErr?.name === 'NotFoundError') {
                localStorage.removeItem('mol5saty_saved_biometric_cred_id');
                localStorage.removeItem('mol5saty_biometric_registered');
                verified = await runCreateCredential();
              } else {
                throw getErr;
              }
            }
          } else {
            verified = await runCreateCredential();
          }
        } else {
          verified = await runCreateCredential();
        }
      }

      if (verified) {
        completeBiometricUnlock();
        return;
      }

      setErrorMessage(
        isArabic
          ? 'لم يكتمل التحقق بالبصمة. اضغط على زر البصمة للمحاولة مجدداً أو أدخل كلمة المرور.'
          : 'Biometric verification did not complete. Tap Scan again or use your password.'
      );
    } catch (err: any) {
      const errCode = err?.code;
      const errName = err?.name;
      console.warn('Biometric verification error:', errName || errCode || err?.message);

      if (
        errName === 'NotAllowedError' ||
        errName === 'AbortError' ||
        errCode === BiometricAuthError.USER_CANCEL ||
        errCode === BiometricAuthError.APP_CANCEL ||
        errCode === BiometricAuthError.SYSTEM_CANCEL
      ) {
        if (fromUserGesture) {
          setErrorMessage(
            isArabic
              ? 'تم إلغاء نافذة البصمة أو لم تتطابق البصمة. اضغط زر البصمة للمحاولة أو أدخل كلمة المرور.'
              : 'Fingerprint prompt cancelled or blocked. Tap Scan again or enter your password below.'
          );
          setShowPasscodeField(true);
        }
      } else if (
        errCode === BiometricAuthError.USER_LOCKOUT ||
        errCode === BiometricAuthError.USER_TEMPORARY_LOCKOUT
      ) {
        setErrorMessage(
          isArabic
            ? 'تم إيقاف البصمة مؤقتاً لكثرة المحاولات الخاطئة. استخدم كود الطالب أو كلمة المرور.'
            : 'Biometrics temporarily locked after failed attempts. Enter your Student Code or Password.'
        );
        setShowPasscodeField(true);
      } else if (errName === 'SecurityError' || errName === 'NotSupportedError') {
        setErrorMessage(
          isArabic
            ? 'البصمة غير مدعومة في هذا العرض (قد يكون داخل إطار محمي). استخدم كود الطالب أو كلمة المرور.'
            : 'Biometric hardware cannot run in this embedded/non-secure browser view. Use your Student Code or Password.'
        );
        setShowPasscodeField(true);
      } else {
        setErrorMessage(
          isArabic
            ? 'تعذر فتح مستشعر البصمة. يمكنك المحاولة مرة أخرى أو استخدام كود الطالب / كلمة المرور.'
            : 'Could not open biometric scanner. Try again or enter your Student Code / Password.'
        );
        setShowPasscodeField(true);
      }
    } finally {
      if (!verified) {
        isAuthenticatingRef.current = false;
        setIsAuthenticating(false);
      }
    }
  }, [user, isArabic, completeBiometricUnlock]);

  // Monitor app backgrounding / reopening so fingerprint runs every time the user reopens the app
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const lockForReopen = () => {
      if (isAuthenticatingRef.current) return;
      const biometricEnabled = localStorage.getItem('mol5saty_biometric_enabled') !== 'false';
      if (!biometricEnabled) return;
      if (isExemptRoute() || !hasActiveSession()) return;

      clearSessionUnlocked();
      setIsLocked(true);
      setScanSuccess(false);
      setErrorMessage(null);
      setShowPasscodeField(false);
      hasAutoTriggeredRef.current = false;
    };

    const handleVisibilityChange = () => {
      // Ignore visibility flickers caused by the native OS fingerprint / Face ID prompt itself
      if (isAuthenticatingRef.current) return;

      if (document.visibilityState === 'hidden') {
        lastHiddenTimeRef.current = Date.now();
      } else if (document.visibilityState === 'visible') {
        const lastHidden = lastHiddenTimeRef.current;
        lastHiddenTimeRef.current = null;
        if (lastHidden) {
          const elapsedMs = Date.now() - lastHidden;
          // Re-lock whenever the user left the app and reopened it (>= 10 seconds in background)
          if (elapsedMs >= 10 * 1000) {
            lockForReopen();
          }
        }
      }
    };

    // Handle mobile browser / PWA bfcache restore when reopening the app
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        lockForReopen();
      }
    };

    // Handle explicit manual trigger from Settings / Login buttons (runs inside user click gesture!)
    const handleManualTrigger = () => {
      if (!hasActiveSession()) return;
      clearSessionUnlocked();
      setIsLocked(true);
      setScanSuccess(false);
      setErrorMessage(null);
      setShowPasscodeField(false);
      hasAutoTriggeredRef.current = true;
      handleAuthorizeAndUnlock(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('trigger_biometric_lock_prompt', handleManualTrigger);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('trigger_biometric_lock_prompt', handleManualTrigger);
    };
  }, [isExemptRoute, hasActiveSession, clearSessionUnlocked, handleAuthorizeAndUnlock]);

  // Auto-trigger biometric sheet on native Capacitor app launch (browsers block non-gesture WebAuthn)
  useEffect(() => {
    if (!isNativeApp) return;
    if (isLocked && !hasAutoTriggeredRef.current && !showPasscodeField && !isSessionUnlocked()) {
      hasAutoTriggeredRef.current = true;
      const timer = setTimeout(() => {
        handleAuthorizeAndUnlock(false);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [isNativeApp, isLocked, showPasscodeField, isSessionUnlocked, handleAuthorizeAndUnlock]);

  // Passcode / Student Code / Password Unlock
  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = passcodeInput.trim();
    if (!val) {
      setErrorMessage(isArabic ? 'يرجى إدخال كلمة المرور الخاصة بحسابك' : 'Please enter your account password');
      return;
    }

    setErrorMessage(null);
    setIsVerifyingPasscode(true);

    try {
      if (typeof window !== 'undefined') {
        const studentCode = (
          localStorage.getItem('student_barcode') ||
          localStorage.getItem('studentBarcode') ||
          localStorage.getItem('studentCode') ||
          localStorage.getItem('app_student_auth_session') ||
          localStorage.getItem('viewingStudentId') ||
          ''
        ).trim();

        // Clean up legacy insecure plaintext password keys if present
        localStorage.removeItem('mol5saty_last_valid_password');
        localStorage.removeItem('teacher_password');
        localStorage.removeItem('assistantPassword');
        localStorage.removeItem('student_password');

        let isMatched = false;
        let rateLimited = false;

        // 1. Check exact Student Code match if the active user is a student with a stored code
        if (studentCode && studentCode.length >= 4 && val.toUpperCase() === studentCode.toUpperCase()) {
          isMatched = true;
        }

        const activeFbUser = auth?.currentUser || user;

        // 2. Reauthenticate active Firebase user with password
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
                studentCode ? `${studentCode}@mol5saty.student` : null,
                studentCode ? `${studentCode}@universe.student` : null,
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
          lastHiddenTimeRef.current = null;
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
            isArabic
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

  // Safe escape hatch: sign out cleanly and redirect to /login so no user is ever trapped
  const handleSignOutEscape = async () => {
    try {
      if (auth) {
        await signOut(auth).catch(() => {});
      }
    } catch {}
    if (typeof window !== 'undefined') {
      localStorage.removeItem('teacher_session');
      localStorage.removeItem('teacherId');
      localStorage.removeItem('viewingStudentId');
      localStorage.removeItem('student_barcode');
      localStorage.removeItem('studentBarcode');
      localStorage.removeItem('app_student_auth_session');
      localStorage.removeItem('parentForStudentBarcode');
      localStorage.removeItem('assistantForTeacherId');
      localStorage.removeItem('assistantTeacherName');
    }
    markSessionUnlocked();
    setIsLocked(false);
    setPasscodeInput('');
    setErrorMessage(null);
    router.replace('/login');
  };

  // If not locked or on public pages, render nothing
  if (!isLocked || isExemptRoute() || !hasActiveSession()) {
    return null;
  }

  const isIOS = deviceType === 'ios';
  const biometricName = isIOS ? 'Apple Face ID' : (deviceType === 'android' ? (isArabic ? 'بصمة الإصبع (Fingerprint)' : 'Fingerprint') : 'Face ID / Fingerprint');

  return (
    <AnimatePresence>
      <motion.div
        key="app-biometric-lock-modal"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className={`fixed inset-0 z-[2147483646] flex flex-col items-center justify-center bg-[#09090b]/98 backdrop-blur-2xl text-foreground p-4 sm:p-6 select-none overflow-y-auto overflow-x-hidden ${
          scanSuccess ? 'pointer-events-none' : ''
        }`}
        style={{ direction: isArabic ? 'rtl' : 'ltr' }}
      >
        {/* Ambient background glows */}
        <div className="absolute top-1/4 -left-20 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-1/4 -right-20 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative w-full max-w-sm rounded-3xl bg-[#131316]/95 border border-zinc-800 p-5 sm:p-8 shadow-2xl backdrop-blur-xl flex flex-col items-center text-center space-y-5 my-auto">
          
          {/* Device Biometric Scanner Target */}
          <button
            type="button"
            onClick={() => handleAuthorizeAndUnlock(true)}
            disabled={isAuthenticating || scanSuccess}
            className="relative cursor-pointer focus:outline-none"
            aria-label={isArabic ? 'فحص البصمة' : 'Scan Biometrics'}
          >
            <div className={`w-24 h-24 rounded-3xl flex items-center justify-center transition-all duration-300 relative ${
              scanSuccess
                ? 'bg-emerald-500/20 border-2 border-emerald-400 text-emerald-400 shadow-[0_0_40px_rgba(34,197,94,0.4)]'
                : isAuthenticating
                ? (isIOS
                    ? 'bg-blue-500/15 border-2 border-blue-400 text-blue-400 shadow-[0_0_35px_rgba(59,130,246,0.35)]'
                    : 'bg-emerald-500/15 border-2 border-emerald-400 text-emerald-400 shadow-[0_0_35px_rgba(34,197,94,0.35)]')
                : 'bg-zinc-900 border border-zinc-700 text-zinc-300 hover:border-emerald-500/50 active:scale-95'
            }`}>
              
              {/* iOS Viewfinder Framing Corners */}
              {isIOS && (
                <div className="absolute inset-1.5 pointer-events-none">
                  <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-current rounded-tl-sm" />
                  <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-current rounded-tr-sm" />
                  <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-current rounded-bl-sm" />
                  <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-current rounded-br-sm" />
                </div>
              )}

              {/* Android Radar Pulse Wave Ring */}
              {!isIOS && isAuthenticating && !scanSuccess && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-3xl bg-emerald-400/20 opacity-75 pointer-events-none" />
              )}

              {scanSuccess ? (
                <CheckCircle className="w-12 h-12 text-emerald-400 animate-in zoom-in-75 duration-200" />
              ) : isIOS ? (
                <ScanFace className={`w-12 h-12 transition-transform ${isAuthenticating ? 'animate-pulse scale-105 text-blue-400' : 'text-zinc-300'}`} />
              ) : (
                <Fingerprint className={`w-12 h-12 transition-transform ${isAuthenticating ? 'animate-pulse scale-105 text-emerald-400' : 'text-zinc-300'}`} />
              )}
            </div>

            {/* Lock Badge */}
            <div className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#131316] border border-zinc-700 flex items-center justify-center text-zinc-300 shadow-md">
              {scanSuccess ? (
                <CheckCircle className="w-4 h-4 text-emerald-400" />
              ) : (
                <Lock className="w-4 h-4 text-amber-400" />
              )}
            </div>
          </button>

          {/* Title & Prompt */}
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-black text-white tracking-tight flex items-center justify-center gap-1.5">
              <span>{isArabic ? (isIOS ? 'التحقق عبر Face ID' : 'التحقق عبر بصمة الهاتف') : (isIOS ? 'Apple Face ID Verification' : 'Fingerprint Verification')}</span>
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed max-w-[280px] mx-auto">
              {scanSuccess ? (
                <span className="text-emerald-400 font-bold">{isArabic ? 'تم التحقق بنجاح! جاري فتح التطبيق...' : 'Verified! Opening session...'}</span>
              ) : isAuthenticating ? (
                <span className="text-blue-400 animate-pulse font-medium">
                  {isArabic 
                    ? (isIOS ? 'جاري قراءة بصمة الوجه...' : 'جاري التحقق من بصمة الإصبع...') 
                    : (isIOS ? 'Scanning Face ID...' : 'Touch fingerprint sensor...')}
                </span>
              ) : (
                <span>
                  {isArabic
                    ? `اضغط بالأسفل للتحقق عبر ${biometricName} لفتح حسابك أو استخدم كود الطالب.`
                    : `Tap below to authenticate via ${biometricName} or enter student code.`}
                </span>
              )}
            </p>
          </div>

          {/* Always-visible Biometric Error Banner */}
          {errorMessage && (
            <div className="w-full rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11px] text-rose-300 font-semibold flex items-start gap-2 text-start animate-in fade-in duration-150">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          )}

          {/* Action Trigger Buttons */}
          <div className="w-full space-y-3 pt-1">
            <button
              type="button"
              onClick={() => handleAuthorizeAndUnlock(true)}
              disabled={isAuthenticating || scanSuccess}
              className={`w-full py-3.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer ${
                scanSuccess
                  ? 'bg-emerald-500 text-white'
                  : isIOS
                  ? 'bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 text-white shadow-blue-500/20 active:scale-98'
                  : 'bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white shadow-emerald-500/20 active:scale-98'
              }`}
            >
              {scanSuccess ? (
                <>
                  <CheckCircle className="w-5 h-5 text-white shrink-0" />
                  <span>{isArabic ? 'تم تأكيد الهوية' : 'Identity Verified'}</span>
                </>
              ) : isAuthenticating ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin shrink-0" />
                  <span>{isArabic ? 'جاري الفحص...' : 'Verifying...'}</span>
                </>
              ) : (
                <>
                  {isIOS ? <ScanFace className="w-5 h-5 shrink-0" /> : <Fingerprint className="w-5 h-5 shrink-0" />}
                  <span>{isArabic ? `تشغيل ${biometricName}` : `Scan with ${biometricName}`}</span>
                </>
              )}
            </button>

            {/* Quick Toggle Passcode Form */}
            {!showPasscodeField ? (
              <button
                type="button"
                onClick={() => setShowPasscodeField(true)}
                className="w-full py-2.5 px-3 rounded-xl bg-zinc-900/80 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 hover:text-white font-medium flex items-center justify-center gap-1.5 transition-all cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>{isArabic ? 'استخدام كود الطالب أو كلمة المرور' : 'Use Student Code or Password'}</span>
              </button>
            ) : (
              <form onSubmit={handlePasscodeSubmit} className="pt-2 border-t border-zinc-800/80 space-y-2 text-start animate-in fade-in duration-200">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-zinc-400">
                  <span>{isArabic ? 'أدخل كود الطالب أو كلمة المرور:' : 'Student Code or Password:'}</span>
                  <button
                    type="button"
                    onClick={() => setShowPasscodeField(false)}
                    className="text-[10px] text-blue-400 hover:underline cursor-pointer"
                  >
                    {isArabic ? 'رجوع للبصمة' : 'Back'}
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder={isArabic ? 'كود الطالب (مثال 91234)' : 'Student code or password'}
                    className="flex-1 min-w-0 py-2 px-3 rounded-xl bg-zinc-900/90 border border-zinc-700 text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-emerald-500"
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={isVerifyingPasscode}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold transition-all cursor-pointer shrink-0"
                  >
                    {isVerifyingPasscode ? '...' : (isArabic ? 'دخول' : 'Enter')}
                  </button>
                </div>
              </form>
            )}

            {/* Safe Escape Hatch: Sign Out & Go to Login */}
            <button
              type="button"
              onClick={handleSignOutEscape}
              className="w-full py-2 px-3 rounded-xl text-[11px] text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>{isArabic ? 'تسجيل الخروج والعودة لصفحة الدخول' : 'Sign out & go to Login'}</span>
            </button>
          </div>

          {/* Friendly Security Badge */}
          <div className="flex items-center justify-center gap-1.5 text-[10px] text-zinc-500 font-mono pt-1 border-t border-zinc-800/60 w-full">
            <Smartphone className="w-3 h-3 text-emerald-500/70" />
            <span>MOL5SATY DEVICE SECURITY</span>
          </div>

        </div>
      </motion.div>
    </AnimatePresence>
  );
}
