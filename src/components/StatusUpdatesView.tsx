import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Film,
  Image as ImageIcon,
  Lock,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Settings,
  Shield,
  Smile,
  Star,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { usePkChat } from '../context/PkChatContext';
import { StatusPrivacyMode, StatusUpdate } from '../types/pkchat';
import {
  STATUS_QUICK_REACTIONS,
  STATUS_TEXT_BACKGROUNDS,
  formatStatusRelativeTime,
  getStatusRemainingLabel,
  groupStatusesByAuthor,
  toEpochMs,
} from '../lib/statusMedia';
import { formatFileSize, triggerMediaDownload } from '../lib/chatMediaUtils';
import {
  MAX_DOC_IMAGE_BYTES,
  MAX_STATUS_VIDEO_BYTES,
  MAX_STATUS_VIDEO_SECONDS,
  analyzeImageDataUrlForExplicitContent,
  detectExplicitSexualContent,
  inspectFileWithDeepGuard,
} from '../lib/securityShield';
import { hasFreeVipStatusAndAdAccess } from '../lib/subscriptionBilling';
import { useAppI18n } from '../lib/i18n';
import { getTonightMidnightDate, toLocalDateTimeInputValue } from '../lib/soundmojis';
import { saveScheduledItemToRtdb } from '../lib/realtimeDb';
import { compressChatThemePhoto } from '../lib/chatThemes';
import { UserAvatar } from './UserAvatar';
import { SponsoredMarketplaceSection } from './SponsoredMarketplaceSection';
import { PeopleFirstUpdatesCard } from './PeopleFirstUpdatesCard';
import {
  HeartShowerParticle,
  PkzBlueGlassHeart,
  PkzHeartShowerOverlay,
  createBlueGlassHeartShower,
} from './PkzBlueGlassHeart';

function StatusRingAvatar({
  src,
  name,
  totalSegments,
  unseenSegments,
  isMine = false,
}: {
  src?: string;
  name?: string;
  totalSegments: number;
  unseenSegments: number;
  isMine?: boolean;
}) {
  const count = Math.min(Math.max(0, totalSegments), 12);
  // 54px circular image + frosted sky-glass ring => 66px total SVG box
  const radius = 31.25;
  const circumference = 2 * Math.PI * radius;
  const gap = count > 1 ? 5.5 : 0;
  const segLen = count > 0 ? Math.max(6, (circumference - gap * count) / count) : circumference;

  return (
    <div
      data-status-ring={count > 0 ? (isMine || unseenSegments > 0 ? 'unseen' : 'viewed') : 'none'}
      className={`relative w-[66px] h-[66px] rounded-full flex items-center justify-center shrink-0 ${
        count > 0
          ? 'bg-sky-100/40 dark:bg-sky-900/25 backdrop-blur-md shadow-[0_0_12px_rgba(56,189,248,0.28)]'
          : ''
      }`}
    >
      {count > 0 && (
        <svg
          className="pointer-events-none absolute inset-0 w-[66px] h-[66px] -rotate-90 drop-shadow-[0_0_5px_rgba(56,189,248,0.55)]"
          viewBox="0 0 66 66"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="pk-status-frost-blue-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#BAE6FD" />
              <stop offset="50%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          {/* Frosted-glass translucent ice-blue halo */}
          <circle
            cx="33"
            cy="33"
            r={radius}
            fill="none"
            stroke="rgba(224, 242, 254, 0.55)"
            strokeWidth="4.2"
          />
          {Array.from({ length: count }).map((_, idx) => {
            const isUnseen = isMine ? true : idx >= count - unseenSegments;
            const offset = -(idx * (segLen + gap));
            return (
              <circle
                key={idx}
                cx="33"
                cy="33"
                r={radius}
                fill="none"
                stroke={isUnseen ? 'url(#pk-status-frost-blue-grad)' : 'rgba(125, 211, 252, 0.45)'}
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeDasharray={`${segLen} ${circumference}`}
                strokeDashoffset={offset}
              />
            );
          })}
        </svg>
      )}
      <UserAvatar src={src} name={name} size="md" className="!w-[54px] !h-[54px] ring-2 ring-white/80 dark:ring-slate-900" />
    </div>
  );
}

const PRIVACY_LABELS: Record<StatusPrivacyMode, string> = {
  contacts: 'My Contacts',
  contacts_except: 'My Contacts Except...',
  only_share_with: 'Favorites (VIP) / Selected',
};

function isStatusHeartEmoji(emoji?: string | null): boolean {
  return emoji === '❤️' || emoji === '🩵' || emoji === '💙';
}

