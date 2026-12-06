import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { normalizePhoneNumber } from '@/lib/server-security';
import {
  ONE_HOUR_MS,
  WHATSAPP_MAX_PER_HOUR,
  buildRateLimitMessage,
  consumeDurableRateLimit,
  extractClientIp,
  isSuspiciousBotUserAgent,
} from '@/lib/rate-limit';

const CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes

export async function POST(req: NextRequest) {
  try {
    if (isSuspiciousBotUserAgent(req)) {
      return NextResponse.json(
        {
          error: 'Invalid request client.',
          errorAr: 'طلب غير صالح.',
        },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawPhone = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    const website = typeof body.website === 'string' ? body.website.trim() : '';

    // Honeypot trap for automated spam scripts
    if (website) {
      const botPhone = (process.env.WHATSAPP_BOT_PHONE || '201201921424').replace(/\D/g, '');
      return NextResponse.json({
        success: true,
        verificationCode: String(crypto.randomInt(100000, 999999)),
        botPhone,
        expiresAt: new Date(Date.now() + CODE_TTL_MS).toISOString(),
        remaining: 1,
        limit: WHATSAPP_MAX_PER_HOUR,
        resetAt: Date.now() + ONE_HOUR_MS,
      });
    }

    const normalizedPhone = normalizePhoneNumber(rawPhone);
    if (!normalizedPhone || normalizedPhone.length < 10 || normalizedPhone.length > 15) {
      return NextResponse.json(
        {
          error: 'Please enter a valid 11-digit phone number first.',
          errorAr: 'يرجى إدخال رقم هاتف صحيح مكون من 11 رقماً أولاً.',
        },
        { status: 400 }
      );
    }

    const ip = extractClientIp(req);

    // Enforce 2 WhatsApp verifications per hour per user (both phone and IP)
    const rateCheck = await consumeDurableRateLimit([
      {
        namespace: 'wa_auth_phone',
        identifier: normalizedPhone,
        maxRequests: WHATSAPP_MAX_PER_HOUR,
        windowMs: ONE_HOUR_MS,
      },
      {
        namespace: 'wa_auth_ip',
        identifier: ip,
        maxRequests: WHATSAPP_MAX_PER_HOUR,
        windowMs: ONE_HOUR_MS,
      },
    ]);

    if (!rateCheck.allowed) {
      const msg = buildRateLimitMessage('whatsapp', rateCheck.retryAfterSeconds);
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

    const verificationCode = String(crypto.randomInt(100000, 999999));
    const expiresAtMs = Date.now() + CODE_TTL_MS;
    const botPhone = (process.env.WHATSAPP_BOT_PHONE || '201201921424').replace(/\D/g, '');

    const adminApp = getFirebaseAdmin();
    if (adminApp) {
      const db = adminApp.db();
      // Remove any stale verification doc with the same 6-digit code
      await db.collection('phone_verifications').doc(verificationCode).delete().catch(() => {});
      // Persist server-issued verification session so codes can be validated and single-use enforced
      await db.collection('signup_verification_sessions').doc(verificationCode).set({
        verificationCode,
        phoneNormalized: normalizedPhone,
        used: false,
        createdAt: Date.now(),
        expiresAt: expiresAtMs,
      });
    }

    return NextResponse.json({
      success: true,
      verificationCode,
      botPhone,
      expiresAt: new Date(expiresAtMs).toISOString(),
      remaining: rateCheck.remaining,
      limit: rateCheck.limit,
      resetAt: rateCheck.resetAt,
    });
  } catch (error) {
    console.error('WhatsApp verification start error:', error);
    return NextResponse.json(
      {
        error: 'Unable to start WhatsApp verification right now. Please try again.',
        errorAr: 'تعذر بدء التحقق عبر واتساب الآن. يرجى المحاولة مرة أخرى.',
      },
      { status: 500 }
    );
  }
}
