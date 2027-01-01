export interface ProfessorItem {
  id?: string;
  code: string; // 2 to 4 uppercase alphanumeric characters e.g. 'VV', 'VX', 'PHYS', 'MATH', 'CS'
  name: string;
  titleAr: string;
  titleEn: string;
  subjectAr: string;
  subjectEn: string;
  facultyAr: string;
  facultyEn: string;
  avatarUrl: string;
  heroImageUrl: string;
  appIconPath: string;
  appIconEmoji: string;
  appNameAr: string;
  appNameEn: string;
  themeColor: string;
  coursesCount: number;
  studentsCount: number;
  descriptionAr: string;
  descriptionEn: string;
  assignedThemeId?: string; // assigned custom theme ID for student profile page styling
}

export interface BuiltinAppIcon {
  id: string;
  nameAr: string;
  nameEn: string;
  emoji: string;
  iconPath: string;
  color: string;
  category: string;
}

/**
 * Pre-built icon catalog in the codebase that the admin can assign to any professor profile.
 */
export const BUILTIN_APP_ICONS: BuiltinAppIcon[] = [
  {
    id: 'custom_farouk',
    nameAr: 'صورة د. وليد فاروق (ملف الكود: professors-custom)',
    nameEn: 'Dr. Waleed Farouk (Codebase: professors-custom)',
    emoji: '⚡',
    iconPath: '/professors-custom/dr-farouk.svg',
    color: '#2563eb',
    category: 'صور وملفات مخصصة بالكود'
  },
  {
    id: 'custom_khalil',
    nameAr: 'صورة د. ياسر خليل (ملف الكود: professors-custom)',
    nameEn: 'Dr. Yasser Khalil (Codebase: professors-custom)',
    emoji: '📐',
    iconPath: '/professors-custom/dr-khalil.svg',
    color: '#059669',
    category: 'صور وملفات مخصصة بالكود'
  },
  {
    id: 'biophysics',
    nameAr: 'الفيزياء الحيوية والطبية',
    nameEn: 'Biophysics & Medical Physics',
    emoji: '⚡',
    iconPath: '/icons/professors/vv.svg',
    color: '#2563eb',
    category: 'العلوم الطبية والطبيعية'
  },
  {
    id: 'calculus',
    nameAr: 'الرياضيات والتحليل المتقدم',
    nameEn: 'Calculus & Pure Math',
    emoji: '📐',
    iconPath: '/icons/professors/vx.svg',
    color: '#059669',
    category: 'الهندسة والرياضيات'
  },
  {
    id: 'physics',
    nameAr: 'الفيزياء العامة والميكانيكا',
    nameEn: 'General Physics & Thermo',
    emoji: '🔬',
    iconPath: '/icons/professors/ph.svg',
    color: '#7c3aed',
    category: 'العلوم والهندسة'
  },
  {
    id: 'computerscience',
    nameAr: 'علوم الحاسب وهندسة البرمجيات',
    nameEn: 'Computer Science & Software',
    emoji: '💻',
    iconPath: '/icons/professors/cs.svg',
    color: '#0284c7',
    category: 'الحاسبات والذكاء الاصطناعي'
  },
  {
    id: 'chemistry',
    nameAr: 'الكيمياء العضوية والصيدلانية',
    nameEn: 'Organic Chemistry & Pharmacy',
    emoji: '🧪',
    iconPath: '/icons/professors/ch.svg',
    color: '#ea580c',
    category: 'الصيدلة والكيمياء'
  },
  {
    id: 'anatomy',
    nameAr: 'الطب البشري والتشريح الإكلينيكي',
    nameEn: 'Human Anatomy & Surgery',
    emoji: '🩺',
    iconPath: '/icons/professors/md.svg',
    color: '#dc2626',
    category: 'الطب والجراحة'
  },
  {
    id: 'engineering',
    nameAr: 'الهندسة والميكاترونكس',
    nameEn: 'Engineering & Mechanics',
    emoji: '⚙️',
    iconPath: '/icons/professors/eng.svg',
    color: '#d97706',
    category: 'الهندسة التطبيقية'
  },
  {
    id: 'genetics',
    nameAr: 'علم الوراثة والعلوم الجزيئية',
    nameEn: 'Genetics & Molecular Biology',
    emoji: '🧬',
    iconPath: '/icons/professors/bio.svg',
    color: '#10b981',
    category: 'البيولوجيا والعلوم'
  },
  {
    id: 'law',
    nameAr: 'القانون والعلوم الإدارية',
    nameEn: 'Law & Jurisprudence',
    emoji: '⚖️',
    iconPath: '/icons/professors/law.svg',
    color: '#6366f1',
    category: 'الحقوق والقانون'
  },
  {
    id: 'business',
    nameAr: 'إدارة الأعمال والمحاسبة',
    nameEn: 'Business & Accounting',
    emoji: '📊',
    iconPath: '/icons/professors/bus.svg',
    color: '#0891b2',
    category: 'التجارة والاقتصاد'
  },
  {
    id: 'mol5saty_default',
    nameAr: 'شعار ملخصاتي الرسمي',
    nameEn: 'Official Mol5saty Emblem',
    emoji: '🍃',
    iconPath: '/favicon.ico',
    color: '#22c55e',
    category: 'المنظومة الرسمية'
  }
];

/**
 * Base registered professors
 */
