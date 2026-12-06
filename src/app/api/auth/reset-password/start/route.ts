import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getFirebaseAdmin } from '@/lib/firebase-admin';
import { maskPhoneNumber, normalizePhoneNumber } from '@/lib/server-security';
import {
  ONE_HOUR_MS,
  WHATSAPP_MAX_PER_HOUR,
  buildRateLimitMessage,
  consumeDurableRateLimit,
  extractClientIp,
  isSuspiciousBotUserAgent,
} from '@/lib/rate-limit';

const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const LOOKUP_MAX_PER_HOUR = 12;

export async function POST(req: NextRequest) {
  try {
    const ip = extractClientIp(req);

    if (isSuspiciousBotUserAgent(req)) {
      return NextResponse.json({ error: 'Invalid request client.' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const rawCode = typeof body.studentCode === 'string' ? body.studentCode.trim() : '';
    const website = typeof body.website === 'string' ? body.website.trim() : '';

    // Honeypot field for bots
    if (website) {
      return NextResponse.json({
        success: true,
        challengeId: crypto.randomBytes(12).toString('hex'),
        verificationCode: String(crypto.randomInt(100000, 999999)),
        maskedPhone: '010****000',
        botPhone: process.env.WHATSAPP_BOT_PHONE || '201201921424',
        expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS).toISOString(),
      });
    }

    if (!rawCode || rawCode.length < 2 || rawCode.length > 64) {
      return NextResponse.json({ error: 'Please enter a valid Student Code.' }, { status: 400 });
    }

    // Prevent student-code enumeration flooding before DB query
    const lookupCheck = await consumeDurableRateLimit([
      {
        namespace: 'reset_lookup_ip',
        identifier: ip,
        maxRequests: LOOKUP_MAX_PER_HOUR,
        windowMs: ONE_HOUR_MS,
      },
    ]);
    if (!lookupCheck.allowed) {
      const msg = buildRateLimitMessage('whatsapp', lookupCheck.retryAfterSeconds);
      return NextResponse.json(
        {
          error: msg.error,
          errorAr: msg.errorAr,
          retryAfterSeconds: lookupCheck.retryAfterSeconds,
          resetAt: lookupCheck.resetAt,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(lookupCheck.retryAfterSeconds) },
        }
      );
    }

    const adminApp = getFirebaseAdmin();
    if (!adminApp) {
      return NextResponse.json(
        { error: 'Password reset service is temporarily unavailable. Server credentials are not configured.' },
        { status: 503 }
      );
    }

    const db = adminApp.db();
    const upperCode = rawCode.toUpperCase();

    // Look up student by barcodeId (exact or uppercase) or studentCode
    let snap = await db.collection('students').where('barcodeId', '==', rawCode).limit(1).get();
    if (snap.empty && upperCode !== rawCode) {
      snap = await db.collection('students').where('barcodeId', '==', upperCode).limit(1).get();
    }
    if (snap.empty) {
      snap = await db.collection('students').where('studentCode', '==', rawCode).limit(1).get();
    }

    if (snap.empty) {
      return NextResponse.json(
        { error: 'We could not find an account matching that Student Code.' },
        { status: 404 }
      );
    }

    const studentDoc = snap.docs[0];
    const studentData = studentDoc.data();
    const rawPhone =
      typeof studentData.phoneNumber === 'string' && studentData.phoneNumber.trim()
        ? studentData.phoneNumber.trim()
        : typeof studentData.phone === 'string'
        ? studentData.phone.trim()
        : '';
    const expectedPhoneNormalized = normalizePhoneNumber(rawPhone);

    if (!expectedPhoneNormalized || expectedPhoneNormalized.length < 8) {
      return NextResponse.json(
        { error: 'This account does not have a registered phone number. Please contact your teacher or support.' },
        { status: 400 }
      );
    }

    // Enforce strict durable 2 WhatsApp authentications per hour (per user phone, account, and IP)
    const waLimit = await consumeDurableRateLimit([
      {
        namespace: 'wa_auth_phone',
        identifier: expectedPhoneNormalized,
        maxRequests: WHATSAPP_MAX_PER_HOUR,
        windowMs: ONE_HOUR_MS,
      },
      {
        namespace: 'wa_auth_student',
        identifier: studentDoc.id,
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

    if (!waLimit.allowed) {
      const msg = buildRateLimitMessage('whatsapp', waLimit.retryAfterSeconds);
      return NextResponse.json(
        {
          error: msg.error,
          errorAr: msg.errorAr,
          retryAfterSeconds: waLimit.retryAfterSeconds,
          resetAt: waLimit.resetAt,
          remaining: 0,
          limit: waLimit.limit,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(waLimit.retryAfterSeconds) },
        }
      );
    }

    const challengeId = crypto.randomBytes(18).toString('hex');
    const verificationCode = String(crypto.randomInt(100000, 999999));
    const expiresAtMs = Date.now() + CHALLENGE_TTL_MS;
    const botPhone = (process.env.WHATSAPP_BOT_PHONE || '201201921424').replace(/\D/g, '');

    await db.collection('password_reset_challenges').doc(challengeId).set({
      challengeId,
      studentDocId: studentDoc.id,
      studentCode: (studentData.barcodeId || rawCode).trim(),
      expectedPhoneNormalized,
      verificationCode,
      phoneVerified: false,
      used: false,
      attempts: 0,
      createdAt: new Date().toISOString(),
      expiresAt: expiresAtMs,
    });

    // Clear any stale verification doc with the same 6-digit code
    await db.collection('phone_verifications').doc(verificationCode).delete().catch(() => {});

    return NextResponse.json({
      success: true,
      challengeId,
      verificationCode,
      maskedPhone: maskPhoneNumber(rawPhone),
      botPhone,
      expiresAt: new Date(expiresAtMs).toISOString(),
      remaining: waLimit.remaining,
      limit: waLimit.limit,
      resetAt: waLimit.resetAt,
    });
  } catch (error) {
    console.error('Reset password start error:', error);
    return NextResponse.json(
      { error: 'Unable to initiate password reset right now. Please try again.' },
      { status: 500 }
    );
  }
}
