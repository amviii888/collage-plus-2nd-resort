import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import firebaseAppletConfig from '../../firebase-applet-config.json';

// Ephemeral in-memory signing secret fallback (never persisted to disk)
const EPHEMERAL_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

// Ephemeral in-memory first-run S-Admin passkey hash fallback (when DB/env unavailable in preview)
let memoryClaimedPasskeyHash: string | null = null;

export const ADMIN_COOKIE_NAME = 'mol5saty_admin_token';

function stripEnvQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function getSigningSecret(): string {
  const configured = stripEnvQuotes(process.env.SESSION_SIGNING_SECRET || '');
  if (configured.length >= 16) {
    return configured;
  }
  // Derive a consistent server-only HMAC key across serverless instances from existing server secrets
  const serverSeed = [
    process.env.FIREBASE_PRIVATE_KEY,
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY,
    process.env.S_ADMIN_PASSKEYS,
    process.env.S_ADMIN_PASSKEY,
    process.env.BUNNY_STREAM_API_KEY,
    process.env.BUNNY_STREAM_TOKEN_KEY,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join('|');
  if (serverSeed) {
    return crypto.createHash('sha256').update(`mol5saty-session-hmac-v1:${serverSeed}`).digest('hex');
  }
  return EPHEMERAL_SIGNING_SECRET;
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Compare against dummy buffer to minimize timing delta
    crypto.timingSafeEqual(bufA, bufA);
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashPasskeyScrypt(passkey: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passkey, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasskeyScrypt(passkey: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedHex = crypto.scryptSync(passkey, salt, 64).toString('hex');
  return timingSafeStringEqual(derivedHex, expectedHex);
}

export function signHmacToken(payload: Record<string, unknown>, ttlSeconds: number): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyHmacToken<T = Record<string, unknown>>(token: string | null | undefined): (T & { exp: number }) | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return null;

  try {
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!decoded || typeof decoded.exp !== 'number') return null;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded as T & { exp: number };
  } catch {
    return null;
  }
}

/**
 * Normalizes Egyptian and international phone numbers to a canonical digit form
 * so formatting differences (+20 vs 0020 vs 0 vs spaces/dashes) compare accurately.
 */
export function normalizePhoneNumber(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  // Strip WhatsApp JID domains (@s.whatsapp.net, @c.us, @lid) and multi-device suffixes (:14)
  const stripped = raw.split('@')[0].split(':')[0];
  let digits = stripped.replace(/\D/g, '');
  if (!digits) return '';

  // Strip leading 00 international prefix
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Normalize Egyptian numbers: 20010... -> 2010..., 010... -> 2010...
  if (digits.startsWith('200') && digits.length === 13) {
    digits = '20' + digits.slice(3);
  } else if (digits.startsWith('01') && digits.length === 11) {
    digits = '20' + digits.slice(1);
  } else if (digits.startsWith('1') && digits.length === 10) {
    digits = '20' + digits;
  }
  return digits;
}

/**
 * Returns a privacy-safe masked phone hint (e.g., "010****424") so attackers
 * cannot harvest phone numbers by probing student codes.
 */
export function maskPhoneNumber(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '••••••••••';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 6) return '••••••';
  const local = digits.startsWith('20') && digits.length === 12 ? '0' + digits.slice(2) : digits;
  const prefix = local.slice(0, 3);
  const suffix = local.slice(-3);
  return `${prefix}****${suffix}`;
}

export function getConfiguredAdminEmails(): string[] {
  const raw = stripEnvQuotes(process.env.ADMIN_EMAILS || '');
  return raw
    .split(',')
    .map((e) => stripEnvQuotes(e).toLowerCase())
    .filter(Boolean);
}

export function getConfiguredLibrarianEmails(): string[] {
  const raw = [
    process.env.LIBRARIAN_EMAILS || '',
    process.env.LIBRARIAN_EMAIL || '',
  ]
    .map((v) => stripEnvQuotes(v))
    .filter(Boolean)
    .join(',');
  return raw
    .split(/[\s,;]+/)
    .map((e) => stripEnvQuotes(e).toLowerCase())
    .filter(Boolean);
}

