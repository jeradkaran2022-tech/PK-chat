export interface RingtoneConfig {
  loopIntervalMs: number;
  masterGain: number;
}

/**
 * PK Chat Signature Marimba Ringtone & Notification Engine
 * - Pure instrumental marimba synthesis (no human voice/speech)
 * - Rhythmic phrasing inspired by the shared marimba reference style,
 *   composed as a distinct sequence for PK Chat.
 */
const ENGINE_BASE_URL =
  ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/').replace(/\/?$/, '/');
const PRIMARY_RINGTONE_URL = `${ENGINE_BASE_URL}sounds/pk_full_ringtone.mp3`;
const FALLBACK_RINGTONE_URL = `${ENGINE_BASE_URL}assets/aistudio/WhatsApp_Audio_2026-11-29_at_10.52.08_PM_2d9392f8.mpeg`;

export class PKChatSignatureAudioEngine {
  private audioCtx: AudioContext | null = null;
  private ringIntervalId: ReturnType<typeof setInterval> | null = null;
  private ringAudioEl: HTMLAudioElement | null = null;
  private notifyAudioEl: HTMLAudioElement | null = null;
  private notifyStopTimer: ReturnType<typeof setTimeout> | null = null;
  private isPlayingRingtone = false;

  private readonly config: RingtoneConfig = {
    loopIntervalMs: 2100,
    masterGain: 0.24,
  };

  public get isRinging(): boolean {
    return this.isPlayingRingtone;
  }

