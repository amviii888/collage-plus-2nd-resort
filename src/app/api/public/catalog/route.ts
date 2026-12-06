import { NextResponse } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { getHiddenStaffIdentifiers } from '@/lib/server-security';
import { REGISTERED_PROFESSORS } from '@/lib/professors-registry';

export interface PublicTeacherCatalogItem {
  id: string;
  teacherCode: string;
  name: string;
  title?: string;
  subject?: string;
  specialty?: string;
  university?: string;
  avatarUrl?: string;
  appIconPath?: string;
  themeColor?: string;
  gradesTaught?: string[];
  averageRating?: number;
  coursesCount: number;
  studentsCount: number;
}

/**
 * Public sanitized teacher & course catalog.
 * Exposes ONLY public display metadata and aggregate counts.
 * Explicitly strips email, phoneNumber, password, assistantCode, and all PII,
 * and excludes special staff (Admin & Librarian) accounts.
 */
export async function GET() {
  try {
    const adminApp = getFirebaseAdmin();
    if (!adminApp) {
      const fallback: PublicTeacherCatalogItem[] = REGISTERED_PROFESSORS.map((p) => ({
        id: p.id || p.code,
        teacherCode: p.code,
        name: p.name,
        title: p.titleEn || p.titleAr,
        subject: p.subjectEn || p.subjectAr,
        university: p.facultyEn || p.facultyAr,
        avatarUrl: p.avatarUrl,
        appIconPath: p.appIconPath,
        themeColor: p.themeColor,
        coursesCount: p.coursesCount || 0,
        studentsCount: p.studentsCount || 0,
      }));
      return NextResponse.json({ teachers: fallback }, {
        headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120' },
      });
    }

    const db = adminApp.db();
    const [teachersSnap, codesSnap, hiddenStaff] = await Promise.all([
      db.collection('teachers').limit(200).get(),
      db.collection('teacher_codes').limit(200).get().catch(() => null),
      getHiddenStaffIdentifiers(),
    ]);

    const codeByTeacherId = new Map<string, string>();
    const codeByName = new Map<string, string>();
    if (codesSnap) {
      for (const cDoc of codesSnap.docs) {
        const cData = cDoc.data() || {};
        const cCode = String(cData.code || cDoc.id || '').trim().toUpperCase();
        if (!cCode) continue;
        if (typeof cData.id === 'string' && cData.id.trim()) {
          codeByTeacherId.set(cData.id.trim(), cCode);
        }
        if (typeof cData.name === 'string' && cData.name.trim()) {
          codeByName.set(cData.name.trim(), cCode);
        }
      }
    }

    const hiddenEmails = new Set(hiddenStaff.emails.map((e) => e.toLowerCase()));
    const hiddenUids = new Set(hiddenStaff.uids);

    const visibleDocs = teachersSnap.docs.filter((docSnap) => {
      const d = docSnap.data();
      const email = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
      const role = typeof d.role === 'string' ? d.role.trim().toLowerCase() : '';
      if (hiddenUids.has(docSnap.id)) return false;
      if (email && hiddenEmails.has(email)) return false;
      if (role === 'admin' || role === 's admin' || role === 'super admin' || role === 'librarian') return false;
      return true;
    });

    const items: PublicTeacherCatalogItem[] = await Promise.all(
      visibleDocs.map(async (docSnap) => {
        const d = docSnap.data();
        let coursesCount = typeof d.coursesCount === 'number' ? d.coursesCount : 0;

        if (!coursesCount) {
          try {
            const countSnap = await docSnap.ref.collection('courses').count().get();
            coursesCount = countSnap.data().count;
          } catch {
            coursesCount = 0;
          }
        }

        const studentsCount =
          typeof d.studentsCount === 'number'
            ? d.studentsCount
            : typeof d.studentCount === 'number'
              ? d.studentCount
              : 0;

        const name = String(d.name || d.displayName || '').trim();
        const resolvedCode = String(
          d.teacherCode ||
            d.code ||
            codeByTeacherId.get(docSnap.id) ||
            (name ? codeByName.get(name) : '') ||
            ''
        ).trim();

        return {
          id: docSnap.id,
          teacherCode: resolvedCode,
          name,
          title: typeof d.title === 'string' ? d.title : undefined,
          subject:
            typeof d.subject === 'string'
              ? d.subject
              : Array.isArray(d.subjects) && d.subjects.length > 0
                ? String(d.subjects[0])
                : undefined,
          specialty: typeof d.specialty === 'string' ? d.specialty : undefined,
          university: typeof d.university === 'string' ? d.university : undefined,
          avatarUrl:
            typeof d.avatarUrl === 'string' && d.avatarUrl
              ? d.avatarUrl
              : typeof d.profilePictureUrl === 'string' && d.profilePictureUrl
                ? d.profilePictureUrl
                : undefined,
          appIconPath: typeof d.appIconPath === 'string' ? d.appIconPath : undefined,
          themeColor: typeof d.themeColor === 'string' ? d.themeColor : undefined,
          gradesTaught: Array.isArray(d.gradesTaught) ? d.gradesTaught.map(String) : undefined,
          averageRating: typeof d.averageRating === 'number' ? d.averageRating : undefined,
          coursesCount,
          studentsCount,
        };
      })
    );

    return NextResponse.json(
      { teachers: items },
      { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120' } }
    );
  } catch (error) {
    console.error('Public catalog fetch error:', error);
    return NextResponse.json({ teachers: [] }, { status: 200 });
  }
}
