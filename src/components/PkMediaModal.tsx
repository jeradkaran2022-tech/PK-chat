import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CircleDot, Download, Share2 } from 'lucide-react';
import { CleanMediaType, setCleanMedia } from '../lib/cleanMediaShare';

export interface PkMediaModalItem {
  src: string;
  name?: string;
  type?: 'image' | 'photo' | 'video';
}

interface PkMediaModalProps {
  media: PkMediaModalItem | null;
  onClose: () => void;
  onOpenMedia?: (item: PkMediaModalItem) => void;
  onDownload?: (src: string, name: string) => void;
  onShareMedia?: (src: string, type: CleanMediaType) => void;
  onShareToStatus?: (src: string, type: CleanMediaType) => Promise<void> | void;
}

type OrientationWithLock = ScreenOrientation & {
  lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
};

export function PkMediaModal({
  media,
  onClose,
  onOpenMedia,
  onDownload,
  onShareMedia,
  onShareToStatus,
}: PkMediaModalProps) {
  const [isRotated, setIsRotated] = useState(false);
  const [isLandscapeVideo, setIsLandscapeVideo] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const isOpen = Boolean(media?.src);
  const isVideo = isOpen && media?.type === 'video';
  const isPhoto = isOpen && !isVideo;
  const cleanType: CleanMediaType = isVideo ? 'video' : 'photo';

  const unlockOrientationSafely = useCallback(async (hadLocked: boolean) => {
    if (!hadLocked || typeof screen === 'undefined') return;
    const orientation = screen.orientation as OrientationWithLock | undefined;
    try {
      if (orientation?.lock) {
        await orientation.lock('portrait');
      } else if (orientation?.unlock) {
        orientation.unlock();
      }
    } catch {
      // Ignore unsupported orientation lock in desktop browsers / iframes
    }
  }, []);

  const resetMediaModal = useCallback(() => {
    const wasRotated = isRotated;
    setIsRotated(false);
    setIsLandscapeVideo(false);
    setStatusBusy(false);
    setStatusFeedback(null);
    const videoEl = videoRef.current;
    if (videoEl) {
      try {
        videoEl.pause();
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch {
        // Non-fatal video cleanup error
      }
    }
    void unlockOrientationSafely(wasRotated);
  }, [isRotated, unlockOrientationSafely]);

  // Keep clean selected media in sync (no raw filename) & auto-play videos cleanly without prematurely wiping pending snapshots
  useEffect(() => {
    setIsRotated(false);
    setIsLandscapeVideo(false);
    setStatusFeedback(null);

    const videoEl = videoRef.current;
    if (!isOpen || !media?.src) {
      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.removeAttribute('src');
          videoEl.load();
        } catch {
          // Ignore cleanup errors
        }
      }
      return;
    }

    setCleanMedia(cleanType, media.src);

    if (isVideo && videoEl) {
      videoEl.src = media.src;
      videoEl.play().catch(() => {
        // Autoplay may require user tap on some mobile browsers
      });
    }
  }, [cleanType, isOpen, isVideo, media?.src]);

  // Delegated click handler for any `.pk-chat-media-card` with data-media-type & data-media-src
  useEffect(() => {
    if (!onOpenMedia) return;
    const onDocumentClick = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      const card = target?.closest?.('.pk-chat-media-card') as HTMLElement | null;
      if (!card) return;
      const typeAttr = card.dataset.mediaType;
      const srcAttr = card.dataset.mediaSrc;
      if (!typeAttr || !srcAttr) return;
      ev.preventDefault();
      ev.stopPropagation();
      const normalizedType: CleanMediaType = typeAttr === 'video' ? 'video' : 'photo';
      setCleanMedia(normalizedType, srcAttr);
      onOpenMedia({
        type: normalizedType,
        src: srcAttr,
        name: '',
      });
    };
    document.addEventListener('click', onDocumentClick);
    return () => document.removeEventListener('click', onDocumentClick);
  }, [onOpenMedia]);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        resetMediaModal();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, resetMediaModal]);

  const handleClose = () => {
    resetMediaModal();
    onClose();
  };

  const handleToggleRotate = async () => {
    if (!isVideo || !isLandscapeVideo) return;
    const nextRotated = !isRotated;
    setIsRotated(nextRotated);
    try {
      const orientation =
        typeof screen !== 'undefined'
          ? (screen.orientation as OrientationWithLock | undefined)
          : undefined;
      if (orientation?.lock) {
        await orientation.lock(nextRotated ? 'landscape' : 'portrait');
      }
    } catch {
      // Orientation lock is optional and silently ignored where unsupported
    }
  };

  const handlePostStatus = async () => {
    const snapshotSrc = media?.src;
    if (!snapshotSrc || !onShareToStatus || statusBusy) return;
    const snapshotType: CleanMediaType = cleanType;
    setStatusBusy(true);
    setStatusFeedback(null);
    try {
      setCleanMedia(snapshotType, snapshotSrc);
      await onShareToStatus(snapshotSrc, snapshotType);
      setStatusFeedback('Posted to Status!');
      window.setTimeout(() => setStatusFeedback(null), 2400);
    } catch (err) {
      setStatusFeedback(err instanceof Error ? err.message : 'Unable to post to Status.');
    } finally {
      setStatusBusy(false);
    }
  };

  const showRotateBtn = isVideo && isLandscapeVideo;

  return (
    <div
      id="pkMediaModal"
      role="dialog"
      aria-modal="true"
      aria-label={isVideo ? 'Video viewer' : 'Photo viewer'}
      hidden={!isOpen}
      onClick={handleClose}
      className={
        isOpen
          ? 'pk-media-modal fixed inset-0 z-[95] bg-black/95 backdrop-blur-md flex flex-col justify-between text-white select-none'
          : 'pk-media-modal hidden'
      }
    >
      {/* Clean Top Bar (No Raw Filenames) */}
      <div
        className="pk-top-bar w-full px-3 sm:px-5 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 to-transparent shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-2">
          {statusFeedback && (
            <span className="px-2.5 py-1 rounded-full bg-sky-500/90 text-white text-[11px] font-semibold truncate">
              {statusFeedback}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onShareToStatus && media && (
            <button
              type="button"
              disabled={statusBusy}
              onClick={() => void handlePostStatus()}
              className="px-3 py-2 rounded-xl bg-sky-500/85 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              aria-label="Share to Status"
            >
              <CircleDot className="w-3.5 h-3.5" />
              <span>{statusBusy ? 'Posting...' : 'Status'}</span>
            </button>
          )}
          {onShareMedia && media && (
            <button
              type="button"
              onClick={() => {
                setCleanMedia(cleanType, media.src);
                onShareMedia(media.src, cleanType);
              }}
              className="px-3 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              aria-label="Share to multiple contacts"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>
          )}
          {onDownload && media && (
            <button
              type="button"
              id="pkDownloadArrow"
              onClick={() =>
                onDownload(
                  media.src,
                  isVideo ? 'pk-chat-video.mp4' : 'pk-chat-photo.jpg'
                )
              }
              className="p-2 sm:px-3 sm:py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              aria-label="Download media"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Save</span>
            </button>
          )}
          <button
            type="button"
            id="pkCloseMedia"
            onClick={handleClose}
            className="pk-icon-btn w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white text-lg font-bold flex items-center justify-center transition-colors"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Centered Blur-Free Media Stage */}
      <div
        id="pkStage"
        className="pk-stage flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden p-3 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          id="pkViewerImg"
          src={isPhoto && media ? media.src : undefined}
          alt=""
          hidden={!isPhoto}
          className="pk-viewer-img max-w-full max-h-[78vh] rounded-2xl object-contain shadow-2xl"
        />
        <video
          ref={videoRef}
          id="pkViewerVideo"
          playsInline
          controls
          hidden={!isVideo}
          onLoadedMetadata={(ev) => {
            const vid = ev.currentTarget;
            // Show Rotate button strictly for landscape videos (videoWidth > videoHeight)
            setIsLandscapeVideo(vid.videoWidth > vid.videoHeight);
          }}
          className={`pk-viewer-video rounded-2xl bg-black object-contain shadow-2xl transition-transform duration-200 ease-out ${
            isRotated
              ? 'rotate-90 scale-[1.2] max-w-[70vh] max-h-[82vw]'
              : 'rotate-0 scale-100 max-w-full max-h-[76vh]'
          }`}
        />
      </div>

      {/* Bottom Bar — Landscape Video Rotate Toggle */}
      <div
        className="pk-bottom-bar w-full px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom,0px))] flex items-center justify-center bg-gradient-to-t from-black/75 to-transparent shrink-0 min-h-[60px]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          id="pkRotateBtn"
          hidden={!showRotateBtn}
          onClick={() => void handleToggleRotate()}
          className="pk-rotate-btn px-5 py-2.5 rounded-full bg-[#0284c7]/90 hover:bg-[#0369a1] border border-sky-300/40 text-white text-sm font-semibold shadow-lg backdrop-blur-md active:scale-95 transition-all"
        >
          ⟳ Rotate
        </button>
      </div>
    </div>
  );
}
