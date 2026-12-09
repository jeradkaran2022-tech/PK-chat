import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  ensureFeaturePermissions,
  formatMediaPermissionError,
  isNativeAndroidBridgeAvailable,
  openAndroidAppSettings,
} from '../lib/androidPermissions';
import { analyzeImageDataUrlForExplicitContent } from '../lib/securityShield';

/**
 * Production release enforcement: testing camera bypass and gallery uploads are
 * strictly disabled so live Eye Verification (blink / eye movement) is always required.
 */
export const ALLOW_TESTING_CAMERA_BYPASS = false;

export interface LiveIrisCaptureResult {
  dataUrl: string;
  cameraFacing: 'user' | 'environment';
  capturedAtIso: string;
  bypassedForTesting?: boolean;
  eyeLivenessVerified?: boolean;
  eyeBlinkDetected?: boolean;
  eyeMotionDetected?: boolean;
}

interface LiveIrisCameraCaptureProps {
  title: string;
  subtitle: string;
  autoStart?: boolean;
  capturedPreviewUrl?: string;
  confirmLabel?: string;
  busy?: boolean;
  allowTestingSkip?: boolean;
  skipLabel?: string;
  /** Require live blink / eye movement check before unlocking capture (default: true) */
  requireEyeLiveness?: boolean;
  onCaptured: (result: LiveIrisCaptureResult) => void;
  onConfirm?: (result: LiveIrisCaptureResult) => void;
  onSkipForTesting?: (result: LiveIrisCaptureResult) => void;
}

interface EyeFrameStats {
  leftMean: number;
  rightMean: number;
  leftStd: number;
  rightStd: number;
  eyeContrast: number;
  faceMotionDelta: number;
  isTooDark: boolean;
  isGlareOrFlat: boolean;
}

function sampleEyeRegionStats(
  videoEl: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  prevGrayRef: React.MutableRefObject<Uint8Array | null>
): EyeFrameStats | null {
  if (!videoEl.videoWidth || !videoEl.videoHeight) return null;
  const W = 128;
  const H = 96;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const side = Math.min(videoEl.videoWidth, videoEl.videoHeight);
  const sx = (videoEl.videoWidth - side) / 2;
  const sy = (videoEl.videoHeight - side) / 2;
  ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);

  const gray = new Uint8Array(W * H);
  let totalLuma = 0;
  let clippedBright = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const luma = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[p] = luma;
    totalLuma += luma;
    if (luma >= 248) clippedBright += 1;
  }

  const avgFrameLuma = totalLuma / (W * H);
  const brightRatio = clippedBright / (W * H);

  // Measure frame-to-frame micro-motion across eye band to reject frozen/static phone screen photos
  let motionSum = 0;
  let motionCount = 0;
  const prev = prevGrayRef.current;
  if (prev && prev.length === gray.length) {
    for (let y = 24; y <= 56; y += 2) {
      for (let x = 28; x <= 100; x += 2) {
        const idx = y * W + x;
        motionSum += Math.abs(gray[idx] - prev[idx]);
        motionCount += 1;
      }
    }
  }
  prevGrayRef.current = gray;
  const faceMotionDelta = motionCount > 0 ? motionSum / motionCount : 0;

  const computePatch = (x0: number, x1: number, y0: number, y1: number) => {
    let sum = 0;
    let sq = 0;
    let cnt = 0;
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const v = gray[y * W + x];
        sum += v;
        sq += v * v;
        cnt += 1;
      }
    }
    const mean = cnt > 0 ? sum / cnt : 0;
    const variance = cnt > 0 ? Math.max(0, sq / cnt - mean * mean) : 0;
    return { mean, std: Math.sqrt(variance) };
  };

  // Left & Right eye reticles aligned with the circular SVG eye guide
  const left = computePatch(36, 58, 34, 48);
  const right = computePatch(70, 92, 34, 48);
  const eyeContrast = (left.std + right.std) / 2;

  return {
    leftMean: left.mean,
    rightMean: right.mean,
    leftStd: left.std,
    rightStd: right.std,
    eyeContrast,
    faceMotionDelta,
    isTooDark: avgFrameLuma < 26,
    isGlareOrFlat: brightRatio > 0.45 || eyeContrast < 8,
  };
}