export const REGISTERED_PROFESSORS: ProfessorItem[] = [];

/**
 * Retrieves dynamic admin-assigned teacher code mappings
 */
export const DEFAULT_CUSTOM_PROFESSOR_IMAGE = '/icons/professors/387869340_817871683671250_6351633986100870309_n.jpg';

/**
 * Normalizes any image or icon path entered by users or admins.
 * Handles paths with 'public/', Windows backslashes, missing leading slashes, directory paths, or raw filenames.
 */
export function normalizeImagePath(path: string | undefined | null): string {
  if (!path || typeof path !== 'string') return '';
  let clean = path.trim().replace(/^["']|["']$/g, '').replace(/\\/g, '/');
  if (!clean) return '';
  if (clean.startsWith('file://')) clean = clean.replace('file://', '');
  if (clean.startsWith('/public/')) clean = clean.replace('/public/', '/');
  if (clean.startsWith('public/')) clean = clean.replace('public/', '/');
  if (clean.startsWith('./public/')) clean = clean.replace('./public/', '/');

  const strippedDir = clean.replace(/^\/+|\/+$/g, '');
  if (strippedDir === 'icons/professors' || strippedDir === 'public/icons/professors' || strippedDir === 'professors') {
    return '';
  }

  if (clean.includes('387869340')) {
    return DEFAULT_CUSTOM_PROFESSOR_IMAGE;
  }

  if (!clean.startsWith('http://') && !clean.startsWith('https://') && !clean.startsWith('data:') && !clean.startsWith('/')) {
    if (clean.startsWith('icons/') || clean.startsWith('professors-custom/')) {
      clean = '/' + clean;
    } else {
      clean = '/icons/professors/' + clean;
    }
  }

  if (clean.length > 1 && clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }

  if (clean === '/icons/professors' || clean === '/icons/professors/') {
    return '';
  }

  return clean;
}

/**
 * Resolves the teacher's custom avatar or icon from local storage, custom codes, or registry.
 * Returns '' when the teacher has not uploaded a picture yet (no forced default stock photo).
 */
export function getTeacherCustomAvatar(identifier?: string | null): string {
  if (typeof window === 'undefined') return '';
  try {
    if (!identifier) return '';

    const clean = identifier.trim();
    const stored =
      localStorage.getItem(`custom_teacher_avatar_${clean}`) ||
      localStorage.getItem(`custom_teacher_avatar_${clean.toUpperCase()}`);
    if (stored) return normalizeImagePath(stored);

    const list = Object.values(getAdminCustomTeacherCodes());
    const isGenericName = clean === 'الأستاذ' || clean === 'New Teacher' || clean.length < 2;
    const found = list.find(
      (c) =>
        c.id === clean ||
        (c.code && c.code.toUpperCase() === clean.toUpperCase()) ||
        (!isGenericName && (c.name === clean || c.name.includes(clean) || clean.includes(c.name)))
    );
    if (found?.avatarUrl || found?.appIconPath) {
      return normalizeImagePath(found.avatarUrl || found.appIconPath);
    }

    const builtin = REGISTERED_PROFESSORS.find(
      (p) =>
        p.id === clean ||
        (p.code && p.code.toUpperCase() === clean.toUpperCase()) ||
        (!isGenericName && (p.name === clean || p.name.includes(clean) || clean.includes(p.name)))
    );
    if (builtin?.avatarUrl || builtin?.appIconPath) {
      return normalizeImagePath(builtin.avatarUrl || builtin.appIconPath);
    }

    return '';
  } catch {
    return '';
  }
}

/**
 * Retrieves custom teacher codes saved by the admin from local storage with normalized paths
 */
export function getAdminCustomTeacherCodes(): Record<string, ProfessorItem> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem('admin_custom_teacher_codes');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const normalized: Record<string, ProfessorItem> = {};
    for (const [key, val] of Object.entries(parsed)) {
      const item = val as ProfessorItem;
      normalized[key] = {
        ...item,
        appIconPath: normalizeImagePath(item.appIconPath),
        avatarUrl: normalizeImagePath(item.avatarUrl || item.appIconPath),
        heroImageUrl: normalizeImagePath(item.heroImageUrl)
      };
    }
    return normalized;
  } catch (e) {
    console.error('Failed to parse admin teacher codes:', e);
    return {};
  }
}

/**
 * Saves/Updates an admin teacher code mapping linking a teacher account to a custom 2-4 letter code and pre-built icon
 */
export function unmarkDeletedBuiltinProfessor(values: Array<string | undefined | null>) {
  if (typeof window === 'undefined') return;
  try {
    const cleanValues = values
      .map((v) => (v || '').trim())
      .filter(Boolean);
    if (cleanValues.length === 0) return;

    const cleanUpperSet = new Set(cleanValues.map((v) => v.toUpperCase()));
    const deleted = getDeletedBuiltinProfessors();
    const next = deleted.filter((entry) => {
      const e = (entry || '').trim();
      return !cleanValues.includes(e) && !cleanUpperSet.has(e.toUpperCase());
    });
    if (next.length !== deleted.length) {
      localStorage.setItem('deleted_builtin_professors', JSON.stringify(next));
    }
  } catch {}
}

