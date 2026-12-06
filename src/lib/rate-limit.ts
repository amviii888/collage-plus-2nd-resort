import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { getFirebaseAdmin } from '@/lib/firebase-admin';

export interface RateLimitRule {
  namespace: string;
  identifier: string;
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

export const ONE_HOUR_MS = 60 * 60 * 1000;
export const WHATSAPP_MAX_PER_HOUR = 2;
export const SIGNUP_MAX_PER_HOUR = 2;

// Fallback in-memory sliding-window store used only if Firestore Admin SDK is unavailable
const memoryBuckets = new Map<string, number[]>();

function hashBucketKey(namespace: string, identifier: string): string {
  const normalized = `${namespace}:${identifier.trim().toLowerCase()}`;
  const digest = crypto.createHash('sha256').update(normalized).digest('hex');
  return `${namespace}_${digest.slice(0, 40)}`;
}

/**
 * Extracts the best-effort client IP from Next.js / Vercel / proxy headers.
 */
export function extractClientIp(req: NextRequest): string {
  const cfIp = req.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;

  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  return '127.0.0.1';
}

/**
 * Basic non-browser / automated script check for public auth & signup endpoints.
 */
export function isSuspiciousBotUserAgent(req: NextRequest): boolean {
  const ua = (req.headers.get('user-agent') || '').trim();
  if (!ua || ua.length < 6) return true;
  const lower = ua.toLowerCase();
  return (
    lower.includes('curl/') ||
    lower.startsWith('curl') ||
    lower.includes('python-requests') ||
    lower.includes('python-urllib') ||
    lower.includes('postmanruntime') ||
    lower.includes('httpie') ||
    lower.includes('wget/') ||
    lower.includes('scrapy')
  );
}

function formatWaitLabel(retryAfterSeconds: number): { en: string; ar: string } {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  if (minutes >= 60) {
    return { en: 'about 1 hour', ar: 'حوالي ساعة' };
  }
  return {
    en: `${minutes} minute${minutes === 1 ? '' : 's'}`,
    ar: minutes === 1 ? 'دقيقة واحدة' : minutes === 2 ? 'دقيقتين' : `${minutes} دقائق`,
  };
}

export function buildRateLimitMessage(
  action: 'whatsapp' | 'signup',
  retryAfterSeconds: number
): { error: string; errorAr: string } {
  const wait = formatWaitLabel(retryAfterSeconds);
  if (action === 'whatsapp') {
    return {
      error: `Too many WhatsApp verification requests (limit: ${WHATSAPP_MAX_PER_HOUR} per hour). Please try again in ${wait.en}.`,
      errorAr: `تم الوصول للحد الأقصى للتحقق عبر واتساب (${WHATSAPP_MAX_PER_HOUR} مرات في الساعة). يرجى المحاولة بعد ${wait.ar}.`,
    };
  }
  return {
    error: `Too many signup attempts (limit: ${SIGNUP_MAX_PER_HOUR} per hour). Please try again in ${wait.en}.`,
    errorAr: `تم الوصول للحد الأقصى لمحاولات إنشاء الحساب (${SIGNUP_MAX_PER_HOUR} مرات في الساعة). يرجى المحاولة بعد ${wait.ar}.`,
  };
}

function checkMemoryMultiRateLimit(rules: RateLimitRule[]): RateLimitResult {
  const now = Date.now();
  const prunedEntries: { key: string; timestamps: number[]; rule: RateLimitRule }[] = [];

  let blockedRetryMs = 0;
  let blockedResetAt = now;
  let blockedLimit = rules[0]?.maxRequests ?? 2;

  for (const rule of rules) {
    const key = hashBucketKey(rule.namespace, rule.identifier);
    const existing = memoryBuckets.get(key) || [];
    const active = existing.filter((ts) => now - ts < rule.windowMs);
    prunedEntries.push({ key, timestamps: active, rule });

    if (active.length >= rule.maxRequests) {
      const oldest = active[0] ?? now;
      const resetAt = oldest + rule.windowMs;
      const retryMs = Math.max(1000, resetAt - now);
      if (retryMs > blockedRetryMs) {
        blockedRetryMs = retryMs;
        blockedResetAt = resetAt;
        blockedLimit = rule.maxRequests;
      }
    }
  }

  if (blockedRetryMs > 0) {
    return {
      allowed: false,
      limit: blockedLimit,
      remaining: 0,
      retryAfterSeconds: Math.ceil(blockedRetryMs / 1000),
      resetAt: blockedResetAt,
    };
  }

  let minRemaining = Number.POSITIVE_INFINITY;
  let earliestResetAt = now + (rules[0]?.windowMs ?? ONE_HOUR_MS);
  let effectiveLimit = rules[0]?.maxRequests ?? 2;

  for (const entry of prunedEntries) {
    const updated = [...entry.timestamps, now];
    memoryBuckets.set(entry.key, updated);
    const rem = Math.max(0, entry.rule.maxRequests - updated.length);
    if (rem < minRemaining) {
      minRemaining = rem;
      effectiveLimit = entry.rule.maxRequests;
      earliestResetAt = (updated[0] ?? now) + entry.rule.windowMs;
    }
  }

  return {
    allowed: true,
    limit: effectiveLimit,
    remaining: Number.isFinite(minRemaining) ? minRemaining : 0,
    retryAfterSeconds: 0,
    resetAt: earliestResetAt,
  };
}

/**
 * Atomically checks and increments one or more sliding-window rate limits in Firestore
 * (`rate_limits/{hashedKey}`) so limits persist across Vercel serverless instances.
 * Falls back to in-memory sliding windows if Firebase Admin SDK is unavailable.
 */
export async function consumeDurableRateLimit(rules: RateLimitRule[]): Promise<RateLimitResult> {
  const validRules = rules.filter((r) => r.identifier && r.identifier.trim().length > 0);
  if (validRules.length === 0) {
    return {
      allowed: true,
      limit: 2,
      remaining: 1,
      retryAfterSeconds: 0,
      resetAt: Date.now() + ONE_HOUR_MS,
    };
  }

  // Deduplicate identical hashed keys within a single transaction
  const uniqueMap = new Map<string, RateLimitRule>();
  for (const rule of validRules) {
    const docId = hashBucketKey(rule.namespace, rule.identifier);
    if (!uniqueMap.has(docId)) {
      uniqueMap.set(docId, rule);
    }
  }
  const entries = Array.from(uniqueMap.entries());

  const adminApp = getFirebaseAdmin();
  if (!adminApp) {
    return checkMemoryMultiRateLimit(entries.map(([, r]) => r));
  }

  try {
    const db = adminApp.db();
    const now = Date.now();

    return await db.runTransaction(async (tx) => {
      const snapshots = await Promise.all(
        entries.map(([docId]) => tx.get(db.collection('rate_limits').doc(docId)))
      );

      let blockedRetryMs = 0;
      let blockedResetAt = now;
      let blockedLimit = entries[0][1].maxRequests;

      const parsed = entries.map(([docId, rule], idx) => {
        const snap = snapshots[idx];
        const rawTimestamps = snap.exists && Array.isArray(snap.data()?.timestamps)
          ? (snap.data()!.timestamps as unknown[]).filter(
              (v): v is number => typeof v === 'number' && Number.isFinite(v)
            )
          : [];
        const active = rawTimestamps.filter((ts) => now - ts < rule.windowMs).sort((a, b) => a - b);

        if (active.length >= rule.maxRequests) {
          const oldest = active[0] ?? now;
          const resetAt = oldest + rule.windowMs;
          const retryMs = Math.max(1000, resetAt - now);
          if (retryMs > blockedRetryMs) {
            blockedRetryMs = retryMs;
            blockedResetAt = resetAt;
            blockedLimit = rule.maxRequests;
          }
        }

        return { docId, rule, active };
      });

      if (blockedRetryMs > 0) {
        return {
          allowed: false,
          limit: blockedLimit,
          remaining: 0,
          retryAfterSeconds: Math.ceil(blockedRetryMs / 1000),
          resetAt: blockedResetAt,
        };
      }

      let minRemaining = Number.POSITIVE_INFINITY;
      let earliestResetAt = now + entries[0][1].windowMs;
      let effectiveLimit = entries[0][1].maxRequests;

      for (const item of parsed) {
        const updated = [...item.active, now];
        const docRef = db.collection('rate_limits').doc(item.docId);
        tx.set(docRef, {
          namespace: item.rule.namespace,
          timestamps: updated,
          windowMs: item.rule.windowMs,
          updatedAt: now,
          expiresAt: now + item.rule.windowMs,
        });

        const rem = Math.max(0, item.rule.maxRequests - updated.length);
        if (rem < minRemaining) {
          minRemaining = rem;
          effectiveLimit = item.rule.maxRequests;
          earliestResetAt = (updated[0] ?? now) + item.rule.windowMs;
        }
      }

      return {
        allowed: true,
        limit: effectiveLimit,
        remaining: Number.isFinite(minRemaining) ? minRemaining : 0,
        retryAfterSeconds: 0,
        resetAt: earliestResetAt,
      };
    });
  } catch (err) {
    console.warn('Durable Firestore rate limit fallback to memory:', err);
    return checkMemoryMultiRateLimit(entries.map(([, r]) => r));
  }
}