export function LiveIrisCameraCapture({
  title,
  subtitle,
  autoStart = true,
  capturedPreviewUrl = '',
  confirmLabel = 'Confirm Eye Verification & Photo',
  busy = false,
  requireEyeLiveness = true,
  onCaptured,
  onConfirm,
}: LiveIrisCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevGrayRef = useRef<Uint8Array | null>(null);
  const livenessTimerRef = useRef<number | null>(null);

  // Rolling live eye-blink / eye-movement tracker refs
  const baselineContrastRef = useRef<number>(0);
  const baselineSamplesRef = useRef<number>(0);
  const dipActiveRef = useRef<boolean>(false);
  const liveMotionTicksRef = useRef<number>(0);
  const staticTicksRef = useRef<number>(0);
  const blinkDetectedRef = useRef<boolean>(false);
  const motionDetectedRef = useRef<boolean>(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [activeFacing, setActiveFacing] = useState<'user' | 'environment'>('user');
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [eyeLivenessPassed, setEyeLivenessPassed] = useState(!requireEyeLiveness);
  const [eyeLivenessProgress, setEyeLivenessProgress] = useState(requireEyeLiveness ? 0 : 100);
  const [eyePromptText, setEyePromptText] = useState(
    requireEyeLiveness
      ? 'Look at the camera and blink your eyes once'
      : 'Align both eyes inside the guide'
  );
  const [spoofWarning, setSpoofWarning] = useState<string | null>(null);
  const [localCapture, setLocalCapture] = useState<LiveIrisCaptureResult | null>(() =>
    capturedPreviewUrl
      ? {
          dataUrl: capturedPreviewUrl,
          cameraFacing: 'user',
          capturedAtIso: new Date().toISOString(),
          eyeLivenessVerified: true,
        }
      : null
  );
  const [checkingCapture, setCheckingCapture] = useState(false);

  const resetEyeLivenessState = useCallback(() => {
    prevGrayRef.current = null;
    baselineContrastRef.current = 0;
    baselineSamplesRef.current = 0;
    dipActiveRef.current = false;
    liveMotionTicksRef.current = 0;
    staticTicksRef.current = 0;
    blinkDetectedRef.current = false;
    motionDetectedRef.current = false;
    setSpoofWarning(null);
    if (requireEyeLiveness) {
      setEyeLivenessPassed(false);
      setEyeLivenessProgress(0);
      setEyePromptText('Look at the camera and blink your eyes once');
    } else {
      setEyeLivenessPassed(true);
      setEyeLivenessProgress(100);
      setEyePromptText('Align both eyes inside the guide');
    }
  }, [requireEyeLiveness]);

  const stopLivenessLoop = useCallback(() => {
    if (livenessTimerRef.current !== null) {
      window.clearInterval(livenessTimerRef.current);
      livenessTimerRef.current = null;
    }
  }, []);

  const stopCameraStream = useCallback(() => {
    stopLivenessLoop();
    requestIdRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Safe track cleanup
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraStarting(false);
  }, [stopLivenessLoop]);

  // Real-time live Eye Verification (Blink / Eye Movement + Anti-Spoof) loop
  useEffect(() => {
    if (!cameraActive || localCapture || !requireEyeLiveness) {
      stopLivenessLoop();
      return;
    }

    if (!analysisCanvasRef.current && typeof document !== 'undefined') {
      analysisCanvasRef.current = document.createElement('canvas');
    }

    livenessTimerRef.current = window.setInterval(() => {
      const videoEl = videoRef.current;
      const canvas = analysisCanvasRef.current;
      if (!videoEl || !canvas || videoEl.readyState < 2) return;

      const stats = sampleEyeRegionStats(videoEl, canvas, prevGrayRef);
      if (!stats) return;

      if (stats.isTooDark) {
        setEyePromptText('Too dark — face a brighter light so your eyes are visible');
        return;
      }

      if (stats.isGlareOrFlat) {
        staticTicksRef.current += 1;
        if (staticTicksRef.current > 10) {
          setSpoofWarning('Screen photo or flat image detected. Use your live face and blink naturally.');
        }
        return;
      }

      // Detect frozen/static phone-screen image held completely still
      if (stats.faceMotionDelta < 0.75) {
        staticTicksRef.current += 1;
        if (staticTicksRef.current > 18 && !blinkDetectedRef.current && !motionDetectedRef.current) {
          setSpoofWarning('Static photo detected. Blink or gently move your eyes live in front of the camera.');
        }
        return;
      }

      staticTicksRef.current = Math.max(0, staticTicksRef.current - 2);
      setSpoofWarning(null);

      // Build rolling eye-band baseline over first few clear frames
      if (baselineSamplesRef.current < 5) {
        baselineContrastRef.current =
          (baselineContrastRef.current * baselineSamplesRef.current + stats.eyeContrast) /
          (baselineSamplesRef.current + 1);
        baselineSamplesRef.current += 1;
        setEyeLivenessProgress(Math.min(30, baselineSamplesRef.current * 6));
        setEyePromptText('Eyes detected — blink naturally once to verify');
        return;
      }

      const baseline = baselineContrastRef.current || stats.eyeContrast;
      const contrastRatio = baseline > 0 ? stats.eyeContrast / baseline : 1;

      // 1) Detect eye blink: eyelid closes (contrast drops briefly) then opens back up
      if (!dipActiveRef.current && contrastRatio < 0.87) {
        dipActiveRef.current = true;
        setEyeLivenessProgress((prev) => Math.max(prev, 68));
        setEyePromptText('Blink detected — hold steady...');
      } else if (dipActiveRef.current && contrastRatio >= 0.92) {
        dipActiveRef.current = false;
        blinkDetectedRef.current = true;
        setEyeLivenessProgress(100);
        setEyeLivenessPassed(true);
        setEyePromptText('Eye Verification Passed ✓ Ready to capture');
        stopLivenessLoop();
        return;
      }

      // 2) Detect genuine live eye/head micro-movement across multiple non-static frames
      if (stats.faceMotionDelta >= 1.8 && stats.faceMotionDelta <= 36) {
        liveMotionTicksRef.current += 1;
        const pct = Math.min(95, 30 + liveMotionTicksRef.current * 11);
        setEyeLivenessProgress((prev) => Math.max(prev, pct));
        if (liveMotionTicksRef.current >= 6) {
          motionDetectedRef.current = true;
          setEyeLivenessProgress(100);
          setEyeLivenessPassed(true);
          setEyePromptText('Eye Verification Passed ✓ Ready to capture');
          stopLivenessLoop();
          return;
        }
      }

      // Slowly adapt baseline to ambient lighting shifts
      baselineContrastRef.current = baseline * 0.92 + stats.eyeContrast * 0.08;
    }, 95);

    return () => {
      stopLivenessLoop();
    };
  }, [cameraActive, localCapture, requireEyeLiveness, stopLivenessLoop]);

  const startCamera = useCallback(
    async (preferredFacing: 'user' | 'environment' = 'user') => {
      stopCameraStream();
      resetEyeLivenessState();
      const myReqId = requestIdRef.current;
      setCameraError(null);
      setCameraStarting(true);
      setFallbackUsed(false);

      try {
        const permCheck = await ensureFeaturePermissions('camera');
        if (!mountedRef.current || requestIdRef.current !== myReqId) return;
        if (permCheck.nativeAndroid && !permCheck.granted) {
          setCameraError(
            permCheck.deniedMessage ||
              'Camera permission is required for live Eye Verification. Gallery uploads are disabled.'
          );
          setCameraStarting(false);
          return;
        }

        // 1. Explicit HTTPS / Secure Context check
        const isLocalHost =
          typeof window !== 'undefined' &&
          (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
        if (typeof window !== 'undefined' && window.isSecureContext === false && !isLocalHost) {
          setCameraError(
            'HTTPS is required for live camera access. Please open PK Chat over a secure https:// connection to complete Eye Verification.'
          );
          setCameraStarting(false);
          return;
        }

        if (
          typeof navigator === 'undefined' ||
          !navigator.mediaDevices ||
          typeof navigator.mediaDevices.getUserMedia !== 'function'
        ) {
          setCameraError(
            'Live camera API is unavailable in this browser or non-HTTPS page. Open PK Chat over HTTPS on a camera-equipped device to complete Eye Verification.'
          );
          setCameraStarting(false);
          return;
        }

        // 2. Check if any video camera hardware is attached before prompting
        if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            if (!mountedRef.current || requestIdRef.current !== myReqId) return;
            const hasVideoInput = devices.some((d) => d.kind === 'videoinput');
            if (devices.length > 0 && !hasVideoInput) {
              setCameraError(
                'No camera was detected on this device. Connect a camera or use a device with a front/back camera to complete Eye Verification.'
              );
              setCameraStarting(false);
              return;
            }
          } catch {
            // Proceed to getUserMedia directly when enumerateDevices is restricted
          }
        }

        const otherFacing: 'user' | 'environment' =
          preferredFacing === 'user' ? 'environment' : 'user';

        let acquiredStream: MediaStream | null = null;
        let resolvedFacing: 'user' | 'environment' = preferredFacing;
        let didFallback = false;

        try {
          acquiredStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { exact: preferredFacing },
              width: { ideal: 720 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch (primaryErr) {
          const errName = primaryErr instanceof Error ? primaryErr.name : '';
          // Stop immediately if user explicitly denied permission (no redundant prompts)
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            throw primaryErr;
          }
          try {
            acquiredStream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: preferredFacing },
                width: { ideal: 720 },
                height: { ideal: 720 },
              },
              audio: false,
            });
          } catch (idealErr) {
            const idealName = idealErr instanceof Error ? idealErr.name : '';
            if (idealName === 'NotAllowedError' || idealName === 'PermissionDeniedError') {
              throw idealErr;
            }
            try {
              acquiredStream = await navigator.mediaDevices.getUserMedia({
                video: {
                  facingMode: { ideal: otherFacing },
                  width: { ideal: 720 },
                  height: { ideal: 720 },
                },
                audio: false,
              });
              resolvedFacing = otherFacing;
              didFallback = true;
            } catch {
              acquiredStream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              });
              didFallback = true;
            }
          }
        }

        if (!mountedRef.current || requestIdRef.current !== myReqId) {
          acquiredStream?.getTracks().forEach((tr) => tr.stop());
          return;
        }

        if (!acquiredStream) {
          setCameraError('Unable to access camera. Allow camera permission and retry.');
          setCameraStarting(false);
          return;
        }

        streamRef.current = acquiredStream;
        setActiveFacing(resolvedFacing);
        setFallbackUsed(didFallback);
        setCameraActive(true);
        setCameraStarting(false);

        window.setTimeout(() => {
          if (!mountedRef.current || requestIdRef.current !== myReqId) return;
          if (videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            videoRef.current.play().catch(() => {});
          }
        }, 40);
      } catch (err) {
        if (!mountedRef.current || requestIdRef.current !== myReqId) return;
        setCameraStarting(false);
        setCameraActive(false);
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Please allow camera access in your browser or device settings and tap Retry. Gallery uploads are disabled.'
          );
        } else if (
          errName === 'NotFoundError' ||
          errName === 'DevicesNotFoundError' ||
          errName === 'OverconstrainedError'
        ) {
          setCameraError(
            'No camera hardware was found on this device. Please use a device with a working camera to complete Eye Verification.'
          );
        } else {
          setCameraError(
            `${formatMediaPermissionError(err, 'camera')} Allow camera access and retry. Gallery uploads are disabled.`
          );
        }
      }
    },
    [resetEyeLivenessState, stopCameraStream]
  );

  useEffect(() => {
    mountedRef.current = true;
    let startTimer: number | null = null;
    if (autoStart && !localCapture) {
      startTimer = window.setTimeout(() => {
        void startCamera('user');
      }, 0);
    }
    return () => {
      if (startTimer !== null) {
        window.clearTimeout(startTimer);
      }
      mountedRef.current = false;
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCaptureFrame = async () => {
    if (requireEyeLiveness && !eyeLivenessPassed) {
      setCameraError('Please blink or gently move your eyes live inside the guide before capturing.');
      return;
    }

    const videoEl = videoRef.current;
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
      setCameraError('Camera is warming up. Hold steady for a second and tap Capture again.');
      return;
    }

    setCheckingCapture(true);
    setCameraError(null);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setCameraError('Unable to initialize capture canvas.');
        return;
      }

      const side = Math.min(videoEl.videoWidth, videoEl.videoHeight);
      const sx = (videoEl.videoWidth - side) / 2;
      const sy = (videoEl.videoHeight - side) / 2;

      if (activeFacing === 'user') {
        ctx.translate(256, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoEl, sx, sy, side, side, 0, 0, 256, 256);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);

      const safety = await analyzeImageDataUrlForExplicitContent(dataUrl, 'live_eye_capture.jpg');
      if (!safety.safe) {
        setCameraError(
          safety.blockedReason || 'Frame rejected by safety check. Align your eyes clearly and retry.'
        );
        return;
      }

      const result: LiveIrisCaptureResult = {
        dataUrl,
        cameraFacing: activeFacing,
        capturedAtIso: new Date().toISOString(),
        eyeLivenessVerified: !requireEyeLiveness || eyeLivenessPassed,
        eyeBlinkDetected: blinkDetectedRef.current,
        eyeMotionDetected: motionDetectedRef.current,
      };
      stopCameraStream();
      setLocalCapture(result);
      onCaptured(result);
    } finally {
      setCheckingCapture(false);
    }
  };

  const handleRetake = () => {
    setLocalCapture(null);
    setCameraError(null);
    void startCamera(activeFacing);
  };

  const handleSwitchCamera = () => {
    const nextFacing: 'user' | 'environment' =
      activeFacing === 'user' ? 'environment' : 'user';
    setLocalCapture(null);
    void startCamera(nextFacing);
  };

  const reticleStroke = eyeLivenessPassed ? '#38BDF8' : '#7DD3FC';

  return (
    <div className="space-y-3.5">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Eye className="w-5 h-5 text-[#0B57D0] shrink-0" />
            <span>{title}</span>
          </h3>
          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B57D0]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Live Camera</span>
          </span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">{subtitle}</p>
      </div>

      {/* Live Camera / Captured Preview Viewport with Eye Verification Alignment Reticles */}
      <div className="relative rounded-2xl bg-slate-950 border-2 border-[#0B57D0]/40 overflow-hidden aspect-[4/3] sm:aspect-video flex items-center justify-center shadow-inner">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`w-full h-full object-cover ${activeFacing === 'user' ? '-scale-x-100' : ''} ${
            cameraActive && !localCapture ? 'block' : 'hidden'
          }`}
        />

        {cameraActive && !localCapture && (
          <div
            className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 320 240"
              className="w-full h-full max-w-[360px]"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <mask id="pk-iris-vignette-mask">
                  <rect width="320" height="240" fill="white" />
                  <circle cx="160" cy="116" r="82" fill="black" />
                </mask>
              </defs>
              <rect
                width="320"
                height="240"
                fill="rgba(2, 16, 40, 0.42)"
                mask="url(#pk-iris-vignette-mask)"
              />
              <circle
                cx="160"
                cy="116"
                r="82"
                stroke={eyeLivenessPassed ? '#38BDF8' : '#7DD3FC'}
                strokeWidth="2.5"
                strokeDasharray={eyeLivenessPassed ? undefined : '8 6'}
              />
              <line
                x1="96"
                y1="104"
                x2="224"
                y2="104"
                stroke="rgba(56, 189, 248, 0.45)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <ellipse cx="132" cy="104" rx="18" ry="11" stroke={reticleStroke} strokeWidth="2.2" />
              <circle cx="132" cy="104" r="5" stroke="#FFFFFF" strokeWidth="1.5" />
              <ellipse cx="188" cy="104" rx="18" ry="11" stroke={reticleStroke} strokeWidth="2.2" />
              <circle cx="188" cy="104" r="5" stroke="#FFFFFF" strokeWidth="1.5" />
            </svg>

            {/* Clean Bottom Live Eye-Liveness Prompt & Progress */}
            <div className="absolute bottom-2.5 inset-x-3 flex flex-col items-center gap-1.5">
              {requireEyeLiveness && (
                <div className="w-48 h-1.5 rounded-full bg-white/20 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      eyeLivenessPassed ? 'bg-[#38BDF8]' : 'bg-[#7DD3FC]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(6, eyeLivenessProgress))}%` }}
                  />
                </div>
              )}
              <span
                className={`px-3 py-1 rounded-lg backdrop-blur-md border text-[11px] font-semibold text-center ${
                  eyeLivenessPassed
                    ? 'bg-[#0B57D0]/85 border-sky-300/75 text-white'
                    : 'bg-slate-950/75 border-sky-400/40 text-sky-100'
                }`}
              >
                {eyePromptText}
                {fallbackUsed ? ' · Auto Cam' : ''}
              </span>
            </div>
          </div>
        )}

        {/* Captured Live Eye-Verified Photo Preview */}
        {localCapture && (
          <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center">
            <div className="relative">
              <img
                src={localCapture.dataUrl}
                alt="Live eye-verified capture"
                className="w-32 h-32 sm:w-36 sm:h-36 rounded-full object-cover ring-4 ring-[#38BDF8] shadow-[0_0_24px_rgba(56,189,248,0.45)]"
              />
              <span className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#0284C7] text-white flex items-center justify-center ring-2 ring-white">
                <CheckCircle2 className="w-5 h-5" />
              </span>
            </div>
            <p className="text-xs font-bold text-sky-100">
              Eye Verification &amp; Photo Captured ✓
            </p>
            <p className="text-[11px] text-slate-300">
              Beard-invariant eye profile ready · Live camera verified
            </p>
          </div>
        )}

        {/* Idle / Starting Placeholder */}
        {!cameraActive && !localCapture && (
          <div className="text-center space-y-2 p-5 max-w-xs">
            <Camera className="w-9 h-9 mx-auto text-[#38bdf8]" />
            <p className="text-xs font-semibold text-slate-200">
              {cameraStarting
                ? 'Opening live camera for Eye Verification...'
                : 'Live camera is required for Eye Verification.'}
            </p>
            <p className="text-[11px] text-slate-400">
              Gallery uploads and screen photos are not permitted.
            </p>
          </div>
        )}
      </div>

      {/* Anti-Spoof Warning */}
      {spoofWarning && !cameraError && (
        <div
          role="status"
          className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{spoofWarning}</span>
        </div>
      )}

      {/* Camera Permission / Error Guidance */}
      {cameraError && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-800 space-y-2"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <p className="font-medium leading-relaxed">{cameraError}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void startCamera('user')}
              className="px-3 py-1.5 rounded-lg bg-[#0B57D0] hover:bg-[#0842A0] text-white text-[11px] font-bold"
            >
              Retry Front Camera
            </button>
            <button
              type="button"
              onClick={() => void startCamera('environment')}
              className="px-3 py-1.5 rounded-lg bg-white border border-[#0B57D0]/40 text-[#0B57D0] text-[11px] font-bold"
            >
              Use Back Camera
            </button>
            {isNativeAndroidBridgeAvailable() && (
              <button
                type="button"
                onClick={() => openAndroidAppSettings()}
                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
              >
                Camera Settings
              </button>
            )}
          </div>
        </div>
      )}

      {/* Action Controls */}
      {!localCapture ? (
        <div className="flex flex-wrap items-center gap-2">
          {cameraActive ? (
            <>
              <button
                type="button"
                disabled={checkingCapture || busy || (requireEyeLiveness && !eyeLivenessPassed)}
                onClick={() => void handleCaptureFrame()}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0B57D0] hover:bg-[#0842A0] disabled:opacity-50 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>
                  {checkingCapture
                    ? 'Verifying...'
                    : requireEyeLiveness && !eyeLivenessPassed
                      ? 'Blink Eyes to Unlock Capture'
                      : 'Capture Eye-Verified Photo'}
                </span>
              </button>
              <button
                type="button"
                disabled={cameraStarting || busy}
                onClick={handleSwitchCamera}
                className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-[#eef6ff] border border-[#93c5fd] hover:bg-[#dbeafe] text-[#0B57D0] text-xs font-bold flex items-center gap-1.5"
                title="Switch Camera"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{activeFacing === 'user' ? 'Back' : 'Front'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={cameraStarting || busy}
              onClick={() => void startCamera('user')}
              className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0B57D0] hover:bg-[#0842A0] disabled:opacity-55 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
            >
              <Camera className="w-4 h-4" />
              <span>{cameraStarting ? 'Opening Camera...' : 'Open Live Camera'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {onConfirm && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onConfirm(localCapture)}
              className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#0B57D0] hover:bg-[#0842A0] disabled:opacity-55 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{busy ? 'Saving...' : confirmLabel}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleRetake}
            className="min-h-[48px] px-4 py-2.5 rounded-xl bg-[#eef6ff] border border-[#93c5fd] hover:bg-[#dbeafe] text-[#0B57D0] text-xs font-bold flex items-center gap-1.5"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Retake</span>
          </button>
        </div>
      )}
    </div>
  );
}
