import crypto from 'crypto';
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
    if (normalizedPhone.startsWith('20') && normalizedPhone.length === 12) {
      set.add(`0${normalizedPhone.slice(2)}`);
      set.add(`+20 ${normalizedPhone.slice(2)}`);
    }
  }
  return Array.from(set).slice(0, 10);
}

async function countAccountsForPhone(db: any, rawPhone: string, normalizedPhone: string): Promise<number> {
  const uniqueIds = new Set<string>();
  let registryCount = 0;

  try {
    const regSnap = await db.collection('phone_account_registry').doc(normalizedPhone).get();
    if (regSnap.exists) {
      const data = regSnap.data() || {};
      if (Array.isArray(data.studentIds)) {
        for (const id of data.studentIds) if (typeof id === 'string' && id) uniqueIds.add(id);
      }
      if (typeof data.count === 'number' && data.count > registryCount) registryCount = data.count;
    }
  } catch {}

  const variants = getPhoneLookupVariants(rawPhone, normalizedPhone);
  const queries: Promise<any>[] = [
    db.collection('students').where('normalizedPhone', '==', normalizedPhone).limit(5).get().catch(() => null),
  ];
  if (variants.length > 0) {
    queries.push(
      db.collection('students').where('phoneNumber', 'in', variants).limit(5).get().catch(() => null),
      db.collection('students').where('verifiedPhoneNumber', 'in', variants).limit(5).get().catch(() => null)
    );
  }
  const snaps = await Promise.all(queries);
  for (const snap of snaps) {
    if (snap && Array.isArray(snap.docs)) {
      for (const d of snap.docs) uniqueIds.add(d.id);
    }
  }
  return Math.max(registryCount, uniqueIds.size);
}

function getGateSigningSecret(): string {
  return (
    process.env.SESSION_SIGNING_SECRET ||
    process.env.S_ADMIN_PASSKEYS ||
    process.env.FIREBASE_PRIVATE_KEY ||
    'mol5saty-signup-gate-dev-secret'
  );
}

function signGateToken(code: string, phoneNormalized: string, issuedAt: number): string {
  const payload = `${code}:${phoneNormalized}:${issuedAt}`;
  const sig = crypto.createHmac('sha256', getGateSigningSecret()).update(payload).digest('hex');
  return `${issuedAt}.${sig}`;
}

