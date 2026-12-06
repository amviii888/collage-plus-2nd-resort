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

export async function POST(req: NextRequest) {
  try {
    if (isSuspiciousBotUserAgent(req)) {
      return NextResponse.json(
        {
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

    // Honeypot field filled by automated bot
    if (website) {
      return NextResponse.json(
        {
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
          error: 'Please enter a valid phone number.',
          errorAr: 'يرجى إدخال رقم هاتف صحيح.',
        },
        { status: 400 }
      );
    }

    if (!/^\d{6}$/.test(verificationCode)) {
      return NextResponse.json(
        {
          error: 'WhatsApp verification code is missing or invalid.',
          errorAr: 'كود التحقق عبر واتساب غير صالح أو مفقود.',
        },
        { status: 400 }
      );
    }

    const ip = extractClientIp(req);

    // Enforce max 2 student signups per hour per phone number and per IP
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

    // Verify WhatsApp verification record on server and consume it atomically (prevents replay spam)
    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const db = adminApp.db();
      const verifRef = db.collection('phone_verifications').doc(verificationCode);
      const sessionRef = db.collection('signup_verification_sessions').doc(verificationCode);

      const verificationCheck = await db.runTransaction(async (tx) => {
        const [verifSnap, sessionSnap] = await Promise.all([
          tx.get(verifRef),
          tx.get(sessionRef),
        ]);

        if (!verifSnap.exists || verifSnap.data()?.verified !== true) {
          return { ok: false, reason: 'NOT_VERIFIED' as const };
        }

        if (sessionSnap.exists) {
          const session = sessionSnap.data()!;
          if (session.used === true) {
            return { ok: false, reason: 'ALREADY_USED' as const };
          }
          if (typeof session.expiresAt === 'number' && Date.now() > session.expiresAt) {
            return { ok: false, reason: 'EXPIRED' as const };
          }
          tx.update(sessionRef, { used: true, usedAt: Date.now() });
        } else {
          tx.set(sessionRef, {
            verificationCode,
            phoneNormalized: normalizedPhone,
            used: true,
            usedAt: Date.now(),
          });
        }

        // Consume the WhatsApp verification doc so the same code cannot create multiple accounts
        tx.delete(verifRef);
        return { ok: true as const };
      });

      if (!verificationCheck.ok) {
        if (verificationCheck.reason === 'ALREADY_USED') {
          return NextResponse.json(
            {
              error: 'This WhatsApp verification code has already been used. Please generate a new code and send it via WhatsApp.',
              errorAr: 'تم استخدام كود واتساب هذا بالفعل. يرجى إنشاء كود جديد وإرساله عبر واتساب.',
            },
            { status: 403 }
          );
        }
        if (verificationCheck.reason === 'EXPIRED') {
          return NextResponse.json(
            {
              error: 'Your WhatsApp verification code has expired. Please generate a new code and send it via WhatsApp.',
              errorAr: 'انتهت صلاحية كود واتساب. يرجى إنشاء كود جديد وإرساله عبر واتساب.',
            },
            { status: 403 }
          );
        }
        return NextResponse.json(
          {
            error: 'WhatsApp phone verification has not been completed yet.',
            errorAr: 'لم يتم تأكيد رقم هاتفك عبر واتساب بعد.',
          },
          { status: 403 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      remaining: rateCheck.remaining,
      limit: rateCheck.limit,
      resetAt: rateCheck.resetAt,
    });
  } catch (error) {
    console.error('Signup gate error:', error);
    return NextResponse.json(
      {
        error: 'Unable to validate signup right now. Please try again.',
        errorAr: 'تعذر التحقق من التسجيل الآن. يرجى المحاولة مرة أخرى.',
      },
      { status: 500 }
    );
  }
}
