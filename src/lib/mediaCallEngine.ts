/**
 * PK Chat Crystal-Clear WebRTC Audio/Video & Auto-Reconnect Engine
 *
 * Centralizes:
 * 1. Crystal-clear voice capture (echoCancellation, noiseSuppression, autoGainControl).
 * 2. Adaptive HD video constraints with progressive fallback (720p -> 480p -> basic -> audio-only)
 *    so calls & live rooms never fail on lower-end webcams/Chromebooks.
 * 3. Strict camera/microphone track & media element release on call/room end so repeated calls
 *    never hit locked-device errors.
 * 4. Automatic ICE restart & disconnect recovery on brief network drops.
 */

export const CRYSTAL_CLEAR_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
};

export interface AcquireMediaOptions {
  wantVideo: boolean;
  wantAudio?: boolean;
  facingMode?: 'user' | 'environment';
  lowBandwidth?: boolean;
  noiseSuppression?: boolean;
  retryDelayMs?: number;
}

export interface AcquireMediaResult {
  stream: MediaStream | null;
  hasVideo: boolean;
  hasAudio: boolean;
  degradedToAudioOnly: boolean;
  lastError: unknown;
}

export function buildCrystalClearAudioConstraints(
  noiseSuppression = true
): MediaTrackConstraints {
  return {
    echoCancellation: true,
    noiseSuppression,
    autoGainControl: true,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  };
}

export function buildAdaptiveVideoConstraints(
  facingMode: 'user' | 'environment' = 'user',
  options?: { lowBandwidth?: boolean; moderateBandwidth?: boolean }
): MediaTrackConstraints {
  if (options?.lowBandwidth) {
    return {
      facingMode: { ideal: facingMode },
      width: { ideal: 480, max: 640 },
      height: { ideal: 360, max: 480 },
      frameRate: { ideal: 18, max: 24 },
    };
  }
  if (options?.moderateBandwidth) {
    return {
      facingMode: { ideal: facingMode },
      width: { ideal: 640 },
      height: { ideal: 480 },
      frameRate: { ideal: 24, max: 30 },
    };
  }
  return {
    facingMode: { ideal: facingMode },
    width: { ideal: 1280, min: 640 },
    height: { ideal: 720, min: 360 },
    frameRate: { ideal: 30, max: 30 },
  };
}

/**
 * Acquires crystal-clear audio + adaptive HD video with graceful fallback so hardware
 * limitations or transient WebView permission delays never break call setup.
 */
export async function acquireCrystalClearMediaStream(
  options: AcquireMediaOptions
): Promise<AcquireMediaResult> {
  const {
    wantVideo,
    wantAudio = true,
    facingMode = 'user',
    lowBandwidth = false,
    noiseSuppression = true,
    retryDelayMs = 180,
  } = options;

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return {
      stream: null,
      hasVideo: false,
      hasAudio: false,
      degradedToAudioOnly: false,
      lastError: new Error('MediaDevices.getUserMedia is unavailable in this browser context.'),
    };
  }

  const conn = (navigator as unknown as { connection?: { effectiveType?: string } }).connection;
  const effective = conn?.effectiveType;
  const isSlowNet = lowBandwidth || effective === '2g' || effective === 'slow-2g';
  const isModerateNet = effective === '3g';

  const audioConstraint: MediaTrackConstraints | boolean = wantAudio
    ? buildCrystalClearAudioConstraints(noiseSuppression)
    : false;

  const attempts: MediaStreamConstraints[] = [];

  if (wantVideo) {
    attempts.push({
      audio: audioConstraint,
      video: buildAdaptiveVideoConstraints(facingMode, {
        lowBandwidth: isSlowNet,
        moderateBandwidth: isModerateNet,
      }),
    });
    attempts.push({
      audio: audioConstraint,
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 24, max: 30 },
      },
    });
    attempts.push({
      audio: wantAudio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
      video: true,
    });
    if (wantAudio) {
      attempts.push({ audio: true, video: true });
      attempts.push({ audio: audioConstraint, video: false });
      attempts.push({ audio: true, video: false });
    }
  } else if (wantAudio) {
    attempts.push({ audio: audioConstraint, video: false });
    attempts.push({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    attempts.push({ audio: true, video: false });
  } else {
    return {
      stream: null,
      hasVideo: false,
      hasAudio: false,
      degradedToAudioOnly: false,
      lastError: null,
    };
  }

  let lastError: unknown = null;
  for (let i = 0; i < attempts.length; i += 1) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(attempts[i]);
      stream.getTracks().forEach((track) => {
        track.enabled = true;
      });
      const hasVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
      const hasAudio = stream.getAudioTracks().some((t) => t.readyState === 'live');
      return {
        stream,
        hasVideo,
        hasAudio,
        degradedToAudioOnly: wantVideo && !hasVideo && hasAudio,
        lastError: null,
      };
    } catch (err) {
      lastError = err;
      // Short retry on first attempt in case Android WebView permission dialog just resolved
      if (i === 0 && retryDelayMs > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, retryDelayMs));
        try {
          const retried = await navigator.mediaDevices.getUserMedia(attempts[0]);
          retried.getTracks().forEach((track) => {
            track.enabled = true;
          });
          const hasVideo = retried.getVideoTracks().some((t) => t.readyState === 'live');
          const hasAudio = retried.getAudioTracks().some((t) => t.readyState === 'live');
          return {
            stream: retried,
            hasVideo,
            hasAudio,
            degradedToAudioOnly: wantVideo && !hasVideo && hasAudio,
            lastError: null,
          };
        } catch (retryErr) {
          lastError = retryErr;
        }
      }
    }
  }

  return {
    stream: null,
    hasVideo: false,
    hasAudio: false,
    degradedToAudioOnly: false,
    lastError,
  };
}

