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
    const [verifSnap, sessionSnap] = await Promise.all([
      db.collection('phone_verifications').doc(code).get(),
      db.collection('signup_verification_sessions').doc(code).get(),
    ]);

    if (sessionSnap.exists) {
      const session = sessionSnap.data()!;
      if (session.used === true) {
        return NextResponse.json({ verified: false, reason: 'ALREADY_USED' }, { status: 200 });
      }
      if (typeof session.expiresAt === 'number' && Date.now() > session.expiresAt) {
        return NextResponse.json({ verified: false, reason: 'EXPIRED' }, { status: 200 });
      }
    }

    if (verifSnap.exists && verifSnap.data()?.verified === true) {
      return NextResponse.json({
        verified: true,
        reason: 'VERIFIED',
        phoneNumber: verifSnap.data()?.phoneNumber || '',
      });
    }

    return NextResponse.json({ verified: false, reason: 'NOT_VERIFIED' });
  } catch (error) {
    console.error('Signup gate GET check error:', error);
    return NextResponse.json({ verified: false, reason: 'ERROR' }, { status: 500 });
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

      if (adminApp) {
        const db = adminApp.db();
        const verifRef = db.collection('phone_verifications').doc(verificationCode);
        const sessionRef = db.collection('signup_verification_sessions').doc(verificationCode);

        await db.runTransaction(async (tx) => {
          const [verifSnap, sessionSnap] = await Promise.all([
            tx.get(verifRef),
            tx.get(sessionRef),
          ]);

          if (sessionSnap.exists) {
            tx.update(sessionRef, { used: true, usedAt: Date.now(), inProgressUntil: 0 });
          } else {
            tx.set(sessionRef, {
              verificationCode,
              phoneNormalized: normalizedPhone,
              used: true,
              usedAt: Date.now(),
            });
          }

          if (verifSnap.exists) {
            tx.delete(verifRef);
          }
        });
      }

      return NextResponse.json({ success: true, consumed: true });
    }

    // Default / 'validate': Check rate limit & verify WhatsApp doc WITHOUT burning it yet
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
      const verifRef = db.collection('phone_verifications').doc(verificationCode);
      const sessionRef = db.collection('signup_verification_sessions').doc(verificationCode);

      const verificationCheck = await db.runTransaction(async (tx) => {
        const [verifSnap, sessionSnap] = await Promise.all([
          tx.get(verifRef),
          tx.get(sessionRef),
        ]);

        if (sessionSnap.exists) {
          const session = sessionSnap.data()!;
          if (session.used === true) {
            return { ok: false, reason: 'ALREADY_USED' as const };
          }
          if (typeof session.expiresAt === 'number' && Date.now() > session.expiresAt) {
            return { ok: false, reason: 'EXPIRED' as const };
          }
        }

        if (!verifSnap.exists || verifSnap.data()?.verified !== true) {
          return { ok: false, reason: 'NOT_VERIFIED' as const };
        }

        if (sessionSnap.exists) {
          tx.update(sessionRef, {
            phoneNormalized: normalizedPhone,
            inProgressUntil: Date.now() + 120_000,
          });
        } else {
          tx.set(sessionRef, {
            verificationCode,
            phoneNormalized: normalizedPhone,
            used: false,
            createdAt: Date.now(),
            expiresAt: Date.now() + 15 * 60 * 1000,
            inProgressUntil: Date.now() + 120_000,
          });
        }

        return { ok: true as const };
      });

      if (!verificationCheck.ok) {
        if (verificationCheck.reason === 'ALREADY_USED') {
          return NextResponse.json(
            {
              reason: 'ALREADY_USED',
              error: 'This WhatsApp verification code has already been used. Please generate a new code and send it via WhatsApp.',
              errorAr: 'تم استخدام كود واتساب هذا بالفعل. يرجى إنشاء كود جديد وإرساله عبر واتساب.',
            },
            { status: 403 }
          );
        }
        if (verificationCheck.reason === 'EXPIRED') {
          return NextResponse.json(
            {
              reason: 'EXPIRED',
              error: 'Your WhatsApp verification code has expired. Please generate a new code and send it via WhatsApp.',
              errorAr: 'انتهت صلاحية كود واتساب. يرجى إنشاء كود جديد وإرساله عبر واتساب.',
            },
            { status: 403 }
          );
        }
        return NextResponse.json(
          {
            reason: 'NOT_VERIFIED',
            error: 'WhatsApp phone verification has not been completed yet.',
            errorAr: 'لم يتم تأكيد رقم هاتفك عبر واتساب بعد. يرجى إرسال كود التفعيل للبوت أولاً.',
          },
          { status: 403 }
        );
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
