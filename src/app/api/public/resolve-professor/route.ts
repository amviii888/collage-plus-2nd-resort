import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { getHiddenStaffIdentifiers } from '@/lib/server-security';
import { ProfessorItem } from '@/lib/professors-registry';

function buildSanitizedProfessor(
  code: string,
  id: string,
  codeData: Record<string, any> | null,
  teacherData: Record<string, any> | null
): ProfessorItem {
  const name = String(
    teacherData?.name || teacherData?.displayName || codeData?.name || 'أستاذ المادة'
  ).trim();
  const subjectAr = String(
    (Array.isArray(teacherData?.subjects) && teacherData.subjects[0] ? teacherData.subjects[0] : '') ||
      codeData?.subjectAr ||
      teacherData?.subject ||
      'الجامعة'
  ).trim();
  const subjectEn = String(
    codeData?.subjectEn ||
      (Array.isArray(teacherData?.subjects) && teacherData.subjects[0] ? teacherData.subjects[0] : '') ||
      teacherData?.subject ||
      'Faculty'
  ).trim();
  const avatarUrl = String(
    teacherData?.profilePictureUrl ||
      teacherData?.avatarUrl ||
      codeData?.avatarUrl ||
      codeData?.profilePictureUrl ||
      ''
  ).trim();
  const heroImageUrl = String(
    teacherData?.heroImageUrl ||
      codeData?.heroImageUrl ||
      ''
  ).trim();
  const appIconPath = String(
    teacherData?.appIconPath ||
      teacherData?.profilePictureUrl ||
      codeData?.appIconPath ||
      avatarUrl ||
      ''
  ).trim();

  return {
    id,
    code,
    name,
    titleAr: String(codeData?.titleAr || `أستاذ ${subjectAr}`).trim(),
    titleEn: String(codeData?.titleEn || `Professor of ${subjectEn}`).trim(),
    subjectAr,
    subjectEn,
    facultyAr: String(teacherData?.facultyAr || codeData?.facultyAr || 'الجامعة والكلية').trim(),
    facultyEn: String(teacherData?.facultyEn || codeData?.facultyEn || 'Faculty & University').trim(),
    avatarUrl,
    heroImageUrl,
    appIconPath,
    appIconEmoji: String(teacherData?.appIconEmoji || codeData?.appIconEmoji || '⚡'),
    appNameAr: String(teacherData?.appNameAr || codeData?.appNameAr || `منصة ${name} [${code}]`),
    appNameEn: String(teacherData?.appNameEn || codeData?.appNameEn || `${name} Portal [${code}]`),
    themeColor: String(teacherData?.themeColor || codeData?.themeColor || '#2563eb'),
    coursesCount: Number(codeData?.coursesCount ?? teacherData?.coursesCount ?? 3),
    studentsCount: Number(codeData?.studentsCount ?? teacherData?.studentsCount ?? 100),
    descriptionAr: String(
      teacherData?.bio || codeData?.descriptionAr || `البوابة الأكاديمية الرسمية لمحاضرات ${name}.`
    ),
    descriptionEn: String(
      codeData?.descriptionEn || `Official academic portal for ${name}.`
    ),
    assignedThemeId: String(
      teacherData?.assignedThemeId ||
        teacherData?.customTheme?.themeClass ||
        codeData?.assignedThemeId ||
        codeData?.customTheme?.themeClass ||
        'default'
    ),
  };
}

export async function GET(req: NextRequest) {
  try {
    const rawCode = req.nextUrl.searchParams.get('code') || '';
    const normalized = rawCode.trim().toUpperCase();

    if (!/^[A-Z0-9]{2,4}$/.test(normalized)) {
      return NextResponse.json({ found: false, professor: null }, { status: 400 });
    }

    const adminApp = getFirebaseAdmin();
    if (!adminApp) {
      return NextResponse.json(
        { found: false, professor: null },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const db = adminApp.db();
    const hiddenStaff = await getHiddenStaffIdentifiers();
    const hiddenUids = new Set(hiddenStaff.uids);
    const hiddenEmails = new Set(hiddenStaff.emails.map((e) => e.toLowerCase()));

    const isHiddenTeacher = (id: string, data: Record<string, any> | null) => {
      if (!data) return false;
      if (hiddenUids.has(id)) return true;
      const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
      const role = typeof data.role === 'string' ? data.role.trim().toLowerCase() : '';
      if (email && hiddenEmails.has(email)) return true;
      if (role === 'admin' || role === 's admin' || role === 'super admin' || role === 'librarian') {
        return true;
      }
      return false;
    };

    // 1. Check central teacher_codes/{code}
    const codeSnap = await db.collection('teacher_codes').doc(normalized).get();
    let codeData: Record<string, any> | null = codeSnap.exists ? (codeSnap.data() as any) : null;
    let resolvedId = String(codeData?.id || '').trim();

    // Also try case-insensitive match inside teacher_codes if exact doc wasn't found
    if (!codeData) {
      const allCodesSnap = await db.collection('teacher_codes').limit(200).get();
      for (const d of allCodesSnap.docs) {
        const dt = d.data() || {};
        const c = String(dt.code || d.id || '').trim().toUpperCase();
        if (c === normalized) {
          codeData = dt;
          resolvedId = String(dt.id || d.id).trim();
          break;
        }
      }
    }

    let teacherData: Record<string, any> | null = null;
    if (resolvedId) {
      const tSnap = await db.collection('teachers').doc(resolvedId).get();
      if (tSnap.exists) {
        teacherData = tSnap.data() as any;
      }
    }

    // 2. Fallback: look up directly in teachers collection
    if (!teacherData && !codeData) {
      const teachersSnap = await db.collection('teachers').limit(250).get();
      for (const d of teachersSnap.docs) {
        const dt = d.data() || {};
        const candidates = [dt.code, dt.teacherCode, d.id]
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim().toUpperCase());
        if (candidates.includes(normalized)) {
          resolvedId = d.id;
          teacherData = dt;
          break;
        }
      }
    }

    // 3. Fallback: check public_teachers
    if (!teacherData && !codeData) {
      const pubSnap = await db.collection('public_teachers').limit(250).get();
      for (const d of pubSnap.docs) {
        const dt = d.data() || {};
        const candidates = [dt.teacherCode, dt.code, d.id]
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim().toUpperCase());
        if (candidates.includes(normalized)) {
          resolvedId = String(dt.id || d.id);
          codeData = dt;
          break;
        }
      }
    }

    if (!codeData && !teacherData) {
      return NextResponse.json(
        { found: false, professor: null },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const finalId = resolvedId || `teacher_${normalized.toLowerCase()}`;
    if (isHiddenTeacher(finalId, teacherData || codeData)) {
      return NextResponse.json(
        { found: false, professor: null },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const professor = buildSanitizedProfessor(normalized, finalId, codeData, teacherData);
    return NextResponse.json(
      { found: true, professor },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Resolve professor API error:', error);
    return NextResponse.json(
      { found: false, professor: null },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
