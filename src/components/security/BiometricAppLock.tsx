'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Fingerprint, Lock, KeyRound, CheckCircle, ScanFace, Smartphone, RefreshCw, LogOut, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useUser, useAuth } from '@/firebase';
import { EmailAuthProvider, reauthenticateWithCredential, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { NativeBiometric, BiometricAuthError, BiometryType } from '@capgo/capacitor-native-biometric';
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
  '/student-login'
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
  const [deviceType, setDeviceType] = useState<'ios' | 'android' | 'other'>('other');
  const [detectedBiometry, setDetectedBiometry] = useState<'face_id' | 'touch_id' | 'fingerprint' | 'face_android' | 'unknown'>('unknown');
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
      // Honor the browser-wide lease so switching tabs never re-prompts for fingerprint.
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

  const clearSessionUnlocked = useCallback(() => {
    unlockedInMemoryRef.current = false;
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(UNLOCK_STORAGE_KEY);
        localStorage.removeItem(WEB_UNLOCK_LEASE_KEY);
        localStorage.removeItem(WEB_UNLOCK_UID_KEY);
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

  // Clean up any pending unlock timer on unmount
  useEffect(() => {
    return () => {
      if (unlockTimerRef.current) {
        clearTimeout(unlockTimerRef.current);
      }
    };
  }, []);

  // Detect iOS (Face ID vs Touch ID), Android Fingerprint, and native Capacitor container
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/i.test(ua);
    const resolvedDevice = isIOS ? 'ios' : isAndroid ? 'android' : 'other';
    setDeviceType(resolvedDevice);

    const maxScreenDim = Math.max(window.screen?.width || 0, window.screen?.height || 0);
    if (isIOS) {
      // Classic Touch ID iPhones (SE / 6 / 7 / 8) have logical height < 812
      const likelyTouchId = /iPhone/i.test(ua) && maxScreenDim > 0 && maxScreenDim < 812;
      setDetectedBiometry(likelyTouchId ? 'touch_id' : 'face_id');
    } else if (isAndroid) {
      setDetectedBiometry('fingerprint');
    } else {
      setDetectedBiometry('unknown');
    }

    let native = false;
    try {
      native = Capacitor.isNativePlatform();
      setIsNativeApp(native);
    } catch {
      setIsNativeApp(false);
    }

    if (native) {
      NativeBiometric.isAvailable({ useFallback: true })
        .then((res) => {
          if (res?.biometryType === BiometryType.FACE_ID) {
            setDetectedBiometry('face_id');
          } else if (res?.biometryType === BiometryType.TOUCH_ID) {
            setDetectedBiometry('touch_id');
          } else if (res?.biometryType === BiometryType.FINGERPRINT || res?.biometryType === BiometryType.MULTIPLE) {
            setDetectedBiometry('fingerprint');
          } else if (res?.biometryType === BiometryType.FACE_AUTHENTICATION) {
            setDetectedBiometry('face_android');
          }
        })
        .catch(() => {});
    }
  }, []);

  // Determine initial lock state when app opens (never re-locks once unlocked in memory)
  useEffect(() => {
    if (typeof window === 'undefined' || isUserLoading) return;

    if (unlockedInMemoryRef.current) {
      setIsLocked(false);
      return;
    }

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

      // 1. NATIVE CAPACITOR APP (Android APK / iOS IPA) -> Use hardware BiometricPrompt / FaceID / TouchID
      if (nativePlatform) {
        let availability = await NativeBiometric.isAvailable({ useFallback: false }).catch(() => null);
        if (!availability?.isAvailable) {
          availability = await NativeBiometric.isAvailable({ useFallback: true }).catch(() => null);
        }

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
          reason: isArabic ? 'يرجى تأكيد هويتك بالبصمة لفتح التطبيق' : 'Verify your identity to unlock',
          title: isArabic ? 'التحقق الأمني بالبصمة' : 'Biometric Verification',
          subtitle: isArabic ? 'حماية حسابك في ملخصاتي' : 'Mol5saty Secure Access',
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

        // Check if WebAuthn is supported; do not prematurely fail if platformAvail is false (older Android devices frequently under-report)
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

          const makeSelection = (uv: UserVerificationRequirement) => ({
            authenticatorAttachment: 'platform' as const,
            userVerification: uv,
          });

          let credResult: PublicKeyCredential | null = null;
          try {
            credResult = (await navigator.credentials.create({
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
                authenticatorSelection: makeSelection('preferred'),
                attestation: 'none',
                timeout: 60000,
              },
            })) as PublicKeyCredential | null;
          } catch (uvErr: any) {
            // Retry with minimal options for older Android devices
            if (uvErr?.name === 'NotSupportedError' || uvErr?.name === 'ConstraintError') {
              credResult = (await navigator.credentials.create({
                publicKey: {
                  challenge,
                  rp: { name: 'Mol5saty University' },
                  user: {
                    id: userIdBytes,
                    name: user?.email || 'student@mol5saty.edu',
                    displayName: user?.displayName || 'Authorized User',
                  },
                  pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
                  timeout: 60000,
                },
              })) as PublicKeyCredential | null;
            } else {
              throw uvErr;
            }
          }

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
            allowCredentialsList = [{ id: rawIdBytes, type: 'public-key', transports: ['internal'] }];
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
                  userVerification: 'preferred',
                  timeout: 60000,
                },
              });
              if (assertion) {
                localStorage.setItem('mol5saty_biometric_registered', 'true');
                verified = true;
              }
            } catch (getErr: any) {
              if (getErr?.name === 'InvalidStateError' || getErr?.name === 'NotFoundError' || getErr?.name === 'NotSupportedError') {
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

    // Handle explicit manual trigger from Settings / Login buttons (runs inside user click gesture!)
    // NOTE: We intentionally do NOT re-lock on tab switches (visibilitychange) or app resume (pageshow).
    // Biometric verification runs once at initial app startup per session.
    const handleManualTrigger = () => {
      clearSessionUnlocked();
      setIsLocked(true);
      setScanSuccess(false);
      setErrorMessage(null);
      setShowPasscodeField(false);
      hasAutoTriggeredRef.current = true;
      handleAuthorizeAndUnlock(true);
    };

    window.addEventListener('trigger_biometric_lock_prompt', handleManualTrigger);
    return () => {
      window.removeEventListener('trigger_biometric_lock_prompt', handleManualTrigger);
    };
  }, [hasActiveSession, clearSessionUnlocked, handleAuthorizeAndUnlock]);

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
      await performFullLogout(auth);
    } catch {}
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

  const isFaceMode = detectedBiometry === 'face_id' || detectedBiometry === 'face_android';
  const biometricName =
    detectedBiometry === 'face_id'
      ? (isArabic ? 'بصمة الوجه Face ID' : 'Apple Face ID')
      : detectedBiometry === 'touch_id'
      ? (isArabic ? 'بصمة الإصبع Touch ID' : 'Apple Touch ID')
      : detectedBiometry === 'face_android'
      ? (isArabic ? 'بصمة الوجه أو الإصبع' : 'Face / Fingerprint Unlock')
      : detectedBiometry === 'fingerprint'
      ? (isArabic ? 'بصمة الإصبع' : 'Fingerprint')
      : (isArabic ? 'البصمة الحيوية' : 'Biometric Lock');

  const scanTitle = isArabic
    ? detectedBiometry === 'face_id'
      ? 'التحقق عبر Face ID'
      : detectedBiometry === 'touch_id'
      ? 'التحقق عبر Touch ID'
      : 'التحقق ببصمة الهاتف'
    : detectedBiometry === 'face_id'
    ? 'Face ID Security'
    : detectedBiometry === 'touch_id'
    ? 'Touch ID Security'
    : 'Biometric Vault';

  const accentGradient = scanSuccess
    ? 'from-emerald-500 to-teal-500 shadow-emerald-500/25'
    : isFaceMode
    ? 'from-sky-500 via-blue-600 to-indigo-600 shadow-blue-500/25'
    : 'from-emerald-500 via-emerald-600 to-teal-600 shadow-emerald-500/25';

  return (
    <AnimatePresence>
      <motion.div
        key="app-biometric-lock-modal"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.22 }}
        className={`fixed inset-0 z-[2147483646] flex flex-col items-center justify-center bg-[#05070d]/96 backdrop-blur-2xl text-foreground p-4 sm:p-6 select-none overflow-y-auto overflow-x-hidden ${
          scanSuccess ? 'pointer-events-none' : ''
        }`}
        style={{ direction: isArabic ? 'rtl' : 'ltr' }}
      >
        {/* Subtle radial spotlight backdrop */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: isFaceMode
              ? 'radial-gradient(circle at 50% 25%, rgba(56, 189, 248, 0.14), transparent 55%), radial-gradient(circle at 80% 80%, rgba(99, 102, 241, 0.1), transparent 50%)'
              : 'radial-gradient(circle at 50% 25%, rgba(16, 185, 129, 0.14), transparent 55%), radial-gradient(circle at 80% 80%, rgba(59, 130, 246, 0.08), transparent 50%)',
          }}
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          className="relative w-full max-w-[370px] rounded-[2rem] bg-[#0b101b]/90 border border-white/[0.09] p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.65)] backdrop-blur-2xl flex flex-col items-center text-center space-y-6 my-auto overflow-hidden"
        >
          {/* Specular top hairline */}
          <div className="absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white/25 to-transparent pointer-events-none" />

          {/* Orbital Scanner Trigger */}
          <button
            type="button"
            onClick={() => handleAuthorizeAndUnlock(true)}
            disabled={isAuthenticating || scanSuccess}
            className="relative group cursor-pointer focus:outline-none pt-1"
            aria-label={isArabic ? 'فحص البصمة' : 'Scan Biometrics'}
          >
            {/* Outer ambient aura ring */}
            <div
              className={`absolute -inset-3 rounded-[2rem] blur-xl transition-opacity duration-500 pointer-events-none ${
                scanSuccess
                  ? 'bg-emerald-500/30 opacity-100'
                  : isAuthenticating
                  ? (isFaceMode ? 'bg-sky-500/25 opacity-100' : 'bg-emerald-500/25 opacity-100')
                  : 'bg-white/5 opacity-0 group-hover:opacity-100'
              }`}
            />

            {/* Main recessed glass pad */}
            <div
              className={`relative w-24 h-24 rounded-[1.75rem] flex items-center justify-center overflow-hidden transition-all duration-300 ${
                scanSuccess
                  ? 'bg-emerald-500/15 border border-emerald-400/70 text-emerald-400 shadow-[0_0_32px_rgba(16,185,129,0.28)]'
                  : isAuthenticating
                  ? isFaceMode
                    ? 'bg-sky-500/12 border border-sky-400/70 text-sky-400 shadow-[0_0_28px_rgba(56,189,248,0.28)]'
                    : 'bg-emerald-500/12 border border-emerald-400/70 text-emerald-400 shadow-[0_0_28px_rgba(16,185,129,0.28)]'
                  : 'bg-white/[0.04] border border-white/[0.1] text-zinc-200 group-hover:border-white/25 group-active:scale-95'
              }`}
            >
              {/* Animated laser scan sweep beam when active */}
              {isAuthenticating && !scanSuccess && (
                <motion.div
                  initial={{ y: -38 }}
                  animate={{ y: [-38, 38, -38] }}
                  transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                  className={`absolute inset-x-2 h-0.5 rounded-full pointer-events-none ${
                    isFaceMode
                      ? 'bg-gradient-to-r from-transparent via-sky-400 to-transparent shadow-[0_0_12px_rgba(56,189,248,0.9)]'
                      : 'bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_12px_rgba(16,185,129,0.9)]'
                  }`}
                />
              )}

              {/* Subtle Face ID corner brackets */}
              {isFaceMode && !scanSuccess && (
                <div className="absolute inset-2.5 pointer-events-none opacity-60">
                  <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 border-current rounded-tl-xs" />
                  <div className="absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 border-current rounded-tr-xs" />
                  <div className="absolute bottom-0 left-0 w-2.5 h-2.5 border-b-2 border-l-2 border-current rounded-bl-xs" />
                  <div className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b-2 border-r-2 border-current rounded-br-xs" />
                </div>
              )}

              {/* Pulse wave for Touch ID / Fingerprint */}
              {!isFaceMode && isAuthenticating && !scanSuccess && (
                <span className="animate-ping absolute inline-flex h-16 w-16 rounded-full bg-emerald-400/20 pointer-events-none" />
              )}

              {scanSuccess ? (
                <CheckCircle className="w-11 h-11 text-emerald-400 animate-in zoom-in-75 duration-200" />
              ) : isFaceMode ? (
                <ScanFace className={`w-11 h-11 transition-transform duration-300 ${isAuthenticating ? 'scale-105 text-sky-400' : 'text-zinc-200'}`} />
              ) : (
                <Fingerprint className={`w-11 h-11 transition-transform duration-300 ${isAuthenticating ? 'scale-105 text-emerald-400' : 'text-zinc-200'}`} />
              )}
            </div>

            {/* Minimal status pill dot */}
            <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-xl bg-[#0b101b] border border-white/15 flex items-center justify-center shadow-lg">
              {scanSuccess ? (
                <CheckCircle className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              )}
            </div>
          </button>

          {/* Refined Header & Dynamic Copy */}
          <div className="space-y-1.5">
            <h2 className="text-xl font-black text-white tracking-tight">
              {scanTitle}
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed max-w-[270px] mx-auto">
              {scanSuccess ? (
                <span className="text-emerald-400 font-bold">
                  {isArabic ? 'تم تأكيد هويتك بنجاح، جاري الدخول...' : 'Identity verified. Opening session...'}
                </span>
              ) : isAuthenticating ? (
                <span className={isFaceMode ? 'text-sky-400 font-medium' : 'text-emerald-400 font-medium'}>
                  {isArabic
                    ? isFaceMode
                      ? 'انظر إلى الكاميرا لإتمام الفحص...'
                      : 'ضع إصبعك على مستشعر البصمة...'
                    : isFaceMode
                    ? 'Waiting for Face ID...'
                    : 'Touch the fingerprint sensor...'}
                </span>
              ) : (
                <span>
                  {isArabic
                    ? `استخدم ${biometricName} لفتح التطبيق أو أدخل كود الدخول.`
                    : `Unlock securely with ${biometricName} or your passcode.`}
                </span>
              )}
            </p>
          </div>

          {/* Inline Error Feedback */}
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

          {/* Action Controls */}
          <div className="w-full space-y-2.5">
            <button
              type="button"
              onClick={() => handleAuthorizeAndUnlock(true)}
              disabled={isAuthenticating || scanSuccess}
              className={`w-full h-12 px-4 rounded-2xl font-bold text-sm text-white flex items-center justify-center gap-2.5 shadow-lg bg-gradient-to-r ${accentGradient} hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-80`}
            >
              {scanSuccess ? (
                <>
                  <CheckCircle className="w-5 h-5 shrink-0" />
                  <span>{isArabic ? 'تم فتح القفل' : 'Unlocked'}</span>
                </>
              ) : isAuthenticating ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  <span>{isArabic ? 'جاري التحقق...' : 'Verifying...'}</span>
                </>
              ) : (
                <>
                  {isFaceMode ? <ScanFace className="w-5 h-5 shrink-0" /> : <Fingerprint className="w-5 h-5 shrink-0" />}
                  <span>{isArabic ? `فتح باستخدام ${biometricName}` : `Unlock with ${biometricName}`}</span>
                </>
              )}
            </button>

            {!showPasscodeField ? (
              <button
                type="button"
                onClick={() => setShowPasscodeField(true)}
                className="w-full h-10 px-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-xs text-zinc-300 hover:text-white font-medium flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span>{isArabic ? 'الدخول بكود الطالب أو كلمة المرور' : 'Use Student Code or Password'}</span>
              </button>
            ) : (
              <motion.form
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                onSubmit={handlePasscodeSubmit}
                className="pt-2.5 border-t border-white/[0.08] space-y-2 text-start"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-400">
                  <span>{isArabic ? 'كود الطالب أو كلمة المرور' : 'Student Code or Password'}</span>
                  <button
                    type="button"
                    onClick={() => setShowPasscodeField(false)}
                    className="text-[11px] text-sky-400 hover:underline cursor-pointer"
                  >
                    {isArabic ? 'رجوع للبصمة' : 'Back'}
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder={isArabic ? 'أدخل الكود أو كلمة المرور' : 'Code or password'}
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white/[0.05] border border-white/[0.12] text-white text-xs placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400/70"
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={isVerifyingPasscode}
                    className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold transition-all cursor-pointer shrink-0"
                  >
                    {isVerifyingPasscode ? '...' : (isArabic ? 'دخول' : 'Open')}
                  </button>
                </div>
              </motion.form>
            )}

            <button
              type="button"
              onClick={handleSignOutEscape}
              className="w-full py-2 px-3 rounded-xl text-[11px] text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>{isArabic ? 'تسجيل الخروج والعودة لصفحة الدخول' : 'Sign out & switch account'}</span>
            </button>
          </div>

          {/* Minimal footer */}
          <div className="flex items-center justify-center gap-2 text-[10px] text-zinc-500 font-mono pt-2 border-t border-white/[0.06] w-full">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500/80" />
            <Smartphone className="w-3 h-3 text-zinc-500" />
            <span>MOL5SATY SECURE VAULT</span>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
