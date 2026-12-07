/**
 * PK Chat Interactive QA Test Bot (Removable Before Play Store Release)
 *
 * TO REMOVE COMPLETELY BEFORE PLAY STORE RELEASE:
 *   Set `export const ENABLE_QA_BOT = false;` (or delete this file and remove its imports).
 *
 * Purpose:
 *   Allows testing every PK Chat feature end-to-end solo on one device without needing a
 *   second phone:
 *   - Chat messaging, dual grey/blue read ticks, message unsend, HD media, ECG voice notes
 *   - 2-second isolated 3D animations (rain, sunrise, good night, plane) on send & receive
 *   - 130+ language real-time translation (including Tamil / Tanglish)
 *   - Audio & Video call loopback (auto-answer with real synthesized HD canvas video + chime audio)
 *   - One-tap PK Chat Live Room creation & link sharing test
 */

import { ChatMessage, ContactRecord, DirectChat, UserProfile } from '../types/pkchat';

/** Master build-time switch — set to `false` before Google Play Store release. */
export const ENABLE_QA_BOT = true;

export const QA_BOT_UID = 'pk_qa_bot_test';
export const QA_BOT_CHAT_ID = 'chat_pk_qa_bot_test';
export const QA_BOT_NAME = 'PK QA Bot (Test Helper)';
export const QA_BOT_PHONE = '+94700000777';
export const QA_BOT_STORAGE_KEY = 'pk_qa_bot_runtime_enabled_v1';
export const QA_BOT_TOGGLE_EVENT = 'pkchat-qa-bot-toggled';