/**
 * Strictly disables, stops, and releases all tracks on a MediaStream and detaches
 * any bound <video>/<audio> elements so camera/mic hardware is immediately freed
 * for subsequent calls or PK Live Class rooms.
 */
export function stopAndReleaseMediaStream(
  stream: MediaStream | null | undefined,
  ...elements: Array<HTMLMediaElement | null | undefined>
): void {
  if (stream) {
    try {
      const tracks = stream.getTracks();
      for (const track of tracks) {
        try {
          track.enabled = false;
          track.onended = null;
          track.stop();
        } catch {
          // Ignore individual track stop error
        }
      }
    } catch {
      // Ignore stream release error
    }
  }

  for (const el of elements) {
    if (!el) continue;
    try {
      el.pause();
    } catch {
      // Ignore pause error
    }
    try {
      if (el.srcObject) {
        el.srcObject = null;
      }
    } catch {
      // Ignore srcObject clear error
    }
  }
}

export interface PeerAutoReconnectCallbacks {
  onConnected?: () => void;
  onReconnecting?: (attempt: number) => void;
  onReconnected?: () => void;
  onPermanentFailure?: () => void;
  maxAttempts?: number;
  disconnectGraceMs?: number;
}

/**
 * Monitors an RTCPeerConnection for brief network drops ('disconnected' / 'failed')
 * and automatically triggers pc.restartIce() with bounded retries.
 * Returns a detach() function to cleanly remove listeners and cancel timers on call end.
 */
export function attachPeerAutoReconnect(
  pc: RTCPeerConnection,
  callbacks: PeerAutoReconnectCallbacks = {}
): () => void {
  const maxAttempts = callbacks.maxAttempts ?? 3;
  const disconnectGraceMs = callbacks.disconnectGraceMs ?? 2200;

  let attempts = 0;
  let wasConnectedOnce = false;
  let disconnectTimer: number | null = null;
  let detached = false;

  const clearTimer = () => {
    if (disconnectTimer !== null) {
      window.clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
  };

  const triggerRestart = () => {
    if (detached || pc.signalingState === 'closed' || pc.connectionState === 'closed') return;
    if (attempts >= maxAttempts) {
      callbacks.onPermanentFailure?.();
      return;
    }
    attempts += 1;
    callbacks.onReconnecting?.(attempts);
    try {
      if (typeof pc.restartIce === 'function') {
        pc.restartIce();
      }
    } catch {
      // Peer may have closed concurrently
    }
  };

  const evaluateState = () => {
    if (detached) return;
    const ice = pc.iceConnectionState;
    const conn = pc.connectionState;

    if (ice === 'connected' || ice === 'completed' || conn === 'connected') {
      clearTimer();
      const recovering = wasConnectedOnce && attempts > 0;
      wasConnectedOnce = true;
      attempts = 0;
      callbacks.onConnected?.();
      if (recovering) {
        callbacks.onReconnected?.();
      }
      return;
    }

    if (ice === 'failed' || conn === 'failed') {
      clearTimer();
      triggerRestart();
      return;
    }

    if ((ice === 'disconnected' || conn === 'disconnected') && disconnectTimer === null) {
      disconnectTimer = window.setTimeout(() => {
        disconnectTimer = null;
        if (detached) return;
        if (
          pc.iceConnectionState === 'disconnected' ||
          pc.iceConnectionState === 'failed' ||
          pc.connectionState === 'disconnected' ||
          pc.connectionState === 'failed'
        ) {
          triggerRestart();
        }
      }, disconnectGraceMs);
    }
  };

  pc.addEventListener('iceconnectionstatechange', evaluateState);
  pc.addEventListener('connectionstatechange', evaluateState);

  return () => {
    detached = true;
    clearTimer();
    pc.removeEventListener('iceconnectionstatechange', evaluateState);
    pc.removeEventListener('connectionstatechange', evaluateState);
  };
}