function verifyGateToken(code: string, phoneNormalized: string, token: string): boolean {
  if (!token || typeof token !== 'string' || !token.includes('.')) return false;
  const [tsStr, sig] = token.split('.');
  const issuedAt = Number(tsStr);
  if (!Number.isFinite(issuedAt) || Date.now() - issuedAt > 15 * 60 * 1000) return false;
  const expected = signGateToken(code, phoneNormalized, issuedAt);
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  try {
    const code = (req.nextUrl.searchParams.get('code') || '').trim();
    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json({ verified: false, reason: 'INVALID_CODE' }, { status: 400 });
    }

    const adminApp = getFirebaseAdmin();
    if (!adminApp) {
      return NextResponse.json({ verified: false, reason: 'UNAVAILABLE' }, { status: 200 });
    }

    const db = adminApp.db();
    const verifRef = db.collection('phone_verifications').doc(code);
    const sessionRef = db.collection('signup_verification_sessions').doc(code);

    let verifSnap: any = null;
    let sessionSnap: any = null;

    try {
      [verifSnap, sessionSnap] = await Promise.race([
        Promise.all([verifRef.get(), sessionRef.get()]),
        new Promise<[any, any]>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
      ]);
    } catch {
      // Continue gracefully on timeout
    }

    if (sessionSnap?.exists) {
      const session = sessionSnap.data()!;
      if (session.used === true) {
        return NextResponse.json({ verified: false, reason: 'ALREADY_USED' }, { status: 200 });
      }
      if (typeof session.expiresAt === 'number' && Date.now() > session.expiresAt) {
        return NextResponse.json({ verified: false, reason: 'EXPIRED' }, { status: 200 });
      }
    }

    const vData = verifSnap?.data();
    const isDocVerified =
      verifSnap?.exists &&
      (
        vData?.verified === true ||
        vData?.verified === 'true' ||
        vData?.verified === 1 ||
        vData?.status === 'verified' ||
        vData?.isVerified === true ||
        Boolean(vData?.verifiedAt)
      );

    if (isDocVerified) {
      return NextResponse.json({
        verified: true,
        reason: 'VERIFIED',
        phoneNumber: vData?.phoneNumber || '',
      });
    }

    return NextResponse.json({ verified: false, reason: 'NOT_VERIFIED' });
  } catch (error) {
    console.error('Signup gate GET check error:', error);
    return NextResponse.json({ verified: false, reason: 'ERROR' }, { status: 200 });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (isSuspiciousBotUserAgent(req)) {
      return NextResponse.json(
        {
          reason: 'INVALID_CLIENT',
          error: 'Access denied. Invalid request client.',
          errorAr: 'تم رفض الطلب. عميل غير صالح.',
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawPhone = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    const verificationCode = typeof body.verificationCode === 'string' ? body.verificationCode.trim() : '';
    const website = typeof body.website === 'string' ? body.website.trim() : '';
    const action = typeof body.action === 'string' ? body.action : 'validate';
    const gateToken = typeof body.gateToken === 'string' ? body.gateToken : '';

    // Honeypot field filled by automated bot
    if (website) {
      return NextResponse.json(
        {
          reason: 'BOT_BLOCKED',
          error: 'Unable to complete signup.',
          errorAr: 'تعذر إتمام التسجيل.',
        },
        { status: 403 }
      );
    }

    const normalizedPhone = normalizePhoneNumber(rawPhone);
    if (!normalizedPhone || normalizedPhone.length < 10 || normalizedPhone.length > 15) {
      return NextResponse.json(
        {
          reason: 'INVALID_PHONE',
          error: 'Please enter a valid phone number.',
          errorAr: 'يرجى إدخال رقم هاتف صحيح.',
        },
        { status: 400 }
      );
    }

    if (!/^\d{6}$/.test(verificationCode)) {
      return NextResponse.json(
        {
          reason: 'INVALID_CODE',
          error: 'WhatsApp verification code is missing or invalid.',
          errorAr: 'كود التحقق عبر واتساب غير صالح أو مفقود.',
        },
        { status: 400 }
      );
    }

    const adminApp = getFirebaseAdmin();

    // Release reservation if client account creation failed before completion
    if (action === 'release') {
      if (adminApp && (!gateToken || verifyGateToken(verificationCode, normalizedPhone, gateToken))) {
        const db = adminApp.db();
        const sessionRef = db.collection('signup_verification_sessions').doc(verificationCode);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(sessionRef);
          if (snap.exists && snap.data()?.used !== true) {
            tx.update(sessionRef, { inProgressUntil: 0 });
          }
        }).catch(() => {});
      }
      return NextResponse.json({ success: true, released: true });
    }

    // Consume verified code only AFTER Firebase Auth & Firestore student creation succeeded
    if (action === 'consume') {
      if (gateToken && !verifyGateToken(verificationCode, normalizedPhone, gateToken)) {
        return NextResponse.json(
          {
            reason: 'INVALID_GATE_TOKEN',
            error: 'Invalid verification session token.',
            errorAr: 'رمز الجلسة غير صالح.',
          },
          { status: 403 }
        );
      }

      const studentId = typeof body.studentId === 'string' ? body.studentId.trim() : '';

      if (adminApp) {
        const db = adminApp.db();
        const sessionRef = db.collection('signup_verification_sessions').doc(verificationCode);
        await sessionRef.set(
          {
            verificationCode,
            phoneNormalized: normalizedPhone,
            used: true,
            usedAt: Date.now(),
            inProgressUntil: 0,
          },
          { merge: true }
        ).catch(() => {});

        const regRef = db.collection('phone_account_registry').doc(normalizedPhone);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(regRef);
          const prev = snap.exists ? snap.data() || {} : {};
          const prevIds: string[] = Array.isArray(prev.studentIds) ? prev.studentIds : [];
          const nextIds = studentId && !prevIds.includes(studentId) ? [...prevIds, studentId] : prevIds;
          const prevCount = typeof prev.count === 'number' ? prev.count : prevIds.length;
          const nextCount = studentId
            ? Math.max(prevCount + (prevIds.includes(studentId) ? 0 : 1), nextIds.length)
            : Math.max(prevCount + 1, nextIds.length);
          tx.set(regRef, { normalizedPhone, count: nextCount, studentIds: nextIds, updatedAt: Date.now() }, { merge: true });
        }).catch(() => {});
      }

      return NextResponse.json({ success: true, consumed: true });
    }

    // Default / 'validate': Check rate limit & verify WhatsApp doc WITHOUT burning it prematurely
    const ip = extractClientIp(req);
    const rateCheck = await consumeDurableRateLimit([
      {
        namespace: 'signup_submit_phone',
        identifier: normalizedPhone,
        maxRequests: SIGNUP_MAX_PER_HOUR,
        windowMs: ONE_HOUR_MS,
      },
      {
        namespace: 'signup_submit_ip',
        identifier: ip,
        maxRequests: SIGNUP_MAX_PER_HOUR,
        windowMs: ONE_HOUR_MS,
      },
    ]);

    if (!rateCheck.allowed) {
      const msg = buildRateLimitMessage('signup', rateCheck.retryAfterSeconds);
      return NextResponse.json(
        {
          reason: 'RATE_LIMITED',
          error: msg.error,
          errorAr: msg.errorAr,
          retryAfterSeconds: rateCheck.retryAfterSeconds,
          resetAt: rateCheck.resetAt,
          remaining: 0,
          limit: rateCheck.limit,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(rateCheck.retryAfterSeconds),
          },
        }
      );
    }

    if (adminApp) {
      const db = adminApp.db();
      try {
        const existingAccountCount = await Promise.race([
          countAccountsForPhone(db, rawPhone, normalizedPhone),
          new Promise<number>((resolve) => setTimeout(() => resolve(0), 2500)),
        ]);
        if (existingAccountCount >= MAX_ACCOUNTS_PER_PHONE) {
          return NextResponse.json(
            {
              reason: 'MAX_ACCOUNTS_PER_PHONE',
              error: `This phone number has already reached the maximum limit of ${MAX_ACCOUNTS_PER_PHONE} student accounts.`,
              errorAr: `لقد وصل هذا الرقم إلى الحد الأقصى المسموح به وهو (${MAX_ACCOUNTS_PER_PHONE}) حسابين فقط لكل رقم هاتف.`,
              maxAccounts: MAX_ACCOUNTS_PER_PHONE,
            },
            { status: 403 }
          );
        }
      } catch {}
      const verifRef = db.collection('phone_verifications').doc(verificationCode);
      const sessionRef = db.collection('signup_verification_sessions').doc(verificationCode);

      try {
        const [verifSnap, sessionSnap] = await Promise.race([
          Promise.all([verifRef.get(), sessionRef.get()]),
          new Promise<[any, any]>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2500)),
        ]);

        if (sessionSnap?.exists) {
          const session = sessionSnap.data()!;
          if (session.used === true) {
            return NextResponse.json(
              {
                reason: 'ALREADY_USED',
                error: 'This WhatsApp verification code has already been used. Please generate a new code and send it via WhatsApp.',
                errorAr: 'تم استخدام كود واتساب هذا بالفعل. يرجى إنشاء كود جديد وإرساله عبر واتساب.',
              },
              { status: 403 }
            );
          }
          if (typeof session.expiresAt === 'number' && Date.now() > session.expiresAt) {
            return NextResponse.json(
              {
                reason: 'EXPIRED',
                error: 'Your WhatsApp verification code has expired. Please generate a new code and send it via WhatsApp.',
                errorAr: 'انتهت صلاحية كود واتساب. يرجى إنشاء كود جديد وإرساله عبر واتساب.',
              },
              { status: 403 }
            );
          }
        }

        const vData = verifSnap?.data();
        const isDocVerified =
          verifSnap?.exists &&
          (
            vData?.verified === true ||
            vData?.verified === 'true' ||
            vData?.verified === 1 ||
            vData?.status === 'verified' ||
            vData?.isVerified === true ||
            Boolean(vData?.verifiedAt)
          );

        if (!isDocVerified) {
          return NextResponse.json(
            {
              reason: 'NOT_VERIFIED',
              error: 'WhatsApp phone verification has not been completed yet.',
              errorAr: 'لم يتم تأكيد رقم هاتفك عبر واتساب بعد. يرجى إرسال كود التفعيل للبوت أولاً.',
            },
            { status: 403 }
          );
        }

        sessionRef.set(
          {
            verificationCode,
            phoneNormalized: normalizedPhone,
            used: false,
            updatedAt: Date.now(),
            inProgressUntil: Date.now() + 180_000,
          },
          { merge: true }
        ).catch(() => {});
      } catch (dbErr) {
        console.warn('Signup gate db read notice (continuing with issued gate token):', dbErr);
      }
    }

    const issuedToken = signGateToken(verificationCode, normalizedPhone, Date.now());
    return NextResponse.json({
      success: true,
      gateToken: issuedToken,
      remaining: rateCheck.remaining,
      limit: rateCheck.limit,
      resetAt: rateCheck.resetAt,
    });
  } catch (error) {
    console.error('Signup gate error:', error);
    return NextResponse.json(
      {
        reason: 'SERVER_ERROR',
        error: 'Unable to validate signup right now. Please try again.',
        errorAr: 'تعذر التحقق من التسجيل الآن. يرجى المحاولة مرة أخرى.',
      },
      { status: 500 }
    );
  }
}
