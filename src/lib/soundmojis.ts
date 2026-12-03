/**
 * Next-Gen 3D Live Emojis, Web Audio Soundmojis, and Full-Screen Emoji Effects Engine
 * Powered purely by Web Audio API + CSS GPU transforms (zero external audio dependencies).
 */

export type FullScreenEffectType = 'hearts' | 'confetti' | 'sparks' | 'weather';

export interface SoundmojiItem {
  id: 'clap' | 'laugh' | 'drum' | 'party' | 'heart';
  emoji: string;
  label: string;
  effect?: FullScreenEffectType;
}

export const SOUNDMOJIS: SoundmojiItem[] = [
  { id: 'clap', emoji: '👏', label: 'Applause' },
  { id: 'laugh', emoji: '😂', label: 'Laugh' },
  { id: 'drum', emoji: '🥁', label: 'Drumroll' },
  { id: 'party', emoji: '🎉', label: 'Party Pop', effect: 'confetti' },
  { id: 'heart', emoji: '❤️', label: 'Heartbeat', effect: 'hearts' },
];

export const THREE_D_LIVE_EMOJIS: Array<{
  emoji: string;
  label: string;
  effect?: FullScreenEffectType;
}> = [
  { emoji: '❤️', label: '3D Heart', effect: 'hearts' },
  { emoji: '😘', label: 'Kiss Blow', effect: 'hearts' },
  { emoji: '🎂', label: 'Birthday Cake', effect: 'confetti' },
  { emoji: '🎉', label: 'Confetti Party', effect: 'confetti' },
  { emoji: '🥳', label: 'Celebration', effect: 'confetti' },
  { emoji: '🔥', label: 'Fire Sparks', effect: 'sparks' },
  { emoji: '🚀', label: 'Rocket Launch', effect: 'sparks' },
  { emoji: '❄️', label: 'Snowfall', effect: 'weather' },
  { emoji: '🌧️', label: 'Rain Shower', effect: 'weather' },
  { emoji: '😍', label: 'Heart Eyes', effect: 'hearts' },
  { emoji: '😂', label: 'Joy Laugh' },
  { emoji: '🙏', label: 'Vanakkam' },
  { emoji: '👏', label: 'Bravo Clap' },
  { emoji: '🌟', label: 'Sparkle Star', effect: 'sparks' },
  { emoji: '💎', label: 'Sky Diamond' },
];

export const FULL_SCREEN_EFFECT_CONFIG: Record<
  FullScreenEffectType,
  {
    title: string;
    particles: string[];
    animationClass: 'animate-pk-heart-rise' | 'animate-pk-confetti-fall';
    accentGradient: string;
  }
> = {
  hearts: {
    title: 'Hearts Burst',
    particles: ['❤️', '💖', '😘', '💕', '🩵'],
    animationClass: 'animate-pk-heart-rise',
    accentGradient: 'from-rose-500/20 via-sky-400/15 to-pink-500/20',
  },
  confetti: {
    title: 'Celebration Confetti',
    particles: ['🎉', '🥳', '🎂', '✨', '🎊', '🎈'],
    animationClass: 'animate-pk-confetti-fall',
    accentGradient: 'from-sky-400/20 via-amber-400/15 to-cyan-400/20',
  },
  sparks: {
    title: 'Fire & Rocket Sparks',
    particles: ['🔥', '🚀', '✨', '⚡', '💫'],
    animationClass: 'animate-pk-heart-rise',
    accentGradient: 'from-amber-500/20 via-orange-500/15 to-sky-400/20',
  },
  weather: {
    title: 'Sky Weather Magic',
    particles: ['❄️', '🌧️', '💧', '✨', '🌨️'],
    animationClass: 'animate-pk-confetti-fall',
    accentGradient: 'from-sky-400/25 via-cyan-300/20 to-blue-500/20',
  },
};

export const QUICK_REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'] as const;

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Synthesizes expressive Web Audio Soundmoji effects for 👏 😂 🥁 🎉 ❤️ without external files.
 */
