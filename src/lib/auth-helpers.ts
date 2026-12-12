/**
 * Mol5saty Unified Authentication & Role Helpers
 */

export const isStudentEmail = (email?: string | null): boolean => {
  if (!email) return false;
  const clean = email.toLowerCase().trim();
  return clean.endsWith('@mol5saty.student') || clean.endsWith('@mola5saty.student') || clean.endsWith('@universe.student');
};

export const getStudentBarcodeFromEmail = (email?: string | null): string => {
  if (!email) return '';
  const clean = email.toLowerCase().trim();
  if (clean.endsWith('@mol5saty.student') || clean.endsWith('@mola5saty.student') || clean.endsWith('@universe.student')) {
    return clean.split('@')[0];
  }
  return '';
};

export const isStudentSessionOrUser = (user?: any, studentSessionId?: string | null): boolean => {
  // Real authenticated teacher account always takes precedence and is NEVER a student
  if (user && !user.isAnonymous && user.email && !isStudentEmail(user.email)) {
    return false;
  }
  if (studentSessionId) return true;
  if (!user) return false;
  if (user.isAnonymous) return true;
  if (isStudentEmail(user.email)) return true;
  return false;
};

export const recordDeviceLogoutLockout = (_studentCode?: string) => {
  // Disabled
};

export const isDeviceLockedOutForStudent = (_studentCode?: string): boolean => {
  return false;
};

export const unlockDeviceForStudent = (_studentCode?: string) => {
  // Disabled
};

/**
 * Completely purges all student session keys, cached student profiles,
 * and teacher code branding from local storage.
 */
export const clearAllStudentAuthSessions = (studentCodeForLockout?: string, markDeviceLockout = false) => {
  if (typeof window === 'undefined') return;
  try {
    const activeCode = studentCodeForLockout || 
                       localStorage.getItem('studentBarcode') || 
                       localStorage.getItem('studentCode') || 
                       localStorage.getItem('viewingStudentId');

    if (markDeviceLockout) {
      recordDeviceLogoutLockout(activeCode || undefined);
    }

    const studentKeys = [
      'viewingStudentId',
      'active_connected_professor_code',
      'studentBarcode',
      'studentBarcodeId',
      'studentCode',
      'student_barcode',
      'student_name',
      'studentName',
      'student_phone',
      'studentPhoneNumber',
      'student_profile',
      'student_user_profile',
      'offline_student_id',
      'app_student_auth_session',
      'student_logged_in',
      'mol5saty_active_student_profile',
      'mola5saty_active_student_profile',
      'parentForStudentBarcode',
      'parentPhoneNumber',
      'assistantForTeacherId',
      'assistantTeacherName',
      'active_role',
      'last_login_role'
    ];

    studentKeys.forEach(k => {
      try {
        localStorage.removeItem(k);
      } catch (e) {}
    });

    // Clean up any dynamic cached student profiles
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (
        key.startsWith('cached_student_profile_') || 
        key.startsWith('student_profile_offline_') ||
        key.startsWith('student_custom_avatar_') ||
        key.startsWith('student_avatar_')
      )) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(k => {
      try {
        localStorage.removeItem(k);
      } catch (e) {}
    });

    try {
      sessionStorage.clear();
    } catch (e) {}

    // Dispatch system events to immediately re-render branding and auth state
    window.dispatchEvent(new Event('app_branding_changed'));
    window.dispatchEvent(new Event('connected_professors_updated'));
    window.dispatchEvent(new Event('storage'));
  } catch (err) {
    console.error('Failed to clear student sessions:', err);
  }
};

/**
 * Single-device Session Management for Students
 */
export function getOrCreateStudentDeviceId(): string {
  if (typeof window === 'undefined') return 'sid_server';
  try {
    let sid = localStorage.getItem('mol5saty_student_device_sid');
    if (!sid) {
      sid = 'sid_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
      localStorage.setItem('mol5saty_student_device_sid', sid);
    }
    return sid;
  } catch {
    return 'sid_' + Date.now().toString(36);
  }
}

export function getDeviceDescriptor(): string {
  if (typeof window === 'undefined') return 'جهاز غير معروف';
  try {
    const ua = navigator.userAgent || '';
    if (/android/i.test(ua)) return 'هاتف Android';
    if (/iphone/i.test(ua)) return 'هاتف iPhone';
    if (/ipad/i.test(ua)) return 'جهاز iPad';
    if (/windows/i.test(ua)) return 'كمبيوتر Windows';
    if (/macintosh|mac os x/i.test(ua)) return 'كمبيوتر Mac';
    if (/linux/i.test(ua)) return 'كمبيوتر Linux';
    return 'متصفح ويب';
  } catch {
    return 'هاتف / جهاز آخر';
  }
}

export interface StudentSessionCheckResult {
  allowed: boolean;
  activeDevice?: string;
  message?: string;
}

