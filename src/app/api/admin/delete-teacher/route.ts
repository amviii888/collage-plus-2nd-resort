import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import {
  isAuthorizedAdminUser,
  verifyAdminSessionRequest,
  verifyFirebaseRequestAuth,
  verifyMutationOrigin,
} from '@/lib/server-security';

const TEACHER_SUBCOLLECTIONS = [
  'courses',
  'collections',
  'access_codes',
  'codes',
  'students',
  'enrollment_requests',
  'access_requests',
  'join_requests',
  'exams',
  'quizzes',
  'plans',
  'transactions',
  'attendance',
  'announcements',
  'notes',
  'assistants',
  'custom_themes',
  'videos',
];

const ROOT_COLLECTIONS_WITH_TEACHER_ID = [
  'courses',
  'collections',
  'access_codes',
  'codes',
  'enrollment_requests',
  'access_requests',
  'join_requests',
  'teacher_requests',
  'exams',
  'quizzes',
  'assistants',
  'library_themes',
  'teacher_themes',
];

async function deleteCollectionDocs(db: any, colRef: any): Promise<number> {
  let deleted = 0;
  try {
    const snap = await colRef.limit(300).get();
    if (!snap || snap.empty) return 0;
    const batch = db.batch();
    for (const d of snap.docs) {
      batch.delete(d.ref);
      deleted++;
    }
    await batch.commit();
    if (snap.size >= 300) {
      deleted += await deleteCollectionDocs(db, colRef);
    }
  } catch {}
  return deleted;
}