export function getConfiguredSAdminPasskeys(): string[] {
  const raw =
    process.env.S_ADMIN_PASSKEYS ||
    process.env.S_ADMIN_PASSKEY ||
    process.env.ADMIN_PASSKEYS ||
    process.env.ADMIN_PASSKEY ||
    '';
  const cleanedRaw = stripEnvQuotes(raw);
  return cleanedRaw
    .split(',')
    .map((k) => stripEnvQuotes(k))
    .filter(Boolean);
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  claims?: Record<string, any>;
  idToken?: string;
}

const GOOGLE_CERT_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const safePromise = promise.catch(() => fallback);
  const timeoutPromise = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([safePromise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function getAllowedFirebaseProjectIds(): string[] {
  const ids = new Set<string>();
  const envId = stripEnvQuotes(process.env.FIREBASE_PROJECT_ID || '');
  const pubId = stripEnvQuotes(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '');
  const cfgId = stripEnvQuotes((firebaseAppletConfig as any)?.projectId || '');
  if (envId) ids.add(envId);
  if (pubId) ids.add(pubId);
  if (cfgId) ids.add(cfgId);
  if (ids.size === 0) ids.add('collageplus-87d4b');
  return Array.from(ids);
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (!forceRefresh && cachedGoogleCerts && cachedGoogleCerts.expiresAt > now) {
    return cachedGoogleCerts.certs;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(GOOGLE_CERT_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) return cachedGoogleCerts?.certs || null;
    const certs = (await res.json()) as Record<string, string>;
    if (!certs || typeof certs !== 'object') return cachedGoogleCerts?.certs || null;

    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;

    cachedGoogleCerts = {
      certs,
      expiresAt: now + maxAgeSec * 1000,
    };
    return certs;
  } catch {
    return cachedGoogleCerts?.certs || null;
  }
}

/**
 * Cryptographically verifies a Firebase ID token using Node.js native crypto
 * and Google's official x509 public signing certificates.
 * Zero dependency on firebase-admin/jwks-rsa/jose, so it works reliably on every Node/Vercel runtime.
 */
async function verifyFirebaseIdTokenNative(idToken: string, allowedProjectIds: string[]): Promise<Record<string, any> | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  let header: any;
  let payload: any;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload !== 'object') return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) return null;
  const matchedProjectId = allowedProjectIds.find(
    (pid) => payload.aud === pid && payload.iss === `https://securetoken.google.com/${pid}`
  );
  if (!matchedProjectId) return null;
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) return null;

  let certs = await fetchGooglePublicCerts(false);
  let certPem = certs?.[header.kid];
  if (!certPem) {
    certs = await fetchGooglePublicCerts(true);
    certPem = certs?.[header.kid];
  }
  if (!certPem) return null;

  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const valid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
    if (!valid) return null;
  } catch {
    return null;
  }

  return {
    ...payload,
    uid: payload.sub,
  };
}

/**
 * Verifies a Firebase ID token from `Authorization: Bearer <token>`.
 * Uses native RS256 verification against Google's official public certificates first
 * (works on any Node/Vercel runtime without IAM credentials or firebase-admin ESM issues),
 * falling back to Firebase Admin SDK if available.
 */
export async function verifyFirebaseRequestAuth(req: NextRequest): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  try {
    const allowedProjectIds = getAllowedFirebaseProjectIds();
    let decoded: any = await verifyFirebaseIdTokenNative(idToken, allowedProjectIds);

    if (!decoded) {
      const adminInstance = getFirebaseAdmin();
      if (adminInstance) {
        try {
          decoded = await withTimeout(adminInstance.auth().verifyIdToken(idToken), 4500, null);
        } catch {
          decoded = null;
        }
      }
    }

    if (!decoded || !decoded.uid) return null;

    // Reject anonymous Firebase tokens across all protected server endpoints
    if (decoded.firebase?.sign_in_provider === 'anonymous') {
      return null;
    }

    return {
      uid: decoded.uid,
      email: (decoded.email || '').toLowerCase().trim(),
      emailVerified: Boolean(decoded.email_verified),
      claims: decoded,
      idToken,
    };
  } catch {
    return null;
  }
}