export function playSoundmojiAudio(idOrEmoji: string): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const normalized =
    idOrEmoji.includes('👏') || idOrEmoji === 'clap'
      ? 'clap'
      : idOrEmoji.includes('😂') || idOrEmoji === 'laugh'
        ? 'laugh'
        : idOrEmoji.includes('🥁') || idOrEmoji === 'drum'
          ? 'drum'
          : idOrEmoji.includes('🎉') || idOrEmoji === 'party'
            ? 'party'
            : idOrEmoji.includes('❤️') || idOrEmoji === 'heart'
              ? 'heart'
              : null;

  if (!normalized) return;

  try {
    const now = ctx.currentTime;

    if (normalized === 'clap') {
      // Multi-tap bright applause burst
      [0, 0.09, 0.19, 0.3, 0.42].forEach((offset, i) => {
        const bufferSize = Math.floor(ctx.sampleRate * 0.06);
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let j = 0; j < bufferSize; j++) {
          data[j] = (Math.random() * 2 - 1) * Math.exp(-j / (bufferSize * 0.3));
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1250 + i * 160;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.22, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.06);
        noise.connect(filter).connect(gain).connect(ctx.destination);
        noise.start(now + offset);
      });
      return;
    }

    if (normalized === 'laugh') {
      // Playful descending "ha-ha-ha-ha" pitched synth bounces
      [587, 523, 493, 440, 523].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + i * 0.1;
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.18, t + 0.045);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.85, t + 0.09);
        gain.gain.setValueAtTime(0.16, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.1);
      });
      return;
    }

    if (normalized === 'drum') {
      // Energetic drumroll + rim-cymbal hit
      [0, 0.08, 0.16, 0.24, 0.32, 0.42].forEach((offset, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + offset;
        osc.frequency.setValueAtTime(i === 5 ? 190 : 145, t);
        osc.frequency.exponentialRampToValueAtTime(52, t + 0.09);
        gain.gain.setValueAtTime(i === 5 ? 0.34 : 0.2, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.11);
      });
      return;
    }

    if (normalized === 'party') {
      // Ascending festive arpeggio + pop
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + i * 0.075;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.16, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.25);
      });
      return;
    }

    if (normalized === 'heart') {
      // Warm double heartbeat thump + soft chime
      [0, 0.18].forEach((offset, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + offset;
        osc.frequency.setValueAtTime(i === 0 ? 118 : 102, t);
        osc.frequency.exponentialRampToValueAtTime(48, t + 0.14);
        gain.gain.setValueAtTime(0.32, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.16);
      });
      const chime = ctx.createOscillator();
      const chimeGain = ctx.createGain();
      chime.type = 'sine';
      chime.frequency.setValueAtTime(880, now + 0.24);
      chimeGain.gain.setValueAtTime(0.1, now + 0.24);
      chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);
      chime.connect(chimeGain).connect(ctx.destination);
      chime.start(now + 0.24);
      chime.stop(now + 0.58);
    }
  } catch {
    // Non-fatal in headless or audio-restricted environments
  }
}

/**
 * Splits a string into grapheme clusters (falling back to codepoint regex when Intl.Segmenter is unavailable).
 */
function splitEmojiGraphemes(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const noSpaces = trimmed.replace(/\s+/g, '');
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return Array.from(seg.segment(noSpaces), (s) => s.segment);
    } catch {
      // fallback below
    }
  }
  return Array.from(noSpaces);
}

/**
 * Returns true if the message consists exclusively of 1 to 3 emojis (renders as Large Animated 3D Emojis).
 */
export function isLarge3DEmojiMessage(text: string): boolean {
  const trimmed = (text || '').trim();
  if (!trimmed || trimmed.length > 28) return false;
  // Exclude plain ASCII letters/numbers/punctuation
  if (/[A-Za-z0-9]/.test(trimmed)) return false;
  const graphemes = splitEmojiGraphemes(trimmed);
  if (graphemes.length < 1 || graphemes.length > 3) return false;
  const emojiPattern = /\p{Extended_Pictographic}/u;
  return graphemes.every((g) => emojiPattern.test(g));
}

/**
 * Detects full-screen emoji effects for special emojis:
 * - ❤️ / 😘 -> hearts
 * - 🎂 / 🎉 / 🥳 -> confetti
 * - 🔥 / 🚀 -> sparks
 * - ❄️ / 🌧️ -> weather
 */
export function detectFullScreenEmojiEffect(text: string): FullScreenEffectType | null {
  const t = text || '';
  if (t.includes('❤️') || t.includes('❤') || t.includes('😘')) return 'hearts';
  if (t.includes('🎂') || t.includes('🎉') || t.includes('🥳')) return 'confetti';
  if (t.includes('🔥') || t.includes('🚀')) return 'sparks';
  if (t.includes('❄️') || t.includes('❄') || t.includes('🌧️') || t.includes('🌧')) return 'weather';
  return null;
}

/**
 * Formats a `datetime-local` input value for "Tonight 12:00 AM" (the upcoming midnight).
 */
export function getTonightMidnightDate(): Date {
  const now = new Date();
  const midnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return midnight;
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
