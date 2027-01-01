'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useStudent, useUser, useFirestore, useDoc, useMemoFirebase } from '@/firebase';
import { doc } from 'firebase/firestore';
import type { DynamicWatermarkConfig } from '@/lib/watermark-types';
import { DEFAULT_WATERMARK_CONFIG } from '@/lib/watermark-types';
import { ShieldAlert, Lock, AlertTriangle, EyeOff, QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { usePathname } from 'next/navigation';

interface DynamicWatermarkProps {
  studentId?: string;
  teacherId?: string;
  config?: Partial<DynamicWatermarkConfig>;
  forceCanvasStamp?: boolean;
  enableQrStamp?: boolean;
  enableAudioTts?: boolean;
  enableVisualWatermark?: boolean;
  isVideoPlaying?: boolean;
  sessionKey?: string;
  // Mock data for preview mode in teacher settings
  previewStudent?: {
    name?: string;
    phone?: string;
    barcode?: string;
    university?: string;
  };
}

export function DynamicWatermark({
  studentId,
  teacherId,
  config: overrideConfig,
  forceCanvasStamp,
  enableQrStamp,
  enableAudioTts,
  enableVisualWatermark,
  isVideoPlaying,
  sessionKey,
  previewStudent,
}: DynamicWatermarkProps) {
  const pathname = usePathname();
  const { user } = useUser();
  const effectiveStudentId = studentId || user?.uid;
  const { student } = useStudent(effectiveStudentId || '');
  const stageRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const isPublicRoute = !pathname || pathname === '/' || pathname.startsWith('/login') || pathname.startsWith('/student-login') || pathname.startsWith('/assistant-login') || pathname.startsWith('/parent-login') || pathname.startsWith('/signup') || pathname.startsWith('/teacher-signup') || pathname.startsWith('/student-signup') || pathname.startsWith('/signup-options') || pathname.startsWith('/forgot-password') || pathname.startsWith('/admin') || pathname.startsWith('/terms') || pathname.startsWith('/privacy') || pathname.startsWith('/support') || pathname.startsWith('/delete-account') || pathname.startsWith('/download-ios') || pathname.startsWith('/copyright');

  const hasStudentSession = Boolean(
    (user && !user.isAnonymous && user.uid) ||
    studentId ||
    previewStudent ||
    (typeof window !== 'undefined' && localStorage.getItem('viewingStudentId'))
  );

  // Security status states
  const [isTampered, setIsTampered] = useState(false);
  const [isDevToolsDetected, setIsDevToolsDetected] = useState(false);
  const [fullscreenEl, setFullscreenEl] = useState<Element | null>(null);

  // Fullscreen top-layer portal detection to force watermark on top of full-screen players
  useEffect(() => {
    const checkFs = () => {
      if (typeof document !== 'undefined') {
        const activeFs = document.fullscreenElement || (document as any).webkitFullscreenElement || (document as any).mozFullScreenElement;
        setFullscreenEl(activeFs || null);
      }
    };
    checkFs();
    document.addEventListener('fullscreenchange', checkFs);
    document.addEventListener('webkitfullscreenchange', checkFs);
    document.addEventListener('mozfullscreenchange', checkFs);
    return () => {
      document.removeEventListener('fullscreenchange', checkFs);
      document.removeEventListener('webkitfullscreenchange', checkFs);
      document.removeEventListener('mozfullscreenchange', checkFs);
    };
  }, []);

  const firestore = useFirestore();
  const teacherDocRef = useMemoFirebase(() => {
    if (!firestore || !teacherId) return null;
    return doc(firestore, 'teachers', teacherId);
  }, [firestore, teacherId]);
  const { data: cloudTeacher } = useDoc<any>(teacherDocRef);

  // Load teacher's saved config from props, Firestore, or localStorage
  const [teacherConfig, setTeacherConfig] = useState<DynamicWatermarkConfig>(DEFAULT_WATERMARK_CONFIG);

  useEffect(() => {
    if (overrideConfig && Object.keys(overrideConfig).length > 0) {
      setTeacherConfig({ ...DEFAULT_WATERMARK_CONFIG, ...overrideConfig });
      return;
    }

    if (cloudTeacher?.watermarkConfig) {
      setTeacherConfig({ ...DEFAULT_WATERMARK_CONFIG, ...cloudTeacher.watermarkConfig });
      if (typeof window !== 'undefined' && teacherId) {
        try {
          localStorage.setItem(`prof_watermark_${teacherId}`, JSON.stringify(cloudTeacher.watermarkConfig));
        } catch (e) {}
      }
      return;
    }

    if (typeof window !== 'undefined') {
      const activeProfTheme = localStorage.getItem('app_active_global_theme');
      const teacherKey = teacherId ? `prof_watermark_${teacherId}` : null;
      const cached = (teacherKey && localStorage.getItem(teacherKey)) ||
                     (activeProfTheme && localStorage.getItem(`watermark_${activeProfTheme}`)) ||
                     localStorage.getItem('app_active_watermark_config');

      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          setTeacherConfig({ ...DEFAULT_WATERMARK_CONFIG, ...parsed });
        } catch (e) {}
      }
    }
  }, [teacherId, overrideConfig, cloudTeacher]);

  const cfg = useMemo(() => {
    const base = {
      ...DEFAULT_WATERMARK_CONFIG,
      ...teacherConfig,
      ...(cloudTeacher?.watermarkConfig || {}),
      ...(overrideConfig || {}),
    };
    if (enableQrStamp === false) {
      base.showQrStamp = false;
    }
    if (enableAudioTts === false) {
      base.ttsEnabled = false;
    }
    if (enableVisualWatermark === false) {
      base.enabled = false;
    }
    return base;
  }, [teacherConfig, cloudTeacher, overrideConfig, enableQrStamp, enableAudioTts, enableVisualWatermark]);

  // Cached student profile fallback (for instant zero-latency rendering & offline support)
  const localCachedStudent = useMemo(() => {
    if (typeof window === 'undefined') return null;
    try {
      const idToSearch = effectiveStudentId || localStorage.getItem('viewingStudentId');
      if (idToSearch) {
        const raw = localStorage.getItem('cached_student_profile_' + idToSearch);
        if (raw) return JSON.parse(raw);
      }
      const rawGeneric = localStorage.getItem('student_profile') || localStorage.getItem('student_user_profile');
      if (rawGeneric) return JSON.parse(rawGeneric);
    } catch (e) {}
    return null;
  }, [effectiveStudentId]);

  // Display fields - strictly fetched from the watching student's profile, NOT the teacher
  const studentName = previewStudent?.name || 
                      student?.name || 
                      localCachedStudent?.name || 
                      (typeof window !== 'undefined' ? (
                        localStorage.getItem('student_name') || 
                        localStorage.getItem('studentName') || 
                        (JSON.parse(localStorage.getItem('mol5saty_active_student_profile') || '{}')?.name)
                      ) : '') ||
                      user?.displayName ||
                      user?.email?.split('@')[0] || 
                      'Registered Student';

  const studentPhone = useMemo(() => {
    if (previewStudent?.phone) return previewStudent.phone;
    if (typeof window !== 'undefined') {
      const verifiedDirect = localStorage.getItem('verified_student_phone');
      if (verifiedDirect) return verifiedDirect;
      if (effectiveStudentId) {
        const studentSpecific = localStorage.getItem('student_phone_' + effectiveStudentId);
        if (studentSpecific) return studentSpecific;
      }
    }
    if (student?.phoneNumber) return student.phoneNumber;
    if ((student as any)?.phone) return (student as any).phone;
    if (localCachedStudent?.phoneNumber) return localCachedStudent.phoneNumber;
    if (localCachedStudent?.phone) return localCachedStudent.phone;
    if (typeof window !== 'undefined') {
      try {
        const mol5satyProfile = JSON.parse(localStorage.getItem('mol5saty_active_student_profile') || '{}');
        if (mol5satyProfile?.phoneNumber) return mol5satyProfile.phoneNumber;
        if (mol5satyProfile?.phone) return mol5satyProfile.phone;
        const studentProfile = JSON.parse(localStorage.getItem('student_profile') || '{}');
        if (studentProfile?.phoneNumber) return studentProfile.phoneNumber;
        if (studentProfile?.phone) return studentProfile.phone;
      } catch (e) {}
      const directPhone = localStorage.getItem('student_phone') || 
                          localStorage.getItem('studentPhoneNumber') || 
                          localStorage.getItem('last_entered_phone');
      if (directPhone) return directPhone;
    }
    return '';
  }, [previewStudent, student, localCachedStudent, effectiveStudentId]);

  const studentCode = previewStudent?.barcode || 
                      student?.barcodeId || 
                      localCachedStudent?.barcodeId || 
                      (typeof window !== 'undefined' ? (
                        localStorage.getItem('student_barcode') || 
                        localStorage.getItem('studentBarcode') || 
                        localStorage.getItem('studentCode')
                      ) : '') ||
                      (user?.email?.includes('@universe.student') ? user.email.split('@')[0] : (user?.uid ? user.uid.slice(0, 8).toUpperCase() : 'MOL5SATY_PASS'));

  // University dynamically retrieved from student profile
  const studentUniversity = useMemo(() => {
    if (previewStudent?.university) return previewStudent.university;
    if (student?.university && student.university.trim() !== '') return student.university.trim();
    if ((student as any)?.facultyLabel && (student as any).facultyLabel.trim() !== '') return (student as any).facultyLabel.trim();
    if (student?.schoolName && student.schoolName.trim() !== '') return student.schoolName.trim();
    if (localCachedStudent?.university && localCachedStudent.university.trim() !== '') return localCachedStudent.university.trim();
    if (localCachedStudent?.facultyLabel && localCachedStudent.facultyLabel.trim() !== '') return localCachedStudent.facultyLabel.trim();
    if (localCachedStudent?.schoolName && localCachedStudent.schoolName.trim() !== '') return localCachedStudent.schoolName.trim();
    return '';
  }, [previewStudent, student, localCachedStudent]);

  // Sync external playback state via prop and CustomEvent
  const [eventIsPlaying, setEventIsPlaying] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePlayStateEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ isPlaying?: boolean }>).detail;
      if (typeof detail?.isPlaying === 'boolean') {
        setEventIsPlaying(detail.isPlaying);
      }
    };
    window.addEventListener('mol5saty_video_play_state', handlePlayStateEvent);
    return () => window.removeEventListener('mol5saty_video_play_state', handlePlayStateEvent);
  }, []);

  const effectiveIsPlaying = typeof isVideoPlaying === 'boolean' ? isVideoPlaying : eventIsPlaying;

  // State for positions & animations
  const [cornerIndex, setCornerIndex] = useState(0);
  const [isFlickering, setIsFlickering] = useState(false);
  const [wanderPos, setWanderPos] = useState({ x: 16, y: 16 });
  const wanderRef = useRef({ x: 16, y: 16, vx: 1.4, vy: 1.05 });
  const boundsRef = useRef({ stageW: 640, stageH: 360, badgeW: 210, badgeH: 64 });

  // Measure actual stage & badge pixel dimensions via ResizeObserver for zero-clipping DVD bounce
  useEffect(() => {
    const pad = 10;
    const measureBounds = () => {
      const stageEl = stageRef.current;
      const badgeEl = containerRef.current;
      const scale = Number(cfg.scale) || 1.0;

      const stageW = stageEl?.clientWidth || boundsRef.current.stageW || 640;
      const stageH = stageEl?.clientHeight || boundsRef.current.stageH || 360;
      const rawBadgeW = badgeEl?.offsetWidth || 210;
      const rawBadgeH = badgeEl?.offsetHeight || 64;
      const badgeW = Math.min(stageW - pad * 2, Math.max(60, rawBadgeW * scale));
      const badgeH = Math.min(stageH - pad * 2, Math.max(32, rawBadgeH * scale));

      boundsRef.current = { stageW, stageH, badgeW, badgeH };

      const maxX = Math.max(pad, stageW - badgeW - pad);
      const maxY = Math.max(pad, stageH - badgeH - pad);
      if (wanderRef.current.x > maxX || wanderRef.current.y > maxY) {
        wanderRef.current.x = Math.min(Math.max(pad, wanderRef.current.x), maxX);
        wanderRef.current.y = Math.min(Math.max(pad, wanderRef.current.y), maxY);
        setWanderPos({ x: wanderRef.current.x, y: wanderRef.current.y });
      }
    };

    measureBounds();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measureBounds);
      if (stageRef.current) ro.observe(stageRef.current);
      if (containerRef.current) ro.observe(containerRef.current);
    }

    window.addEventListener('resize', measureBounds);
    document.addEventListener('fullscreenchange', measureBounds);
    document.addEventListener('webkitfullscreenchange', measureBounds);

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measureBounds);
      document.removeEventListener('fullscreenchange', measureBounds);
      document.removeEventListener('webkitfullscreenchange', measureBounds);
    };
  }, [cfg.scale, cfg.size, cfg.showName, cfg.showPhone, cfg.showStudentCode, cfg.showUniversity, cfg.customText, fullscreenEl]);

  // ----------------------------------------------------
  // 1. DVD Wandering Bouncing Logic (Exact Pixel Bounds)
  // ----------------------------------------------------
  useEffect(() => {
    if (!cfg.enabled || isPublicRoute || cfg.movementType !== 'wandering') return;

    let animId: number;
    let lastTime = performance.now();
    const pad = 10;

    // Speed multiplier: ultra_slow = 0.2x, slow = 0.5x, normal = 1.0x, fast = 2.0x, ultra_fast = 3.2x
    const speedMultiplier = cfg.movementSpeed === 'ultra_slow' ? 0.2 :
                            cfg.movementSpeed === 'slow' ? 0.5 :
                            cfg.movementSpeed === 'fast' ? 2.0 :
                            cfg.movementSpeed === 'ultra_fast' ? 3.2 : 1.0;

    const baseVx = 1.4 * speedMultiplier;
    const baseVy = 1.05 * speedMultiplier;
    wanderRef.current.vx = (wanderRef.current.vx >= 0 ? 1 : -1) * baseVx;
    wanderRef.current.vy = (wanderRef.current.vy >= 0 ? 1 : -1) * baseVy;

    const updateBounce = (time: number) => {
      const delta = Math.min((time - lastTime) / 16.6, 2.5);
      lastTime = time;

      const { stageW, stageH, badgeW, badgeH } = boundsRef.current;
      const maxX = Math.max(pad, stageW - badgeW - pad);
      const maxY = Math.max(pad, stageH - badgeH - pad);

      const state = wanderRef.current;
      state.x += state.vx * delta;
      state.y += state.vy * delta;

      if (state.x <= pad) {
        state.x = pad;
        state.vx = Math.abs(state.vx);
      } else if (state.x >= maxX) {
        state.x = maxX;
        state.vx = -Math.abs(state.vx);
      }

      if (state.y <= pad) {
        state.y = pad;
        state.vy = Math.abs(state.vy);
      } else if (state.y >= maxY) {
        state.y = maxY;
        state.vy = -Math.abs(state.vy);
      }

      setWanderPos({ x: Math.round(state.x * 10) / 10, y: Math.round(state.y * 10) / 10 });
      animId = requestAnimationFrame(updateBounce);
    };

    animId = requestAnimationFrame(updateBounce);
    return () => cancelAnimationFrame(animId);
  }, [cfg.enabled, isPublicRoute, cfg.movementType, cfg.movementSpeed]);

  // ----------------------------------------------------
  // 2. Corner Cycling Logic
  // ----------------------------------------------------
  useEffect(() => {
    if (cfg.movementType !== 'corner_cycle') return;
    const cornerMs = cfg.movementSpeed === 'ultra_slow' ? 24000 :
                     cfg.movementSpeed === 'slow' ? 14000 :
                     cfg.movementSpeed === 'fast' ? 4000 :
                     cfg.movementSpeed === 'ultra_fast' ? 2000 : 8000;
    const interval = setInterval(() => {
      setCornerIndex(prev => (prev + 1) % 5);
    }, cornerMs);
    return () => clearInterval(interval);
  }, [cfg.movementType, cfg.movementSpeed]);

  // ----------------------------------------------------
  // 3. Flickering Effect (stealth flash every X seconds)
  // ----------------------------------------------------
  useEffect(() => {
    if (!cfg.flickerEnabled) return;
    const sec = Math.max(15, cfg.flickerIntervalSeconds || 40) * 1000;

    const interval = setInterval(() => {
      setIsFlickering(true);
      setTimeout(() => {
        setIsFlickering(false);
      }, 2500);
    }, sec);

    return () => clearInterval(interval);
  }, [cfg.flickerEnabled, cfg.flickerIntervalSeconds]);

  // ----------------------------------------------------
  // 4. Text-To-Speech (Audio Watermark - Web Speech API)
  // ----------------------------------------------------
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const activeUtteranceStartedAtRef = useRef<number>(0);
  const utteranceSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSpokenOnStartRef = useRef(false);
  const lastSpokenAtRef = useRef(0);
  const activePlaybackMsRef = useRef(0);

  const isTtsAllowed = useMemo(() => {
    return Boolean(cfg.ttsEnabled) && enableAudioTts !== false;
  }, [cfg.ttsEnabled, enableAudioTts]);

  const ttsIntervalMs = useMemo(() => {
    const mins = Math.max(1, Number(cfg.ttsIntervalMinutes) || 15);
    return mins * 60 * 1000;
  }, [cfg.ttsIntervalMinutes]);

  const clearTtsTimers = useCallback(() => {
    if (utteranceSafetyTimerRef.current) {
      clearTimeout(utteranceSafetyTimerRef.current);
      utteranceSafetyTimerRef.current = null;
    }
    if (speakDelayTimerRef.current) {
      clearTimeout(speakDelayTimerRef.current);
      speakDelayTimerRef.current = null;
    }
  }, []);

  // Reset per-video TTS state when switching to a different lesson/video
  useEffect(() => {
    hasSpokenOnStartRef.current = false;
    lastSpokenAtRef.current = 0;
    activePlaybackMsRef.current = 0;
    activeUtteranceRef.current = null;
    activeUtteranceStartedAtRef.current = 0;
    clearTtsTimers();
  }, [sessionKey, clearTtsTimers]);

  const speakWatermarkAudio = useCallback((isManualTest = false, forceScheduled = false) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (previewStudent && !isManualTest) return;

    if (!isTtsAllowed && !isManualTest) {
      clearTtsTimers();
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch (e) {}
      activeUtteranceRef.current = null;
      activeUtteranceStartedAtRef.current = 0;
      return;
    }

    const now = Date.now();
    // Auto-clear stale active utterance reference (browsers frequently drop onend when video audio plays)
    if (
      activeUtteranceRef.current &&
      activeUtteranceStartedAtRef.current > 0 &&
      now - activeUtteranceStartedAtRef.current > 12000
    ) {
      activeUtteranceRef.current = null;
      activeUtteranceStartedAtRef.current = 0;
    }

    // Guard against duplicate rapid triggers while NEVER blocking a genuine scheduled interval
    if (!isManualTest && !forceScheduled) {
      const isFreshActive =
        Boolean(activeUtteranceRef.current) &&
        now - activeUtteranceStartedAtRef.current < 12000;
      if (isFreshActive) {
        return;
      }
      if (lastSpokenAtRef.current > 0 && now - lastSpokenAtRef.current < Math.max(4000, ttsIntervalMs - 2000)) {
        return;
      }
    }

    if (!isManualTest) {
      lastSpokenAtRef.current = now;
    }

    clearTtsTimers();

    try {
      const synth = window.speechSynthesis;
      if (synth.paused) {
        synth.resume();
      }
      synth.cancel();

      const uniPhrase = cfg.showUniversity && studentUniversity ? `، ${studentUniversity}` : '';
      const arabicPhrase = `تنبيه أمني. محتوى مرخص للطالب ${studentName}، كود الطالب ${studentCode}، هاتف ${studentPhone}${uniPhrase}.`;
      const utterance = new SpeechSynthesisUtterance(arabicPhrase);
      activeUtteranceRef.current = utterance;
      activeUtteranceStartedAtRef.current = Date.now();

      utterance.pitch = 1.0;
      utterance.rate = 0.94;
      utterance.volume = 1.0;
      utterance.lang = 'ar-SA';

      const finishUtterance = () => {
        if (activeUtteranceRef.current === utterance) {
          activeUtteranceRef.current = null;
          activeUtteranceStartedAtRef.current = 0;
        }
        if (utteranceSafetyTimerRef.current) {
          clearTimeout(utteranceSafetyTimerRef.current);
          utteranceSafetyTimerRef.current = null;
        }
      };

      utterance.onend = finishUtterance;
      utterance.onerror = finishUtterance;

      let spoken = false;
      const applyVoiceAndSpeak = () => {
        if (spoken) return;
        spoken = true;
        try {
          if (!isTtsAllowed && !isManualTest) {
            synth.cancel();
            finishUtterance();
            return;
          }
          const voices = synth.getVoices() || [];
          const arVoices = voices.filter(v =>
            v.lang?.toLowerCase().startsWith('ar') ||
            v.name?.toLowerCase().includes('arabic') ||
            v.lang?.includes('ar-EG') ||
            v.lang?.includes('ar-SA') ||
            v.lang?.includes('ar')
          );
          const enVoices = voices.filter(v => v.lang?.toLowerCase().startsWith('en'));

          if (arVoices.length > 0) {
            utterance.voice = arVoices[0];
          } else if (enVoices.length > 0) {
            utterance.voice = enVoices[0];
          } else if (voices.length > 0) {
            utterance.voice = voices[0];
          }

          if (synth.paused) {
            synth.resume();
          }
          if (!isManualTest) {
            lastSpokenAtRef.current = Date.now();
          }
          activeUtteranceStartedAtRef.current = Date.now();
          synth.speak(utterance);

          // Safety cleanup so a dropped browser onend event can never permanently lock future intervals
          utteranceSafetyTimerRef.current = setTimeout(() => {
            finishUtterance();
          }, 15000);
        } catch {
          finishUtterance();
        }
      };

      // Yield ~60ms after synth.cancel() so Chromium/Edge does not silently cancel the newly queued utterance
      speakDelayTimerRef.current = setTimeout(() => {
        speakDelayTimerRef.current = null;
        const initialVoices = synth.getVoices();
        if (!initialVoices || initialVoices.length === 0) {
          synth.onvoiceschanged = () => {
            applyVoiceAndSpeak();
            synth.onvoiceschanged = null;
          };
          setTimeout(() => {
            if (!spoken) {
              applyVoiceAndSpeak();
            }
          }, 220);
        } else {
          applyVoiceAndSpeak();
        }
      }, 60);
    } catch {}
  }, [studentName, studentCode, studentPhone, studentUniversity, cfg.showUniversity, isTtsAllowed, previewStudent, ttsIntervalMs, clearTtsTimers]);

  const speakWatermarkRef = useRef(speakWatermarkAudio);
  useEffect(() => {
    speakWatermarkRef.current = speakWatermarkAudio;
  }, [speakWatermarkAudio]);

  // Event listener for explicit manual test trigger & mobile Safari/Chrome Play gesture unlock
  useEffect(() => {
    const handleManualTTS = () => {
      speakWatermarkRef.current(true, true);
    };
    const handleTtsUnlock = () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
          window.speechSynthesis.getVoices();
        } catch {}
      }
    };
    window.addEventListener('trigger_watermark_tts_test', handleManualTTS);
    window.addEventListener('mol5saty_tts_unlock', handleTtsUnlock);
    return () => {
      window.removeEventListener('trigger_watermark_tts_test', handleManualTTS);
      window.removeEventListener('mol5saty_tts_unlock', handleTtsUnlock);
    };
  }, []);

  // Stop any active speech immediately when leaving the player / unmounting
  useEffect(() => {
    return () => {
      clearTtsTimers();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      activeUtteranceRef.current = null;
      activeUtteranceStartedAtRef.current = 0;
    };
  }, [clearTtsTimers]);

  // Live playback TTS lifecycle: silent in preview, speaks ONCE on first Play,
  // then repeats accurately after every ttsIntervalMs of active playback
  useEffect(() => {
    if (previewStudent) return;

    if (!isTtsAllowed) {
      clearTtsTimers();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch {}
      }
      activeUtteranceRef.current = null;
      activeUtteranceStartedAtRef.current = 0;
      return;
    }

    if (!effectiveIsPlaying) {
      return;
    }

    // Speak once when playback starts for the first time in this lesson
    if (!hasSpokenOnStartRef.current) {
      hasSpokenOnStartRef.current = true;
      activePlaybackMsRef.current = 0;
      speakWatermarkRef.current(false, false);
    }

    // Track active playback time accurately at 1-second resolution so repeats fire right on schedule
    let lastTickAt = Date.now();
    const ticker = setInterval(() => {
      const now = Date.now();
      const delta = Math.max(0, now - lastTickAt);
      lastTickAt = now;
      activePlaybackMsRef.current += delta;

      if (activePlaybackMsRef.current >= ttsIntervalMs) {
        activePlaybackMsRef.current = 0;
        speakWatermarkRef.current(false, true);
      }
    }, 1000);

    return () => {
      clearInterval(ticker);
    };
  }, [previewStudent, isTtsAllowed, effectiveIsPlaying, ttsIntervalMs, clearTtsTimers]);

  // ----------------------------------------------------
  // 5. Anti-Inspect & DevTools Lock (Block F12, Shortcuts, ContextMenu)
  // ----------------------------------------------------
  useEffect(() => {
    if (previewStudent) return; // Don't block teacher settings studio
    if (!cfg.antiTamperShieldEnabled) return;

    // A. Disable ContextMenu / Right-Click on Protected Video
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      return false;
    };

    // B. Block DevTools Shortcuts (F12, Ctrl+Shift+I/J/C, Cmd+Option+I/J/C, Ctrl+U)
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          Boolean(target.closest?.('input, textarea, select, [contenteditable="true"]')))
      ) {
        return; // Never intercept when user is typing in form fields or passwords
      }

      const isCmdOrCtrl = e.metaKey || e.ctrlKey;
      const key = e.key ? e.key.toLowerCase() : '';

      // F12 and F2 keys
      if (e.key === 'F12' || e.keyCode === 123 || e.key === 'F2' || e.keyCode === 113) {
        e.preventDefault();
        e.stopPropagation();
        setIsTampered(true);
        return false;
      }

      // Ctrl/Cmd + Shift + I (Inspect) or J (Console) or C (Inspect Element)
      if (isCmdOrCtrl && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) {
        e.preventDefault();
        e.stopPropagation();
        setIsTampered(true);
        return false;
      }

      // Ctrl/Cmd + U (View Source)
      if (isCmdOrCtrl && key === 'u') {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }

      // Mac Option+Cmd+I / J / C
      if (e.altKey && e.metaKey && (key === 'i' || key === 'j' || key === 'c')) {
        e.preventDefault();
        e.stopPropagation();
        setIsTampered(true);
        return false;
      }
    };

    // C. DevTools Window Resize / Split detection (Desktop only, ignores mobile virtual keyboards)
    const checkDevTools = () => {
      const isMobileOrTouch = typeof window !== 'undefined' && (
        'ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent)
      );
      if (isMobileOrTouch) {
        setIsDevToolsDetected(false);
        return;
      }

      const activeTag = document.activeElement?.tagName?.toUpperCase();
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
        setIsDevToolsDetected(false);
        return;
      }

      if (typeof window !== 'undefined' && window.visualViewport && window.visualViewport.height < window.innerHeight - 80) {
        setIsDevToolsDetected(false);
        return;
      }

      const threshold = 170;
      const widthThreshold = window.outerWidth - window.innerWidth > threshold;
      const heightThreshold = window.outerHeight - window.innerHeight > threshold;
      if (widthThreshold || heightThreshold) {
        setIsDevToolsDetected(true);
      } else {
        setIsDevToolsDetected(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true, passive: false });
    window.addEventListener('resize', checkDevTools);
    document.addEventListener('contextmenu', handleContextMenu);

    const devToolsInterval = setInterval(checkDevTools, 2000);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('resize', checkDevTools);
      document.removeEventListener('contextmenu', handleContextMenu);
      clearInterval(devToolsInterval);
    };
  }, [cfg.antiTamperShieldEnabled, previewStudent]);

  // ----------------------------------------------------
  // 6. MutationObserver Watchdog (Instant Tamper Detection & Self-Healing)
  // ----------------------------------------------------
  useEffect(() => {
    if (previewStudent) return; // Don't activate self-healing in preview mode
    if (!cfg.antiTamperShieldEnabled) return;
    if (!containerRef.current) return;

    const targetNode = containerRef.current;
    const parentNode = targetNode.parentElement;

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        // Detect removal of watermark node
        if (mutation.type === 'childList') {
          for (const removed of Array.from(mutation.removedNodes)) {
            if (removed === targetNode) {
              setIsTampered(true);
              if (parentNode) {
                parentNode.appendChild(targetNode);
              }
            }
          }
        }

        // Detect style tampering (display: none, opacity: 0, visibility: hidden, etc.)
        if (mutation.type === 'attributes' && mutation.attributeName === 'style') {
          const style = window.getComputedStyle(targetNode);
          if (
            style.display === 'none' ||
            style.visibility === 'hidden' ||
            parseFloat(style.opacity || '1') <= 0.05
          ) {
            setIsTampered(true);
            targetNode.style.display = 'block';
            targetNode.style.visibility = 'visible';
            targetNode.style.opacity = '1';
          }
        }
      }
    });

    observer.observe(targetNode, {
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden'],
    });

    if (parentNode) {
      observer.observe(parentNode, {
        childList: true,
      });
    }

    return () => observer.disconnect();
  }, [cfg.antiTamperShieldEnabled, previewStudent]);

  // ----------------------------------------------------
  // 7. Dual-Layer HTML5 Canvas Security Stamp (Direct raster rendering)
  // ----------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderCanvasStamp = () => {
      const parent = canvas.parentElement;
      const width = parent?.clientWidth || 640;
      const height = parent?.clientHeight || 360;

      // Hi-DPI crisp rendering
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Setup font and style for watermark stamp: crisp, clean typography with high visibility
      ctx.font = 'bold 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetX = 1;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';

      const studentDisplayName = studentName || 'طالب مسجل';
      const studentDisplayCode = studentCode || 'ID-SECURED';
      const studentDisplayPhone = studentPhone || '01XXXXXXXXX';
      const uniStamp = cfg.showUniversity && studentUniversity ? ` • ${studentUniversity}` : '';
      const stampText = `[SECURED] ${studentDisplayName} • ${studentDisplayCode} • ${studentDisplayPhone}${uniStamp}`;

      // Dynamically measure exact text width so words NEVER overlap or collide
      const textMetrics = ctx.measureText(stampText);
      const textWidth = Math.ceil(textMetrics.width);

      // Clean, generous spacing: wide horizontal and vertical gaps guarantee no overlapping or mushy text
      const stepX = Math.max(textWidth + 180, 420);
      const stepY = 190;

      // Rotate canvas diagonally
      ctx.translate(width / 2, height / 2);
      ctx.rotate((-20 * Math.PI) / 180);
      ctx.translate(-width / 2, -height / 2);

      const boundExtent = Math.max(width, height) * 2;
      let rowIndex = 0;

      for (let y = -boundExtent; y < boundExtent * 2; y += stepY) {
        // Stagger every other row for an aesthetic, non-colliding diamond pattern
        const rowOffset = (rowIndex % 2 === 0) ? 0 : stepX / 2;
        for (let x = -boundExtent; x < boundExtent * 2; x += stepX) {
          ctx.fillText(stampText, x + rowOffset, y);
        }
        rowIndex++;
      }

      ctx.restore();
    };

    renderCanvasStamp();

    // Re-render on container resize & fullscreen changes
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      resizeObserver = new ResizeObserver(() => {
        renderCanvasStamp();
      });
      resizeObserver.observe(canvas.parentElement);
    }

    const handleWindowResize = () => renderCanvasStamp();
    window.addEventListener('resize', handleWindowResize);
    document.addEventListener('fullscreenchange', handleWindowResize);
    document.addEventListener('webkitfullscreenchange', handleWindowResize);

    // Continuously keep canvas stamp updated so it never fades or clears out
    const renderInterval = setInterval(() => {
      renderCanvasStamp();
    }, 1200);

    return () => {
      clearInterval(renderInterval);
      window.removeEventListener('resize', handleWindowResize);
      document.removeEventListener('fullscreenchange', handleWindowResize);
      document.removeEventListener('webkitfullscreenchange', handleWindowResize);
      if (resizeObserver) resizeObserver.disconnect();
    };
  }, [studentName, studentCode, studentPhone, studentUniversity, cfg.showUniversity, fullscreenEl]);

  const isVideoOrCourseView = Boolean(
    previewStudent ||
    forceCanvasStamp ||
    pathname?.includes('/courses') ||
    pathname?.includes('/watch') ||
    pathname?.includes('/lesson') ||
    fullscreenEl
  );

  // Strictly block rendering ONLY on public landing/auth pages, BUT NEVER during video/course playback!
  if (!isVideoOrCourseView && (!cfg.enabled || isPublicRoute)) return null;

  // Compute Coordinates / Classes based on movement type
  let positionStyle: React.CSSProperties = {};

  if (cfg.movementType === 'wandering') {
    positionStyle = {
      position: 'absolute',
      left: `${wanderPos.x}px`,
      top: `${wanderPos.y}px`,
      right: 'auto',
      bottom: 'auto',
      transition: 'none',
    };
  } else if (cfg.movementType === 'corner_cycle') {
    const corners = [
      { top: '6%', left: '4%' },
      { top: '6%', right: '4%' },
      { bottom: '12%', left: '4%' },
      { bottom: '12%', right: '4%' },
      { top: '45%', left: '40%' },
    ];
    positionStyle = {
      position: 'absolute',
      ...corners[cornerIndex],
      transition: 'all 1.2s cubic-bezier(0.4, 0, 0.2, 1)',
    };
  } else if (cfg.movementType === 'floating_pulse') {
    positionStyle = {
      position: 'absolute',
      top: '40%',
      left: '30%',
      animation: 'dynamicWatermarkFloat 6s ease-in-out infinite',
    };
  } else {
    // Fixed or custom
    if (cfg.fixedPosition === 'center') {
      positionStyle = {
        position: 'absolute',
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
      };
    } else if (cfg.fixedPosition === 'top-left') {
      positionStyle = { position: 'absolute', top: '6%', left: '4%' };
    } else if (cfg.fixedPosition === 'top-right') {
      positionStyle = { position: 'absolute', top: '6%', right: '4%' };
    } else if (cfg.fixedPosition === 'bottom-left') {
      positionStyle = { position: 'absolute', bottom: '12%', left: '4%' };
    } else if (cfg.fixedPosition === 'bottom-right') {
      positionStyle = { position: 'absolute', bottom: '12%', right: '4%' };
    } else if (cfg.fixedPosition === 'custom') {
      positionStyle = {
        position: 'absolute',
        left: `${cfg.customX ?? 20}%`,
        top: `${cfg.customY ?? 20}%`,
      };
    }
  }

  // Moving Dynamic Badge Frame & Border styling
  const activeFrameShape = cfg.frameShape || cfg.borderStyle || 'thin';
  const activeFrameColor = cfg.frameColor || cfg.borderColor || cfg.textColor || '#22c55e';

  let borderCss = 'none';
  let boxShadowCss = 'none';
  let borderRadiusCss = '1rem';

  if (activeFrameShape === 'none') {
    borderCss = 'none';
    boxShadowCss = 'none';
  } else if (activeFrameShape === 'thin') {
    borderCss = `1.5px solid ${activeFrameColor}`;
    boxShadowCss = `0 4px 15px rgba(0, 0, 0, 0.6)`;
  } else if (activeFrameShape === 'glow') {
    borderCss = `1.5px solid ${activeFrameColor}`;
    boxShadowCss = `0 0 20px ${activeFrameColor}77, 0 8px 30px rgba(0, 0, 0, 0.8)`;
  } else if (activeFrameShape === 'rounded_card') {
    borderCss = `2px solid ${activeFrameColor}`;
    borderRadiusCss = '1.25rem';
    boxShadowCss = `0 10px 30px rgba(0, 0, 0, 0.9), 0 0 15px ${activeFrameColor}44`;
  } else if (activeFrameShape === 'thick') {
    borderCss = `3px solid ${activeFrameColor}`;
    boxShadowCss = `0 0 16px rgba(0,0,0,0.9)`;
  }

  // Active opacity for moving badge (minimum 0.75 in course view so it is never invisible)
  const currentOpacity = isFlickering ? 0.98 : Math.max(0.75, cfg.opacity || 0.75);

  // Diagonal Parallel Text Watermark Customization
  const textStampOpacity = cfg.textStampOpacity ?? 0.40;
  const stampPhone = cfg.stampShowPhone ?? true; // Mandatory default: phone number
  const stampName = cfg.stampShowName ?? true;
  const stampCode = cfg.stampShowStudentCode ?? true;
  const stampUni = cfg.stampShowUniversity ?? false;

  const isVisualEnabled = cfg.enabled !== false && enableVisualWatermark !== false;
  const isQrEnabled = cfg.showQrStamp !== false && enableQrStamp !== false;

  const stampContentParts: string[] = [];
  if (stampName) stampContentParts.push(studentName || 'طالب مصرح');
  if (stampCode) stampContentParts.push(`ID: ${studentCode || 'ID-VERIFIED'}`);
  if (stampPhone) stampContentParts.push(studentPhone || '01XXXXXXXXX');
  if (stampUni && studentUniversity) stampContentParts.push(studentUniversity);

  const formattedStampText = `[SECURED] ${stampContentParts.length > 0 ? stampContentParts.join(' • ') : (studentPhone || '01XXXXXXXXX')}`;

  const watermarkNodes = (
    <>
      <div
        ref={stageRef}
        dir="ltr"
        className="absolute inset-0 pointer-events-none select-none z-30 overflow-hidden"
        style={{ userSelect: 'none', WebkitUserSelect: 'none', pointerEvents: 'none' }}
      >
        {/* 1. Permanent HTML/SVG Parallel Lines Security Stamp Overlay (Only if Visual Watermark is enabled) */}
        {isVideoOrCourseView && isVisualEnabled && (
          <div 
            className="absolute inset-0 pointer-events-none select-none z-30 w-full h-full overflow-hidden"
            style={{ userSelect: 'none', WebkitUserSelect: 'none', pointerEvents: 'none', opacity: textStampOpacity }}
          >
            <svg className="w-full h-full pointer-events-none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern
                  id="parallel-text-watermark-pattern"
                  width="480"
                  height="190"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(-20)"
                >
                  <text
                    x="20"
                    y="60"
                    fill="#ffffff"
                    fontSize="13"
                    fontWeight="bold"
                    fontFamily="monospace"
                    opacity="0.9"
                    style={{ textShadow: '1px 1px 3px rgba(0,0,0,0.9), -1px -1px 3px rgba(0,0,0,0.9)' }}
                  >
                    {formattedStampText}
                  </text>
                  <text
                    x="260"
                    y="155"
                    fill={activeFrameColor}
                    fontSize="13"
                    fontWeight="bold"
                    fontFamily="monospace"
                    opacity="0.9"
                    style={{ textShadow: '1px 1px 3px rgba(0,0,0,0.9), -1px -1px 3px rgba(0,0,0,0.9)' }}
                  >
                    {formattedStampText}
                  </text>
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#parallel-text-watermark-pattern)" />
            </svg>
          </div>
        )}

        {/* 2. HTML5 Canvas Security Stamp (Raster layer rendered directly on screen) - Only if Visual Watermark is enabled */}
        {isVideoOrCourseView && isVisualEnabled && (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 pointer-events-none select-none z-35 w-full h-full"
            style={{ pointerEvents: 'none', userSelect: 'none' }}
          />
        )}

        {/* 3. Primary Dynamic Watermark Badge (Only if Visual Watermark is enabled) */}
        {isVisualEnabled && (
          <div
            ref={containerRef}
            id="dynamic-watermark-protected-badge"
            className="pointer-events-none select-none z-50 transition-opacity duration-300 w-max max-w-[85%]"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            style={{
              ...positionStyle,
              opacity: currentOpacity,
              transform: `${positionStyle.transform || ''} scale(${cfg.scale || 1.0})`.trim(),
              transformOrigin: cfg.movementType === 'wandering' ? 'top left' : 'center center',
              userSelect: 'none',
              WebkitUserSelect: 'none',
            }}
          >
            <div
              dir="rtl"
              className="px-3.5 py-2 backdrop-blur-md font-mono font-bold tracking-wide text-start shadow-2xl flex flex-col gap-1 transition-all w-max max-w-full"
              style={{
                backgroundColor: cfg.bgColor || 'rgba(10, 15, 20, 0.88)',
                color: cfg.textColor || '#22c55e',
                fontSize: `${Math.max(12, cfg.size || 14)}px`,
                border: borderCss,
                borderRadius: borderRadiusCss,
                boxShadow: boxShadowCss,
                textShadow: '0 2px 4px rgba(0,0,0,0.9), 0 0 8px rgba(0,0,0,0.8)',
              }}
            >
              {cfg.showName && (
                <div className="font-extrabold flex items-center gap-2 border-b border-white/10 pb-1 whitespace-nowrap">
                  <span className="opacity-95 text-white">{studentName || 'طالب مسجل'}</span>
                </div>
              )}

              <div className="flex items-center gap-2 text-[0.85em] opacity-90 whitespace-nowrap tabular-nums">
                {cfg.showStudentCode && (
                  <span className="text-amber-400/90 font-mono font-bold">
                    ID: {studentCode}
                  </span>
                )}
                {cfg.showPhone && studentPhone && (
                  <>
                    <span className="text-white/30">•</span>
                    <span className="text-slate-200/90 font-mono">{studentPhone}</span>
                  </>
                )}
              </div>

              {cfg.showUniversity && studentUniversity && (
                <div className="text-[0.75em] text-slate-300/80 font-sans truncate max-w-[260px]">
                  {studentUniversity}
                </div>
              )}

              {cfg.customText && (
                <div className="text-[0.75em] text-blue-400 font-sans truncate max-w-[260px]">
                  {cfg.customText}
                </div>
              )}
            </div>

            <style dangerouslySetInnerHTML={{ __html: `
              @keyframes dynamicWatermarkFloat {
                0%, 100% {
                  transform: translateY(0px) scale(0.96);
                }
                50% {
                  transform: translateY(-20px) scale(1.06);
                }
              }
            `}} />
          </div>
        )}

        {/* High-Res QR Code Pass Stamp Overlay (Only if QR Stamp is enabled) */}
        {isQrEnabled && studentCode && (
          <div 
            className={`absolute z-30 pointer-events-none select-none p-2.5 rounded-2xl bg-[#0F172A]/85 border border-blue-500/40 backdrop-blur-md shadow-2xl flex items-center gap-3 animate-in fade-in duration-300 ${
              cfg.qrPosition === 'top-right' ? 'top-4 right-4' :
              cfg.qrPosition === 'top-left' ? 'top-4 left-4' :
              cfg.qrPosition === 'bottom-right' ? 'bottom-4 right-4' : 'bottom-4 left-4'
            }`}
            style={{ opacity: cfg.opacity ? Math.max(0.65, cfg.opacity) : 0.85 }}
          >
            <div className="bg-white p-1 rounded-xl shadow-inner">
              <QRCodeSVG value={studentCode} size={cfg.qrSize || 44} level="H" />
            </div>
            <div className="text-right font-mono leading-tight">
              <div className="text-[9px] text-amber-400 font-extrabold tracking-wider uppercase flex items-center justify-end gap-1">
                <QrCode className="w-2.5 h-2.5 inline" />
                <span>{cfg.qrPassTitle || 'SECURE DIGITAL PASS'}</span>
              </div>
              <div className="text-[11px] text-white font-bold max-w-[130px] truncate">{studentName}</div>
              <div className="text-[9px] text-slate-400 font-mono tabular-nums">{studentCode}</div>
            </div>
          </div>
        )}
      </div>

      {/* 3. Anti-Tamper & DevTools Shield Lockout (Activates if DevTools / DOM deletion detected) */}
      {(isTampered || isDevToolsDetected) && (
        <div
          className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#090D16]/95 backdrop-blur-xl text-white p-6 select-none"
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <div className="max-w-md p-6 rounded-3xl bg-[#131C2E] border border-red-500/40 text-center space-y-4 shadow-2xl animate-in zoom-in-95 duration-150">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-500">
              <ShieldAlert className="w-8 h-8 animate-bounce" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-base sm:text-lg font-black text-red-400 flex items-center justify-center gap-2">
                <Lock className="w-5 h-5" />
                <span>حماية المحتوى: تم رصد محاولة فحص أو إزالة العلامة المائية</span>
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                يُمنع منعاً باتاً فتح أدوات الفحص (Inspect Element / DevTools) أو التلاعب بالعلامة المائية الرقمية. تم حظر العرض وحماية الفيديو فوراً.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-red-950/40 border border-red-900/50 text-[11px] text-red-300 font-medium">
              تم إيقاف التشغيل مؤقتاً لحماية المحتوى عند رصد محاولة فحص أو تعديل الصفحة.
            </div>

            <button
              type="button"
              onClick={() => {
                setIsTampered(false);
                setIsDevToolsDetected(false);
              }}
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-xs font-bold text-white transition-all shadow-md cursor-pointer"
            >
              إغلاق أدوات الفحص واستئناف المشاهدة
            </button>
          </div>
        </div>
      )}
    </>
  );

  // If a top-level fullscreen element is active (e.g. video player went full screen), portal directly into it
  if (fullscreenEl && typeof document !== 'undefined') {
    const targetNode = (fullscreenEl.tagName === 'IFRAME' || fullscreenEl.tagName === 'VIDEO') && fullscreenEl.parentElement 
      ? fullscreenEl.parentElement 
      : fullscreenEl;

    // If the targetNode already contains our containerRef, we are already naturally rendered inside the fullscreen container
    if (containerRef.current && targetNode.contains(containerRef.current)) {
      return watermarkNodes;
    }

    return createPortal(
      <div className="absolute inset-0 z-[2147483647] pointer-events-none w-full h-full overflow-hidden">
        {watermarkNodes}
      </div>,
      targetNode
    );
  }

  return watermarkNodes;
}