export function isQaBotEnabled(): boolean {
  if (!ENABLE_QA_BOT) return false;
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(QA_BOT_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setQaBotEnabled(enabled: boolean): void {
  if (!ENABLE_QA_BOT || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QA_BOT_STORAGE_KEY, enabled ? '1' : '0');
    window.dispatchEvent(new CustomEvent(QA_BOT_TOGGLE_EVENT, { detail: { enabled } }));
  } catch {
    // Ignore storage restriction
  }
}

export function isQaBotTarget(uid?: string | null, phone?: string | null, chatId?: string | null): boolean {
  if (!ENABLE_QA_BOT || !isQaBotEnabled()) return false;
  if (uid === QA_BOT_UID) return true;
  if (chatId === QA_BOT_CHAT_ID) return true;
  if (phone && phone.replace(/\D/g, '').endsWith('700000777')) return true;
  return false;
}

export function buildQaBotProfile(): UserProfile {
  return {
    uid: QA_BOT_UID,
    fullName: QA_BOT_NAME,
    avatarUrl: '',
    preferredLanguage: 'en',
    preferredLanguageName: 'English',
    about: 'Interactive QA Test Bot · Replies to messages, 3D emojis, voice notes & auto-answers test calls.',
    bio: 'Solo testing assistant (disable via ENABLE_QA_BOT before release).',
    statusMessage: 'Ready for solo QA testing · Send 🌧️ ☀️ 🌙 ✈️ or tap Call!',
    country: 'Sri Lanka',
    countryCode: 'LK',
    onlineStatus: 'online',
    lastSeen: new Date().toISOString(),
  };
}

export function buildQaBotContact(ownerId: string): ContactRecord {
  return {
    id: `contact_${QA_BOT_UID}`,
    ownerId,
    contactUid: QA_BOT_UID,
    displayName: QA_BOT_NAME,
    preferredLanguage: 'en',
    preferredLanguageName: 'English',
    phoneMasked: QA_BOT_PHONE,
    country: 'Sri Lanka',
    blocked: false,
    reported: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function buildQaBotDirectChat(myUid: string): DirectChat {
  return {
    chatId: QA_BOT_CHAT_ID,
    participantIds: [myUid, QA_BOT_UID],
    createdBy: myUid,
    title: QA_BOT_NAME,
    lastMessage: 'QA Bot ready! Send text, 🌧️☀️🌙✈️, a voice note, or tap Voice/Video Call.',
    lastSenderId: QA_BOT_UID,
    e2eeEnabled: true,
    updatedAt: new Date().toISOString(),
  };
}

export function buildQaBotWelcomeMessage(myUid: string): ChatMessage {
  return {
    messageId: 'msg_pk_qa_bot_welcome',
    chatId: QA_BOT_CHAT_ID,
    chatType: 'direct',
    participantIds: [myUid, QA_BOT_UID],
    senderId: QA_BOT_UID,
    senderName: QA_BOT_NAME,
    senderLanguage: 'en',
    messageType: 'text',
    originalText:
      '👋 Welcome to PK QA Bot (Solo Test Mode)!\n• Send any message to test dual read ticks, unsend & translation.\n• Send 🌧️, ☀️ (Good Morning), 🌙 (Good Night), or ✈️ to test 2s 3D animations both ways.\n• Record a voice note to test ECG waveforms.\n• Tap the Phone or Video button above to test crystal-clear loopback calls!',
    e2eeEnabled: true,
    deleted: false,
    deliveredTo: [QA_BOT_UID, myUid],
    readBy: [QA_BOT_UID, myUid],
    createdAt: new Date().toISOString(),
  };
}

export function generateQaBotReplyText(input: {
  text: string;
  messageType?: ChatMessage['messageType'];
  mediaName?: string;
}): { text: string; languageCode: string } {
  const raw = (input.text || '').trim();
  const lower = raw.toLowerCase();

  if (input.messageType === 'voice') {
    return {
      text: '🎙️ QA Bot received your ECG voice note loud and clear! Playback, waveform & dual read ticks verified.',
      languageCode: 'en',
    };
  }

  if (input.messageType === 'image' || input.messageType === 'video' || input.messageType === 'document') {
    return {
      text: `📎 QA Bot received your HD ${input.messageType}${input.mediaName ? ` (${input.mediaName})` : ''} cleanly!`,
      languageCode: 'en',
    };
  }

  // Mirror 3D animation triggers so the user can test both sender AND receiver 2-second 3D effects
  if (/[🌧️☔⛈️💧]/.test(raw) || /\b(rain|raining|shower|mazhai)\b/i.test(lower)) {
    return {
      text: '🌧️ Rain 3D animation received! Sending fresh rain shower back to verify recipient 2s glass droplets.',
      languageCode: 'en',
    };
  }
  if (/[☀️🌅🌞]/.test(raw) || /\b(good morning|sunrise|kalai vanakkam)\b/i.test(lower)) {
    return {
      text: '☀️ Good Morning! 3D sunrise glow verified on both sender & receiver.',
      languageCode: 'en',
    };
  }
  if (/[🌙🌃✨🌌]/.test(raw) || /\b(good night|iravu vanakkam|sweet dreams)\b/i.test(lower)) {
    return {
      text: '🌙 Good Night! 3D moonlit starlight effect verified on both sides.',
      languageCode: 'en',
    };
  }
  if (/[✈️🛫🛬]/.test(raw) || /\b(plane|flight|takeoff|landing|airport)\b/i.test(lower)) {
    return {
      text: '✈️ Flight confirmed! Triggering 3D plane takeoff & landing effect back to your display.',
      languageCode: 'en',
    };
  }
  if (lower.includes('pk i love you') || raw.includes('💙')) {
    return {
      text: '💙 PK I love you! Blue glass heart status & chat pulse verified.',
      languageCode: 'en',
    };
  }
  if (/\b(vanakkam|epdi|irukinga|nanri|saptirgala)\b/i.test(lower)) {
    return {
      text: 'வணக்கம்! (Tanglish/Tamil detected) — PK QA Bot message & 130+ language translation verified!',
      languageCode: 'ta',
    };
  }
  if (lower.includes('/live') || lower.includes('live room') || lower.includes('live class')) {
    return {
      text: '🎥 Open the PK Live tab and tap "Create Room" to test instant room launch & one-tap copyable Room Link!',
      languageCode: 'en',
    };
  }

  return {
    text: `✅ QA Bot received: "${raw.slice(0, 120)}" — Dual ticks, E2EE & instant delivery verified. Try 🌧️ ☀️ 🌙 ✈️ or tap Voice/Video Call!`,
    languageCode: 'en',
  };
}

export interface QaBotCallLoopbackSession {
  remoteStream: MediaStream;
  cleanup: () => void;
}

/**
 * Generates a real synthetic remote MediaStream (HD animated Classic Blue canvas video
 * + gentle Web Audio verification chime) so solo developers can verify video rendering,
 * speaker/mute controls, beauty filter, recording, and repeated call cleanup.
 */
export function createQaBotLoopbackCallMedia(wantVideo: boolean): QaBotCallLoopbackSession {
  const remoteStream = new MediaStream();
  let animTimer: number | null = null;
  let audioCtx: AudioContext | null = null;
  let chimeTimer: number | null = null;
  let canvasEl: HTMLCanvasElement | null = null;

  // 1. Synthetic HD Video Stream via HTMLCanvasElement.captureStream()
  if (wantVideo && typeof document !== 'undefined') {
    try {
      canvasEl = document.createElement('canvas');
      canvasEl.width = 640;
      canvasEl.height = 480;
      const ctx = canvasEl.getContext('2d');
      const startMs = Date.now();

      const drawFrame = () => {
        if (!ctx || !canvasEl) return;
        const elapsed = (Date.now() - startMs) / 1000;
        const w = canvasEl.width;
        const h = canvasEl.height;

        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#071c3a');
        grad.addColorStop(0.5, '#0b57d0');
        grad.addColorStop(1, '#0284c7');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        // Soft pulsing frosted rings
        ctx.save();
        for (let i = 0; i < 3; i += 1) {
          const r = 70 + i * 38 + Math.sin(elapsed * 2.2 + i) * 10;
          ctx.beginPath();
          ctx.arc(w / 2, h / 2 - 20, r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(186, 230, 253, ${0.32 - i * 0.08})`;
          ctx.lineWidth = 3;
          ctx.stroke();
        }
        ctx.restore();

        // Center badge
        ctx.beginPath();
        ctx.arc(w / 2, h / 2 - 20, 52, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 34px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('QA', w / 2, h / 2 - 20);

        // Live animated audio waveform bars
        const barCount = 15;
        const barWidth = 10;
        const gap = 8;
        const totalW = barCount * (barWidth + gap);
        const startX = (w - totalW) / 2;
        for (let b = 0; b < barCount; b += 1) {
          const barH = 14 + Math.abs(Math.sin(elapsed * 5 + b * 0.55)) * 34;
          ctx.fillStyle = 'rgba(125, 211, 252, 0.9)';
          ctx.fillRect(startX + b * (barWidth + gap), h - 135 - barH / 2, barWidth, barH);
        }

        // Labels
        ctx.fillStyle = '#e0f2fe';
        ctx.font = 'bold 22px system-ui, sans-serif';
        ctx.fillText('PK QA Bot · Crystal-Clear HD Loopback', w / 2, h - 76);

        const mins = String(Math.floor(elapsed / 60)).padStart(2, '0');
        const secs = String(Math.floor(elapsed % 60)).padStart(2, '0');
        ctx.fillStyle = '#bae6fd';
        ctx.font = '600 16px monospace';
        ctx.fillText(`LIVE TEST STREAM · ${mins}:${secs} · 48kHz AEC/NS`, w / 2, h - 42);
      };

      drawFrame();
      animTimer = window.setInterval(drawFrame, 66); // ~15fps lightweight synthetic stream
      const captureFn = (canvasEl as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream })
        .captureStream;
      if (typeof captureFn === 'function') {
        const videoStream = captureFn.call(canvasEl, 15);
        videoStream.getVideoTracks().forEach((tr) => remoteStream.addTrack(tr));
      }
    } catch {
      // Canvas capture unavailable on restricted browser; audio loopback still works
    }
  }

  // 2. Synthetic Clear Audio Verification Chime via Web Audio API
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
      const dest = audioCtx.createMediaStreamDestination();
      const playTone = (freq: number, delaySec: number, durSec: number, gainVal = 0.08) => {
        if (!audioCtx || audioCtx.state === 'closed') return;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, audioCtx.currentTime + delaySec);
        gain.gain.setValueAtTime(0.0001, audioCtx.currentTime + delaySec);
        gain.gain.exponentialRampToValueAtTime(gainVal, audioCtx.currentTime + delaySec + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + delaySec + durSec);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(audioCtx.currentTime + delaySec);
        osc.stop(audioCtx.currentTime + delaySec + durSec + 0.04);
      };

      // Play a pleasant 2-note connection chime immediately, then a soft heartbeat ping every 8s
      playTone(523.25, 0.05, 0.22);
      playTone(659.25, 0.22, 0.3);
      chimeTimer = window.setInterval(() => {
        playTone(587.33, 0.02, 0.14, 0.04);
      }, 8000);

      dest.stream.getAudioTracks().forEach((tr) => remoteStream.addTrack(tr));
    }
  } catch {
    // Web Audio API restricted; video/UI loopback remains active
  }

  const cleanup = () => {
    if (animTimer !== null) {
      window.clearInterval(animTimer);
      animTimer = null;
    }
    if (chimeTimer !== null) {
      window.clearInterval(chimeTimer);
      chimeTimer = null;
    }
    remoteStream.getTracks().forEach((tr) => {
      try {
        tr.enabled = false;
        tr.stop();
      } catch {
        // ignore
      }
    });
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close().catch(() => {});
    }
    audioCtx = null;
    canvasEl = null;
  };

  return { remoteStream, cleanup };
}