export function checkStudentDeviceSession(
  _studentUid: string,
  studentData: any
): StudentSessionCheckResult {
  if (!studentData || typeof studentData !== 'object') {
    return { allowed: true };
  }

  const activeSid = studentData.activeSessionId;
  if (!activeSid || typeof activeSid !== 'string' || activeSid.trim() === '') {
    return { allowed: true };
  }

  const currentDeviceId = getOrCreateStudentDeviceId();
  if (activeSid === currentDeviceId) {
    return { allowed: true };
  }

  // Check if session has expired due to prolonged inactivity (e.g. older than 30 days)
  if (studentData.activeSessionTime) {
    try {
      const sessionDate = new Date(studentData.activeSessionTime).getTime();
      const now = Date.now();
      const ageDays = (now - sessionDate) / (1000 * 60 * 60 * 24);
      if (ageDays > 30) {
        // Stale session, permit login
        return { allowed: true };
      }
    } catch {}
  }

  const deviceName = studentData.activeSessionDevice || 'جهاز آخر';
  return {
    allowed: false,
    activeDevice: deviceName,
    message: `هذا الحساب مسجل دخول حالياً على جهاز آخر (${deviceName}). تنفيذاً لسياسة الأمان (جلسة واحدة فقط للطلاب)، يرجى تسجيل الخروج من الجهاز الأول أولاً لتتمكن من تسجيل الدخول هنا.`,
  };
}

export async function registerStudentDeviceSessionInCloud(
  studentUid: string,
  firestoreInstance?: any
): Promise<void> {
  if (!studentUid) return;
  try {
    let fs = firestoreInstance;
    if (!fs) {
      const { getApps, getApp } = await import('firebase/app');
      const { getFirestore } = await import('firebase/firestore');
      const apps = getApps();
      if (apps.length > 0) {
        fs = getFirestore(getApp());
      }
    }
    if (!fs) return;

    const { doc, setDoc } = await import('firebase/firestore');
    const deviceId = getOrCreateStudentDeviceId();
    const deviceName = getDeviceDescriptor();
    const nowIso = new Date().toISOString();

    const payload = {
      activeSessionId: deviceId,
      activeSessionDevice: deviceName,
      activeSessionTime: nowIso,
    };

    const studentRef = doc(fs, 'students', studentUid);
    await Promise.race([
      setDoc(studentRef, payload, { merge: true }),
      new Promise((res) => setTimeout(res, 2000)),
    ]).catch(() => {});
  } catch (err) {
    console.warn('[Session] Notice registering student session in cloud:', err);
  }
}

export async function clearStudentDeviceSessionInCloud(
  studentUid?: string | null,
  firestoreInstance?: any
): Promise<void> {
  const uid = studentUid || (typeof window !== 'undefined' ? localStorage.getItem('viewingStudentId') : null);
  if (!uid) return;
  try {
    let fs = firestoreInstance;
    if (!fs) {
      const { getApps, getApp } = await import('firebase/app');
      const { getFirestore } = await import('firebase/firestore');
      const apps = getApps();
      if (apps.length > 0) {
        fs = getFirestore(getApp());
      }
    }
    if (!fs) return;

    const { doc, setDoc } = await import('firebase/firestore');
    const studentRef = doc(fs, 'students', uid);
    await Promise.race([
      setDoc(
        studentRef,
        {
          activeSessionId: null,
          activeSessionDevice: null,
          activeSessionTime: null,
        },
        { merge: true }
      ),
      new Promise((res) => setTimeout(res, 1800)),
    ]).catch(() => {});
  } catch (err) {
    console.warn('[Session] Notice clearing student session in cloud:', err);
  }
}

/**
 * Executes a complete, reliable sign-out from Firebase Auth and purges local storage.
 * Works across both web and mobile environments.
 */
export async function performFullLogout(authInstance?: any, studentCodeForLockout?: string) {
  // Clear cloud session record before sign out so the student can log in on another device
  try {
    const studentUid =
      authInstance?.currentUser?.uid ||
      (typeof window !== 'undefined' ? localStorage.getItem('viewingStudentId') : null);
    if (studentUid) {
      await clearStudentDeviceSessionInCloud(studentUid);
    }
  } catch (cloudErr) {
    console.warn('[Auth] Pre-logout session clearance notice:', cloudErr);
  }

  try {
    if (authInstance) {
      const { signOut } = await import('firebase/auth');
      await signOut(authInstance);
    } else {
      const { getAuth, signOut } = await import('firebase/auth');
      const auth = getAuth();
      if (auth && auth.currentUser) {
        await signOut(auth);
      }
    }
  } catch (err) {
    console.warn('[Auth] Primary signOut notice:', err);
    try {
      const { getAuth, signOut } = await import('firebase/auth');
      const fallbackAuth = getAuth();
      if (fallbackAuth && fallbackAuth.currentUser) {
        await signOut(fallbackAuth);
      }
    } catch (fallbackErr) {
      console.warn('[Auth] Fallback signOut notice:', fallbackErr);
    }
  }

  // Purge all student/session keys
  clearAllStudentAuthSessions(studentCodeForLockout);
}