export async function ensureFirestoreAdminRole(user: VerifiedFirebaseUser): Promise<void> {
  try {
    const adminApp = getFirebaseAdmin();
    if (!adminApp) return;
    await withTimeout(
      adminApp.db().collection('admins').doc(user.uid).set(
        {
          uid: user.uid,
          email: user.email,
          role: 'S Admin',
          active: true,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      ),
      1500,
      undefined
    );
  } catch {
    // Non-blocking sync when Admin SDK or Firestore is unavailable
  }
}

export async function ensureFirestoreLibrarianRole(user: VerifiedFirebaseUser): Promise<boolean> {
  try {
    const adminApp = getFirebaseAdmin();
    if (!adminApp) return false;
    const db = adminApp.db();
    const now = new Date().toISOString();
    const synced = await withTimeout(
      Promise.all([
        db.collection('users').doc(user.uid).set(
          {
            uid: user.uid,
            email: user.email,
            role: 'librarian',
            updatedAt: now,
          },
          { merge: true }
        ),
        db.collection('librarians').doc(user.uid).set(
          {
            uid: user.uid,
            email: user.email,
            active: true,
            updatedAt: now,
          },
          { merge: true }
        ),
      ]).then(() => true),
      2500,
      false
    );
    return synced;
  } catch {
    return false;
  }
}

export async function isAuthorizedAdminUser(user: VerifiedFirebaseUser | null): Promise<boolean> {
  if (!user) return false;
  const userEmail = (user.email || '').toLowerCase().trim();

  // Explicit custom claims check from verified Firebase ID token
  if (
    user.claims?.admin === true ||
    user.claims?.role === 'admin' ||
    user.claims?.role === 'S Admin' ||
    user.claims?.role === 'super admin'
  ) {
    ensureFirestoreAdminRole(user).catch(() => {});
    return true;
  }

  // Known hardcoded Super Admin accounts
  const knownAdmins = [
    'bodylion2009@gmail.com',
    'eagle07amviii8$apfa4017@gmail.com',
    'eagle07amviii8@gmail.com',
  ];
  if (
    knownAdmins.includes(userEmail) ||
    (userEmail.startsWith('eagle07amviii8') && userEmail.endsWith('@gmail.com'))
  ) {
    ensureFirestoreAdminRole(user).catch(() => {});
    return true;
  }

  const configuredEmails = getConfiguredAdminEmails();
  if (userEmail && configuredEmails.includes(userEmail)) {
    ensureFirestoreAdminRole(user).catch(() => {});
    return true;
  }

  // Also check trusted Firestore admins/{uid} collection via Admin SDK with 1500ms timeout
  try {
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const adminDoc: any = await withTimeout(
        adminApp.db().collection('admins').doc(user.uid).get(),
        1500,
        null
      );
      if (adminDoc && adminDoc.exists && adminDoc.data()?.active !== false) {
        return true;
      }
    }
  } catch {
    // Fall through if Admin DB is not configured or times out
  }
  return false;
}

function matchesConfiguredLibrarianEmail(userEmail: string, configuredEntries: string[]): boolean {
  if (!userEmail || configuredEntries.length === 0) return false;
  const cleanEmail = userEmail.toLowerCase().trim();
  if (isStudentAccountEmail(cleanEmail)) return false;

  for (const entry of configuredEntries) {
    if (!entry) continue;
    if (entry.includes('@')) {
      if (cleanEmail === entry) return true;
    } else {
      // Support env entries configured without domain suffix for standard accounts
      if (
        cleanEmail === `${entry}@mol5saty.com` ||
        cleanEmail === `${entry}@gmail.com` ||
        cleanEmail === `${entry}@library.com`
      ) {
        return true;
      }
    }
  }
  return false;
}