function invalidateTeachersCache(teacherId?: string) {
  if (typeof window === 'undefined') return;
  import('@/lib/cache')
    .then(({ AppCache }) => {
      AppCache.clear('coll_teachers');
      AppCache.clear('query_teachers');
      AppCache.clear('coll_teacher_codes');
      AppCache.clear('coll_public_teachers');
      if (teacherId) {
        AppCache.clear(`doc_teachers/${teacherId}`);
      }
    })
    .catch(() => {});
}

export function saveAdminTeacherCodeMapping(mapping: ProfessorItem) {
  if (typeof window === 'undefined') return;
  try {
    const current = getAdminCustomTeacherCodes();
    const cleanCode = mapping.code.trim().toUpperCase();
    const cleanIcon = normalizeImagePath(mapping.appIconPath);
    const cleanAvatar = normalizeImagePath(mapping.avatarUrl || cleanIcon);
    const cleanHero = normalizeImagePath(mapping.heroImageUrl);

    // Ensure re-added teachers or reused codes are never hidden by stale delete tombstones
    unmarkDeletedBuiltinProfessor([cleanCode, mapping.id, mapping.name]);

    const updated = {
      ...current,
      [cleanCode]: {
        ...mapping,
        code: cleanCode,
        appIconPath: cleanIcon,
        avatarUrl: cleanAvatar,
        heroImageUrl: cleanHero
      }
    };
    localStorage.setItem('admin_custom_teacher_codes', JSON.stringify(updated));
    localStorage.setItem(`custom_teacher_avatar_${cleanCode}`, cleanAvatar);
    localStorage.setItem(`custom_teacher_icon_${cleanCode}`, cleanIcon);
    if (mapping.id) {
      localStorage.setItem(`custom_teacher_avatar_${mapping.id}`, cleanAvatar);
      localStorage.setItem(`custom_teacher_icon_${mapping.id}`, cleanIcon);
    }
    if (mapping.name) {
      localStorage.setItem(`custom_teacher_avatar_${mapping.name}`, cleanAvatar);
      localStorage.setItem(`custom_teacher_icon_${mapping.name}`, cleanIcon);
    }
    localStorage.setItem('active_default_professor_icon', cleanAvatar);

    window.dispatchEvent(new Event('admin_teacher_codes_updated'));
    window.dispatchEvent(new Event('connected_professors_updated'));
  } catch (e) {
    console.error('Failed to save admin teacher code mapping:', e);
  }
}

/**
 * Saves teacher code mapping to both local storage AND Firestore cloud database
 */