  public getConfig(): Readonly<RingtoneConfig> {
    return this.config;
  }

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextClass) {
      return null;
    }

    if (!this.audioCtx) {
      this.audioCtx = new AudioContextClass();
    }

    if (this.audioCtx.state === 'suspended' && typeof this.audioCtx.resume === 'function') {
      this.audioCtx.resume().catch(() => {
        // Ignore resume errors before user gesture
      });
    }

    return this.audioCtx;
  }

  /**
   * Plays a single crisp marimba-like note with a clean attack and natural decay.
   */
  private triggerMarimbaNote(
    frequencyHz: number,
    startOffsetSec: number,
    durationSec: number,
    peakGain: number
  ): void {
    const ctx = this.getAudioContext();
    if (!ctx) {
      return;
    }

    const startTime = ctx.currentTime + startOffsetSec;
    const endTime = startTime + durationSec;

    const fundamentalOsc = ctx.createOscillator();
    const harmonicOsc = ctx.createOscillator();

    const fundamentalGain = ctx.createGain();
    const harmonicGain = ctx.createGain();
    const envelopeGain = ctx.createGain();

    // Warm marimba fundamental + soft wooden overtone
    fundamentalOsc.type = 'sine';
    fundamentalOsc.frequency.setValueAtTime(frequencyHz, startTime);

    harmonicOsc.type = 'triangle';
    harmonicOsc.frequency.setValueAtTime(frequencyHz * 2, startTime);

    fundamentalGain.gain.setValueAtTime(1.0, startTime);
    harmonicGain.gain.setValueAtTime(0.18, startTime);

    // Crisp mallet strike (10ms attack) + smooth release
    envelopeGain.gain.setValueAtTime(0.0001, startTime);
    envelopeGain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, peakGain),
      startTime + 0.01
    );
    envelopeGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    fundamentalOsc.connect(fundamentalGain);
    harmonicOsc.connect(harmonicGain);

    fundamentalGain.connect(envelopeGain);
    harmonicGain.connect(envelopeGain);

    envelopeGain.connect(ctx.destination);

    fundamentalOsc.start(startTime);
    harmonicOsc.start(startTime);

    fundamentalOsc.stop(endTime + 0.02);
    harmonicOsc.stop(endTime + 0.02);
  }

  /**
   * Plays one rhythmic phrase of the PK Chat marimba ringtone.
   * Two-note motif ("PK" -> "Chat") repeated with a short musical pause.
   */
  public playRingtonePhraseOnce(): void {
    const gain = this.config.masterGain;

    // Phrase 1: "PK" (G5) -> "Chat" (C6)
    this.triggerMarimbaNote(783.99, 0.0, 0.16, gain * 0.9);
    this.triggerMarimbaNote(1046.5, 0.15, 0.28, gain);

    // Short pause, then Phrase 2: "PK" (A5) -> "Chat" (D6)
    this.triggerMarimbaNote(880.0, 0.62, 0.16, gain * 0.9);
    this.triggerMarimbaNote(1174.66, 0.77, 0.34, gain);
  }

  /**
   * Starts looping the incoming call ringtone until stopIncomingRingtone() is called.
   * Uses the sole PK Chat default ringtone file (pk_full_ringtone.mp3) in browsers.
   */
  public startIncomingRingtone(): void {
    this.stopIncomingRingtone();
    this.isPlayingRingtone = true;

    if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      const startFile = (useFallback: boolean) => {
        try {
          const audio = new Audio(useFallback ? FALLBACK_RINGTONE_URL : PRIMARY_RINGTONE_URL);
          audio.preload = 'auto';
          audio.loop = true;
          audio.playbackRate = 1.0;
          audio.defaultPlaybackRate = 1.0;
          audio.volume = 1.0;
          audio.addEventListener('ended', () => {
            if (this.ringAudioEl === audio && this.isPlayingRingtone) {
              try {
                audio.currentTime = 0;
                void audio.play().catch(() => {});
              } catch {
                // ignore
              }
            }
          });
          if (!useFallback) {
            audio.addEventListener(
              'error',
              () => {
                if (this.ringAudioEl === audio && this.isPlayingRingtone) {
                  startFile(true);
                }
              },
              { once: true }
            );
          }
          this.ringAudioEl = audio;
          void audio.play().catch(() => {});
        } catch {
          if (!useFallback) startFile(true);
        }
      };
      startFile(false);
      return;
    }

    this.playRingtonePhraseOnce();

    const setTimer =
      typeof window !== 'undefined' && typeof window.setInterval === 'function'
        ? window.setInterval.bind(window)
        : setInterval;

    this.ringIntervalId = setTimer(() => {
      if (this.isPlayingRingtone) {
        this.playRingtonePhraseOnce();
      }
    }, this.config.loopIntervalMs);
  }

  /**
   * Stops the incoming call ringtone immediately.
   */
  public stopIncomingRingtone(): void {
    this.isPlayingRingtone = false;

    if (this.ringAudioEl) {
      try {
        this.ringAudioEl.pause();
        this.ringAudioEl.currentTime = 0;
      } catch {
        // ignore
      }
      this.ringAudioEl = null;
    }

    if (this.notifyStopTimer !== null) {
      clearTimeout(this.notifyStopTimer);
      this.notifyStopTimer = null;
    }

    if (this.notifyAudioEl) {
      try {
        this.notifyAudioEl.pause();
        this.notifyAudioEl.currentTime = 0;
      } catch {
        // ignore
      }
      this.notifyAudioEl = null;
    }

    if (this.ringIntervalId !== null) {
      if (typeof window !== 'undefined' && typeof window.clearInterval === 'function') {
        window.clearInterval(this.ringIntervalId as unknown as number);
      } else {
        clearInterval(this.ringIntervalId);
      }
      this.ringIntervalId = null;
    }
  }

  /**
   * Plays a notification alert using the sole PK Chat default ringtone file in browsers.
   */
  public playNotificationTone(): void {
    if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
      if (this.notifyStopTimer !== null) {
        clearTimeout(this.notifyStopTimer);
        this.notifyStopTimer = null;
      }
      if (this.notifyAudioEl) {
        try {
          this.notifyAudioEl.pause();
          this.notifyAudioEl.currentTime = 0;
        } catch {
          // ignore
        }
        this.notifyAudioEl = null;
      }
      try {
        const audio = new Audio(PRIMARY_RINGTONE_URL);
        audio.preload = 'auto';
        audio.loop = false;
        audio.volume = 0.85;
        this.notifyAudioEl = audio;
        void audio.play().catch(() => {});
        this.notifyStopTimer = setTimeout(() => {
          if (this.notifyAudioEl === audio) {
            try {
              audio.pause();
              audio.currentTime = 0;
            } catch {
              // ignore
            }
            this.notifyAudioEl = null;
          }
        }, 4500);
      } catch {
        // ignore
      }
      return;
    }

    const gain = this.config.masterGain * 0.85;
    this.triggerMarimbaNote(783.99, 0.0, 0.14, gain * 0.9);
    this.triggerMarimbaNote(1046.5, 0.13, 0.22, gain);
  }

  /**
   * Cleans up audio timers and AudioContext resources.
   */
  public dispose(): void {
    this.stopIncomingRingtone();
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {
        // Ignore close errors
      });
      this.audioCtx = null;
    }
  }
}

export const pkSignatureAudio = new PKChatSignatureAudioEngine();