export async function POST(req: NextRequest) {
  try {
    if (!verifyMutationOrigin(req)) {
      return NextResponse.json({ ok: false, error: 'Forbidden origin.' }, { status: 403 });
    }

    // Require either a valid S-Admin HMAC session or a verified Firebase Admin ID token
    const adminSession = verifyAdminSessionRequest(req);
    let authorizedAdmin = Boolean(adminSession);
    if (!authorizedAdmin) {
      const fbUser = await verifyFirebaseRequestAuth(req);
      if (fbUser && (await isAuthorizedAdminUser(fbUser))) {
        authorizedAdmin = true;
      }
    }

    if (!authorizedAdmin) {
      return NextResponse.json({ ok: false, error: 'Admin authorization required.' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    let teacherId = typeof body.teacherId === 'string' ? body.teacherId.trim() : '';
    const teacherCode = typeof body.teacherCode === 'string' ? body.teacherCode.trim().toUpperCase() : '';
    const teacherEmail = typeof body.teacherEmail === 'string' ? body.teacherEmail.trim().toLowerCase() : '';

    if (!teacherId && !teacherCode && !teacherEmail) {
      return NextResponse.json({ ok: false, error: 'teacherId, teacherCode, or teacherEmail is required.' }, { status: 400 });
    }

    const adminApp = getFirebaseAdmin();
    if (!adminApp) {
      return NextResponse.json({ ok: true, cascade: 'client_only', deletedDocs: 0, authDeleted: false });
    }

    const db = adminApp.db();
    const auth = adminApp.auth();

    // If teacherId was not provided, try to discover it from teacher_codes/{teacherCode}
    if (!teacherId && teacherCode) {
      const codeSnap = await db.collection('teacher_codes').doc(teacherCode).get().catch(() => null);
      if (codeSnap?.exists && typeof codeSnap.data()?.id === 'string') {
        teacherId = codeSnap.data()!.id.trim();
      }
    }

    // Protect admin accounts from accidental deletion
    if (teacherId) {
      const adminDoc = await db.collection('admins').doc(teacherId).get().catch(() => null);
      if (adminDoc?.exists && adminDoc.data()?.active !== false) {
        return NextResponse.json({ ok: false, error: 'Cannot delete an administrator account.' }, { status: 403 });
      }
    }

    let deletedDocs = 0;
    const codesToDelete = new Set<string>();
    if (teacherCode) codesToDelete.add(teacherCode);

    // Discover any code or email stored on teachers/{teacherId}
    let discoveredEmail = teacherEmail;
    if (teacherId) {
      const tSnap = await db.collection('teachers').doc(teacherId).get().catch(() => null);
      if (tSnap?.exists) {
        const tData = tSnap.data() || {};
        const c1 = typeof tData.code === 'string' ? tData.code.trim().toUpperCase() : '';
        const c2 = typeof tData.teacherCode === 'string' ? tData.teacherCode.trim().toUpperCase() : '';
        if (c1) codesToDelete.add(c1);
        if (c2) codesToDelete.add(c2);
        if (!discoveredEmail && typeof tData.email === 'string') {
          discoveredEmail = tData.email.trim().toLowerCase();
        }
      }

      // 1. Delete all teacher subcollections (plus dynamic listCollections if supported)
      const teacherRef = db.collection('teachers').doc(teacherId);
      const discoveredSubs = new Set<string>(TEACHER_SUBCOLLECTIONS);
      try {
        if (typeof teacherRef.listCollections === 'function') {
          const cols = await teacherRef.listCollections();
          for (const c of cols) discoveredSubs.add(c.id);
        }
      } catch {}

      for (const sub of discoveredSubs) {
        deletedDocs += await deleteCollectionDocs(db, teacherRef.collection(sub));
      }

      // 2. Delete matching documents in root collections where teacherId == id
      const rootCols = [...ROOT_COLLECTIONS_WITH_TEACHER_ID, 'featuredCourses'];
      for (const colName of rootCols) {
        try {
          const snap = await db.collection(colName).where('teacherId', '==', teacherId).limit(300).get();
          if (!snap.empty) {
            const batch = db.batch();
            snap.docs.forEach((d: any) => {
              batch.delete(d.ref);
              deletedDocs++;
            });
            await batch.commit();
          }
        } catch {}
      }

      // 3. Delete any teacher_codes pointing to this teacherId
      try {
        const tcSnap = await db.collection('teacher_codes').where('id', '==', teacherId).get();
        if (!tcSnap.empty) {
          const batch = db.batch();
          tcSnap.docs.forEach((d: any) => {
            codesToDelete.add(d.id.toUpperCase());
            batch.delete(d.ref);
            deletedDocs++;
          });
          await batch.commit();
        }
      } catch {}

      // 4. Delete primary teacher, public_teachers, and users records
      await Promise.allSettled([
        db.collection('teachers').doc(teacherId).delete(),
        db.collection('public_teachers').doc(teacherId).delete(),
        db.collection('users').doc(teacherId).delete(),
      ]);
      deletedDocs += 3;
    }

    // 5. Delete all discovered teacher_codes documents
    for (const code of codesToDelete) {
      await Promise.allSettled([
        db.collection('teacher_codes').doc(code).delete(),
        db.collection('teacher_codes').doc(code.toLowerCase()).delete(),
      ]);
      deletedDocs++;
    }

    // 6. Delete Firebase Auth account so deleted teacher can never sign back in and email can be reused cleanly
    let authDeleted = false;
    if (teacherId && !teacherId.startsWith('teacher_')) {
      try {
        await auth.deleteUser(teacherId);
        authDeleted = true;
      } catch {
        // Fallback to email lookup below
      }
    }
    if (!authDeleted && discoveredEmail) {
      try {
        const rec = await auth.getUserByEmail(discoveredEmail);
        if (rec?.uid) {
          const admSnap = await db.collection('admins').doc(rec.uid).get().catch(() => null);
          if (!admSnap?.exists) {
            await auth.deleteUser(rec.uid);
            authDeleted = true;
          }
        }
      } catch {}
    }

    return NextResponse.json({
      ok: true,
      deletedDocs,
      authDeleted,
      deletedCodes: Array.from(codesToDelete),
    });
  } catch (error) {
    console.error('[API] Admin delete-teacher cascade error:', error);
    return NextResponse.json(
      { ok: false, error: 'Failed to delete teacher data.' },
      { status: 500 }
    );
  }
}
