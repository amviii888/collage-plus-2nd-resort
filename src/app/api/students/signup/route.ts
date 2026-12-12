import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { normalizePhoneNumber } from '@/lib/server-security';
import {
  ONE_HOUR_MS,
  SIGNUP_MAX_PER_HOUR,
  buildRateLimitMessage,
  consumeDurableRateLimit,
  extractClientIp,
  isSuspiciousBotUserAgent,
} from '@/lib/rate-limit';

const MAX_ACCOUNTS_PER_PHONE = 2;

function getPhoneLookupVariants(rawPhone: string, normalizedPhone: string): string[] {
  const set = new Set<string>();
  const cleanRaw = rawPhone.trim();
  if (cleanRaw) set.add(cleanRaw);
  if (normalizedPhone) {
    set.add(normalizedPhone);
    set.add(`+${normalizedPhone}`);
    if (normalizedPhone.startsWith('20') && normalizedPhone.length === 12) set.add(`0${normalizedPhone.slice(2)}`);
  }
  return Array.from(set).slice(0, 10);
}

async function generateUniqueBarcodeOnServer(db: any): Promise<string> {
  let barcode = '';
  let isUnique = false;

  while (!isUnique) {
    // Generate a random 5-digit numeric string
    barcode = Math.floor(10000 + Math.random() * 90000).toString();
    const snapshot = await db.collection('students').where('barcodeId', '==', barcode).limit(1).get();
    if (snapshot.empty) {
      isUnique = true;
    }
  }
  return barcode;
}