export async function resolveLibrarianAuthorization(
  user: VerifiedFirebaseUser | null
): Promise<{ isLibrarian: boolean; firestoreRoleSynced: boolean }> {
  if (!user) return { isLibrarian: false, firestoreRoleSynced: false };

  const userEmail = (user.email || '').toLowerCase().trim();
  const claimRole = typeof user.claims?.role === 'string' ? user.claims.role.toLowerCase().trim() : '';
  const hasLibrarianClaim = user.claims?.librarian === true || claimRole === 'librarian';
  const configuredEmails = getConfiguredLibrarianEmails();
  const matchesEnv = matchesConfiguredLibrarianEmail(userEmail, configuredEmails);

  if (hasLibrarianClaim || matchesEnv) {
    const syncedViaAdmin = await ensureFirestoreLibrarianRole(user);
    if (syncedViaAdmin) {
      return { isLibrarian: true, firestoreRoleSynced: true };
    }
    // Check via caller's token whether Firestore already has librarian role
    if (user.idToken) {
      const [userRest, libRest] = await Promise.all([
        fetchFirestoreDocRest('users', user.uid, user.idToken),
        fetchFirestoreDocRest('librarians', user.uid, user.idToken),
      ]);
      const restRole = typeof userRest?.data?.role === 'string' ? userRest.data.role.toLowerCase().trim() : '';
      if (restRole === 'librarian' || libRest?.exists) {
        return { isLibrarian: true, firestoreRoleSynced: true };
      }
    }
    return { isLibrarian: true, firestoreRoleSynced: false };
  }

  // Check Firestore via Admin SDK when available
  try {
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const db = adminApp.db();
      const [userDoc, libDoc]: any[] = await withTimeout(
        Promise.all([
          db.collection('users').doc(user.uid).get().catch(() => null),
          db.collection('librarians').doc(user.uid).get().catch(() => null),
        ]),
        2000,
        [null, null]
      );
      const docRole = typeof userDoc?.data?.()?.role === 'string' ? userDoc.data()!.role.toLowerCase().trim() : '';
      if (docRole === 'librarian' || (libDoc?.exists && libDoc.data()?.active !== false)) {
        return { isLibrarian: true, firestoreRoleSynced: true };
      }
    }
  } catch {}

  // Fallback using caller's verified Firebase ID token against Firestore REST API
  if (user.idToken) {
    const [userRest, libRest] = await Promise.all([
      fetchFirestoreDocRest('users', user.uid, user.idToken),
      fetchFirestoreDocRest('librarians', user.uid, user.idToken),
    ]);
    const restRole = typeof userRest?.data?.role === 'string' ? userRest.data.role.toLowerCase().trim() : '';
    if (restRole === 'librarian' || libRest?.exists) {
      return { isLibrarian: true, firestoreRoleSynced: true };
    }
  }

  return { isLibrarian: false, firestoreRoleSynced: false };
}

export async function isAuthorizedLibrarianUser(user: VerifiedFirebaseUser | null): Promise<boolean> {
  const result = await resolveLibrarianAuthorization(user);
  return result.isLibrarian;
}

function isStudentAccountEmail(email?: string | null): boolean {
  if (!email) return false;
  const clean = email.toLowerCase().trim();
  return (
    clean.endsWith('@mol5saty.student') ||
    clean.endsWith('@mola5saty.student') ||
    clean.endsWith('@universe.student')
  );
}

