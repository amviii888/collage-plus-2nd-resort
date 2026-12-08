# Comprehensive Overhaul & Stabilization Plan

## Executive Summary
This plan covers end-to-end stability fixes, Arabic-first localization and RTL mobile responsiveness, strict 1–3 view limit enforcement, video player and watermark engineering upgrades, a cohesive **Sleek Dark Slate with Amber & Blue** visual redesign, and a full local verification pass with post-test cleanup.

---

## User Review & Confirmed Decisions
The following core requirements have been confirmed and lock the design and engineering boundaries:
- **Course & Share Code View Limits**: Strictly **1 to 3 views maximum everywhere** (unlimited / `0` views completely blocked; free courses allowed within the 1–3 view cap).
- **Redesign Visual Direction**: **Sleek modern dark slate** (`#090D16` / `#0F172A` surfaces, `#1E293B` borders) paired with **Amber** (`#F59E0B` / `#D97706`) and **Blue** (`#3B82F6` / `#2563EB`) accents.
- **Watermark Audio TTS Schedule**: **Speak once when video playback starts, then repeat strictly on the configured timer interval** (completely silent during Settings customization unless manually triggered via Test).
- **End-to-End QA Scope**: **Execute the full test flow locally** (student signup, WhatsApp gate, Admin & Teacher login routing, course view caps) and **delete all test accounts and artifacts immediately afterward**.

---

## 1. Platform Stability, Vercel Parity & Role Routing

### Root Causes Diagnosed
1. **Vercel vs. Preview Environment Divergence**:
   - In production (Vercel), full Firebase Admin SDK credentials are active, enforcing strict server-side verification transactions and rate-limiting, whereas missing server credentials in preview bypass those gates.
   - Additionally, **Bunny Stream token signing key** is absent in the production environment table, and **`ADMIN_EMAILS`** was only updated moments ago—requiring a fresh production redeployment after setting the signing key so serverless functions read the updated variables.
2. **Admin Routing Into Teacher Dashboard on Other Devices**:
   - When resolving the signed-in role, any transient session-role resolution failure or stale admin email configuration causes non-student email accounts to fall back silently to the regular Teacher dashboard instead of presenting the Admin verification flow or blocking incorrect fallback.
3. **False "Verify Your Phone Number" Error After Verification**:
   - The signup gate currently deletes the verification record *before* Firebase user creation and profile persistence complete, and cached browser draft state can hold a previously verified flag even after a code expired, rotated, or was consumed—causing valid students to be rejected on submission.

### Planned Fixes
- **Fail-Safe Role Detection**: Harden server session-role validation with clear admin lookup checks (configured admin allowlist, trusted admin registry, and verified token email claims) and prevent admins from ever falling back to a teacher dashboard if elevated-role verification encounters an error.
- **Idempotent Verification Consumption**: Keep the WhatsApp verification session valid until final student account creation finishes, sync client draft verification status cleanly against server validity on focus/mount, normalize phone formats consistently, and display actionable feedback if a code actually expired.
- **Environment Checklist for Vercel**: Provide exact missing variable checklist (`BUNNY_STREAM_TOKEN_KEY` + Production redeploy trigger) alongside code parity fixes so local and Vercel behave identically.

---

## 2. Arabic-First Localization, Persistent Language & Mobile RTL Layout

### Planned Changes
- **Default to Arabic (`ar`)**: Switch initial language fallback to Arabic across the i18n initializer and root layout so first-time visitors and refreshed sessions launch in RTL Arabic automatically.
- **Unified Persistence**: Consolidate competing storage keys into a synchronized language persistence handler triggered on every language switch so refreshing any page preserves the chosen language (`ar` or `en`).
- **Complete Arabic Coverage**: Audit and translate remaining untranslated English strings across student dashboards, course views, profile modals, login/signup flows, and teacher tools.
- **Mobile RTL Layout Ergonomics**: Fix flex ordering, icon mirroring, logical spacing (`ms-`/`me-`), and button wrapping on narrow viewports (`320px`–`430px`) so Arabic labels never collide, clip, or skew layouts.

---

## 3. Login Form Biometric Adjustment
- Remove **only** the `"Fast Unlock with Face ID / Fingerprint"` action button inside the Sign-In form.
- Preserve the app-wide biometric lock overlay on app launch and foreground resume intact.

---

## 4. Visual Redesign Overhaul: Sleek Dark Slate + Amber & Blue

```
+-----------------------------------------------------------------------+
|  DESIGN TOKEN SYSTEM (60 / 30 / 10 BUDGET)                            |
|                                                                       |
|  [60%] Canvas & Deep Surface   -> Deep Slate (#090D16 / #0F172A)       |
|  [30%] Cards & Floating Modals -> Elevated Slate (#131C2E) + 1px Edge |
|  [10%] Primary Action Focus    -> Royal Blue (#2563EB -> #3B82F6)     |
|        High-Emphasis Highlights-> Warm Amber (#D97706 -> #F59E0B)     |
+-----------------------------------------------------------------------+
```

### Surfaces Redesigned
1. **Authentication Flows (Login & Student Signup)**:
   - Streamlined dark slate step cards, high-contrast input wells, crisp Amber verification badges, and Blue primary CTA hierarchy tuned for single-column mobile ergonomics.
2. **Teacher Profile & All Teacher Portal Pages**:
   - Unified dark slate surfaces across the teacher dashboard, courses, share codes, collections, analytics, calendar, watermark studio, and edit views with consistent Amber/Blue action buttons and uncluttered card spacing.
