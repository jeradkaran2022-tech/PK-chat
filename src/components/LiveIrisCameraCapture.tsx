import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  FastForward,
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
 * Temporary Chromebook / low-clarity camera testing switch.
 * Set `VITE_STRICT_LIVE_CAMERA_VERIFICATION=true` (or change fallback to `false`)
 * after testing to enforce mandatory live Eye/Iris camera capture again.
 */
export const ALLOW_TESTING_CAMERA_BYPASS =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_STRICT_LIVE_CAMERA_VERIFICATION !== 'true';

export interface LiveIrisCaptureResult {
  dataUrl: string;
  cameraFacing: 'user' | 'environment';
  capturedAtIso: string;
  bypassedForTesting?: boolean;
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
  onCaptured: (result: LiveIrisCaptureResult) => void;
  onConfirm?: (result: LiveIrisCaptureResult) => void;
  onSkipForTesting?: (result: LiveIrisCaptureResult) => void;
}

export function LiveIrisCameraCapture({
  title,
  subtitle,
  autoStart = true,
  capturedPreviewUrl = '',
  confirmLabel = 'Confirm Live Eye/Iris Capture',
  busy = false,
  allowTestingSkip = ALLOW_TESTING_CAMERA_BYPASS,
  skipLabel = 'Skip Camera Verification (Testing Mode)',
  onCaptured,
  onConfirm,
  onSkipForTesting,
}: LiveIrisCameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [activeFacing, setActiveFacing] = useState<'user' | 'environment'>('user');
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [localCapture, setLocalCapture] = useState<LiveIrisCaptureResult | null>(() =>
    capturedPreviewUrl
      ? {
          dataUrl: capturedPreviewUrl,
          cameraFacing: 'user',
          capturedAtIso: new Date().toISOString(),
        }
      : null
  );
  const [checkingCapture, setCheckingCapture] = useState(false);

  const stopCameraStream = useCallback(() => {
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
  }, []);

  const startCamera = useCallback(
    async (preferredFacing: 'user' | 'environment' = 'user') => {
      stopCameraStream();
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
              'Camera permission is required for Live Eye/Iris Verification. Gallery uploads are disabled for account security.'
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
            'Live camera API is unavailable in this browser context. Open PK Chat over HTTPS on a device with a camera to complete Eye/Iris verification.'
          );
          setCameraStarting(false);
          return;
        }

        const otherFacing: 'user' | 'environment' =
          preferredFacing === 'user' ? 'environment' : 'user';

        let acquiredStream: MediaStream | null = null;
        let resolvedFacing: 'user' | 'environment' = preferredFacing;
        let didFallback = false;

        // 1. Prioritize requested camera (Front Camera 'user' by default)
        try {
          acquiredStream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { exact: preferredFacing },
              width: { ideal: 720 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // 2. Soft ideal constraint for requested facing
          try {
            acquiredStream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: preferredFacing },
                width: { ideal: 720 },
                height: { ideal: 720 },
              },
              audio: false,
            });
          } catch {
            // 3. Automatic fallback to Back Camera ('environment') / other camera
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
              // 4. Universal fallback for Chromebook / desktop USB webcams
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
          setCameraError(
            'Unable to access front or back camera. Please allow camera permission and retry.'
          );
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
        setCameraError(
          `${formatMediaPermissionError(err, 'camera')} Allow camera access in your browser/device settings and tap "Retry Live Camera". Gallery uploads are disabled.`
        );
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    mountedRef.current = true;
    if (autoStart && !localCapture) {
      void startCamera('user');
    }
    return () => {
      mountedRef.current = false;
      stopCameraStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCaptureFrame = async () => {
    const videoEl = videoRef.current;
    if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
      setCameraError('Camera stream is still warming up. Hold steady for a moment and tap Capture again.');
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
        setCameraError('Unable to initialize image capture canvas.');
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

      const safety = await analyzeImageDataUrlForExplicitContent(dataUrl, 'live_iris_capture.jpg');
      if (!safety.safe) {
        setCameraError(
          safety.blockedReason ||
            'Captured frame blocked by PK Chat Safety Shield. Please align your face and eyes clearly.'
        );
        return;
      }

      const result: LiveIrisCaptureResult = {
        dataUrl,
        cameraFacing: activeFacing,
        capturedAtIso: new Date().toISOString(),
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

  const handleSkipForTesting = () => {
    if (!allowTestingSkip || !onSkipForTesting || busy) return;
    stopCameraStream();
    setCameraError(null);
    onSkipForTesting({
      dataUrl: '',
      cameraFacing: activeFacing,
      capturedAtIso: new Date().toISOString(),
      bypassedForTesting: true,
    });
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Eye className="w-5 h-5 text-[#0B57D0] shrink-0" />
            <span>{title}</span>
          </h3>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{subtitle}</p>
        </div>
        <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0B57D0]/10 border border-[#0B57D0]/25 text-[10px] font-bold text-[#0B57D0]">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Live Camera Only</span>
        </span>
      </div>

      {/* Live Camera / Captured Preview Viewport with Circular Eye/Iris Framing Guide */}
      <div className="relative rounded-2xl bg-slate-950 border-2 border-[#0B57D0]/45 overflow-hidden aspect-[4/3] sm:aspect-video flex items-center justify-center shadow-inner">
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className={`w-full h-full object-cover ${activeFacing === 'user' ? '-scale-x-100' : ''} ${
            cameraActive && !localCapture ? 'block' : 'hidden'
          }`}
        />

        {/* Circular Portrait & Dual Eye/Iris ("Eye Finger") Alignment Guide */}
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
              {/* Soft darkened outer vignette mask */}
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
              {/* Outer circular face ring */}
              <circle
                cx="160"
                cy="116"
                r="82"
                stroke="#38BDF8"
                strokeWidth="2.5"
                strokeDasharray="8 6"
              />
              {/* Horizontal eye-level alignment line */}
              <line
                x1="96"
                y1="104"
                x2="224"
                y2="104"
                stroke="rgba(56, 189, 248, 0.45)"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              {/* Left Eye / Iris ("Eye Finger") target reticle */}
              <ellipse
                cx="132"
                cy="104"
                rx="18"
                ry="11"
                stroke="#60A5FA"
                strokeWidth="2"
              />
              <circle cx="132" cy="104" r="5" stroke="#FFFFFF" strokeWidth="1.5" />
              {/* Right Eye / Iris ("Eye Finger") target reticle */}
              <ellipse
                cx="188"
                cy="104"
                rx="18"
                ry="11"
                stroke="#60A5FA"
                strokeWidth="2"
              />
              <circle cx="188" cy="104" r="5" stroke="#FFFFFF" strokeWidth="1.5" />
            </svg>
            <div className="absolute bottom-2.5 inset-x-3 flex justify-center">
              <span className="px-3 py-1 rounded-lg bg-slate-950/75 backdrop-blur-md border border-sky-400/40 text-[11px] font-semibold text-sky-100 text-center">
                Align both eyes inside the Eye/Iris guide · {activeFacing === 'user' ? 'Front Camera' : 'Back Camera'}
                {fallbackUsed ? ' (Auto Fallback)' : ''}
              </span>
            </div>
          </div>
        )}

        {/* Captured Live Photo / Eye-Iris Preview */}
        {localCapture && (
          <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center">
            <div className="relative">
              <img
                src={localCapture.dataUrl}
                alt="Live captured eye and iris verification photo"
                className="w-32 h-32 sm:w-36 sm:h-36 rounded-full object-cover ring-4 ring-[#0B57D0] shadow-[0_0_24px_rgba(11,87,208,0.45)]"
              />
              <span className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#0B57D0] text-white flex items-center justify-center ring-2 ring-white">
                <CheckCircle2 className="w-5 h-5" />
              </span>
            </div>
            <p className="text-xs font-bold text-sky-200">
              Live Eye/Iris (&ldquo;Eye Finger&rdquo;) Frame Captured ✓
            </p>
            <p className="text-[11px] text-slate-300">
              Camera: {localCapture.cameraFacing === 'user' ? 'Front Camera' : 'Back Camera'} · Verified Live Capture
            </p>
          </div>
        )}

        {/* Idle / Starting / Error Placeholder */}
        {!cameraActive && !localCapture && (
          <div className="text-center space-y-2.5 p-5 max-w-xs">
            <Camera className="w-10 h-10 mx-auto text-[#38bdf8]" />
            <p className="text-xs font-semibold text-slate-200">
              {cameraStarting
                ? 'Starting live front camera for Eye/Iris verification...'
                : 'Live device camera is required for Eye/Iris verification.'}
            </p>
            <p className="text-[11px] text-slate-400">
              Gallery uploads and saved files are strictly disabled to protect your identity.
            </p>
          </div>
        )}
      </div>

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
                Open Camera Settings
              </button>
            )}
            {allowTestingSkip && onSkipForTesting && (
              <button
                type="button"
                disabled={busy}
                onClick={handleSkipForTesting}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-55 text-white text-[11px] font-bold inline-flex items-center gap-1"
              >
                <FastForward className="w-3.5 h-3.5" />
                <span>Skip for Testing</span>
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
                disabled={checkingCapture || busy}
                onClick={() => void handleCaptureFrame()}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B57D0] hover:bg-[#0842A0] disabled:opacity-55 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
              >
                <Camera className="w-4 h-4" />
                <span>{checkingCapture ? 'Verifying Frame...' : 'Capture Live Eye/Iris Photo'}</span>
              </button>
              <button
                type="button"
                disabled={cameraStarting || busy}
                onClick={handleSwitchCamera}
                className="min-h-[46px] px-3.5 py-2.5 rounded-xl bg-[#eef6ff] border border-[#93c5fd] hover:bg-[#dbeafe] text-[#0B57D0] text-xs font-bold flex items-center gap-1.5"
                title="Switch between Front and Back camera"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{activeFacing === 'user' ? 'Back Cam' : 'Front Cam'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={cameraStarting || busy}
              onClick={() => void startCamera('user')}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B57D0] hover:bg-[#0842A0] disabled:opacity-55 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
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
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#0B57D0] hover:bg-[#0842A0] disabled:opacity-55 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{busy ? 'Saving Verification...' : confirmLabel}</span>
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleRetake}
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#eef6ff] border border-[#93c5fd] hover:bg-[#dbeafe] text-[#0B57D0] text-xs font-bold flex items-center gap-1.5"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Retake Live</span>
          </button>
        </div>
      )}

      {/* Non-Destructive Testing Bypass (Easy to disable via ALLOW_TESTING_CAMERA_BYPASS) */}
      {allowTestingSkip && onSkipForTesting && (
        <div className="pt-1 border-t border-[#bfdbfe]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-[11px] text-slate-500 leading-snug">
            Testing on Chromebook or low-clarity camera? Skip live capture now without blocking verification.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={handleSkipForTesting}
            className="shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#eef6ff] hover:bg-[#dbeafe] border border-[#93c5fd] disabled:opacity-55 text-[#0B57D0] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <FastForward className="w-3.5 h-3.5" />
            <span>{busy ? 'Continuing...' : skipLabel}</span>
          </button>
        </div>
      )}
    </div>
  );
}
