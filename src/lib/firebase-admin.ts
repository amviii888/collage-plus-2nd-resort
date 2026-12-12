import { initializeApp, getApps, cert, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, initializeFirestore, type Firestore } from 'firebase-admin/firestore';
import firebaseAppletConfig from '../../firebase-applet-config.json';

function stripQuotes(val?: string | null): string {
  if (!val) return '';
  let s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

const cachedFirestoreInstances = new Map<string, Firestore>();

function getSafeFirestore(app: App, databaseId?: string): Firestore {
  const hasNamedDb = typeof databaseId === 'string' && databaseId.length > 0 && databaseId !== '(default)';
  const cacheKey = `${app.name}:${hasNamedDb ? databaseId : '(default)'}`;
  const existing = cachedFirestoreInstances.get(cacheKey);
  if (existing) return existing;

  let db: Firestore;
  try {
    // preferRest avoids @grpc/grpc-js .proto file lookup failures and HTTP/2 hangs in Vercel/standalone production
    db = hasNamedDb
      ? initializeFirestore(app, { preferRest: true }, databaseId)
      : initializeFirestore(app, { preferRest: true });
  } catch {
    // Already initialized on this app instance — reuse via getFirestore
    db = hasNamedDb ? getFirestore(app, databaseId) : getFirestore(app);
  }
  cachedFirestoreInstances.set(cacheKey, db);
  return db;
}

function resolveDefaultAdminApp(): App | null {
  try {
    const existingDefault = getApps().find((a) => a.name === '[DEFAULT]');
    if (existingDefault) {
      return existingDefault;
    }

    // Optional full JSON service account env var support
    const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
    if (serviceAccountRaw) {
      try {
        const parsed = JSON.parse(serviceAccountRaw);
        const saProjectId = stripQuotes(parsed.project_id || parsed.projectId);
        const saClientEmail = stripQuotes(parsed.client_email || parsed.clientEmail);
        const saPrivateKey = stripQuotes(parsed.private_key || parsed.privateKey)
          .replace(/\\r\\n/g, '\n')
          .replace(/\\n/g, '\n');
        if (saProjectId && saClientEmail && saPrivateKey) {
          return initializeApp({
            credential: cert({
              projectId: saProjectId,
              clientEmail: saClientEmail,
              privateKey: saPrivateKey,
            }),
          });
        }
      } catch (jsonErr) {
        console.error('Firebase service account JSON parse error:', jsonErr instanceof Error ? jsonErr.message : 'Unknown error');
      }
    }

    // 1. Resolve Project ID (with fallback to applet config)
    const projectId = stripQuotes(
      process.env.FIREBASE_PROJECT_ID ||
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
      (firebaseAppletConfig as any)?.projectId ||
      (firebaseAppletConfig as any)?.firebaseConfig?.projectId
    );

    // 2. Resolve Private Key (supporting various names)
    const rawPrivateKey = stripQuotes(
      process.env.FIREBASE_PRIVATE_KEY ||
      process.env.NEXT_PUBLIC_FIREBASE_PRIVATE_KEY ||
      process.env.FIREBASE_ADMIN_PRIVATE_KEY
    );

    // 3. Resolve Client Email (supporting various names)
    const clientEmail = stripQuotes(
      process.env.FIREBASE_CLIENT_EMAIL ||
      process.env.NEXT_PUBLIC_FIREBASE_CLIENT_EMAIL ||
      process.env.FIREBASE_ADMIN_CLIENT_EMAIL
    );

    if (!projectId || !rawPrivateKey || !clientEmail) {
      return null;
    }

    const privateKey = rawPrivateKey.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n');

    return initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
  } catch (error) {
    console.error('Firebase admin initialization error:', error instanceof Error ? error.message : 'Unknown error');
    return null;
  }
}

// Initialize Firebase Admin lazily
export function getFirebaseAdmin() {
  const app = resolveDefaultAdminApp();
  if (!app) {
    return null;
  }

  const databaseId = (firebaseAppletConfig as any)?.firestoreDatabaseId;

  return {
    auth: () => getAuth(app),
    db: () => getSafeFirestore(app, databaseId),
  };
}