async function fetchFirestoreDocRest(
  collectionName: string,
  docId: string,
  idToken?: string
): Promise<{ exists: boolean; data: Record<string, any> | null } | null> {
  if (!idToken || !docId) return null;
  const projectId =
    stripEnvQuotes(process.env.FIREBASE_PROJECT_ID || '') ||
    stripEnvQuotes(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '') ||
    stripEnvQuotes((firebaseAppletConfig as any)?.projectId || '');
  if (!projectId) return null;

  const databaseId = stripEnvQuotes((firebaseAppletConfig as any)?.firestoreDatabaseId || '') || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));

    if (res.status === 404) {
      return { exists: false, data: null };
    }
    if (!res.ok) {
      return null;
    }
    const json = await res.json().catch(() => null);
    const fields = json?.fields || {};
    const parsed: Record<string, any> = {};
    for (const [k, v] of Object.entries<any>(fields)) {
      if (v && typeof v === 'object') {
        if ('stringValue' in v) parsed[k] = v.stringValue;
        else if ('booleanValue' in v) parsed[k] = v.booleanValue;
        else if ('integerValue' in v) parsed[k] = Number(v.integerValue);
      }
    }
    return { exists: true, data: parsed };
  } catch {
    return null;
  }
}

export async function isAuthorizedTeacherUser(
  user: VerifiedFirebaseUser | null,
  options?: { teacherIdHint?: string }
): Promise<boolean> {
  if (!user) return false;
  if (await isAuthorizedAdminUser(user)) return true;

  const claimRole = typeof user.claims?.role === 'string' ? user.claims.role.toLowerCase().trim() : '';
  if (
    user.claims?.teacher === true ||
    claimRole === 'teacher' ||
    claimRole === 'assistant' ||
    claimRole === 'admin' ||
    claimRole === 's admin' ||
    claimRole === 'super admin'
  ) {
    return true;
  }

  const teacherHint = (options?.teacherIdHint || '').trim();
  const nonStudentEmail = Boolean(user.email && !isStudentAccountEmail(user.email));
  let definitelyStudent = isStudentAccountEmail(user.email);

  // 1. Check via Firebase Admin SDK when credentials are present
  try {
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const db = adminApp.db();
      const [teacherDoc, userDoc, pubTeacherDoc, studentDoc] = await withTimeout(
        Promise.all([
          db.collection('teachers').doc(user.uid).get().catch(() => null),
          db.collection('users').doc(user.uid).get().catch(() => null),
          db.collection('public_teachers').doc(user.uid).get().catch(() => null),
          db.collection('students').doc(user.uid).get().catch(() => null),
        ]),
        2500,
        [null, null, null, null] as any[]
      );

      if (teacherDoc?.exists || pubTeacherDoc?.exists) return true;
      const uRole = typeof userDoc?.data?.()?.role === 'string' ? userDoc.data()!.role.toLowerCase().trim() : '';
      if (['teacher', 'assistant', 'admin', 's admin', 'super admin'].includes(uRole)) return true;
      if (uRole === 'student' || studentDoc?.exists) {
        definitelyStudent = true;
      }

      if (!definitelyStudent && user.email) {
        const [tByEmail, asstByEmail] = await withTimeout(
          Promise.all([
            db.collection('teachers').where('email', '==', user.email).limit(1).get().catch(() => null),
            db.collection('assistants').where('email', '==', user.email).limit(1).get().catch(() => null),
          ]),
          2000,
          [null, null] as any[]
        );
        if ((tByEmail && !tByEmail.empty) || (asstByEmail && !asstByEmail.empty)) {
          return true;
        }
      }

      if (!definitelyStudent && teacherHint) {
        const hintDoc = await withTimeout(
          db.collection('public_teachers').doc(teacherHint).get().catch(() => null),
          1500,
          null
        );
        if (hintDoc?.exists && nonStudentEmail) return true;
      }
    }
  } catch {
    // Fall through to Firestore REST check below
  }

  // 2. Production fallback using the caller's own verified ID token against Firestore REST API
  if (user.idToken) {
    const [teacherRest, userRest, pubRest, studentRest] = await Promise.all([
      fetchFirestoreDocRest('teachers', user.uid, user.idToken),
      fetchFirestoreDocRest('users', user.uid, user.idToken),
      fetchFirestoreDocRest('public_teachers', user.uid, user.idToken),
      fetchFirestoreDocRest('students', user.uid, user.idToken),
    ]);

    if (teacherRest?.exists || pubRest?.exists) return true;
    const restRole = typeof userRest?.data?.role === 'string' ? userRest.data.role.toLowerCase().trim() : '';
    if (['teacher', 'assistant', 'admin', 's admin', 'super admin'].includes(restRole)) return true;
    if (restRole === 'student' || studentRest?.exists) {
      definitelyStudent = true;
    }

    if (!definitelyStudent && teacherHint && nonStudentEmail) {
      const hintRest = await fetchFirestoreDocRest('public_teachers', teacherHint, user.idToken);
      if (hintRest?.exists) return true;
    }
  }

  // 3. Balanced production safeguard: a real non-anonymous, non-student email account with no student record
  if (!definitelyStudent && nonStudentEmail) {
    return true;
  }

  return false;
}