export async function saveTeacherCodeMappingToCloudAndLocal(
  mapping: ProfessorItem,
  firestore?: any,
  options?: { previousCode?: string | null }
) {
  const cleanIcon = normalizeImagePath(mapping.appIconPath);
  const cleanAvatar = normalizeImagePath(mapping.avatarUrl || cleanIcon);
  const cleanHero = normalizeImagePath(mapping.heroImageUrl);
  const cleanCode = mapping.code.trim().toUpperCase();
  const prevCode = (options?.previousCode || '').trim().toUpperCase();

  if (!/^[A-Z0-9]{2,4}$/.test(cleanCode)) {
    throw new Error('الكود يجب أن يتكون من 2 إلى 4 أحرف إنجليزية أو أرقام.');
  }

  const resolvedTeacherId = mapping.id || `teacher_${cleanCode.toLowerCase()}`;

  if (firestore) {
    try {
      const { doc, getDoc, setDoc, deleteDoc, serverTimestamp } = await import('firebase/firestore');

      // 0. Prevent silently hijacking an active code already assigned to a different teacher
      const codeRef = doc(firestore, 'teacher_codes', cleanCode);
      const existingCodeSnap = await getDoc(codeRef).catch(() => null);
      if (existingCodeSnap && existingCodeSnap.exists()) {
        const existingData = existingCodeSnap.data() || {};
        const existingOwnerId = typeof existingData.id === 'string' ? existingData.id.trim() : '';
        if (existingOwnerId && existingOwnerId !== resolvedTeacherId) {
          // Verify that the existing owner still exists in teachers/ before blocking
          const ownerDoc = await getDoc(doc(firestore, 'teachers', existingOwnerId)).catch(() => null);
          if (ownerDoc && ownerDoc.exists()) {
            const ownerName = ownerDoc.data()?.name || existingData.name || existingOwnerId;
            throw new Error(`الكود [${cleanCode}] مستخدم بالفعل من قبل أستاذ آخر (${ownerName}). اختر كوداً مختلفاً.`);
          }
        }
      }

      // Clear any previous delete tombstone in Firestore so reused codes/teachers stay active
      await Promise.allSettled([
        deleteDoc(doc(firestore, 'system_deleted_teachers', cleanCode)),
        deleteDoc(doc(firestore, 'system_deleted_teachers', resolvedTeacherId)),
        ...(mapping.name ? [deleteDoc(doc(firestore, 'system_deleted_teachers', mapping.name.trim().toUpperCase()))] : []),
      ]);

      // Delete old teacher_codes doc when teacher renames their join code
      if (prevCode && prevCode !== cleanCode) {
        await deleteDoc(doc(firestore, 'teacher_codes', prevCode)).catch(() => {});
        await deleteDoc(doc(firestore, 'teacher_codes', prevCode.toLowerCase())).catch(() => {});
      }

      // 1. Save to central teacher_codes collection
      await setDoc(codeRef, {
        id: resolvedTeacherId,
        code: cleanCode,
        name: mapping.name,
        titleAr: mapping.titleAr || '',
        titleEn: mapping.titleEn || '',
        subjectAr: mapping.subjectAr || '',
        subjectEn: mapping.subjectEn || '',
        facultyAr: mapping.facultyAr || '',
        facultyEn: mapping.facultyEn || '',
        avatarUrl: cleanAvatar,
        profilePictureUrl: cleanAvatar,
        heroImageUrl: cleanHero,
        appIconPath: cleanIcon,
        appIconEmoji: mapping.appIconEmoji || '',
        appNameAr: mapping.appNameAr || '',
        appNameEn: mapping.appNameEn || '',
        themeColor: mapping.themeColor || '#2563eb',
        assignedThemeId: mapping.assignedThemeId || 'default',
        updatedAt: serverTimestamp(),
      }, { merge: true });

      // 2. Sync sanitized zero-PII record to public_teachers (readable publicly on signup)
      await setDoc(doc(firestore, 'public_teachers', resolvedTeacherId), {
        id: resolvedTeacherId,
        code: cleanCode,
        teacherCode: cleanCode,
        name: mapping.name,
        titleAr: mapping.titleAr || '',
        titleEn: mapping.titleEn || '',
        subject: mapping.subjectAr || mapping.subjectEn || '',
        subjectAr: mapping.subjectAr || '',
        subjectEn: mapping.subjectEn || '',
        facultyAr: mapping.facultyAr || '',
        facultyEn: mapping.facultyEn || '',
        avatarUrl: cleanAvatar,
        heroImageUrl: cleanHero,
        appIconPath: cleanIcon,
        appIconEmoji: mapping.appIconEmoji || '',
        appNameAr: mapping.appNameAr || '',
        appNameEn: mapping.appNameEn || '',
        themeColor: mapping.themeColor || '#2563eb',
        assignedThemeId: mapping.assignedThemeId || 'default',
        coursesCount: mapping.coursesCount || 0,
        studentsCount: mapping.studentsCount || 0,
        updatedAt: serverTimestamp(),
      }, { merge: true }).catch(() => {});

      // 3. Update direct teacher document if id exists (do not overwrite assistantCode)
      if (mapping.id && !mapping.id.startsWith('teacher_')) {
        const teacherRef = doc(firestore, 'teachers', mapping.id);
        await setDoc(teacherRef, {
          code: cleanCode,
          teacherCode: cleanCode,
          profilePictureUrl: cleanAvatar,
          avatarUrl: cleanAvatar,
          heroImageUrl: cleanHero,
          appNameAr: mapping.appNameAr || '',
          appNameEn: mapping.appNameEn || '',
          appIconPath: cleanIcon,
          appIconEmoji: mapping.appIconEmoji || '',
          themeColor: mapping.themeColor || '#2563eb',
          assignedThemeId: mapping.assignedThemeId || 'default',
          updatedAt: serverTimestamp(),
        }, { merge: true });
      }
    } catch (err) {
      console.error('Failed to sync teacher code mapping to Firestore:', err);
      throw err;
    }
  }

  // If teacher changed their join code, purge old code locally
  if (prevCode && prevCode !== cleanCode && typeof window !== 'undefined') {
    try {
      const current = getAdminCustomTeacherCodes();
      delete current[prevCode];
      localStorage.setItem('admin_custom_teacher_codes', JSON.stringify(current));
    } catch {}
  }

  const normalizedMapping = {
    ...mapping,
    id: resolvedTeacherId,
    code: cleanCode,
    appIconPath: cleanIcon,
    avatarUrl: cleanAvatar,
    heroImageUrl: cleanHero
  };

  saveAdminTeacherCodeMapping(normalizedMapping);
  invalidateTeachersCache(resolvedTeacherId);
}

/**
 * Retrieves deleted builtin/placeholder professor codes
 */