3. **Student Profile**:
   - Restructured header, scholar progress deck, unlocked course library, and quick actions using slate glass borders, warm Amber XP/streak callouts, and Blue navigation states.
4. **All Floating Modals, Dialogs & Overlays**:
   - Standardized elevation, backdrop blur, header badges, form spacing, and mobile-safe scroll containers across every dialog (Redeem Access Code, Unlock Course, Unlock Collection, Course Creation/Editing, Share Code Generator, QR Pass, and confirmation modals).

---

## 5. Strict 1–3 View Limit Enforcement

- **Eliminate Unlimited (`0`) Option**: Remove `0` and unlimited labels from all course creation forms, edit dialogs, share code generators, and voucher PDF exports.
- **UI & Schema Validation**: Restrict numeric selectors and Zod schemas strictly to integers from `1` to `3` (default `3`), clamping any legacy `0` or out-of-range course/code configuration to `3`.
- **Redemption & Access Enforcement**: Ensure course and collection access grants enforce a `1`–`3` ceiling during both code redemption and playback view counting.

---

## 6. Video Player UX, Controls Auto-Hide & Speed Fix

```
[ Video Container ]
   |-- Pointer/Touch Activity --> Controls Visible (Subtle Opacity ~55%)
   |-- Idle 3s While Playing ---> Smooth Fade-Out (Watermark Stays Visible)
   |-- Speed Selector Change ---> Sync Queue -> Applied on Ready / Play + Fallback
```

- **Auto-Hide Overlay & Navigation Bar**: Track pointer, mouse, and touch activity to reveal playback controls and seek navigation on interaction and fade them out smoothly after ~3 seconds of continuous playback.
- **Reliable Playback Speed Engine**: Build a two-way Bunny Stream Player.js / HTML5 handshake that buffers requested speed changes (`0.75x`–`2x`), confirms iframe `ready` state before dispatching rate commands, re-applies chosen speed on `play` events, and removes silent drift.
- **Reduced Button Opacity**: Soften player overlay and floating fullscreen button opacity (subtle dark slate glass at lower opacity, brightening cleanly on hover/focus) so lecture content remains unobstructed.

---

## 7. Dynamic Watermark Bounce Physics & Audio TTS Fixes

### Visual Watermark Upgrades
- **Ultra-Slow Movement Speed**: Add an `ultra_slow` (`0.2x`) option alongside `slow`, `normal`, `fast`, and `ultra_fast` in configuration types, watermark studio controls, and runtime animation loop.
- **Pixel-Accurate Corner Bounce (No Left-Edge Squeezing)**: Replace percentage-based guessing (`4%`–`68%`) with measured container and badge pixel bounds (`ResizeObserver` + `whitespace-nowrap`) so the floating watermark maintains fixed dimensions and bounces cleanly off left, right, top, and bottom walls in both RTL and LTR layouts.
- **Clean Badge Content**: Remove the `"Verified"` status pill from the moving watermark overlay.

### Audio Watermark (TTS) Overhaul
- **Remove Voice Personality Picker**: Eliminate the `female` / `male` / `child` voice selector UI and configuration overhead.
- **Silent in Settings**: Prevent automatic TTS playback inside Teacher Watermark Studio live preview; only play when the teacher clicks the explicit manual Test button.
- **Play-Once-Then-Timer Schedule**: Inside the real student video player, speak the student's audio fingerprint **once when video playback starts**, then strictly schedule subsequent announcements at the configured timer interval (e.g., every 60 minutes) without premature firing on arbitrary page clicks.
- **Cross-Browser Reliability**: Handle asynchronous `speechSynthesis.getVoices()` loading, iOS/Android user-gesture audio context unlocking on the Play tap, clean timer disposal, and Arabic/English fallback utterance routing.

---

## 8. Technical Architecture & Verification Strategy

```
  [Student / Teacher / Admin Client]
         |
         +--> Unified Language Store (Default: ar / RTL, synced keys)
         +--> Redesigned Dark Slate + Amber/Blue UI & Floating Modals
         +--> Strict 1-3 View Cap Validators + Player Speed/Auto-Hide Engine
         +--> Watermark Pixel-Bound Loop + Play-Triggered TTS Timer
         |
         v
  [Next.js API Layer & Verification Gate]
         |-- /api/auth/session-role       (Hardened Admin & Role Check)
         |-- /api/auth/whatsapp-verification/start
         |-- /api/students/signup-gate    (Idempotent Verification Check)
         |-- /api/bunny/player-token      (Signed Playback URLs)
         v
  [Firebase Auth + Firestore]
```

### End-to-End Local Testing & Cleanup Plan
1. **Isolated Browser / Session Verification**:
   - Create a temporary test student account via the full signup flow (simulating WhatsApp verification token completion and phone lock), confirm successful registration without the false verification error, and verify Arabic default + refresh persistence.
   - Verify course creation / share code generation rejects `< 1`, `> 3`, and `0` views.
   - Sign in using Admin and Teacher test flows to confirm Admin routes strictly to Admin verification/panel (never Teacher dashboard) and verify mobile RTL layouts (`375px` viewport) across redesigned pages and floating modals.
   - Verify player auto-hide, speed control changes, watermark corner bouncing, and silent Settings preview + playback-triggered TTS logic.
2. **Mandatory Post-Test Cleanup**:
   - Delete all temporary test student/teacher auth users, Firestore test documents, and verification test records immediately after verification passes.
3. **Final Build & Lint Verification**:
   - Run ESLint and full Next.js production compile checks to verify zero errors across modified modules.
