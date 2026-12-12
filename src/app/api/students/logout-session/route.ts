import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { verifyFirebaseRequestAuth } from '@/lib/server-security';

export async function POST(req: NextRequest) {
  try {
    const verifiedUser = await verifyFirebaseRequestAuth(req);
    if (!verifiedUser || !verifiedUser.uid) {
      return NextResponse.json(
        { ok: false, error: 'Authentication required to clear active session.' },
        { status: 401 }
      );
    }

    const adminApp = getFirebaseAdmin();
    if (!adminApp) {
      return NextResponse.json({ ok: true, cleared: false, reason: 'admin_unavailable' });
    }

    const db = adminApp.db();
    const uid = verifiedUser.uid;
    const clearPayload = {
      activeSessionId: null,
      activeSessionDevice: null,
      activeSessionTime: null,
      lastLogoutAt: new Date().toISOString(),
    };

    const studentRef = db.collection('students').doc(uid);
    const userRef = db.collection('users').doc(uid);

    await Promise.allSettled([
      studentRef.get().then((snap) => (snap.exists ? studentRef.set(clearPayload, { merge: true }) : undefined)),
      userRef.get().then((snap) => (snap.exists ? userRef.set(clearPayload, { merge: true }) : undefined)),
    ]);

    return NextResponse.json({ ok: true, cleared: true, uid });
  } catch (error) {
    console.error('[API] Student logout-session error:', error);
    return NextResponse.json({ ok: false, error: 'Failed to clear active session.' }, { status: 500 });
  }
}