export function getDeletedBuiltinProfessors(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('deleted_builtin_professors');
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

/**
 * Returns active registered professors excluding any that were deleted by admin
 */
export function getActiveRegisteredProfessors(): ProfessorItem[] {
  const deletedRaw = getDeletedBuiltinProfessors();
  const deletedUpper = deletedRaw.map(d => (d || '').toUpperCase());
  return REGISTERED_PROFESSORS.filter(p => {
    const isCodeDeleted = deletedUpper.includes(p.code.toUpperCase());
    const isIdDeleted = p.id ? (deletedUpper.includes(p.id.toUpperCase()) || deletedRaw.includes(p.id)) : false;
    const isNameDeleted = deletedRaw.includes(p.name) || deletedUpper.includes(p.name.toUpperCase());
    return !isCodeDeleted && !isIdDeleted && !isNameDeleted;
  });
}

/**
 * Delete an admin teacher code mapping and mark builtin placeholder as deleted if applicable
 */
export function deleteAdminTeacherCodeMapping(codeOrIdOrName: string) {
  if (typeof window === 'undefined') return;
  try {
    const clean = (codeOrIdOrName || '').trim();
    if (!clean) return;
    const cleanUpper = clean.toUpperCase();

    // 1. Remove from dynamic custom mappings
    const current = getAdminCustomTeacherCodes();
    delete current[cleanUpper];
    delete current[clean];
    Object.keys(current).forEach(k => {
      const item = current[k];
      if (
        item.code?.toUpperCase() === cleanUpper || 
        item.id?.toUpperCase() === cleanUpper || 
        item.id === clean ||
        item.name === clean
      ) {
        delete current[k];
      }
    });
    localStorage.setItem('admin_custom_teacher_codes', JSON.stringify(current));

    // 2. Only tombstone exact builtin matches or exact IDs/codes (never broad substring match!)
    const deleted = getDeletedBuiltinProfessors();
    const toAdd = [clean, cleanUpper];

    const matchedProf = REGISTERED_PROFESSORS.find(p => 
      p.code.toUpperCase() === cleanUpper || 
      (p.id && p.id.toUpperCase() === cleanUpper) ||
      (p.id && p.id === clean) ||
      p.name === clean
    );

    if (matchedProf) {
      toAdd.push(matchedProf.code, matchedProf.code.toUpperCase());
      if (matchedProf.id) {
        toAdd.push(matchedProf.id, matchedProf.id.toUpperCase());
      }
      toAdd.push(matchedProf.name);
    }

    toAdd.forEach(item => {
      if (item && !deleted.includes(item)) {
        deleted.push(item);
      }
    });

    localStorage.setItem('deleted_builtin_professors', JSON.stringify(deleted));

    window.dispatchEvent(new Event('admin_teacher_codes_updated'));
    window.dispatchEvent(new Event('connected_professors_updated'));
  } catch (e) {
    console.error('Failed to delete admin teacher code mapping:', e);
  }
}

/**
 * Completely delete a teacher (from custom codes, builtin registry, and Firestore)
 */
export async function deleteProfessorCompletely(teacherIdOrCodeOrName: string, firestore?: any) {
  if (!teacherIdOrCodeOrName) return;
  const target = teacherIdOrCodeOrName.trim();
  const cleanUpper = target.toUpperCase();

  deleteAdminTeacherCodeMapping(target);

  if (firestore) {
    try {
      const { doc, deleteDoc, setDoc, serverTimestamp } = await import('firebase/firestore');
      
      // Delete from teacher_codes
      await deleteDoc(doc(firestore, 'teacher_codes', cleanUpper)).catch(() => {});
      await deleteDoc(doc(firestore, 'teacher_codes', target)).catch(() => {});
      
      // Delete from public_teachers, teachers, and users collections
      await deleteDoc(doc(firestore, 'public_teachers', target)).catch(() => {});
      await deleteDoc(doc(firestore, 'teachers', target)).catch(() => {});
      await deleteDoc(doc(firestore, 'users', target)).catch(() => {});
      if (cleanUpper !== target) {
        await deleteDoc(doc(firestore, 'public_teachers', cleanUpper)).catch(() => {});
        await deleteDoc(doc(firestore, 'teachers', cleanUpper)).catch(() => {});
      }

      // Record in system_deleted_teachers to prevent re-seeding
      await setDoc(doc(firestore, 'system_deleted_teachers', cleanUpper), {
        id: cleanUpper,
        target,
        deletedAt: serverTimestamp()
      }, { merge: true }).catch(() => {});
    } catch (e) {
      console.warn('Could not delete teacher from Firestore directly:', e);
    }
  }

  invalidateTeachersCache(target);

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem('teacher_accounts');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter(
            (a: any) => a?.id !== target && a?.name !== target && (a?.code || '').toUpperCase() !== cleanUpper
          );
          localStorage.setItem('teacher_accounts', JSON.stringify(filtered));
        }
      }
      localStorage.removeItem(`custom_teacher_avatar_${target}`);
      localStorage.removeItem(`custom_teacher_avatar_${cleanUpper}`);
      localStorage.removeItem(`custom_teacher_hero_${target}`);
    } catch {}
    window.dispatchEvent(new Event('admin_teacher_codes_updated'));
    window.dispatchEvent(new Event('connected_professors_updated'));
  }
}

/**
 * Asynchronously resolve professor by 2-4 letter code across local registry, public API, and Firestore
 */