/**
 * Collects all special staff (Admin + Librarian) emails and UIDs from server env
 * and Firestore role collections so they are never shown as regular teachers.
 */
export async function getHiddenStaffIdentifiers(): Promise<{ emails: string[]; uids: string[] }> {
  const emailSet = new Set<string>([
    ...getConfiguredAdminEmails(),
    ...getConfiguredLibrarianEmails(),
  ]);
  const uidSet = new Set<string>();

  try {
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const db = adminApp.db();
      const [adminsSnap, librariansSnap] = await withTimeout(
        Promise.all([
          db.collection('admins').get().catch(() => null),
          db.collection('users').where('role', 'in', ['librarian', 'admin', 'S Admin']).get().catch(() => null),
        ]),
        2000,
        [null, null] as [any, any]
      );

      if (adminsSnap) {
        for (const docSnap of adminsSnap.docs) {
          uidSet.add(docSnap.id);
          const email = docSnap.data()?.email;
          if (typeof email === 'string' && email.trim()) {
            emailSet.add(email.trim().toLowerCase());
          }
        }
      }

      if (librariansSnap) {
        for (const docSnap of librariansSnap.docs) {
          uidSet.add(docSnap.id);
          const email = docSnap.data()?.email;
          if (typeof email === 'string' && email.trim()) {
            emailSet.add(email.trim().toLowerCase());
          }
        }
      }
    }
  } catch {
    // Env-configured emails remain active even if Firestore lookup fails
  }

  return {
    emails: Array.from(emailSet),
    uids: Array.from(uidSet),
  };
}

export async function getSAdminPasskeyStatus(): Promise<{
  envConfigured: boolean;
  claimedFallbackExists: boolean;
  needsFirstRunSetup: boolean;
}> {
  const envKeys = getConfiguredSAdminPasskeys();
  if (envKeys.length > 0) {
    return { envConfigured: true, claimedFallbackExists: false, needsFirstRunSetup: false };
  }

  if (memoryClaimedPasskeyHash) {
    return { envConfigured: false, claimedFallbackExists: true, needsFirstRunSetup: false };
  }

  try {
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const docSnap: any = await withTimeout(
        adminApp.db().collection('system_security').doc('sadmin_config').get(),
        1500,
        null
      );
      if (docSnap && docSnap.exists && docSnap.data()?.passkeyHash) {
        return { envConfigured: false, claimedFallbackExists: true, needsFirstRunSetup: false };
      }
    }
  } catch {}

  return { envConfigured: false, claimedFallbackExists: false, needsFirstRunSetup: true };
}

export async function verifySAdminPasskey(candidate: string): Promise<boolean> {
  const clean = (candidate || '').trim();
  if (!clean) return false;

  // Configured env passkeys always override any claimed fallback hash
  const envKeys = getConfiguredSAdminPasskeys();
  if (envKeys.length > 0) {
    return envKeys.some((k) => timingSafeStringEqual(clean, k));
  }

  // Fallback to claimed scrypt hash (preview mode)
  if (memoryClaimedPasskeyHash && verifyPasskeyScrypt(clean, memoryClaimedPasskeyHash)) {
    return true;
  }

  try {
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const docSnap: any = await withTimeout(
        adminApp.db().collection('system_security').doc('sadmin_config').get(),
        2000,
        null
      );
      const storedHash = docSnap && docSnap.exists ? docSnap.data()?.passkeyHash : null;
      if (typeof storedHash === 'string' && verifyPasskeyScrypt(clean, storedHash)) {
        return true;
      }
    }
  } catch {}

  return false;
}