export async function POST(req: NextRequest) {
  try {
    // Client/User-Agent Validation
    if (isSuspiciousBotUserAgent(req)) {
      return NextResponse.json(
        { error: 'Access denied. Suspicious client agent.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    
    // Honeypot validation
    const { website } = body;
    if (website) {
      // Simulate success for automated bots to prevent further brute-forcing
      return NextResponse.json({
        success: true,
        student: {
          id: 'sim_bot_' + Math.random().toString(36).substring(2, 9),
          barcodeId: '99999',
          name: 'Verified User',
          age: 18,
          phoneNumber: '0100000000',
          parentPhoneNumber: '0100000000',
          schoolName: 'Bot School',
          grade: 'Grade 10',
        }
      });
    }

    const {
      name,
      age,
      phoneNumber,
      parentPhoneNumber,
      schoolName,
      grade,
      password,
    } = body;
    let { barcodeId } = body;

    if (!name || !age || !phoneNumber || !parentPhoneNumber || !schoolName || !password) {
      return NextResponse.json(
        { error: 'Missing required signup fields.' },
        { status: 400 }
      );
    }

    const ip = extractClientIp(req);
    const normalizedPhone = normalizePhoneNumber(String(phoneNumber));

    // Durable Firestore rate limit: max 2 signups per hour per IP and per phone number
    const rateCheck = await consumeDurableRateLimit([
      {
        namespace: 'signup_submit_ip',
        identifier: ip,
        maxRequests: SIGNUP_MAX_PER_HOUR,
        windowMs: ONE_HOUR_MS,
      },
      ...(normalizedPhone.length >= 8
        ? [
            {
              namespace: 'signup_submit_phone',
              identifier: normalizedPhone,
              maxRequests: SIGNUP_MAX_PER_HOUR,
              windowMs: ONE_HOUR_MS,
            },
          ]
        : []),
    ]);

    if (!rateCheck.allowed) {
      const msg = buildRateLimitMessage('signup', rateCheck.retryAfterSeconds);
      return NextResponse.json(
        {
          error: msg.error,
          errorAr: msg.errorAr,
          retryAfterSeconds: rateCheck.retryAfterSeconds,
          resetAt: rateCheck.resetAt,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateCheck.retryAfterSeconds) },
        }
      );
    }

    const adminApp = getFirebaseAdmin();
    if (!adminApp) {
      return NextResponse.json(
        { error: 'Firebase Admin SDK is not initialized. Please configure environment variables.' },
        { status: 500 }
      );
    }

    const auth = adminApp.auth();
    const db = adminApp.db();

    if (normalizedPhone.length >= 8) {
      const uniqueIds = new Set<string>();
      let regCount = 0;
      const regSnap = await db.collection('phone_account_registry').doc(normalizedPhone).get().catch(() => null);
      if (regSnap?.exists) {
        const rData = regSnap.data() || {};
        if (Array.isArray(rData.studentIds)) for (const id of rData.studentIds) if (typeof id === 'string') uniqueIds.add(id);
        if (typeof rData.count === 'number') regCount = rData.count;
      }
      const variants = getPhoneLookupVariants(String(phoneNumber), normalizedPhone);
      const [s1, s2, s3] = await Promise.all([
        db.collection('students').where('normalizedPhone', '==', normalizedPhone).limit(5).get().catch(() => null),
        db.collection('students').where('phoneNumber', 'in', variants).limit(5).get().catch(() => null),
        db.collection('students').where('verifiedPhoneNumber', 'in', variants).limit(5).get().catch(() => null),
      ]);
      for (const s of [s1, s2, s3]) if (s && Array.isArray(s.docs)) for (const d of s.docs) uniqueIds.add(d.id);
      if (Math.max(regCount, uniqueIds.size) >= MAX_ACCOUNTS_PER_PHONE) {
        return NextResponse.json(
          {
            reason: 'MAX_ACCOUNTS_PER_PHONE',
            error: `This phone number has already reached the maximum limit of ${MAX_ACCOUNTS_PER_PHONE} student accounts.`,
            errorAr: `لقد وصل هذا الرقم إلى الحد الأقصى المسموح به وهو (${MAX_ACCOUNTS_PER_PHONE}) حسابين فقط لكل رقم هاتف.`,
          },
          { status: 403 }
        );
      }
    }

    // Check if barcodeId is provided (from offline signup) and unique, otherwise generate one.
    if (barcodeId) {
      const existingQuery = await db.collection('students').where('barcodeId', '==', barcodeId).limit(1).get();
      if (!existingQuery.empty) {
        // Barcode is already taken. Let's generate a unique one.
        barcodeId = await generateUniqueBarcodeOnServer(db);
      }
    } else {
      barcodeId = await generateUniqueBarcodeOnServer(db);
    }

    const email = `${barcodeId}@universe.student`;

    // Check if user already exists with this email (or barcodeId)
    try {
      const existingUser = await auth.getUserByEmail(email);
      if (existingUser) {
        return NextResponse.json(
          { error: 'An account with this student ID already exists.', barcodeId },
          { status: 409 }
        );
      }
    } catch (e: any) {
      // User does not exist, safe to proceed
    }

    // Create the user in Firebase Auth
    const userRecord = await auth.createUser({
      email,
      password,
      displayName: name,
    });

    const studentId = userRecord.uid;

    // Create the student profile document in Firestore
    const studentRef = db.collection('students').doc(studentId);
    const studentData = {
      id: studentId,
      barcodeId,
      name,
      age: Number(age),
      phoneNumber,
      normalizedPhone,
      parentPhoneNumber,
      schoolName,
      grade: grade || 'Not specified',
      activeSubscriptions: [],
      xp: 0,
      streak: 1,
      equippedAvatar: '👦',
      createdAt: new Date().toISOString(),
    };

    await studentRef.set(studentData);

    if (normalizedPhone.length >= 8) {
      const regRef = db.collection('phone_account_registry').doc(normalizedPhone);
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(regRef);
        const prev = snap.exists ? snap.data() || {} : {};
        const prevIds: string[] = Array.isArray(prev.studentIds) ? prev.studentIds : [];
        const nextIds = prevIds.includes(studentId) ? prevIds : [...prevIds, studentId];
        const prevCount = typeof prev.count === 'number' ? prev.count : prevIds.length;
        tx.set(regRef, { normalizedPhone, count: Math.max(prevCount + 1, nextIds.length), studentIds: nextIds, updatedAt: Date.now() }, { merge: true });
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      student: {
        id: studentId,
        barcodeId,
        name,
        age: Number(age),
        phoneNumber,
        parentPhoneNumber,
        schoolName,
        grade,
      }
    });

  } catch (error: any) {
    console.error('Error during secure student registration/sync:', error);
    return NextResponse.json(
      { error: error.message || 'An unexpected error occurred during signup.' },
      { status: 500 }
    );
  }
}