export async function resolveProfessorFromCloudOrLocal(
  code: string | null | undefined, 
  firestore?: any,
  options?: { forceRefresh?: boolean }
): Promise<ProfessorItem | undefined> {
  if (!code) return undefined;
  const normalized = code.trim().toUpperCase();
  if (normalized.length < 2 || normalized.length > 4) return undefined;

  // 1. Check local memory / custom mappings (skip when forceRefresh is requested to pick up teacher profile updates)
  const localProf = findProfessorByCode(normalized);
  if (localProf && !options?.forceRefresh) return localProf;

  // 2. Query public sanitized server lookup (works before sign-in on /student-signup)
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(`/api/public/resolve-professor?code=${encodeURIComponent(normalized)}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.found && data?.professor) {
          const prof = data.professor as ProfessorItem;
          saveAdminTeacherCodeMapping(prof);
          return prof;
        }
      }
    } catch {
      // Fall through to Firestore fallbacks
    }
  }

  // 3. Check public_teachers (readable without auth) and authenticated teacher collections in Firestore
  if (firestore) {
    try {
      const { doc, getDoc, collection, query, where, getDocs } = await import('firebase/firestore');

      // 3a. Public sanitized catalog collection (readable even before sign-in)
      try {
        const [qPubTeacherCode, qPubCode] = await Promise.all([
          getDocs(query(collection(firestore, 'public_teachers'), where('teacherCode', '==', normalized))),
          getDocs(query(collection(firestore, 'public_teachers'), where('code', '==', normalized))),
        ]);
        const pubDoc = !qPubTeacherCode.empty
          ? qPubTeacherCode.docs[0]
          : !qPubCode.empty
          ? qPubCode.docs[0]
          : null;

        if (pubDoc) {
          const data = pubDoc.data() as any;
          const resolvedPfp = data.profilePictureUrl || data.avatarUrl || '';
          const prof: ProfessorItem = {
            id: data.id || pubDoc.id,
            code: normalized,
            name: data.name || 'أستاذ المادة',
            titleAr: data.titleAr || `أستاذ ${data.subjectAr || (Array.isArray(data.subjects) ? data.subjects[0] : '') || data.subject || ''}`,
            titleEn: data.titleEn || `Professor of ${data.subjectEn || (Array.isArray(data.subjects) ? data.subjects[0] : '') || data.subject || ''}`,
            subjectAr: data.subjectAr || (Array.isArray(data.subjects) ? data.subjects[0] : '') || data.subject || 'الجامعة',
            subjectEn: data.subjectEn || (Array.isArray(data.subjects) ? data.subjects[0] : '') || data.subject || 'Faculty',
            facultyAr: data.facultyAr || 'الجامعة والكلية',
            facultyEn: data.facultyEn || 'Faculty & University',
            avatarUrl: resolvedPfp,
            heroImageUrl: data.heroImageUrl || '',
            appIconPath: data.appIconPath || resolvedPfp,
            appIconEmoji: data.appIconEmoji || '⚡',
            appNameAr: data.appNameAr || `منصة ${data.name} [${normalized}]`,
            appNameEn: data.appNameEn || `${data.name} Portal [${normalized}]`,
            themeColor: data.themeColor || '#2563eb',
            coursesCount: data.coursesCount || 3,
            studentsCount: data.studentsCount || 100,
            descriptionAr: data.bio || data.descriptionAr || `البوابة الأكاديمية الرسمية لمحاضرات ${data.name}.`,
            descriptionEn: data.descriptionEn || `Official academic portal for ${data.name}.`,
            assignedThemeId: data.assignedThemeId || 'default'
          };
          saveAdminTeacherCodeMapping(prof);
          return prof;
        }
      } catch {
        // Ignore if public_teachers query fails
      }

      // 3b. Direct exact-code lookup in teacher_codes (allowed pre-auth with zero PII),
      // enriched with live public_teachers/{id} so teacher self-updates to pfp/cover always appear!
      const upperSnap = await getDoc(doc(firestore, 'teacher_codes', normalized)).catch(() => null);
      const codeSnap = upperSnap && upperSnap.exists()
        ? upperSnap
        : await getDoc(doc(firestore, 'teacher_codes', normalized.toLowerCase())).catch(() => null);

      if (codeSnap && codeSnap.exists()) {
        const data = codeSnap.data() as any;
        const resolvedTeacherId = data.id || codeSnap.id;
        let livePub: Record<string, any> | null = null;
        if (resolvedTeacherId) {
          const pubByIdSnap = await getDoc(doc(firestore, 'public_teachers', resolvedTeacherId)).catch(() => null);
          if (pubByIdSnap && pubByIdSnap.exists()) {
            livePub = pubByIdSnap.data() as any;
          }
        }
        const resolvedName = livePub?.name || data.name || 'أستاذ المادة';
        const resolvedPfp =
          livePub?.profilePictureUrl ||
          livePub?.avatarUrl ||
          data.profilePictureUrl ||
          data.avatarUrl ||
          '';
        const resolvedHero = livePub?.heroImageUrl || data.heroImageUrl || '';
        const resolvedSubAr =
          (Array.isArray(livePub?.subjects) && livePub.subjects[0]) ||
          livePub?.subjectAr ||
          data.subjectAr ||
          'الجامعة';
        const prof: ProfessorItem = {
          id: resolvedTeacherId,
          code: normalized,
          name: resolvedName,
          titleAr: data.titleAr || `أستاذ ${resolvedSubAr}`,
          titleEn: data.titleEn || `Professor of ${data.subjectEn || resolvedSubAr}`,
          subjectAr: resolvedSubAr,
          subjectEn: data.subjectEn || resolvedSubAr || 'Faculty',
          facultyAr: livePub?.facultyAr || data.facultyAr || 'الجامعة والكلية',
          facultyEn: data.facultyEn || 'Faculty & University',
          avatarUrl: resolvedPfp,
          heroImageUrl: resolvedHero,
          appIconPath: livePub?.appIconPath || data.appIconPath || resolvedPfp,
          appIconEmoji: data.appIconEmoji || '⚡',
          appNameAr: data.appNameAr || `منصة ${resolvedName} [${normalized}]`,
          appNameEn: data.appNameEn || `${resolvedName} Portal [${normalized}]`,
          themeColor: data.themeColor || '#2563eb',
          coursesCount: data.coursesCount || 3,
          studentsCount: data.studentsCount || 100,
          descriptionAr: livePub?.bio || livePub?.descriptionAr || data.descriptionAr || `البوابة الأكاديمية الرسمية لمحاضرات ${resolvedName}.`,
          descriptionEn: data.descriptionEn || `Official academic portal for ${resolvedName}.`,
          assignedThemeId: data.assignedThemeId || data.customTheme?.themeClass || 'default'
        };
        saveAdminTeacherCodeMapping(prof);
        return prof;
      }

      // 3c. Signed-in direct Firestore fallback (teachers collection)
      const { getAuth } = await import('firebase/auth');
      const isSignedInClient = Boolean(firestore?.app && getAuth(firestore.app)?.currentUser);
      if (!isSignedInClient) {
        return undefined;
      }

      // Check teachers collection by ID / code
      const directTeacherDoc = await getDoc(doc(firestore, 'teachers', normalized));
      let matchedDoc: any = directTeacherDoc.exists() ? { id: directTeacherDoc.id, data: directTeacherDoc.data() } : null;

      if (!matchedDoc) {
        const qCode = query(collection(firestore, 'teachers'), where('code', '==', normalized));
        const snap = await getDocs(qCode);
        if (!snap.empty) {
          matchedDoc = { id: snap.docs[0].id, data: snap.docs[0].data() };
        }
      }

      if (!matchedDoc) {
        const qTeacherCode = query(collection(firestore, 'teachers'), where('teacherCode', '==', normalized));
        const snap = await getDocs(qTeacherCode);
        if (!snap.empty) {
          matchedDoc = { id: snap.docs[0].id, data: snap.docs[0].data() };
        }
      }

      if (matchedDoc) {
        const tDoc = matchedDoc.data;
        const prof: ProfessorItem = {
          id: matchedDoc.id,
          code: normalized,
          name: tDoc.name || 'أستاذ المادة',
          titleAr: `أستاذ ${tDoc.subjects?.[0] || ''}`,
          titleEn: `Professor of ${tDoc.subjects?.[0] || ''}`,
          subjectAr: tDoc.subjects?.[0] || 'الجامعة',
          subjectEn: tDoc.subjects?.[0] || 'Faculty',
          facultyAr: 'الجامعة والكلية',
          facultyEn: 'Faculty & University',
          avatarUrl: tDoc.profilePictureUrl || '',
          heroImageUrl: tDoc.heroImageUrl || '',
          appIconPath: tDoc.appIconPath || '',
          appIconEmoji: tDoc.appIconEmoji || '⚡',
          appNameAr: tDoc.appNameAr || `منصة ${tDoc.name} [${normalized}]`,
          appNameEn: tDoc.appNameEn || `${tDoc.name} Portal [${normalized}]`,
          themeColor: tDoc.themeColor || '#2563eb',
          coursesCount: 3,
          studentsCount: 100,
          descriptionAr: `البوابة الأكاديمية الرسمية لمحاضرات ${tDoc.name}.`,
          descriptionEn: `Official academic portal for ${tDoc.name}.`,
          assignedThemeId: tDoc.assignedThemeId || tDoc.customTheme?.themeClass || 'default'
        };
        saveAdminTeacherCodeMapping(prof);
        return prof;
      }
    } catch (err) {
      console.error('Error resolving professor from cloud:', err);
    }
  }

  return localProf;
}

/**
 * Lookup professor by 2 to 4 letter code (case-insensitive & trimmed)
 * Checks dynamic admin assignments first, then active hardcoded registry.
 */
export function findProfessorByCode(code: string | null | undefined): ProfessorItem | undefined {
  if (!code) return undefined;
  const normalized = code.trim().toUpperCase();
  
  // 1. Check dynamic admin mappings
  const adminMappings = getAdminCustomTeacherCodes();
  if (adminMappings[normalized]) {
    return adminMappings[normalized];
  }

  // 2. Check active base registered professors (excluding deleted)
  return getActiveRegisteredProfessors().find(p => p.code.toUpperCase() === normalized);
}

function collectStoredStudentProfessorCodes(studentId?: string): string[] {
  if (typeof window === 'undefined') return [];
  const merged: string[] = [];
  const addCode = (val: unknown) => {
    if (typeof val !== 'string') return;
    const clean = val.trim().toUpperCase();
    if (clean.length >= 2 && clean.length <= 4 && !merged.includes(clean)) {
      merged.push(clean);
    }
  };
  const addCodeList = (raw: string | null) => {
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach(addCode);
      }
    } catch {}
  };
  const addFromProfile = (raw: string | null) => {
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        if (Array.isArray(parsed.connectedProfessors)) {
          parsed.connectedProfessors.forEach(addCode);
        }
        addCode(parsed.activeProfessorCode);
        addCode(parsed.professorCode);
      }
    } catch {}
  };

  if (studentId) {
    addCodeList(localStorage.getItem(`student_connected_professors_${studentId}`));
    addFromProfile(localStorage.getItem(`cached_student_profile_${studentId}`));
  }
  addCodeList(localStorage.getItem('student_connected_professors_active'));
  addFromProfile(localStorage.getItem('mol5saty_active_student_profile'));
  addCode(localStorage.getItem('active_connected_professor_code'));

  return merged;
}

/**
 * Retrieve all stored professor codes connected to the student (normalized uppercase)
 */
export function getStudentConnectedProfessorCodes(studentId?: string): string[] {
  return collectStoredStudentProfessorCodes(studentId);
}

/**
 * Merge and persist multiple professor codes for a student without overwriting existing ones
 */
export function syncStudentConnectedProfessorCodes(studentId: string, incomingCodes: string[]): string[] {
  if (typeof window === 'undefined') return [];
  const existing = collectStoredStudentProfessorCodes(studentId);
  const merged = [...existing];
  for (const raw of incomingCodes || []) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().toUpperCase();
    if (clean.length >= 2 && clean.length <= 4 && !merged.includes(clean)) {
      merged.push(clean);
    }
  }

  try {
    if (studentId) {
      localStorage.setItem(`student_connected_professors_${studentId}`, JSON.stringify(merged));
    }
    localStorage.setItem('student_connected_professors_active', JSON.stringify(merged));

    // Keep cached student profile in sync too
    const activeProfileRaw = localStorage.getItem('mol5saty_active_student_profile');
    if (activeProfileRaw) {
      try {
        const parsed = JSON.parse(activeProfileRaw);
        if (parsed && typeof parsed === 'object') {
          parsed.connectedProfessors = merged;
          localStorage.setItem('mol5saty_active_student_profile', JSON.stringify(parsed));
        }
      } catch {}
    }

    window.dispatchEvent(new Event('connected_professors_updated'));
  } catch (e) {
    console.error('Failed to sync connected professor codes:', e);
  }

  return merged;
}

/**
 * Retrieve list of professors connected to the student
 */
export function getStudentConnectedProfessors(studentId?: string): ProfessorItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const codes = collectStoredStudentProfessorCodes(studentId);
    if (codes.length === 0) {
      return [];
    }

    const seenKeys = new Set<string>();
    const mapped: ProfessorItem[] = [];
    for (const c of codes) {
      const prof = findProfessorByCode(c);
      if (!prof) continue;
      const dedupeKey = (prof.id || prof.code || c).toUpperCase();
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);
      mapped.push(prof);
    }

    return mapped;
  } catch (e) {
    console.error('Failed to get connected professors:', e);
    return [];
  }
}

/**
 * Add a professor 2 to 4 letter code to the student's connected collection (appends without removing existing teachers)
 */
export function addProfessorCodeToStudent(
  studentId: string, 
  rawCode: string
): { success: boolean; professor?: ProfessorItem; error?: string; alreadyExists?: boolean } {
  const normalized = (rawCode || '').trim().toUpperCase();
  if (!normalized || normalized.length < 2 || normalized.length > 4) {
    return { success: false, error: 'كود الدكتور يجب أن يتكون من 2 إلى 4 أحرف إنجليزية كبيرة (مثل VV أو VX أو PHYS أو MATH).' };
  }

  const professor = findProfessorByCode(normalized);
  if (!professor) {
    return { success: false, error: `كود الدكتور [ ${normalized} ] غير مسجل أو لم يتم تفعيله من لوحة الإدارة بعد.` };
  }

  if (typeof window !== 'undefined') {
    try {
      const existingAll = collectStoredStudentProfessorCodes(studentId);
      const alreadyExists = existingAll.includes(normalized);
      const updated = alreadyExists ? existingAll : [...existingAll, normalized];

      if (studentId) {
        localStorage.setItem(`student_connected_professors_${studentId}`, JSON.stringify(updated));
      }
      localStorage.setItem('student_connected_professors_active', JSON.stringify(updated));

      // Keep cached student profile synchronized so future reads include all added teachers
      const activeProfileRaw = localStorage.getItem('mol5saty_active_student_profile');
      if (activeProfileRaw) {
        try {
          const parsed = JSON.parse(activeProfileRaw);
          if (parsed && typeof parsed === 'object') {
            parsed.connectedProfessors = updated;
            localStorage.setItem('mol5saty_active_student_profile', JSON.stringify(parsed));
          }
        } catch {}
      }

      // Only auto-switch branding when connecting the student's first professor so existing teachers & theme stay intact
      if (existingAll.length === 0) {
        setActiveProfessorBranding(professor, studentId);
      }

      window.dispatchEvent(new Event('connected_professors_updated'));

      if (alreadyExists) {
        return { success: true, professor, alreadyExists: true };
      }
    } catch (e) {
      console.error('Error saving professor code locally:', e);
    }
  }

  return { success: true, professor };
}

/**
 * Sets the active professor branding (app icon + custom app name)
 */
export function setActiveProfessorBranding(professor: ProfessorItem, studentId?: string) {
  if (typeof window === 'undefined') return;
  try {
    const iconKey = studentId ? `student_app_icon_${studentId}` : 'student_app_icon_active';
    localStorage.setItem(iconKey, professor.code.toLowerCase());
    localStorage.setItem('student_app_icon_active', professor.code.toLowerCase());
    localStorage.setItem('app_active_selected_icon', professor.code.toLowerCase());
    
    // Save custom app title for PWA / Android
    localStorage.setItem('app_custom_branding_title', professor.appNameAr);
    localStorage.setItem('active_connected_professor_code', professor.code);

    // Automatically set and unlock the professor's assigned theme if configured
    const themeToSet = professor.assignedThemeId || 'default';
    localStorage.setItem('app_active_global_theme', themeToSet);
    if (studentId) {
      localStorage.setItem('student-equipped-theme-' + studentId, themeToSet);
    }

    window.dispatchEvent(new Event('app_icon_changed'));
    window.dispatchEvent(new Event('app_branding_changed'));
    window.dispatchEvent(new Event('app_theme_changed'));
  } catch (e) {
    console.error('Error setting professor branding:', e);
  }
}