export async function claimFirstRunSAdminPasskey(newPasskey: string, claimedByUid: string): Promise<{ ok: boolean; error?: string }> {
  const clean = (newPasskey || '').trim();
  if (clean.length < 10) {
    return { ok: false, error: 'Admin passkey must be at least 10 characters long.' };
  }

  const status = await getSAdminPasskeyStatus();
  if (!status.needsFirstRunSetup) {
    return { ok: false, error: 'Admin passkey is already configured.' };
  }

  const hash = hashPasskeyScrypt(clean);
  memoryClaimedPasskeyHash = hash;

  try {
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const ref = adminApp.db().collection('system_security').doc('sadmin_config');
      const txResult = await withTimeout(
        adminApp.db().runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (snap.exists && snap.data()?.passkeyHash) {
            return 'ALREADY_CLAIMED' as const;
          }
          tx.set(ref, {
            passkeyHash: hash,
            claimedByUid,
            claimedAt: new Date().toISOString(),
          });
          return 'CLAIMED' as const;
        }),
        3000,
        'TIMEOUT' as const
      );
      if (txResult === 'ALREADY_CLAIMED') {
        return { ok: false, error: 'Admin passkey is already configured.' };
      }
      // Also bootstrap the claiming user as an admin doc if none exist
      await withTimeout(
        adminApp.db().collection('admins').doc(claimedByUid).set(
          { uid: claimedByUid, role: 'S Admin', active: true, updatedAt: new Date().toISOString() },
          { merge: true }
        ),
        1500,
        undefined
      );
    }
  } catch (err: any) {
    if (err?.message === 'ALREADY_CLAIMED') {
      return { ok: false, error: 'Admin passkey is already configured.' };
    }
  }

  return { ok: true };
}

export interface AdminSessionPayload {
  uid: string;
  email: string;
  role: 'S Admin';
}

export function createAdminSessionToken(payload: AdminSessionPayload): string {
  return signHmacToken({ ...payload, scope: 's_admin_session' }, 8 * 60 * 60); // 8 hours
}

export function verifyAdminSessionRequest(req: NextRequest): AdminSessionPayload | null {
  // Check custom X-Admin-Token header first, then HttpOnly cookie
  const headerToken = req.headers.get('x-admin-token')?.trim();
  const cookieToken = req.cookies.get(ADMIN_COOKIE_NAME)?.value?.trim();
  const rawToken = headerToken || cookieToken;
  if (!rawToken) return null;

  const decoded = verifyHmacToken<AdminSessionPayload & { scope: string }>(rawToken);
  if (!decoded || decoded.scope !== 's_admin_session') return null;

  return {
    uid: decoded.uid,
    email: decoded.email,
    role: 'S Admin',
  };
}

/**
 * Verifies same-origin or custom header protection on cookie-authenticated mutations.
 */
export function verifyMutationOrigin(req: NextRequest): boolean {
  const customHeader = req.headers.get('x-requested-with');
  if (customHeader === 'Mol5satyClient') return true;

  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!origin || !host) return false;

  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

export function getBunnyServerConfig() {
  const libraryId = (process.env.BUNNY_STREAM_LIBRARY_ID || process.env.NEXT_PUBLIC_BUNNY_STREAM_LIBRARY_ID || '804078').trim();
  const apiKey = (process.env.BUNNY_STREAM_API_KEY || '').trim();
  const tokenKey = (process.env.BUNNY_STREAM_TOKEN_KEY || '').trim();
  const cdnHostname = (process.env.BUNNY_STREAM_CDN_HOSTNAME || process.env.NEXT_PUBLIC_BUNNY_CDN_HOSTNAME || 'vz-7dc30faa-b42.b-cdn.net').trim();
  return { libraryId, apiKey, tokenKey, cdnHostname };
}
