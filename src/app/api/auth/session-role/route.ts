import { NextRequest, NextResponse } from 'next/server';
import {
  verifyFirebaseRequestAuth,
  isAuthorizedAdminUser,
  resolveLibrarianAuthorization,
  verifyAdminSessionRequest,
  getSAdminPasskeyStatus,
} from '@/lib/server-security';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const fbUser = await verifyFirebaseRequestAuth(req).catch(() => null);
    const adminSession = verifyAdminSessionRequest(req);
    const passkeyStatus = await getSAdminPasskeyStatus().catch(() => ({
      envConfigured: false,
      claimedFallbackExists: false,
      needsFirstRunSetup: false,
    }));

    if (!fbUser) {
      return NextResponse.json({
        authenticated: false,
        uid: null,
        isAdmin: false,
        isLibrarian: false,
        firestoreRoleSynced: false,
        hasAdminSession: Boolean(adminSession),
        needsPasskeySetup: passkeyStatus.needsFirstRunSetup,
      });
    }

    const [isAdmin, librarianAuth] = await Promise.all([
      isAuthorizedAdminUser(fbUser).catch(() => false),
      resolveLibrarianAuthorization(fbUser).catch(() => ({ isLibrarian: false, firestoreRoleSynced: false })),
    ]);

    return NextResponse.json({
      authenticated: true,
      uid: fbUser.uid,
      isAdmin: isAdmin || Boolean(adminSession && adminSession.uid === fbUser.uid),
      isLibrarian: librarianAuth.isLibrarian,
      firestoreRoleSynced: librarianAuth.firestoreRoleSynced,
      hasAdminSession: Boolean(adminSession && adminSession.uid === fbUser.uid),
      needsPasskeySetup: passkeyStatus.needsFirstRunSetup,
    });
  } catch (error) {
    console.error('Session role resolution error:', error);
    return NextResponse.json(
      { authenticated: false, uid: null, isAdmin: false, isLibrarian: false, firestoreRoleSynced: false, hasAdminSession: false, needsPasskeySetup: false },
      { status: 200 }
    );
  }
}