export function StatusUpdatesView() {
  const {
    userProfile,
    userAccount,
    supabaseUser,
    setActiveScreen,
    profileMedia,
    contacts,
    directoryProfiles,
    statuses,
    statusPrivacyDefault,
    statusExcludedDefault,
    statusAllowedDefault,
    saveStatusPrivacyPreferences,
    createStatusUpdate,
    markStatusViewed,
    reactToStatus,
    replyToStatus,
    deleteStatusUpdate,
    updateStatusPrivacy,
    schedulePKPost,
  } = usePkChat();

  const { t } = useAppI18n();
  const uid = userProfile?.uid || '';

  const { myStatuses, recentGroups, viewedGroups } = useMemo(
    () => groupStatusesByAuthor(statuses, uid),
    [statuses, uid]
  );

  // Composer Modal state
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'image' | 'video' | 'text'>('image');
  const [selectedFile, setSelectedFile] = useState<File | Blob | null>(null);
  const [selectedMime, setSelectedMime] = useState<string>('');
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string>('');
  const [caption, setCaption] = useState('');
  const [textContent, setTextContent] = useState('');
  const [bgIndex, setBgIndex] = useState(0);
  const [fontStyle, setFontStyle] = useState<'sans' | 'serif' | 'mono'>('sans');
  const [postingBusy, setPostingBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [statusScheduleOpen, setStatusScheduleOpen] = useState(false);
  const [statusScheduleAt, setStatusScheduleAt] = useState<string>(() =>
    toLocalDateTimeInputValue(getTonightMidnightDate())
  );
  // Signature Glossy Cyan-Blue 3D Glass Heart top-to-bottom falling shower & owner open counter
  const [statusHeartShower, setStatusHeartShower] = useState<HeartShowerParticle[]>([]);
  const [viewerOpenNonce, setViewerOpenNonce] = useState(0);
  const heartShowerTimerRef = useRef<number | null>(null);

  // Camera capture (Photo Snapshot & Video Recording)
  const [cameraMode, setCameraMode] = useState<'idle' | 'photo' | 'video'>('idle');
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [, setRecordingSeconds] = useState(0);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const galleryPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const galleryVideoInputRef = useRef<HTMLInputElement | null>(null);

  // Privacy Settings Modal state
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [privacyTargetStatusId, setPrivacyTargetStatusId] = useState<string | null>(null);
  const [draftPrivacyMode, setDraftPrivacyMode] = useState<StatusPrivacyMode>(statusPrivacyDefault);
  const [draftExcludedIds, setDraftExcludedIds] = useState<string[]>(statusExcludedDefault);
  const [draftAllowedIds, setDraftAllowedIds] = useState<string[]>(statusAllowedDefault);
  const [favoriteContactUids, setFavoriteContactUids] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('pk_favorite_status_uids');
      return saved ? (JSON.parse(saved) as string[]) : [];
    } catch {
      return [];
    }
  });

  // Story Viewer state
  const [viewerAuthorUid, setViewerAuthorUid] = useState<string | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [viewerPaused, setViewerPaused] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [viewersDrawerOpen, setViewersDrawerOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [reactionToast, setReactionToast] = useState<string | null>(null);
  const storyVideoRef = useRef<HTMLVideoElement | null>(null);
  const returnScreenAfterViewerRef = useRef<'chat_list' | 'individual_chat' | 'group_chat' | null>(null);

  const contactOptions = useMemo(() => {
    const map = new Map<string, { uid: string; name: string; country: string; lang: string }>();
    contacts
      .filter((c) => !c.blocked && c.contactUid !== uid)
      .forEach((c) => {
        map.set(c.contactUid, {
          uid: c.contactUid,
          name: c.displayName,
          country: c.country,
          lang: c.preferredLanguageName || c.preferredLanguage,
        });
      });
    directoryProfiles
      .filter((p) => p.uid !== uid)
      .forEach((p) => {
        if (!map.has(p.uid)) {
          map.set(p.uid, {
            uid: p.uid,
            name: p.fullName,
            country: p.country,
            lang: p.preferredLanguageName || p.preferredLanguage,
          });
        }
      });
    return Array.from(map.values());
  }, [contacts, directoryProfiles, uid]);

  const stopCameraResources = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setRecordingVideo(false);
    setRecordingSeconds(0);
    setCameraMode('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopCameraResources();
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    };
  }, [previewObjectUrl, stopCameraResources]);

  useEffect(() => {
    const onOpenPrivacy = () => {
      setPrivacyTargetStatusId(null);
      setDraftPrivacyMode(statusPrivacyDefault);
      setDraftExcludedIds(statusExcludedDefault);
      setDraftAllowedIds(statusAllowedDefault);
      setPrivacyModalOpen(true);
    };
    const onQuickCamera = () => {
      setComposerMode('image');
      setComposerOpen(true);
    };
    window.addEventListener('pkchat-open-status-privacy', onOpenPrivacy);
    window.addEventListener('pkchat-quick-camera', onQuickCamera);
    return () => {
      window.removeEventListener('pkchat-open-status-privacy', onOpenPrivacy);
      window.removeEventListener('pkchat-quick-camera', onQuickCamera);
    };
  }, [statusAllowedDefault, statusExcludedDefault, statusPrivacyDefault]);

  const resetComposer = () => {
    stopCameraResources();
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    setSelectedFile(null);
    setSelectedMime('');
    setPreviewObjectUrl('');
    setCaption('');
    setTextContent('');
    setUploadProgress(0);
    setStatusError(null);
    setStatusScheduleOpen(false);
    setStatusScheduleAt(toLocalDateTimeInputValue(getTonightMidnightDate()));
  };

  const openComposer = (mode: 'image' | 'video' | 'text') => {
    resetComposer();
    setComposerMode(mode);
    setComposerOpen(true);
  };

  const handleSelectGalleryFile = async (e: React.ChangeEvent<HTMLInputElement>, expected: 'image' | 'video') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusError(null);
    if (file.size === 0) {
      setStatusError('Selected file appears to be empty.');
      return;
    }
    const maxAllowedBytes = expected === 'video' ? MAX_STATUS_VIDEO_BYTES : MAX_DOC_IMAGE_BYTES;
    if (file.size > maxAllowedBytes) {
      setStatusError(
        `File is ${formatFileSize(file.size)}. Maximum supported Status ${expected} size is ${
          expected === 'video' ? '100 MB' : '25 MB'
        }.`
      );
      return;
    }
    const avScan = await inspectFileWithDeepGuard(file, {
      fileName: file.name,
      mimeType: file.type,
      mediaCategory: expected,
    });
    if (!avScan.safe) {
      setStatusError(avScan.blockedReason || 'Blocked by Cyber Shield Anti-Malware scan.');
      return;
    }
    if (expected === 'image') {
      const previewUrlData = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
      if (previewUrlData) {
        const imgSafety = await analyzeImageDataUrlForExplicitContent(previewUrlData, file.name);
        if (!imgSafety.safe) {
          setStatusError(
            imgSafety.blockedReason ||
              'Blocked by PK CHAT Explicit Content Shield: suggestive/explicit imagery is prohibited.'
          );
          return;
        }
      }
    }
    stopCameraResources();
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    setComposerMode(expected);
    setSelectedFile(file);
    setSelectedMime(file.type || (expected === 'video' ? 'video/mp4' : 'image/jpeg'));
    setPreviewObjectUrl(URL.createObjectURL(file));
  };

  const startLiveCamera = async (target: 'photo' | 'video') => {
    setStatusError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusError('Camera access is not supported in this browser. Select from Gallery instead.');
      return;
    }
    try {
      stopCameraResources();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: target === 'video',
      });
      mediaStreamRef.current = stream;
      setCameraMode(target);
      window.setTimeout(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? `Camera permission denied (${err.message}). Choose a file from Gallery instead.`
          : 'Camera permission denied. Choose a file from Gallery instead.'
      );
      stopCameraResources();
    }
  };

  const handleSnapCameraPhoto = async () => {
    const video = liveVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setStatusError('Camera initializing — wait a second and tap Capture again.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const camImgSafety = await analyzeImageDataUrlForExplicitContent(dataUrl, 'camera_status.jpg');
    if (!camImgSafety.safe) {
      stopCameraResources();
      setStatusError(
        camImgSafety.blockedReason ||
          'Captured snapshot blocked by PK CHAT Visual Explicit Content Shield.'
      );
      return;
    }
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        stopCameraResources();
        if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        setSelectedFile(blob);
        setSelectedMime('image/jpeg');
        setPreviewObjectUrl(URL.createObjectURL(blob));
      },
      'image/jpeg',
      0.92
    );
  };

  const handleToggleVideoRecord = () => {
    if (recordingVideo && recorderRef.current) {
      recorderRef.current.stop();
      setRecordingVideo(false);
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }
    const stream = mediaStreamRef.current;
    if (!stream) return;
    setStatusError(null);
    recordChunksRef.current = [];

    const videoCandidates = [
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9,opus',
      'video/webm',
      'video/mp4;codecs=h264,aac',
      'video/mp4',
    ];
    const preferredMime =
      typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
        ? videoCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || ''
        : '';

    try {
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || preferredMime || 'video/mp4';
        const recordedBlob = new Blob(recordChunksRef.current, { type: mime });
        stopCameraResources();
        if (recordedBlob.size > 0) {
          if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
          setSelectedFile(recordedBlob);
          setSelectedMime(mime);
          setPreviewObjectUrl(URL.createObjectURL(recordedBlob));
        }
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecordingVideo(true);
      setRecordingSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev + 1 >= MAX_STATUS_VIDEO_SECONDS) {
            if (recorderRef.current && recorderRef.current.state === 'recording') {
              recorderRef.current.stop();
            }
            return MAX_STATUS_VIDEO_SECONDS;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setStatusError('Video recording failed in this browser. Upload a video clip from Gallery.');
    }
  };

  const handlePublishStatus = async () => {
    setStatusError(null);
    const textCheck = detectExplicitSexualContent(
      composerMode === 'text' ? textContent : caption
    );
    if (!textCheck.safe) {
      setStatusError(
        textCheck.blockedReason ||
          'Blocked by PK CHAT Explicit Content Shield: sexual or adult content is strictly prohibited.'
      );
      return;
    }
    setPostingBusy(true);
    setUploadProgress(5);
    try {
      await createStatusUpdate({
        mediaType: composerMode,
        fileOrBlob: composerMode === 'text' ? undefined : selectedFile || undefined,
        mimeTypeOverride: selectedMime,
        textContent: composerMode === 'text' ? textContent : undefined,
        backgroundColor: STATUS_TEXT_BACKGROUNDS[bgIndex].css,
        fontStyle,
        caption: composerMode !== 'text' ? caption : undefined,
        privacyMode: statusPrivacyDefault,
        excludedViewerIds: statusExcludedDefault,
        allowedViewerIds: statusAllowedDefault,
        onProgress: setUploadProgress,
      });
      setStatusBanner('Your Status update is live for 24 hours!');
      setComposerOpen(false);
      resetComposer();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to post Status update.');
    } finally {
      setPostingBusy(false);
    }
  };

  const handleScheduleStatus = async () => {
    setStatusError(null);
    const bodyText = (composerMode === 'text' ? textContent : caption).trim();
    const textCheck = detectExplicitSexualContent(bodyText);
    if (!textCheck.safe) {
      setStatusError(
        textCheck.blockedReason ||
          'Blocked by PK CHAT Explicit Content Shield: sexual or adult content is strictly prohibited.'
      );
      return;
    }
    if (composerMode === 'text' && !bodyText) {
      setStatusError('Type a status message first to schedule it.');
      return;
    }
    if (composerMode !== 'text' && !selectedFile) {
      setStatusError('Choose a photo first before scheduling.');
      return;
    }
    const targetDate = new Date(statusScheduleAt);
    if (Number.isNaN(targetDate.getTime()) || targetDate.getTime() <= Date.now() + 10_000) {
      setStatusError('Please pick a future date & time (or tap "Tonight 12:00 AM").');
      return;
    }

    setPostingBusy(true);
    try {
      let mediaDataUrl = '';
      if (composerMode === 'image' && selectedFile) {
        const fileObj =
          selectedFile instanceof File
            ? selectedFile
            : new File([selectedFile], 'scheduled_status.jpg', {
                type: selectedMime || 'image/jpeg',
              });
        mediaDataUrl = await compressChatThemePhoto(fileObj);
      }

      const finalMsg = bodyText || '🎉 Scheduled PK Chat Status';
      await schedulePKPost({
        postType: 'status',
        receiverId: uid,
        chatId: '',
        message: finalMsg,
        emojiKey: '🎉',
        mediaUrl: mediaDataUrl,
        wishTime: targetDate,
      });

      if (uid) {
        await saveScheduledItemToRtdb({
          uid,
          itemId: `st_sched_${Date.now()}`,
          postType: 'status',
          message: finalMsg,
          emojiKey: '🎉',
          scheduledAtMs: targetDate.getTime(),
        });
      }

      setStatusBanner(
        `⏰ Status scheduled for ${targetDate.toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })} — auto-publishes automatically!`
      );
      setComposerOpen(false);
      resetComposer();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to schedule status.');
    } finally {
      setPostingBusy(false);
    }
  };

  // Story Viewer active stack
  const viewerStack: StatusUpdate[] = useMemo(() => {
    if (!viewerAuthorUid) return [];
    if (viewerAuthorUid === uid) return myStatuses;
    const grp =
      recentGroups.find((g) => g.userId === viewerAuthorUid) ||
      viewedGroups.find((g) => g.userId === viewerAuthorUid);
    return grp?.statuses || [];
  }, [myStatuses, recentGroups, uid, viewedGroups, viewerAuthorUid]);

  const activeStory = viewerStack[viewerIndex] || null;

  const openStoryGroup = useCallback(
    (authorUid: string, startUnseen = true) => {
      const stack =
        authorUid === uid
          ? myStatuses
          : (
              recentGroups.find((g) => g.userId === authorUid) ||
              viewedGroups.find((g) => g.userId === authorUid)
            )?.statuses || [];
      if (stack.length === 0) return false;
      let initialIdx = 0;
      if (startUnseen && authorUid !== uid) {
        const firstUnseenIdx = stack.findIndex((s) => !s.viewedByUids?.includes(uid));
        if (firstUnseenIdx >= 0) initialIdx = firstUnseenIdx;
      }
      setViewerAuthorUid(authorUid);
      setViewerIndex(initialIdx);
      setViewerOpenNonce((n) => n + 1);
      setViewerPaused(false);
      setProgressPct(0);
      setViewersDrawerOpen(false);
      setReplyText('');
      setReactionToast(null);
      return true;
    },
    [myStatuses, recentGroups, uid, viewedGroups]
  );

  // Auto-open a specific contact's status viewer when tapped via their Sky-Blue Status Ring in the Chats list
  useEffect(() => {
    const consumePendingAuthor = () => {
      try {
        const pendingUid = window.sessionStorage.getItem('pkchat_pending_status_author_uid');
        const returnScreen = window.sessionStorage.getItem('pkchat_status_return_screen') as
          | 'chat_list'
          | 'individual_chat'
          | 'group_chat'
          | null;
        if (!pendingUid) return;
        const opened = openStoryGroup(pendingUid, true);
        if (opened) {
          returnScreenAfterViewerRef.current = returnScreen;
          window.sessionStorage.removeItem('pkchat_pending_status_author_uid');
          window.sessionStorage.removeItem('pkchat_status_return_screen');
        }
      } catch {
        // Non-fatal storage restriction
      }
    };

    consumePendingAuthor();

    const onOpenAuthor = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        authorUid?: string;
        returnScreen?: 'chat_list' | 'individual_chat' | 'group_chat';
      }>).detail;
      if (!detail?.authorUid) return;
      const opened = openStoryGroup(detail.authorUid, true);
      if (opened) {
        returnScreenAfterViewerRef.current = detail.returnScreen || null;
        try {
          window.sessionStorage.removeItem('pkchat_pending_status_author_uid');
          window.sessionStorage.removeItem('pkchat_status_return_screen');
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener('pkchat-open-status-author', onOpenAuthor);
    return () => {
      window.removeEventListener('pkchat-open-status-author', onOpenAuthor);
    };
  }, [openStoryGroup]);

  const closeViewer = useCallback(() => {
    setViewerAuthorUid(null);
    setViewerIndex(0);
    setViewersDrawerOpen(false);
    setViewerPaused(false);
    const returnScreen = returnScreenAfterViewerRef.current;
    returnScreenAfterViewerRef.current = null;
    if (returnScreen) {
      setActiveScreen(returnScreen);
    }
  }, [setActiveScreen]);

  const handleNextStory = useCallback(() => {
    if (viewerIndex + 1 < viewerStack.length) {
      setViewerIndex((i) => i + 1);
      setProgressPct(0);
    } else {
      closeViewer();
    }
  }, [closeViewer, viewerIndex, viewerStack.length]);

  const handlePrevStory = useCallback(() => {
    if (viewerIndex > 0) {
      setViewerIndex((i) => i - 1);
      setProgressPct(0);
    } else {
      setProgressPct(0);
    }
  }, [viewerIndex]);

  // Mark status as viewed when opened
  useEffect(() => {
    if (activeStory && activeStory.userId !== uid) {
      markStatusViewed(activeStory.statusId);
    }
  }, [activeStory, markStatusViewed, uid]);

  // 5-second auto-advance progress bar for WhatsApp photo/text stories
  useEffect(() => {
    if (!activeStory || viewerPaused || viewersDrawerOpen) return;
    if (activeStory.mediaType === 'video') {
      const vid = storyVideoRef.current;
      if (vid && vid.paused) vid.play().catch(() => {});
      return;
    }
    const DURATION_MS = 5000;
    const STEP_MS = 50;
    let elapsed = (progressPct / 100) * DURATION_MS;
    const timer = window.setInterval(() => {
      elapsed += STEP_MS;
      const nextPct = Math.min(100, (elapsed / DURATION_MS) * 100);
      setProgressPct(nextPct);
      if (elapsed >= DURATION_MS) {
        window.clearInterval(timer);
        handleNextStory();
      }
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [activeStory, handleNextStory, viewerPaused, viewersDrawerOpen, progressPct]);

  const triggerStatusBlueHeartShower = useCallback((count = 20) => {
    if (heartShowerTimerRef.current) {
      window.clearTimeout(heartShowerTimerRef.current);
    }
    const batch = createBlueGlassHeartShower(count, 'status_like');
    setStatusHeartShower(batch);
    heartShowerTimerRef.current = window.setTimeout(() => {
      setStatusHeartShower([]);
      heartShowerTimerRef.current = null;
    }, 2400);
  }, []);

  // Cleanup heart shower timer on unmount
  useEffect(() => {
    return () => {
      if (heartShowerTimerRef.current) {
        window.clearTimeout(heartShowerTimerRef.current);
      }
    };
  }, []);

  // Every single time the status owner opens or re-opens a liked status, play the
  // top-to-bottom falling glossy cyan-blue 3D glass heart shower (play nothing when unliked / 0 likes).
  const activeStoryHeartLikeCount = useMemo(() => {
    if (!activeStory?.reactions?.length) return 0;
    return activeStory.reactions.filter((r) => isStatusHeartEmoji(r.emoji)).length;
  }, [activeStory]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!activeStory || !viewerAuthorUid) {
        setStatusHeartShower([]);
        return;
      }
      if (activeStory.userId === uid) {
        if (activeStoryHeartLikeCount > 0) {
          triggerStatusBlueHeartShower(Math.min(24, 14 + activeStoryHeartLikeCount * 2));
        } else {
          setStatusHeartShower([]);
        }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    activeStory,
    activeStoryHeartLikeCount,
    triggerStatusBlueHeartShower,
    uid,
    viewerAuthorUid,
    viewerOpenNonce,
  ]);

  const handleReact = async (emoji: string) => {
    if (!activeStory) return;
    const isHeart = isStatusHeartEmoji(emoji);
    const alreadyLiked = Boolean(
      activeStory.reactions?.some((r) => r.userId === uid && isStatusHeartEmoji(r.emoji))
    );

    if (isHeart && !alreadyLiked) {
      triggerStatusBlueHeartShower(20);
    } else if (isHeart && alreadyLiked) {
      setStatusHeartShower([]);
    }

    try {
      await reactToStatus(activeStory.statusId, isHeart ? '🩵' : emoji);
      setReactionToast(
        isHeart ? (alreadyLiked ? 'Like removed' : 'Liked with Blue Glass Heart') : `Reacted ${emoji}`
      );
      window.setTimeout(() => setReactionToast(null), 1800);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to send reaction.');
    }
  };

  const handleStatusLikeTap = () => {
    void handleReact('🩵');
  };

  const handleQuickBarStatusLike = async (targetStory: StatusUpdate) => {
    if (!targetStory || !uid) return;
    const alreadyLiked = Boolean(
      targetStory.reactions?.some((r) => r.userId === uid && isStatusHeartEmoji(r.emoji))
    );
    if (!alreadyLiked) {
      triggerStatusBlueHeartShower(18);
    } else {
      setStatusHeartShower([]);
    }
    try {
      await reactToStatus(targetStory.statusId, '🩵');
      setReactionToast(alreadyLiked ? 'Like removed' : 'Liked status');
      window.setTimeout(() => setReactionToast(null), 1800);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to like status.');
    }
  };

  const handleSendStatusReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStory || !replyText.trim()) return;
    setReplyBusy(true);
    try {
      await replyToStatus(activeStory, replyText.trim());
      setReplyText('');
      closeViewer();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setReplyBusy(false);
    }
  };

  const handleDeleteCurrentStory = async () => {
    if (!activeStory || activeStory.userId !== uid) return;
    await deleteStatusUpdate(activeStory);
    if (viewerStack.length <= 1) {
      closeViewer();
    } else if (viewerIndex >= viewerStack.length - 1) {
      setViewerIndex(Math.max(0, viewerIndex - 1));
    }
    setStatusBanner('Status deleted.');
  };

  const handleSaveStatusToGallery = async (story: StatusUpdate) => {
    if (!story.mediaUrl || story.mediaType === 'text') return;
    const ext = story.mediaType === 'video' ? 'mp4' : 'jpg';
    const fileName = `pkchat_status_${story.statusId}.${ext}`;
    try {
      const resp = await fetch(story.mediaUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        triggerMediaDownload(blobUrl, fileName);
        window.setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      } else {
        triggerMediaDownload(story.mediaUrl, fileName);
      }
    } catch {
      triggerMediaDownload(story.mediaUrl, fileName);
    }
    setStatusBanner('Saved Status media to your device gallery!');
    setReactionToast('Saved to Gallery');
    window.setTimeout(() => setReactionToast(null), 2200);
  };

  const openPrivacyModal = (status?: StatusUpdate) => {
    if (status) {
      setPrivacyTargetStatusId(status.statusId);
      setDraftPrivacyMode(status.privacyMode);
      setDraftExcludedIds(status.excludedViewerIds || []);
      setDraftAllowedIds(status.allowedViewerIds || []);
    } else {
      setPrivacyTargetStatusId(null);
      setDraftPrivacyMode(statusPrivacyDefault);
      setDraftExcludedIds(statusExcludedDefault);
      setDraftAllowedIds(statusAllowedDefault);
    }
    setPrivacyModalOpen(true);
  };

  const handleSavePrivacyModal = async () => {
    if (privacyTargetStatusId) {
      await updateStatusPrivacy({
        statusId: privacyTargetStatusId,
        privacyMode: draftPrivacyMode,
        excludedViewerIds: draftExcludedIds,
        allowedViewerIds: draftAllowedIds,
      });
      setStatusBanner('Updated privacy settings for this Status.');
    } else {
      saveStatusPrivacyPreferences({
        privacyMode: draftPrivacyMode,
        excludedViewerIds: draftExcludedIds,
        allowedViewerIds: draftAllowedIds,
      });
      setStatusBanner(`Default Status privacy saved: ${PRIVACY_LABELS[draftPrivacyMode]}`);
    }
    setPrivacyModalOpen(false);
  };

  const toggleContactSelection = (targetUid: string, listType: 'excluded' | 'allowed') => {
    if (listType === 'excluded') {
      setDraftExcludedIds((prev) =>
        prev.includes(targetUid) ? prev.filter((id) => id !== targetUid) : [...prev, targetUid]
      );
    } else {
      setDraftAllowedIds((prev) =>
        prev.includes(targetUid) ? prev.filter((id) => id !== targetUid) : [...prev, targetUid]
      );
    }
  };

  const toggleFavoriteContact = (targetUid: string) => {
    setFavoriteContactUids((prev) => {
      const exists = prev.includes(targetUid);
      const next = exists ? prev.filter((id) => id !== targetUid) : [...prev, targetUid];
      try {
        localStorage.setItem('pk_favorite_status_uids', JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      if (!exists && draftPrivacyMode === 'only_share_with') {
        setDraftAllowedIds((allowed) => (allowed.includes(targetUid) ? allowed : [...allowed, targetUid]));
      }
      return next;
    });
  };

  const applyFavoritesOnlyPreset = () => {
    setDraftPrivacyMode('only_share_with');
    const validFavs = favoriteContactUids.filter((id) => contactOptions.some((c) => c.uid === id));
    if (validFavs.length > 0) {
      setDraftAllowedIds(validFavs);
    }
  };

  const applyOnlyMePreset = () => {
    setDraftPrivacyMode('only_share_with');
    setDraftAllowedIds([]);
  };

  const formatPrivacyBadgeLabel = (mode: StatusPrivacyMode, allowedIds: string[]) => {
    if (mode === 'only_share_with' && allowedIds.length === 0) {
      return 'Private (Only Me)';
    }
    return PRIVACY_LABELS[mode];
  };

  const getStoryBgGradient = (cssColor?: string) => {
    const found = STATUS_TEXT_BACKGROUNDS.find((b) => b.css === cssColor);
    return found ? `bg-gradient-to-br ${found.gradient}` : 'bg-gradient-to-br from-[#0284c7] to-[#0369a1]';
  };

  return (
    <div className="relative px-3 sm:px-5 lg:px-8 py-3 sm:py-4 pb-28 max-w-3xl mx-auto space-y-3">
      {/* Hidden gallery inputs for one-tap WhatsApp Photo/Video status selection */}
      <input
        ref={galleryPhotoInputRef}
        type="file"
        accept="image/jpeg,image/jpg,image/png,image/webp,image/*"
        onChange={(e) => handleSelectGalleryFile(e, 'image')}
        className="hidden"
      />
      <input
        ref={galleryVideoInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.m4v"
        onChange={(e) => handleSelectGalleryFile(e, 'video')}
        className="hidden"
      />

      {/* PK Chat Updates & Status Header */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold text-[#0C2D48] dark:text-[#E9EDEF] tracking-tight leading-tight">
            Updates
          </h1>
          <p className="text-[12px] font-medium text-[#0369A1]/80 dark:text-[#8696A0]">
            Status · 24-hour photo, video &amp; text updates
          </p>
          {hasFreeVipStatusAndAdAccess(userAccount?.phoneNumber || supabaseUser?.phone) && (
            <p className="text-[11px] font-semibold text-[#0284C7] dark:text-[#38BDF8] flex items-center gap-1 mt-0.5">
              <Shield className="w-3 h-3 shrink-0" />
              <span className="truncate">VIP Free Status &amp; Ads Active</span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => openPrivacyModal()}
            title={`Status privacy: ${formatPrivacyBadgeLabel(statusPrivacyDefault, statusAllowedDefault)}`}
            className="min-h-[40px] px-3.5 rounded-full pk-marble-surface hover:brightness-105 text-[#0284C7] dark:text-[#38BDF8] text-xs font-semibold flex items-center gap-1.5 transition-all"
          >
            <Lock className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{formatPrivacyBadgeLabel(statusPrivacyDefault, statusAllowedDefault)}</span>
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="px-3.5 py-2 rounded-xl bg-sky-100/85 dark:bg-sky-950/70 border border-[#38BDF8]/50 flex items-center justify-between text-xs text-[#0C4A6E] dark:text-[#E0F2FE] font-medium backdrop-blur-md">
          <span>{statusBanner}</span>
          <button type="button" onClick={() => setStatusBanner(null)} aria-label="Dismiss notification">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {statusError && (
        <div className="px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex items-center justify-between text-xs text-rose-800 dark:text-rose-200 font-medium">
          <span>{statusError}</span>
          <button type="button" onClick={() => setStatusError(null)} aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* PK Chat Status List: My status + Recent updates (Classic Blue ring) + Viewed updates (grey ring) */}
      <section className="rounded-[22px] pk-marble-surface overflow-hidden">
        {/* My status Row */}
        <div className="px-3.5 py-3 flex items-center justify-between gap-2.5 hover:bg-sky-50/50 dark:hover:bg-[#202C33]/70 transition-colors">
          <button
            type="button"
            onClick={() => (myStatuses.length > 0 ? openStoryGroup(uid, false) : openComposer('image'))}
            className="flex items-center gap-3.5 min-w-0 flex-1 text-left group"
          >
            <div className="relative shrink-0">
              <StatusRingAvatar
                src={profileMedia?.avatarDataUrl || userProfile?.avatarUrl}
                name={userProfile?.fullName}
                totalSegments={myStatuses.length}
                unseenSegments={myStatuses.length}
                isMine
              />
              <span className="absolute bottom-0.5 right-0.5 w-[20px] h-[20px] rounded-full pk-sky-glass-btn border-2 border-white dark:border-[#111B21] flex items-center justify-center shadow-xs">
                <Plus className="w-3 h-3 stroke-[3]" />
              </span>
            </div>
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold text-[#111B21] dark:text-[#E9EDEF] leading-snug truncate">
                {t('status.myStatus', 'My status')}
              </h2>
              <p className="text-[13px] text-[#667781] dark:text-[#8696A0] truncate">
                {myStatuses.length > 0
                  ? `${formatStatusRelativeTime(myStatuses[myStatuses.length - 1].createdAt)} · ${myStatuses.length} update${myStatuses.length > 1 ? 's' : ''}`
                  : 'Tap to add status update'}
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openComposer('image')}
              title="Add Photo Status"
              aria-label="Add Photo Status"
              className="w-10 h-10 rounded-full bg-sky-50 dark:bg-[#202C33] hover:bg-sky-100 text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center transition-colors"
            >
              <Camera className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => openComposer('text')}
              title="Add Text Status"
              aria-label="Add Text Status"
              className="w-10 h-10 rounded-full bg-sky-50 dark:bg-[#202C33] hover:bg-sky-100 text-[#0284C7] dark:text-[#38BDF8] flex items-center justify-center transition-colors"
            >
              <Pencil className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>

        {/* Owner Active Status Pills (with quick Eye view count & delete) */}
        {myStatuses.length > 0 && (
          <div className="px-3.5 pb-2.5 pt-1 border-t border-slate-100 dark:border-[#222E35] divide-y divide-slate-100 dark:divide-[#222E35]">
            {myStatuses.map((st, idx) => (
              <div
                key={st.statusId}
                className="py-2 flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    setViewerAuthorUid(uid);
                    setViewerIndex(idx);
                    setViewerPaused(false);
                    setProgressPct(0);
                    setViewersDrawerOpen(false);
                  }}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  {st.mediaType === 'image' && st.mediaUrl ? (
                    <img src={st.mediaUrl} alt="Status" className="w-9 h-9 rounded-full object-cover shrink-0 border-2 border-[#0EA5E9]" />
                  ) : st.mediaType === 'video' ? (
                    <div className="w-9 h-9 rounded-full pk-sky-glass-btn flex items-center justify-center shrink-0">
                      <Film className="w-4 h-4" />
                    </div>
                  ) : (
                    <div
                      className="w-9 h-9 rounded-full text-white flex items-center justify-center text-[11px] font-bold shrink-0"
                      style={{ backgroundColor: st.backgroundColor || '#0284C7' }}
                    >
                      Aa
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111B21] dark:text-[#E9EDEF] truncate">
                      {st.mediaType === 'text' ? st.textContent : st.caption || `${st.mediaType} status`}
                    </p>
                    <p className="text-[11px] text-[#667781] dark:text-[#8696A0] flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-medium text-[#0284C7] dark:text-[#38BDF8]">
                        <Eye className="w-3 h-3" /> {st.viewers?.length || 0} views
                      </span>
                      <span>{getStatusRemainingLabel(st.expiresAt)}</span>
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  {st.mediaType !== 'text' && st.mediaUrl && (
                    <button
                      type="button"
                      onClick={() => void handleSaveStatusToGallery(st)}
                      className="p-2 rounded-full hover:bg-sky-50 dark:hover:bg-[#202C33] text-[#0284C7] dark:text-[#38BDF8]"
                      title="Save to Gallery"
                      aria-label="Save Status media to gallery"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openPrivacyModal(st)}
                    className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-[#202C33] text-[#667781]"
                    title="Change privacy for this status"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteStatusUpdate(st)}
                    className="p-2 rounded-full hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-600"
                    title="Delete status"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Recent updates (Sky-Blue Ring) */}
        <div className="px-3.5 py-2 bg-[#0284c7]/8 dark:bg-[#0B141A] border-y border-white/75 dark:border-[#222E35]">
          <h2 className="text-[12px] font-bold text-[#0369a1] dark:text-[#8696A0]">
            Recent updates
          </h2>
        </div>

        {recentGroups.length === 0 ? (
          <p className="text-xs text-[#667781] dark:text-[#8696A0] py-5 px-3 text-center">
            No recent updates from contacts yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-[#222E35]">
            {recentGroups.map((grp) => {
              const latestStory = grp.statuses[grp.statuses.length - 1];
              const isLatestLiked = Boolean(
                latestStory?.reactions?.some((r) => r.userId === uid && isStatusHeartEmoji(r.emoji))
              );
              return (
                <div
                  key={grp.userId}
                  className="w-full px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-[#202C33]/70 flex items-center justify-between gap-2 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => openStoryGroup(grp.userId, true)}
                    className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                  >
                    <StatusRingAvatar
                      src={grp.authorAvatar}
                      name={grp.authorName}
                      totalSegments={grp.statuses.length}
                      unseenSegments={grp.unseenCount}
                    />
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-[#111B21] dark:text-[#E9EDEF] truncate leading-snug">
                        {grp.authorName}
                      </p>
                      <p className="text-[13px] text-[#667781] dark:text-[#8696A0]">
                        {formatStatusRelativeTime(grp.latestCreatedAtMs)}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {latestStory && (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void handleQuickBarStatusLike(latestStory);
                        }}
                        aria-label={
                          isLatestLiked
                            ? `Unlike ${grp.authorName}'s status`
                            : `Like ${grp.authorName}'s status with blue glass heart`
                        }
                        title={isLatestLiked ? 'Liked' : 'Like status'}
                        className={`w-9 h-9 rounded-full flex items-center justify-center border transition-transform active:scale-90 ${
                          isLatestLiked
                            ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-400/80 shadow-xs'
                            : 'bg-white/85 dark:bg-slate-800/80 border-sky-200/80 dark:border-slate-700 hover:border-cyan-400'
                        }`}
                      >
                        <PkzBlueGlassHeart size={20} filled={isLatestLiked} glow={isLatestLiked} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openStoryGroup(grp.userId, true)}
                      aria-label={`Open ${grp.authorName}'s status`}
                      className="p-1 text-[#8696A0]"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Viewed updates (Grey Ring) */}
        {viewedGroups.length > 0 && (
          <>
            <div className="px-3.5 py-2 bg-[#F0F2F5] dark:bg-[#0B141A] border-y border-slate-200/70 dark:border-[#222E35]">
              <h2 className="text-[12px] font-semibold text-[#667781] dark:text-[#8696A0]">
                Viewed updates
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-[#222E35]">
              {viewedGroups.map((grp) => {
                const latestStory = grp.statuses[grp.statuses.length - 1];
                const isLatestLiked = Boolean(
                  latestStory?.reactions?.some((r) => r.userId === uid && isStatusHeartEmoji(r.emoji))
                );
                return (
                  <div
                    key={grp.userId}
                    className="w-full px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-[#202C33]/70 flex items-center justify-between gap-2 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => openStoryGroup(grp.userId, false)}
                      className="flex items-center gap-3.5 min-w-0 flex-1 text-left"
                    >
                      <StatusRingAvatar
                        src={grp.authorAvatar}
                        name={grp.authorName}
                        totalSegments={grp.statuses.length}
                        unseenSegments={0}
                      />
                      <div className="min-w-0">
                        <p className="text-[15px] font-medium text-[#111B21] dark:text-[#E9EDEF] truncate leading-snug">
                          {grp.authorName}
                        </p>
                        <p className="text-[13px] text-[#667781] dark:text-[#8696A0]">
                          {formatStatusRelativeTime(grp.latestCreatedAtMs)}
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {latestStory && (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void handleQuickBarStatusLike(latestStory);
                          }}
                          aria-label={
                            isLatestLiked
                              ? `Unlike ${grp.authorName}'s status`
                              : `Like ${grp.authorName}'s status with blue glass heart`
                          }
                          title={isLatestLiked ? 'Liked' : 'Like status'}
                          className={`w-9 h-9 rounded-full flex items-center justify-center border transition-transform active:scale-90 ${
                            isLatestLiked
                              ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-400/80 shadow-xs'
                              : 'bg-white/85 dark:bg-slate-800/80 border-sky-200/80 dark:border-slate-700 hover:border-cyan-400'
                          }`}
                        >
                          <PkzBlueGlassHeart size={20} filled={isLatestLiked} glow={isLatestLiked} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openStoryGroup(grp.userId, false)}
                        aria-label={`Open ${grp.authorName}'s status`}
                        className="p-1 text-[#8696A0]"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Top-to-Bottom Falling Glossy Cyan-Blue 3D Glass Heart Shower When Liking Directly from Status Bar */}
      {!activeStory && statusHeartShower.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
          <PkzHeartShowerOverlay particles={statusHeartShower} className="z-30" />
        </div>
      )}

      {/* Automated People-First Scheduled Updates (Daily Tips, Weather/Health, Digital Safety & Yearly Greetings) */}
      <PeopleFirstUpdatesCard />

      {/* Sponsored Public Status & Business Marketplace (Strictly Separate from My Contacts Status) */}
      <SponsoredMarketplaceSection
        uid={uid}
        userName={userProfile?.fullName || 'PK Chat User'}
        userCountry={userProfile?.country || 'Sri Lanka'}
        userCountryCode={userProfile?.countryCode || 'LK'}
        userLanguage={userProfile?.preferredLanguageName || 'English'}
        userPhone={userAccount?.phoneNumber || supabaseUser?.phone || undefined}
        userEmail={userAccount?.email || supabaseUser?.email || undefined}
      />

      {/* WhatsApp Floating Action Buttons (Bottom-Right 16px: 44x44 Frosted Sky Pencil + 16px Gap + 56x56 Sky-Blue Glass Camera) */}
      {!composerOpen && !activeStory && (
        <div
          className="fixed right-4 z-40 flex flex-col items-center gap-[16px]"
          style={{ bottom: 'calc(64px + 16px + env(safe-area-inset-bottom, 0px))' }}
        >
          <button
            type="button"
            onClick={() => openComposer('text')}
            aria-label="New Text Status"
            title="Type a text status"
            className="w-[44px] h-[44px] rounded-[12px] bg-[#E0F2FE]/90 dark:bg-[#1E293B]/90 backdrop-blur-md border border-white/70 dark:border-sky-400/30 hover:bg-[#BAE6FD] text-[#0284C7] dark:text-[#38BDF8] shadow-lg flex items-center justify-center transition-transform active:scale-95"
          >
            <Pencil className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => openComposer('image')}
            aria-label="New Photo Status"
            title="Add photo status"
            className="w-[56px] h-[56px] rounded-[16px] pk-sky-glass-btn flex items-center justify-center transition-transform active:scale-95"
          >
            <Camera className="w-6 h-6" />
          </button>
        </div>
      )}

      {/* WHATSAPP FULL-SCREEN STATUS COMPOSER (Photo/Video Dark Preview OR Colorful Text Status) */}
      {composerOpen && (
        composerMode === 'text' ? (
          <div
            className={`fixed inset-0 z-[75] flex flex-col justify-between text-white bg-gradient-to-br ${STATUS_TEXT_BACKGROUNDS[bgIndex].gradient}`}
            style={{
              paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
            }}
          >
            {/* Top Toolbar: Close + T Font Switcher + Palette Color Switcher */}
            <div className="px-4 py-2 flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={postingBusy}
                onClick={() => {
                  resetComposer();
                  setComposerOpen(false);
                }}
                className="w-11 h-11 rounded-full bg-black/20 hover:bg-black/35 flex items-center justify-center"
                aria-label="Close Text Status"
              >
                <X className="w-6 h-6" />
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setFontStyle((prev) =>
                      prev === 'sans' ? 'serif' : prev === 'serif' ? 'mono' : 'sans'
                    )
                  }
                  aria-label="Switch status font style"
                  title={`Font style: ${fontStyle}`}
                  className="w-11 h-11 rounded-full bg-black/20 hover:bg-black/35 flex items-center justify-center font-bold text-lg"
                >
                  T
                </button>
                <button
                  type="button"
                  onClick={() => setBgIndex((i) => (i + 1) % STATUS_TEXT_BACKGROUNDS.length)}
                  aria-label="Switch background color"
                  title="Switch background color"
                  className="w-11 h-11 rounded-full bg-black/20 hover:bg-black/35 flex items-center justify-center"
                >
                  <Palette className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Centered Large "Type a status" Input */}
            <div className="flex-1 flex flex-col items-center justify-center px-6">
              <textarea
                rows={4}
                maxLength={700}
                autoFocus
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Type a status"
                className={`w-full max-w-xl bg-transparent text-white placeholder-white/65 text-center text-2xl sm:text-4xl font-bold resize-none focus:outline-none leading-snug ${
                  fontStyle === 'serif'
                    ? 'font-serif'
                    : fontStyle === 'mono'
                      ? 'font-mono'
                      : 'font-sans'
                }`}
              />
              {statusError && (
                <p className="mt-3 px-4 py-2 rounded-xl bg-black/45 text-rose-200 text-xs font-medium">
                  {statusError}
                </p>
              )}
            </div>

            {/* Optional Scheduled Status Bar (Tonight 12:00 AM preset) */}
            {statusScheduleOpen && (
              <div className="mx-4 mb-2 p-3 rounded-2xl bg-black/45 backdrop-blur-xl border border-white/25 space-y-2 max-w-xl self-center w-[calc(100%-2rem)]">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold flex items-center gap-1.5 text-sky-200">
                    <Clock className="w-4 h-4" />
                    <span>Schedule Status Auto-Post</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setStatusScheduleAt(toLocalDateTimeInputValue(getTonightMidnightDate()))}
                    className="px-2.5 py-1 rounded-full bg-sky-500/40 hover:bg-sky-500/60 border border-white/30 text-[11px] font-bold"
                  >
                    🎂 Tonight 12:00 AM
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="datetime-local"
                    value={statusScheduleAt}
                    onChange={(e) => setStatusScheduleAt(e.target.value)}
                    aria-label="Schedule status date and time"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black/40 border border-white/25 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                  />
                  <button
                    type="button"
                    disabled={postingBusy || !textContent.trim()}
                    onClick={() => void handleScheduleStatus()}
                    className="px-4 py-2 rounded-xl pk-sky-glass-btn text-xs font-bold whitespace-nowrap disabled:opacity-45"
                  >
                    Schedule
                  </button>
                </div>
              </div>
            )}

            {/* Bottom Audience Chip + Clock Schedule Toggle + Sky-Blue Glass Send Button */}
            <div className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openPrivacyModal()}
                  className="px-3.5 py-2 rounded-full bg-black/25 hover:bg-black/40 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>{formatPrivacyBadgeLabel(statusPrivacyDefault, statusAllowedDefault)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatusScheduleOpen((v) => !v)}
                  aria-label="Schedule Status Timer"
                  title="Schedule Status (Tonight 12:00 AM)"
                  className={`px-3 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                    statusScheduleOpen
                      ? 'pk-sky-glass-btn'
                      : 'bg-black/25 hover:bg-black/40 border-white/25 text-white'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Schedule</span>
                </button>
              </div>

              <button
                type="button"
                disabled={postingBusy || !textContent.trim()}
                onClick={handlePublishStatus}
                aria-label="Send Text Status"
                className="w-14 h-14 rounded-full pk-sky-glass-btn disabled:opacity-45 flex items-center justify-center transition-transform active:scale-95"
              >
                <Send className="w-6 h-6" />
              </button>
            </div>
          </div>
        ) : (
          <div
            className="fixed inset-0 z-[75] bg-black text-white flex flex-col justify-between"
            style={{
              paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
            }}
          >
            {/* Full-Screen Dark Photo/Video Status Top Bar */}
            <div className="px-4 py-2 flex items-center justify-between gap-2 z-10">
              <button
                type="button"
                disabled={postingBusy}
                onClick={() => {
                  resetComposer();
                  setComposerOpen(false);
                }}
                className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                aria-label="Close Photo Status"
              >
                <X className="w-6 h-6" />
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopCameraResources();
                    setComposerMode('image');
                    galleryPhotoInputRef.current?.click();
                  }}
                  className="px-3.5 py-2 rounded-full bg-white/12 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5"
                >
                  <ImageIcon className="w-4 h-4 text-[#38BDF8]" />
                  <span>Gallery</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setComposerMode('image');
                    if (cameraMode === 'photo') {
                      handleSnapCameraPhoto();
                    } else {
                      void startLiveCamera('photo');
                    }
                  }}
                  className="px-3.5 py-2 rounded-full bg-white/12 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4 text-[#38BDF8]" />
                  <span>{cameraMode === 'photo' ? 'Snap' : 'Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraResources();
                    setComposerMode('video');
                    galleryVideoInputRef.current?.click();
                  }}
                  className="px-3 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1"
                >
                  <Video className="w-4 h-4" />
                  <span className="hidden sm:inline">Video</span>
                </button>
              </div>
            </div>

            {/* Center Full-Screen Dark Media Preview */}
            <div className="flex-1 flex flex-col items-center justify-center px-4 overflow-hidden relative">
              {cameraMode === 'photo' || cameraMode === 'video' ? (
                <div className="relative w-full max-w-2xl aspect-[3/4] max-h-[65vh] rounded-2xl overflow-hidden bg-black border border-white/15">
                  <video ref={liveVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
                  <div className="absolute bottom-4 inset-x-0 flex justify-center">
                    <button
                      type="button"
                      onClick={() =>
                        cameraMode === 'photo' ? handleSnapCameraPhoto() : handleToggleVideoRecord()
                      }
                      className="w-16 h-16 rounded-full border-4 border-white pk-sky-glass-btn flex items-center justify-center shadow-xl"
                      aria-label="Capture photo"
                    >
                      <Camera className="w-6 h-6 text-white" />
                    </button>
                  </div>
                </div>
              ) : previewObjectUrl ? (
                composerMode === 'video' ? (
                  <video
                    src={previewObjectUrl}
                    controls
                    playsInline
                    preload="metadata"
                    className="max-h-[68vh] max-w-full rounded-xl"
                  />
                ) : (
                  <img
                    src={previewObjectUrl}
                    alt="Status preview"
                    className="max-h-[68vh] max-w-full object-contain rounded-xl"
                  />
                )
              ) : (
                <div className="text-center space-y-4 max-w-xs">
                  <div className="w-20 h-20 rounded-full bg-sky-500/15 border border-sky-400/30 flex items-center justify-center mx-auto">
                    <ImageIcon className="w-10 h-10 text-[#38BDF8]" />
                  </div>
                  <p className="text-sm text-white/85 font-medium">
                    Choose a photo from Gallery or take a live photo. Automatically compressed under 250 KB for Realtime Database.
                  </p>
                  <div className="flex items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => galleryPhotoInputRef.current?.click()}
                      className="px-4 py-2.5 rounded-full pk-sky-glass-btn text-xs font-bold flex items-center gap-1.5"
                    >
                      <ImageIcon className="w-4 h-4" />
                      <span>Choose Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void startLiveCamera('photo')}
                      className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Open Camera</span>
                    </button>
                  </div>
                </div>
              )}

              {postingBusy && (
                <div className="mt-4 w-full max-w-md p-3 rounded-2xl bg-black/75 border border-sky-400/30 space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold text-[#38BDF8]">
                    <span>Compressing (&lt;250KB) &amp; saving to Realtime Database...</span>
                    <span className="font-mono tabular-nums">{uploadProgress}%</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#0EA5E9] to-[#38BDF8] transition-all duration-200"
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {statusError && (
                <div className="mt-3 max-w-md px-3.5 py-2 rounded-xl bg-rose-950/85 border border-rose-500/40 text-xs text-rose-200">
                  {statusError}
                </div>
              )}
            </div>

            {/* Bottom WhatsApp Caption Pill + Clock Schedule + Sky-Blue Glass Send Button */}
            <div className="px-3.5 pt-2 pb-1 max-w-2xl w-full mx-auto space-y-2">
              {statusScheduleOpen && (
                <div className="p-3 rounded-2xl bg-[#111B21]/95 border border-sky-400/40 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-[#38BDF8] flex items-center gap-1.5">
                      <Clock className="w-4 h-4" />
                      <span>Schedule Photo Status</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setStatusScheduleAt(toLocalDateTimeInputValue(getTonightMidnightDate()))}
                      className="px-2.5 py-1 rounded-full bg-sky-500/30 hover:bg-sky-500/50 border border-sky-300/40 text-[11px] font-bold text-white"
                    >
                      🎂 Tonight 12:00 AM
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="datetime-local"
                      value={statusScheduleAt}
                      onChange={(e) => setStatusScheduleAt(e.target.value)}
                      aria-label="Schedule photo status date and time"
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black/50 border border-white/20 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                    />
                    <button
                      type="button"
                      disabled={postingBusy || recordingVideo || !selectedFile}
                      onClick={() => void handleScheduleStatus()}
                      className="px-4 py-2 rounded-xl pk-sky-glass-btn text-xs font-bold whitespace-nowrap disabled:opacity-40"
                    >
                      Schedule
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={500}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Add a caption..."
                  aria-label="Add a caption"
                  className="flex-1 min-w-0 px-4 py-3 rounded-full bg-[#1F2C34] border border-white/15 text-sm text-white placeholder:text-white/60 focus:outline-none focus:border-[#38BDF8]"
                />
                <button
                  type="button"
                  onClick={() => setStatusScheduleOpen((v) => !v)}
                  aria-label="Schedule Photo Status"
                  title="Schedule Status (Tonight 12:00 AM)"
                  className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                    statusScheduleOpen
                      ? 'pk-sky-glass-btn'
                      : 'bg-white/12 hover:bg-white/20 border-white/20 text-[#38BDF8]'
                  }`}
                >
                  <Clock className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  disabled={postingBusy || recordingVideo || !selectedFile}
                  onClick={handlePublishStatus}
                  aria-label="Send Photo Status"
                  className="w-12 h-12 rounded-full pk-sky-glass-btn disabled:opacity-40 flex items-center justify-center shrink-0 transition-transform active:scale-95"
                >
                  <Send className="w-5 h-5" />
                </button>
              </div>
              <div className="flex items-center justify-between text-[11px] text-white/75 px-1">
                <button
                  type="button"
                  onClick={() => openPrivacyModal()}
                  className="inline-flex items-center gap-1 hover:text-white"
                >
                  <Lock className="w-3 h-3 text-[#38BDF8]" />
                  <span>Status ({formatPrivacyBadgeLabel(statusPrivacyDefault, statusAllowedDefault)})</span>
                </button>
                <span>Auto-deletes after 24h</span>
              </div>
            </div>
          </div>
        )
      )}

      {/* PRIVACY SETTINGS MODAL */}
      {privacyModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full max-h-[88vh] flex flex-col rounded-3xl bg-[#e3f3ff]/90 dark:bg-slate-900 backdrop-blur-2xl border border-[#7dd3fc]/80 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-gradient-to-r from-[#0284c7] to-[#0369a1] text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Status Privacy</h3>
                <p className="text-[11px] text-sky-100">Choose who can view your Status updates</p>
              </div>
              <button type="button" onClick={() => setPrivacyModalOpen(false)} className="p-1.5 rounded-lg hover:bg-white/10">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {(
                [
                  {
                    id: 'contacts',
                    title: 'My Contacts (நண்பர்கள் மட்டும்)',
                    desc: 'Share with all your verified PK CHAT contacts.',
                  },
                  {
                    id: 'contacts_except',
                    title: 'My Contacts Except...',
                    desc: 'Hide status updates from selected contacts.',
                  },
                  {
                    id: 'only_share_with',
                    title: 'Favorites Only (VIP) / Only Share With...',
                    desc: 'Allow only starred VIP Favorites or chosen contacts to view status.',
                  },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-3 p-3.5 rounded-2xl border cursor-pointer transition-colors ${
                    draftPrivacyMode === opt.id
                      ? 'border-[#0284c7] bg-sky-50/70 dark:bg-sky-950/40'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <input
                    type="radio"
                    name="statusPrivacy"
                    checked={draftPrivacyMode === opt.id}
                    onChange={() => setDraftPrivacyMode(opt.id)}
                    className="mt-0.5 accent-[#0284c7]"
                  />
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">{opt.title}</p>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</p>
                  </div>
                </label>
              ))}

              {draftPrivacyMode !== 'contacts' && (
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-[#0284c7]" />
                      <span>
                        {draftPrivacyMode === 'contacts_except'
                          ? 'Select contacts to HIDE status from:'
                          : 'Select VIP Favorites / contacts ALLOWED to view status:'}
                      </span>
                    </p>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={applyOnlyMePreset}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-bold ${
                          draftPrivacyMode === 'only_share_with' && draftAllowedIds.length === 0
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        🔒 Only Me (Private)
                      </button>
                      {draftPrivacyMode === 'only_share_with' && favoriteContactUids.length > 0 && (
                        <button
                          type="button"
                          onClick={applyFavoritesOnlyPreset}
                          className="px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 text-[10px] font-bold"
                        >
                          Select All VIP ({favoriteContactUids.length})
                        </button>
                      )}
                    </div>
                  </div>
                  {contactOptions.length === 0 ? (
                    <p className="text-slate-500 py-2">
                      Add contacts first to select specific viewers.
                    </p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                      {contactOptions.map((c) => {
                        const listKey = draftPrivacyMode === 'contacts_except' ? 'excluded' : 'allowed';
                        const checked =
                          listKey === 'excluded'
                            ? draftExcludedIds.includes(c.uid)
                            : draftAllowedIds.includes(c.uid);
                        const isFav = favoriteContactUids.includes(c.uid);
                        return (
                          <div
                            key={c.uid}
                            className="flex items-center justify-between p-2.5 rounded-xl bg-[#dff1ff]/80 dark:bg-slate-950 border border-[#7dd3fc]/70 dark:border-slate-800"
                          >
                            <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleContactSelection(c.uid, listKey)}
                                className="w-4 h-4 accent-[#0284c7] shrink-0"
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 dark:text-white truncate">{c.name}</p>
                                <p className="text-[10px] text-slate-500">
                                  {c.country} · {c.lang}
                                </p>
                              </div>
                            </label>
                            <button
                              type="button"
                              onClick={() => toggleFavoriteContact(c.uid)}
                              className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                                isFav
                                  ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40'
                                  : 'text-slate-400 hover:text-amber-500'
                              }`}
                              title={isFav ? 'Remove VIP Favorite' : 'Mark as VIP Favorite'}
                              aria-label={isFav ? 'Remove VIP Favorite' : 'Mark as VIP Favorite'}
                            >
                              <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-sky-200/70 dark:border-slate-800 flex justify-end gap-2 bg-[#d8eeff]/85 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSavePrivacyModal}
                className="px-5 py-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>Save Privacy</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULL-SCREEN STORY VIEWER */}
      {activeStory && (
        <div className="fixed inset-0 z-[70] bg-black flex flex-col">
          {/* Segmented Top Progress Bars */}
          <div className="px-4 pt-3 pb-2 space-y-2.5 z-10 bg-gradient-to-b from-black/75 to-transparent">
            <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${viewerStack.length}, minmax(0, 1fr))` }}>
              {viewerStack.map((st, idx) => {
                const widthPct =
                  idx < viewerIndex ? 100 : idx === viewerIndex ? Math.round(progressPct) : 0;
                return (
                  <div key={st.statusId} className="h-1 rounded-full bg-white/30 overflow-hidden">
                    <div
                      className="h-full bg-white transition-all duration-75"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Author Header */}
            <div className="flex items-center justify-between text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <UserAvatar src={activeStory.authorAvatar} name={activeStory.authorName} size="sm" />
                <div className="min-w-0">
                  <p className="text-sm font-bold truncate">
                    {activeStory.userId === uid ? 'My Status' : activeStory.authorName}
                  </p>
                  <p className="text-[11px] text-white/75 flex items-center gap-2">
                    <span>{formatStatusRelativeTime(activeStory.createdAt)}</span>
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="w-3 h-3" /> {getStatusRemainingLabel(activeStory.expiresAt)}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeStory.mediaType !== 'text' && activeStory.mediaUrl && (
                  <button
                    type="button"
                    onClick={() => void handleSaveStatusToGallery(activeStory)}
                    className="px-2.5 py-1.5 rounded-full bg-blue-600/85 hover:bg-blue-600 text-white text-[11px] font-semibold flex items-center gap-1"
                    title="Save to Gallery"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Save to Gallery</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewerPaused((p) => !p)}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20"
                  title={viewerPaused ? 'Resume' : 'Pause'}
                >
                  {viewerPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                </button>
                {activeStory.userId === uid && (
                  <>
                    <button
                      type="button"
                      onClick={() => openPrivacyModal(activeStory)}
                      className="p-2 rounded-full bg-white/10 hover:bg-white/20"
                      title="Privacy"
                    >
                      <Lock className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteCurrentStory}
                      className="p-2 rounded-full bg-rose-600/80 hover:bg-rose-600"
                      title="Delete Status"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={closeViewer}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20"
                  aria-label="Close Status Viewer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Story Stage: Tap Left 35% (Prev) / Tap Right 65% (Next) / Hold to Pause */}
          <div
            className="relative flex-1 flex items-center justify-center overflow-hidden px-4 select-none"
            onPointerDown={() => setViewerPaused(true)}
            onPointerUp={() => setViewerPaused(false)}
            onPointerCancel={() => setViewerPaused(false)}
          >
            {/* Full-Height WhatsApp Tap Zones (Left = Previous, Right = Next) */}
            <button
              type="button"
              onClick={handlePrevStory}
              aria-label="Previous Status"
              className="absolute inset-y-0 left-0 w-[35%] z-10 flex items-center justify-start pl-2 focus:outline-none"
            >
              <span className="p-2 rounded-full bg-black/30 hover:bg-black/60 text-white/80">
                <ChevronLeft className="w-5 h-5" />
              </span>
            </button>
            <button
              type="button"
              onClick={handleNextStory}
              aria-label="Next Status"
              className="absolute inset-y-0 right-0 w-[65%] z-10 flex items-center justify-end pr-2 focus:outline-none"
            >
              <span className="p-2 rounded-full bg-black/30 hover:bg-black/60 text-white/80">
                <ChevronRight className="w-5 h-5" />
              </span>
            </button>

            {activeStory.mediaType === 'text' ? (
              <div
                className={`w-full max-w-lg rounded-3xl p-8 min-h-[360px] flex items-center justify-center text-center shadow-2xl ${getStoryBgGradient(
                  activeStory.backgroundColor
                )}`}
              >
                <p
                  className={`text-white text-2xl sm:text-3xl font-bold leading-snug whitespace-pre-wrap break-words ${
                    activeStory.fontStyle === 'serif'
                      ? 'font-serif'
                      : activeStory.fontStyle === 'mono'
                        ? 'font-mono'
                        : 'font-sans'
                  }`}
                >
                  {activeStory.textContent}
                </p>
              </div>
            ) : activeStory.mediaType === 'image' ? (
              <img
                src={activeStory.mediaUrl}
                alt={activeStory.caption || 'Status photo'}
                className="max-h-[72vh] max-w-full rounded-2xl object-contain"
                referrerPolicy="no-referrer"
              />
            ) : (
              <video
                ref={storyVideoRef}
                src={activeStory.mediaUrl}
                controls
                autoPlay
                playsInline
                preload="metadata"
                onEnded={handleNextStory}
                onTimeUpdate={(e) => {
                  const vid = e.currentTarget;
                  if (vid.duration > 0) {
                    setProgressPct(Math.min(100, (vid.currentTime / vid.duration) * 100));
                  }
                }}
                className="max-h-[72vh] max-w-full rounded-2xl bg-black"
              />
            )}

            {reactionToast && (
              <div className="absolute bottom-24 px-4 py-1.5 rounded-full bg-[#0284c7]/90 backdrop-blur-md border border-cyan-200/50 text-white text-xs font-semibold shadow-lg z-20">
                {reactionToast}
              </div>
            )}

            {/* Top-to-Bottom Falling Glossy Cyan-Blue 3D Glass Heart Shower */}
            <PkzHeartShowerOverlay particles={statusHeartShower} className="z-30" />
          </div>

          {/* Caption + Owner Viewers / Viewer Reaction + Reply Bar */}
          <div className="p-4 bg-gradient-to-t from-black/90 via-black/70 to-transparent space-y-3">
            {activeStory.caption && (
              <p className="text-center text-sm text-white font-medium max-w-xl mx-auto">
                {activeStory.caption}
              </p>
            )}

            {activeStory.userId === uid ? (
              <div className="max-w-lg mx-auto">
                <button
                  type="button"
                  onClick={() => setViewersDrawerOpen((o) => !o)}
                  className="mx-auto min-h-[44px] px-5 py-2.5 rounded-full pk-sky-glass-btn text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <Eye className="w-4 h-4" />
                  <span>{activeStory.viewers?.length || 0}</span>
                  <span className="text-white/90 font-medium">
                    · Viewed by {activeStory.viewers?.length || 0}
                  </span>
                  {activeStoryHeartLikeCount > 0 && (
                    <span className="inline-flex items-center gap-1 ml-1 pl-2 border-l border-white/30">
                      <PkzBlueGlassHeart size={15} filled glow={false} />
                      <span>{activeStoryHeartLikeCount}</span>
                    </span>
                  )}
                </button>

                {viewersDrawerOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="Close viewers sheet backdrop"
                      onClick={() => setViewersDrawerOpen(false)}
                      className="fixed inset-0 z-[55] bg-black/50 backdrop-blur-[2px]"
                    />
                    <div className="fixed inset-x-0 bottom-0 z-[60] bg-white/92 dark:bg-[#1F2C34]/95 backdrop-blur-2xl rounded-t-3xl border-t border-sky-200/80 dark:border-[#2A3942] shadow-2xl max-h-[60vh] flex flex-col max-w-xl mx-auto overflow-hidden">
                      <div className="flex items-center justify-between px-5 py-3.5 pk-sky-glass-header">
                        <div className="flex items-center gap-2 text-sm font-bold">
                          <Eye className="w-4 h-4" />
                          <span>Viewed by {activeStory.viewers?.length || 0}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setViewersDrawerOpen(false)}
                          aria-label="Close Viewed by sheet"
                          className="p-1.5 rounded-full bg-white/15 hover:bg-white/25 text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="overflow-y-auto p-4 space-y-2.5">
                        {(activeStory.viewers?.length || 0) === 0 ? (
                          <p className="text-center text-xs text-slate-600 dark:text-slate-400 py-6">
                            No views yet
                          </p>
                        ) : (
                          [...(activeStory.viewers || [])]
                            .sort((a, b) => toEpochMs(b.viewedAt) - toEpochMs(a.viewedAt))
                            .map((v) => {
                              const reaction = activeStory.reactions?.find(
                                (r) => r.userId === v.viewerId
                              );
                              const likedWithHeart = isStatusHeartEmoji(reaction?.emoji);
                              const viewedMs = toEpochMs(v.viewedAt);
                              const clockLabel = viewedMs
                                ? new Date(viewedMs).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })
                                : 'Just now';
                              return (
                                <div
                                  key={v.viewerId}
                                  className="flex items-center justify-between gap-3 p-2.5 rounded-2xl bg-[#e6f5ff]/75 dark:bg-slate-800/75 border border-[#7dd3fc]/55 dark:border-slate-700 text-xs"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div className="relative inline-flex shrink-0">
                                      <UserAvatar src={v.viewerAvatar} name={v.viewerName} size="sm" />
                                      {likedWithHeart && (
                                        <span
                                          title="Liked your status"
                                          className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white/95 dark:bg-slate-900 shadow-[0_2px_8px_rgba(6,182,212,0.55)] ring-1 ring-cyan-300/80 flex items-center justify-center"
                                        >
                                          <PkzBlueGlassHeart size={14} filled glow={false} />
                                        </span>
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                                        {v.viewerName}
                                      </p>
                                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                        {clockLabel} · {formatStatusRelativeTime(v.viewedAt)}
                                      </p>
                                    </div>
                                  </div>
                                  {reaction && !likedWithHeart && (
                                    <span className="text-base shrink-0">{reaction.emoji}</span>
                                  )}
                                </div>
                              );
                            })
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="max-w-lg mx-auto space-y-2.5">
                <div className="flex items-center justify-center gap-2">
                  <Smile className="w-4 h-4 text-white/70" />
                  {STATUS_QUICK_REACTIONS.map((emoji) => {
                    const isHeart = isStatusHeartEmoji(emoji);
                    const isMine = isHeart
                      ? Boolean(
                          activeStory.reactions?.some(
                            (r) => r.userId === uid && isStatusHeartEmoji(r.emoji)
                          )
                        )
                      : activeStory.reactions?.some((r) => r.userId === uid && r.emoji === emoji);
                    return (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleReact(isHeart ? '🩵' : emoji)}
                        aria-label={isHeart ? (isMine ? 'Unlike Status' : 'Like Status') : `React ${emoji}`}
                        className={`w-11 h-11 rounded-full text-lg flex items-center justify-center transition-transform hover:scale-110 active:scale-95 ${
                          isHeart
                            ? isMine
                              ? 'bg-gradient-to-br from-cyan-400/90 via-sky-500/90 to-blue-700/90 ring-2 ring-cyan-100 shadow-[0_0_18px_rgba(56,189,248,0.65)]'
                              : 'bg-sky-500/25 backdrop-blur-md border border-cyan-200/45 hover:bg-sky-400/40'
                            : isMine
                              ? 'bg-[#0284c7] ring-2 ring-white'
                              : 'bg-white/15 hover:bg-white/25'
                        }`}
                      >
                        {isHeart ? (
                          <PkzBlueGlassHeart filled={Boolean(isMine)} size={22} />
                        ) : (
                          emoji
                        )}
                      </button>
                    );
                  })}
                </div>

                <form onSubmit={handleSendStatusReply} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={`Reply privately to ${activeStory.authorName}...`}
                    className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-white/15 border border-white/25 text-white placeholder-white/60 text-xs focus:outline-none focus:bg-white/20"
                  />
                  {replyText.trim() && (
                    <button
                      type="submit"
                      disabled={replyBusy}
                      className="min-w-[44px] min-h-[44px] rounded-full bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-50 text-white flex items-center justify-center shrink-0"
                      aria-label="Send Status Reply"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  )}
                  {/* Dedicated Glossy Cyan-Blue 3D Glass Heart Status Like Toggle */}
                  {(() => {
                    const isLiked = Boolean(
                      activeStory.reactions?.some(
                        (r) => r.userId === uid && isStatusHeartEmoji(r.emoji)
                      )
                    );
                    return (
                      <button
                        type="button"
                        onClick={handleStatusLikeTap}
                        aria-label={isLiked ? 'Unlike Status' : 'Like Status'}
                        title={isLiked ? 'Unlike Status' : 'Like Status'}
                        className={`relative min-w-[46px] min-h-[46px] rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-90 hover:scale-105 backdrop-blur-md ${
                          isLiked
                            ? 'bg-gradient-to-br from-cyan-400/90 via-sky-500/90 to-blue-700/95 ring-2 ring-cyan-100/95 shadow-[0_0_22px_rgba(6,182,212,0.7)]'
                            : 'bg-sky-500/25 border border-cyan-200/45 hover:bg-sky-400/40'
                        }`}
                      >
                        <PkzBlueGlassHeart filled={isLiked} size={26} />
                      </button>
                    );
                  })()}
                </form>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
