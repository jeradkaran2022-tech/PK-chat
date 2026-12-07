import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  Globe,
  Hand,
  LayoutGrid,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  RefreshCw,
  RotateCw,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ConnectionState,
  LocalVideoTrack,
  Participant,
  RemoteParticipant,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
  VideoPresets,
} from 'livekit-client';
import { usePkChat } from '../context/PkChatContext';
import {
  ensureFeaturePermissions,
  formatMediaPermissionError,
  isNativeAndroidBridgeAvailable,
  openAndroidAppSettings,
  setAndroidCallAudioMode,
} from '../lib/androidPermissions';
import {
  broadcastLiveClassRoomEvent,
  createLiveClassRoomInSupabase,
  endLiveClassRoomInSupabase,
  fetchLiveClassMessagesFromSupabase,
  LiveClassPresenceMember,
  LiveClassRoomChatMessage,
  requestLiveKitRoomToken,
  sanitizeLiveRoomCode,
  subscribeLiveClassPresence,
  subscribeLiveClassRoomChannel,
  syncLiveClassParticipantInSupabase,
} from '../lib/livekitClass';
import { buildClassMeetingUrl } from '../lib/classTranslation';
import {
  acquireCrystalClearMediaStream,
  stopAndReleaseMediaStream,
} from '../lib/mediaCallEngine';
import { WORLD_LANGUAGES_CATALOG, findWorldLanguage } from '../data/worldLanguages';
import { translateText } from '../lib/api';
import { UserAvatar } from './UserAvatar';

export interface PkLiveClassUser {
  uid: string;
  displayName?: string;
  fullName?: string;
  photoURL?: string;
  avatarUrl?: string;
}

export interface PkLiveClassRoomProps {
  roomId?: string;
  roomTitle?: string;
  currentUser?: PkLiveClassUser | null;
  isHost?: boolean;
  onLeave?: () => void;
  onRoomEnded?: () => void;
}

interface LiveParticipantView {
  identity: string;
  name: string;
  isLocal: boolean;
  isHost: boolean;
  isSpeaking: boolean;
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
  cameraTrack: Track | null;
  screenTrack: Track | null;
  audioTrack: Track | null;
  fallbackCameraStream?: MediaStream | null;
  fallbackScreenStream?: MediaStream | null;
}

interface DataChannelPacket {
  type: 'chat' | 'hand' | 'room-ended';
  id?: string;
  senderId?: string;
  senderName?: string;
  senderRole?: 'host' | 'participant';
  text?: string;
  raised?: boolean;
  sentAtIso?: string;
}

interface LiveKitTileProps {
  participant: LiveParticipantView;
  useScreenTrack?: boolean;
  speakerOn: boolean;
  compact?: boolean;
  isSpotlight?: boolean;
  mirrorLocal?: boolean;
  onSelectSpotlight?: () => void;
}

function LiveKitParticipantTile({
  participant,
  useScreenTrack = false,
  speakerOn,
  compact = false,
  isSpotlight = false,
  mirrorLocal = true,
  onSelectSpotlight,
}: LiveKitTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeVideoTrack = useScreenTrack ? participant.screenTrack : participant.cameraTrack;
  const activeFallbackStream = useScreenTrack
    ? participant.fallbackScreenStream || null
    : participant.fallbackCameraStream || null;
  const showVideo = Boolean(
    (activeVideoTrack || activeFallbackStream) && (useScreenTrack || participant.camOn)
  );

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (activeVideoTrack) {
      el.srcObject = null;
      activeVideoTrack.attach(el);
      el.play().catch(() => {});
      return () => {
        activeVideoTrack.detach(el);
      };
    }
    if (activeFallbackStream) {
      el.srcObject = activeFallbackStream;
      el.play().catch(() => {});
      return () => {
        if (el.srcObject === activeFallbackStream) {
          el.srcObject = null;
        }
      };
    }
    el.srcObject = null;
    return undefined;
  }, [activeFallbackStream, activeVideoTrack]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || participant.isLocal || !participant.audioTrack) return;
    participant.audioTrack.attach(el);
    el.muted = !speakerOn;
    el.volume = speakerOn ? 1 : 0;
    el.play().catch(() => {});
    return () => {
      participant.audioTrack?.detach(el);
    };
  }, [participant.audioTrack, participant.isLocal, speakerOn]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || participant.isLocal) return;
    el.muted = !speakerOn;
    el.volume = speakerOn ? 1 : 0;
  }, [speakerOn, participant.isLocal]);

  return (
    <div
      onClick={onSelectSpotlight}
      className={`relative bg-[#0b1628] rounded-2xl overflow-hidden flex items-center justify-center transition-all ${
        onSelectSpotlight ? 'cursor-pointer' : ''
      } ${
        participant.isSpeaking
          ? 'ring-2 ring-[#38bdf8] shadow-[0_0_24px_rgba(56,189,248,0.35)]'
          : ''
      } ${
        isSpotlight
          ? 'w-full h-full border border-[#38bdf8]/45 shadow-[0_14px_40px_rgba(2,132,199,0.28)]'
          : compact
            ? 'w-36 sm:w-44 h-24 sm:h-28 shrink-0 border border-[#7dd3fc]/35 hover:border-[#38bdf8]'
            : 'min-h-[195px] border border-[#7dd3fc]/30'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`w-full h-full ${useScreenTrack ? 'object-contain bg-black' : 'object-cover'} ${
          participant.isLocal && !useScreenTrack && mirrorLocal ? '-scale-x-100' : ''
        } ${showVideo ? '' : 'hidden'}`}
      />
      {!participant.isLocal && (
        <audio ref={audioRef} autoPlay playsInline muted={!speakerOn} className="hidden" />
      )}

      {!showVideo && (
        <div className="flex flex-col items-center justify-center gap-2 p-3">
          <UserAvatar
            name={participant.name}
            size={compact ? 'md' : 'xl'}
            className="ring-2 ring-[#38bdf8]/65"
          />
          {!compact && (
            <span className="text-[11px] font-medium text-sky-200/80">
              {participant.camOn ? 'Connecting camera...' : 'Camera off'}
            </span>
          )}
        </div>
      )}

      {!compact && (
        <div className="absolute top-3 left-3 bg-black/55 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[10px] font-semibold text-sky-100 flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              participant.isSpeaking ? 'bg-[#38bdf8] animate-pulse' : 'bg-[#0ea5e9]'
            }`}
          />
          <span>
            {useScreenTrack
              ? `${participant.name}'s Screen`
              : participant.isSpeaking
                ? 'Speaking'
                : 'Live'}
          </span>
        </div>
      )}

      <div className="absolute bottom-2 left-2 bg-black/65 backdrop-blur-md px-2 py-0.5 rounded-md text-[11px] text-white flex items-center gap-1.5 max-w-[calc(100%-1rem)]">
        {!participant.micOn && <MicOff className="w-3 h-3 text-rose-400 shrink-0" />}
        <span className="truncate font-medium">
          {participant.name}
          {participant.isLocal ? ' (You)' : ''}
          {participant.isHost ? ' · Host' : ''}
        </span>
      </div>

      {participant.handRaised && (
        <div className="absolute top-2 right-2 bg-amber-400 text-slate-950 p-1 rounded-full shadow">
          <Hand className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );
}

function getParticipantCameraTrack(p: Participant): Track | null {
  const pub = p.getTrackPublication(Track.Source.Camera);
  if (!pub || pub.isMuted) return null;
  return pub.track || null;
}

function getParticipantScreenTrack(p: Participant): Track | null {
  const pub = p.getTrackPublication(Track.Source.ScreenShare);
  if (!pub || pub.isMuted) return null;
  return pub.track || null;
}

function getParticipantAudioTrack(p: Participant): Track | null {
  const pub = p.getTrackPublication(Track.Source.Microphone);
  if (!pub || pub.isMuted) return null;
  return pub.track || null;
}

export function PkLiveClassRoom({
  roomId: propRoomId,
  roomTitle = 'PK Live Class',
  currentUser: propUser,
  isHost = false,
  onLeave,
  onRoomEnded,
}: PkLiveClassRoomProps) {
  const pkChat = usePkChat();
  const cleanRoomId = useMemo(() => sanitizeLiveRoomCode(propRoomId), [propRoomId]);

  const effectiveUid =
    propUser?.uid || pkChat.userProfile?.uid || pkChat.userAccount?.uid || 'pkchat_local_user';
  const effectiveName = (
    propUser?.displayName ||
    propUser?.fullName ||
    pkChat.userProfile?.fullName ||
    (isHost ? 'Host' : 'Student')
  )
    .trim()
    .slice(0, 80);

  const [connStatus, setConnStatus] = useState<
    'connecting' | 'connected' | 'realtime' | 'reconnecting' | 'error'
  >('connecting');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [mirrorMyVideo, setMirrorMyVideo] = useState(true);
  const [handRaised, setHandRaised] = useState(false);
  const [raisedHandsMap, setRaisedHandsMap] = useState<Record<string, boolean>>({});
  const [layoutMode, setLayoutMode] = useState<'speaker' | 'grid'>('speaker');
  const [spotlightIdentity, setSpotlightIdentity] = useState<string | null>(null);
  const [activePanel, setActivePanel] = useState<'none' | 'chat' | 'participants' | 'settings'>('none');
  const [chatMessages, setChatMessages] = useState<LiveClassRoomChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [autoTranslateChat, setAutoTranslateChat] = useState(false);
  const [targetLangCode, setTargetLangCode] = useState<string>(
    pkChat.userProfile?.preferredLanguage || 'en'
  );
  const [translatedChatMap, setTranslatedChatMap] = useState<Record<string, string>>({});
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [endingClass, setEndingClass] = useState(false);
  const [rosterVersion, setRosterVersion] = useState(0);
  const [connectAttempt, setConnectAttempt] = useState(0);
  const [presenceMembers, setPresenceMembers] = useState<LiveClassPresenceMember[]>([]);
  const [fallbackCameraStream, setFallbackCameraStream] = useState<MediaStream | null>(null);
  const [fallbackScreenStream, setFallbackScreenStream] = useState<MediaStream | null>(null);
  const shareableRoomLink = useMemo(() => buildClassMeetingUrl(cleanRoomId), [cleanRoomId]);

  const roomRef = useRef<Room | null>(null);
  const fallbackCameraStreamRef = useRef<MediaStream | null>(null);
  const fallbackScreenStreamRef = useRef<MediaStream | null>(null);
  const presenceHandleRef = useRef<{
    updateSelf: (patch: Partial<LiveClassPresenceMember>) => void;
    unsubscribe: () => void;
  } | null>(null);
  const activePanelRef = useRef(activePanel);
  activePanelRef.current = activePanel;
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const stopStreamTracks = useCallback((stream: MediaStream | null) => {
    stopAndReleaseMediaStream(stream);
  }, []);

  const stopAllFallbackMedia = useCallback(() => {
    stopStreamTracks(fallbackCameraStreamRef.current);
    fallbackCameraStreamRef.current = null;
    setFallbackCameraStream(null);
    stopStreamTracks(fallbackScreenStreamRef.current);
    fallbackScreenStreamRef.current = null;
    setFallbackScreenStream(null);
    setScreenSharing(false);
  }, [stopStreamTracks]);

  const appendChatMessage = useCallback((msg: LiveClassRoomChatMessage) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev.slice(-149), msg];
    });
    if (activePanelRef.current !== 'chat' && msg.senderId !== effectiveUid) {
      setUnreadChatCount((c) => c + 1);
    }
  }, [effectiveUid]);

  useEffect(() => {
    if (activePanel === 'chat') {
      setUnreadChatCount(0);
      chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activePanel, chatMessages.length]);

  const handleToggleSpeaker = useCallback(() => {
    setSpeakerOn((prev) => {
      const next = !prev;
      setAndroidCallAudioMode(true, next);
      return next;
    });
  }, []);

  // Automatically translate incoming in-class chat messages when Live Translate is enabled
  useEffect(() => {
    if (!autoTranslateChat || chatMessages.length === 0) return;
    const langObj =
      findWorldLanguage(targetLangCode, WORLD_LANGUAGES_CATALOG) || WORLD_LANGUAGES_CATALOG[0];
    const pending = chatMessages.filter((m) => !translatedChatMap[`${m.id}_${langObj.code}`]);
    if (pending.length === 0) return;

    let cancelled = false;
    for (const msg of pending.slice(-12)) {
      const cacheKey = `${msg.id}_${langObj.code}`;
      void translateText({
        text: msg.text,
        targetLanguage: langObj.code,
        targetLanguageName: langObj.name,
      })
        .then((res) => {
          if (cancelled || !res?.translatedText) return;
          setTranslatedChatMap((prev) => ({ ...prev, [cacheKey]: res.translatedText }));
        })
        .catch(() => {
          // Keep original message cleanly visible if offline or translation unavailable
        });
    }
    return () => {
      cancelled = true;
    };
  }, [autoTranslateChat, chatMessages, targetLangCode, translatedChatMap]);

  const handleDisconnectAndExit = useCallback(
    async (endedByHost = false) => {
      const activeRoom = roomRef.current;
      roomRef.current = null;
      if (activeRoom) {
        try {
          await activeRoom.disconnect(true);
        } catch {
          // ignore disconnect errors
        }
      }
      stopAllFallbackMedia();
      void syncLiveClassParticipantInSupabase({
        roomCode: cleanRoomId,
        userId: effectiveUid,
        displayName: effectiveName,
        role: isHost ? 'host' : 'participant',
        handRaised: false,
        left: true,
      });
      setAndroidCallAudioMode(false, false);
      if (endedByHost) {
        onRoomEnded?.();
      }
      onLeave?.();
    },
    [cleanRoomId, effectiveName, effectiveUid, isHost, onLeave, onRoomEnded, stopAllFallbackMedia]
  );

  // Supabase Realtime room channel, Presence roster, and persisted chat history
  useEffect(() => {
    let active = true;

    // Load recent persisted messages from public.live_class_messages
    void fetchLiveClassMessagesFromSupabase(cleanRoomId).then((history) => {
      if (!active || history.length === 0) return;
      setChatMessages((prev) => {
        const byId = new Map<string, LiveClassRoomChatMessage>();
        history.forEach((m) => byId.set(m.id, m));
        prev.forEach((m) => byId.set(m.id, m));
        return Array.from(byId.values())
          .sort((a, b) => a.sentAtIso.localeCompare(b.sentAtIso))
          .slice(-150);
      });
    });

    // Register participant row in public.live_class_participants
    void syncLiveClassParticipantInSupabase({
      roomCode: cleanRoomId,
      userId: effectiveUid,
      displayName: effectiveName,
      role: isHost ? 'host' : 'participant',
      handRaised: false,
      left: false,
    });

    const presence = subscribeLiveClassPresence(
      cleanRoomId,
      {
        identity: effectiveUid,
        name: effectiveName,
        isHost,
        micOn: true,
        camOn: true,
        handRaised: false,
        joinedAtIso: new Date().toISOString(),
      },
      (members) => {
        if (active) setPresenceMembers(members);
      }
    );
    presenceHandleRef.current = presence;

    const unsub = subscribeLiveClassRoomChannel(cleanRoomId, effectiveUid, {
      onChatMessage: (msg) => appendChatMessage(msg),
      onHandRaise: (uid, raised) => {
        setRaisedHandsMap((prev) => ({ ...prev, [uid]: raised }));
      },
      onRoomEnded: () => {
        setErrorBanner('The host has ended this PK Live Class.');
        window.setTimeout(() => {
          void handleDisconnectAndExit(true);
        }, 1200);
      },
    });
    return () => {
      active = false;
      presenceHandleRef.current = null;
      try {
        presence.unsubscribe();
      } catch {
        // ignore cleanup
      }
      try {
        unsub();
      } catch {
        // ignore cleanup
      }
    };
  }, [appendChatMessage, cleanRoomId, effectiveName, effectiveUid, handleDisconnectAndExit, isHost]);

  // Keep Supabase Presence synced with local mic, camera, and hand-raise controls
  useEffect(() => {
    presenceHandleRef.current?.updateSelf({
      micOn,
      camOn,
      handRaised,
      name: effectiveName,
      isHost,
    });
  }, [camOn, effectiveName, handRaised, isHost, micOn]);

  // Start local crystal-clear camera/mic preview when running in Supabase Realtime Live Class fallback mode
  const startFallbackLocalMedia = useCallback(
    async (requestedFacing: 'user' | 'environment', wantVideo: boolean, wantAudio: boolean) => {
      stopStreamTracks(fallbackCameraStreamRef.current);
      fallbackCameraStreamRef.current = null;
      setFallbackCameraStream(null);

      if (!wantVideo && !wantAudio) {
        setCamOn(false);
        setMicOn(false);
        return;
      }

      const acquired = await acquireCrystalClearMediaStream({
        wantVideo,
        wantAudio,
        facingMode: requestedFacing,
        noiseSuppression: true,
      });

      if (acquired.stream) {
        fallbackCameraStreamRef.current = acquired.stream;
        setFallbackCameraStream(acquired.stream);
        setCamOn(acquired.hasVideo);
        setMicOn(acquired.hasAudio);
      } else {
        setCamOn(false);
        setMicOn(false);
      }
    },
    [stopStreamTracks]
  );

  // Connect to LiveKit SFU via Supabase Edge Function `generate-livekit-token`,
  // falling back seamlessly to Supabase Realtime Live Class mode if Edge Function is not deployed yet
  useEffect(() => {
    let cancelled = false;
    setConnStatus('connecting');
    setErrorBanner(null);
    setInfoBanner(null);

    const activateRealtimeFallback = async () => {
      if (cancelled) return;
      setConnStatus('realtime');
      setErrorBanner(null);
      setInfoBanner(
        'Connected via Supabase Realtime Live Class. Chat, presence, camera, mic & screen share are active — deploy Edge Function `generate-livekit-token` for multi-stream LiveKit HD video.'
      );
      await startFallbackLocalMedia('user', true, true);
    };

    const connectLiveKit = async () => {
      if (isHost) {
        void createLiveClassRoomInSupabase({
          roomCode: cleanRoomId,
          title: roomTitle,
          hostId: effectiveUid,
          hostName: effectiveName,
        });
      }

      setAndroidCallAudioMode(true, true);
      await ensureFeaturePermissions('call_video').catch(() => {});

      const tokenRes = await requestLiveKitRoomToken({
        roomName: cleanRoomId,
        participantIdentity: effectiveUid,
        participantName: effectiveName,
        isHost,
      });

      if (cancelled) return;

      if (!tokenRes.ok || !tokenRes.token || !tokenRes.serverUrl) {
        await activateRealtimeFallback();
        return;
      }

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: 48000,
        },
        videoCaptureDefaults: {
          resolution: VideoPresets.h720.resolution,
          facingMode: 'user',
        },
        publishDefaults: {
          simulcast: true,
        },
      });
      roomRef.current = room;

      const bumpRoster = () => {
        if (!cancelled) setRosterVersion((v) => v + 1);
      };

      room
        .on(RoomEvent.ParticipantConnected, bumpRoster)
        .on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => {
          setRaisedHandsMap((prev) => {
            if (!(p.identity in prev)) return prev;
            const next = { ...prev };
            delete next[p.identity];
            return next;
          });
          bumpRoster();
        })
        .on(RoomEvent.TrackSubscribed, (_track, _pub: RemoteTrackPublication) => bumpRoster())
        .on(RoomEvent.TrackUnsubscribed, bumpRoster)
        .on(RoomEvent.LocalTrackPublished, bumpRoster)
        .on(RoomEvent.LocalTrackUnpublished, bumpRoster)
        .on(RoomEvent.TrackMuted, bumpRoster)
        .on(RoomEvent.TrackUnmuted, bumpRoster)
        .on(RoomEvent.ActiveSpeakersChanged, bumpRoster)
        .on(RoomEvent.Reconnecting, () => {
          if (!cancelled) setConnStatus('reconnecting');
        })
        .on(RoomEvent.Reconnected, () => {
          if (!cancelled) {
            setConnStatus('connected');
            setErrorBanner(null);
            bumpRoster();
          }
        })
        .on(RoomEvent.Disconnected, () => {
          if (!cancelled) {
            bumpRoster();
          }
        })
        .on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: RemoteParticipant) => {
          try {
            const text = new TextDecoder().decode(payload);
            const packet = JSON.parse(text) as DataChannelPacket;
            if (packet.type === 'chat' && packet.text) {
              appendChatMessage({
                id: packet.id || `lk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                roomId: cleanRoomId,
                senderId: packet.senderId || participant?.identity || 'remote',
                senderName: packet.senderName || participant?.name || 'Student',
                senderRole: packet.senderRole === 'host' ? 'host' : 'participant',
                text: String(packet.text).slice(0, 2000),
                sentAtIso: packet.sentAtIso || new Date().toISOString(),
              });
            } else if (packet.type === 'hand' && (packet.senderId || participant?.identity)) {
              const targetId = packet.senderId || participant!.identity;
              setRaisedHandsMap((prev) => ({ ...prev, [targetId]: Boolean(packet.raised) }));
            } else if (packet.type === 'room-ended') {
              setErrorBanner('The host has ended this PK Live Class.');
              window.setTimeout(() => {
                void handleDisconnectAndExit(true);
              }, 1000);
            }
          } catch {
            // Ignore malformed data packets
          }
        });

      try {
        await room.connect(tokenRes.serverUrl, tokenRes.token);
        if (cancelled) {
          await room.disconnect(true);
          return;
        }
        setConnStatus('connected');
        bumpRoster();

        // Enable mic & camera independently so a missing camera still allows voice participation
        try {
          await room.localParticipant.setMicrophoneEnabled(true);
          setMicOn(true);
        } catch (micErr) {
          setMicOn(false);
          setErrorBanner(formatMediaPermissionError(micErr, 'microphone'));
        }

        try {
          await room.localParticipant.setCameraEnabled(true);
          setCamOn(true);
        } catch (camErr) {
          setCamOn(false);
          setErrorBanner((prev) => prev || formatMediaPermissionError(camErr, 'camera_and_mic'));
        }
        bumpRoster();
      } catch {
        if (cancelled) return;
        roomRef.current = null;
        await activateRealtimeFallback();
      }
    };

    void connectLiveKit();

    return () => {
      cancelled = true;
      const activeRoom = roomRef.current;
      roomRef.current = null;
      if (activeRoom) {
        void activeRoom.disconnect(true).catch(() => {});
      }
      stopAllFallbackMedia();
      setAndroidCallAudioMode(false, false);
    };
  }, [
    appendChatMessage,
    cleanRoomId,
    connectAttempt,
    effectiveName,
    effectiveUid,
    handleDisconnectAndExit,
    isHost,
    roomTitle,
    startFallbackLocalMedia,
    stopAllFallbackMedia,
  ]);

  // Build unified participant views from LiveKit SFU or Supabase Realtime Presence
  const participants = useMemo<LiveParticipantView[]>(() => {
    void rosterVersion;
    const room = roomRef.current;
    const list: LiveParticipantView[] = [];

    if (room && room.state !== ConnectionState.Disconnected) {
      const lp = room.localParticipant;
      list.push({
        identity: lp.identity || effectiveUid,
        name: lp.name || effectiveName,
        isLocal: true,
        isHost,
        isSpeaking: lp.isSpeaking,
        micOn: lp.isMicrophoneEnabled,
        camOn: lp.isCameraEnabled,
        handRaised,
        cameraTrack: getParticipantCameraTrack(lp),
        screenTrack: getParticipantScreenTrack(lp),
        audioTrack: null,
      });

      room.remoteParticipants.forEach((rp) => {
        let rpIsHost = false;
        try {
          if (rp.metadata) {
            const meta = JSON.parse(rp.metadata) as { isHost?: boolean; role?: string };
            rpIsHost = Boolean(meta.isHost || meta.role === 'host');
          }
        } catch {
          // ignore non-JSON metadata
        }
        list.push({
          identity: rp.identity,
          name: rp.name || rp.identity || 'Student',
          isLocal: false,
          isHost: rpIsHost,
          isSpeaking: rp.isSpeaking,
          micOn: rp.isMicrophoneEnabled,
          camOn: rp.isCameraEnabled,
          handRaised: Boolean(raisedHandsMap[rp.identity]),
          cameraTrack: getParticipantCameraTrack(rp),
          screenTrack: getParticipantScreenTrack(rp),
          audioTrack: getParticipantAudioTrack(rp),
        });
      });
    } else {
      list.push({
        identity: effectiveUid,
        name: effectiveName,
        isLocal: true,
        isHost,
        isSpeaking: false,
        micOn,
        camOn,
        handRaised,
        cameraTrack: null,
        screenTrack: null,
        audioTrack: null,
        fallbackCameraStream,
        fallbackScreenStream,
      });

      presenceMembers.forEach((member) => {
        if (member.identity === effectiveUid) return;
        list.push({
          identity: member.identity,
          name: member.name || 'Student',
          isLocal: false,
          isHost: member.isHost,
          isSpeaking: false,
          micOn: member.micOn,
          camOn: member.camOn,
          handRaised: Boolean(raisedHandsMap[member.identity] ?? member.handRaised),
          cameraTrack: null,
          screenTrack: null,
          audioTrack: null,
        });
      });
    }

    return list;
  }, [
    camOn,
    effectiveName,
    effectiveUid,
    fallbackCameraStream,
    fallbackScreenStream,
    handRaised,
    isHost,
    micOn,
    presenceMembers,
    raisedHandsMap,
    rosterVersion,
  ]);

  const activeScreenSharer = useMemo(
    () => participants.find((p) => Boolean(p.screenTrack || p.fallbackScreenStream)) || null,
    [participants]
  );

  const spotlightParticipant = useMemo(() => {
    if (activeScreenSharer) return activeScreenSharer;
    if (spotlightIdentity) {
      const matched = participants.find((p) => p.identity === spotlightIdentity);
      if (matched) return matched;
    }
    const activeSpeaker = participants.find((p) => !p.isLocal && p.isSpeaking);
    if (activeSpeaker) return activeSpeaker;
    const firstRemote = participants.find((p) => !p.isLocal);
    return firstRemote || participants[0];
  }, [activeScreenSharer, participants, spotlightIdentity]);

  const handleToggleMic = async () => {
    const room = roomRef.current;
    const next = !micOn;
    setErrorBanner(null);
    if (!room || room.state !== ConnectionState.Connected) {
      const stream = fallbackCameraStreamRef.current;
      if (stream && stream.getAudioTracks().length > 0) {
        stream.getAudioTracks().forEach((t) => {
          t.enabled = next;
        });
        setMicOn(next);
      } else if (next) {
        await startFallbackLocalMedia(facingMode, camOn, true);
      } else {
        setMicOn(false);
      }
      return;
    }
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicOn(room.localParticipant.isMicrophoneEnabled);
      setRosterVersion((v) => v + 1);
    } catch (err) {
      setErrorBanner(formatMediaPermissionError(err, 'microphone'));
    }
  };

  const handleToggleCamera = async () => {
    const room = roomRef.current;
    const next = !camOn;
    setErrorBanner(null);
    if (!room || room.state !== ConnectionState.Connected) {
      const stream = fallbackCameraStreamRef.current;
      if (stream && stream.getVideoTracks().length > 0) {
        stream.getVideoTracks().forEach((t) => {
          t.enabled = next;
        });
        setCamOn(next);
      } else if (next) {
        await startFallbackLocalMedia(facingMode, true, micOn);
      } else {
        setCamOn(false);
      }
      return;
    }
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCamOn(room.localParticipant.isCameraEnabled);
      setRosterVersion((v) => v + 1);
    } catch (err) {
      setErrorBanner(formatMediaPermissionError(err, 'camera_and_mic'));
    }
  };

  const handleSwitchCamera = async () => {
    const room = roomRef.current;
    if (switchingCamera) return;
    setSwitchingCamera(true);
    setErrorBanner(null);
    const nextFacing: 'user' | 'environment' = facingMode === 'user' ? 'environment' : 'user';

    if (!room || room.state !== ConnectionState.Connected) {
      try {
        await startFallbackLocalMedia(nextFacing, true, micOn);
        setFacingMode(nextFacing);
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? `Unable to switch camera: ${err.message}` : 'Unable to switch camera.'
        );
      } finally {
        setSwitchingCamera(false);
      }
      return;
    }

    try {
      const camPub = room.localParticipant.getTrackPublication(Track.Source.Camera);
      const localTrack = camPub?.track as LocalVideoTrack | undefined;
      if (localTrack && typeof localTrack.restartTrack === 'function') {
        await localTrack.restartTrack({
          facingMode: nextFacing,
          resolution: VideoPresets.h720.resolution,
        });
        setFacingMode(nextFacing);
        setRosterVersion((v) => v + 1);
      } else {
        const devices = await Room.getLocalDevices('videoinput');
        if (devices.length > 1) {
          const currentId = localTrack?.mediaStreamTrack?.getSettings?.().deviceId;
          const nextDevice = devices.find((d) => d.deviceId !== currentId) || devices[0];
          await room.switchActiveDevice('videoinput', nextDevice.deviceId);
          setFacingMode(nextFacing);
          setRosterVersion((v) => v + 1);
        } else {
          setErrorBanner('Only one camera was detected on this device.');
        }
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? `Unable to switch camera: ${err.message}` : 'Unable to switch camera.'
      );
    } finally {
      setSwitchingCamera(false);
    }
  };

  const handleToggleScreenShare = async () => {
    const room = roomRef.current;
    setErrorBanner(null);
    const next = !screenSharing;

    if (!room || room.state !== ConnectionState.Connected) {
      if (!next) {
        stopStreamTracks(fallbackScreenStreamRef.current);
        fallbackScreenStreamRef.current = null;
        setFallbackScreenStream(null);
        setScreenSharing(false);
        return;
      }
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getDisplayMedia !== 'function'
      ) {
        setErrorBanner('Screen sharing is not supported in this browser tab.');
        return;
      }
      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        const videoTrack = displayStream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            stopStreamTracks(fallbackScreenStreamRef.current);
            fallbackScreenStreamRef.current = null;
            setFallbackScreenStream(null);
            setScreenSharing(false);
          };
        }
        fallbackScreenStreamRef.current = displayStream;
        setFallbackScreenStream(displayStream);
        setScreenSharing(true);
      } catch (err) {
        setScreenSharing(false);
        setErrorBanner(
          err instanceof Error
            ? `Screen share canceled: ${err.message}`
            : 'Screen sharing is not supported or was canceled on this device.'
        );
      }
      return;
    }

    try {
      await room.localParticipant.setScreenShareEnabled(next, { audio: true });
      setScreenSharing(room.localParticipant.isScreenShareEnabled);
      setRosterVersion((v) => v + 1);
    } catch (err) {
      setScreenSharing(false);
      setErrorBanner(
        err instanceof Error
          ? `Screen share unavailable: ${err.message}`
          : 'Screen sharing is not supported or was canceled on this device.'
      );
    }
  };

  const publishDataPacket = useCallback((packet: DataChannelPacket) => {
    const room = roomRef.current;
    if (!room || room.state !== ConnectionState.Connected) return;
    try {
      const encoded = new TextEncoder().encode(JSON.stringify(packet));
      void room.localParticipant.publishData(encoded, { reliable: true });
    } catch {
      // Non-fatal; Supabase Realtime channel also delivers the packet
    }
  }, []);

  const handleToggleHand = () => {
    const next = !handRaised;
    setHandRaised(next);
    publishDataPacket({ type: 'hand', senderId: effectiveUid, raised: next });
    void broadcastLiveClassRoomEvent(cleanRoomId, 'hand-raise', {
      uid: effectiveUid,
      raised: next,
    });
  };

  const handleSendChat = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cleanText = chatInput.trim();
    if (!cleanText) return;
    setChatInput('');

    const msg: LiveClassRoomChatMessage = {
      id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      roomId: cleanRoomId,
      senderId: effectiveUid,
      senderName: effectiveName,
      senderRole: isHost ? 'host' : 'participant',
      text: cleanText.slice(0, 2000),
      sentAtIso: new Date().toISOString(),
    };
    appendChatMessage(msg);
    publishDataPacket({
      type: 'chat',
      id: msg.id,
      senderId: msg.senderId,
      senderName: msg.senderName,
      senderRole: msg.senderRole,
      text: msg.text,
      sentAtIso: msg.sentAtIso,
    });
    void broadcastLiveClassRoomEvent(cleanRoomId, 'room-chat', {
      ...msg,
    });
  };

  const handleEndClassForAll = async () => {
    if (endingClass) return;
    setEndingClass(true);
    publishDataPacket({ type: 'room-ended', senderId: effectiveUid });
    await endLiveClassRoomInSupabase(cleanRoomId, effectiveUid);
    await handleDisconnectAndExit(true);
  };

  const copyTextSafe = async (value: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  };

  const handleCopyRoomCode = async () => {
    const ok = await copyTextSafe(cleanRoomId);
    if (ok) {
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const handleCopyRoomLink = async () => {
    const ok = await copyTextSafe(shareableRoomLink);
    if (ok) {
      setCopiedLink(true);
      setInfoBanner(`Shareable Room Link copied: ${shareableRoomLink}`);
      window.setTimeout(() => setCopiedLink(false), 2200);
    }
  };

  const handleShareRoomLink = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${roomTitle} · PK Chat Live`,
          text: `Join my PK Chat Live Room (${cleanRoomId})`,
          url: shareableRoomLink,
        });
        return;
      } catch {
        // Fallback to one-tap copy if share sheet is dismissed
      }
    }
    await handleCopyRoomLink();
  };

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PK Live Class Room"
      className="fixed inset-0 z-[92] w-screen h-[100dvh] bg-[#071426] text-white flex flex-col overflow-hidden"
    >
      {/* Classic Blue Top Header Bar */}
      <header className="px-3 sm:px-5 py-2.5 bg-gradient-to-r from-[#0284c7] to-[#0369a1] border-b border-white/15 flex items-center justify-between gap-2 shrink-0 shadow-md">
        <div className="min-w-0 flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-white" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">{roomTitle}</h2>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                  connStatus === 'connected'
                    ? 'bg-emerald-400/25 text-emerald-100 border border-emerald-300/40'
                    : connStatus === 'realtime'
                      ? 'bg-white/20 text-white border border-white/30'
                      : connStatus === 'error'
                        ? 'bg-rose-500/80 text-white'
                        : 'bg-sky-950/50 text-sky-100 animate-pulse'
                }`}
              >
                {connStatus === 'connected'
                  ? 'LiveKit HD'
                  : connStatus === 'realtime'
                    ? 'Realtime Live'
                    : connStatus === 'reconnecting'
                      ? 'Reconnecting...'
                      : connStatus === 'error'
                        ? 'Disconnected'
                        : 'Connecting...'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-sky-100/90 mt-0.5">
              <span className="font-mono truncate">ID: {cleanRoomId}</span>
              <button
                type="button"
                onClick={() => void handleCopyRoomCode()}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white text-[10px] font-semibold"
                title="Copy Room ID"
              >
                {copiedCode ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCode ? 'ID Copied' : 'Copy ID'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopyRoomLink()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/25 hover:bg-white/35 border border-white/30 text-white text-[10px] font-bold"
                title={`Copy shareable Room Link (${shareableRoomLink})`}
              >
                {copiedLink ? <Check className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
                <span>{copiedLink ? 'Link Copied!' : 'Copy Room Link'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShareRoomLink()}
                className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-white text-[10px] font-semibold"
                title="Share Room Link"
              >
                <Share2 className="w-3 h-3" />
                <span>Share</span>
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === 'speaker' ? 'grid' : 'speaker'))}
            aria-label="Toggle video layout"
            className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{layoutMode === 'speaker' ? 'Grid' : 'Speaker'}</span>
          </button>
          <button
            type="button"
            onClick={handleToggleSpeaker}
            aria-label={speakerOn ? 'Mute room speaker' : 'Unmute room speaker'}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white"
          >
            {speakerOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-rose-200" />}
          </button>
          <button
            type="button"
            onClick={() => void handleDisconnectAndExit(false)}
            aria-label="Close live class room"
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Subtle Non-blocking Realtime Fallback Info Bar */}
      {infoBanner && !errorBanner && (
        <div
          role="status"
          className="mx-3 sm:mx-5 mt-2.5 px-3.5 py-2 rounded-2xl bg-[#0284c7]/25 border border-[#38bdf8]/45 text-sky-100 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <ShieldCheck className="w-4 h-4 text-[#38bdf8] shrink-0" />
            <span className="break-words">{infoBanner}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConnectAttempt((a) => a + 1)}
              className="px-2.5 py-1 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white font-bold inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry LiveKit</span>
            </button>
            <button
              type="button"
              onClick={() => setInfoBanner(null)}
              aria-label="Dismiss info banner"
              className="p-1 rounded-full hover:bg-white/15 text-sky-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Non-blocking Permission / Connection Error Alert */}
      {errorBanner && (
        <div
          role="alert"
          className="mx-3 sm:mx-5 mt-2.5 px-3.5 py-2.5 rounded-2xl bg-amber-500/20 border border-amber-300/60 text-amber-100 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="break-words">{errorBanner}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {connStatus === 'error' && (
              <button
                type="button"
                onClick={() => setConnectAttempt((a) => a + 1)}
                className="px-2.5 py-1 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white font-bold inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
            {isNativeAndroidBridgeAvailable() && (
              <button
                type="button"
                onClick={() => openAndroidAppSettings()}
                className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-white font-bold"
              >
                App Settings
              </button>
            )}
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="Dismiss error"
              className="p-1 rounded-full hover:bg-white/15 text-amber-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Stage + Optional Chat / Participants Side Drawer */}
      <div className="flex-1 min-h-0 flex overflow-hidden p-2.5 sm:p-4 gap-3">
        <div className="flex-1 min-w-0 min-h-0 flex flex-col gap-2.5">
          {layoutMode === 'speaker' && spotlightParticipant ? (
            <>
              <div className="flex-1 min-h-0">
                <LiveKitParticipantTile
                  participant={spotlightParticipant}
                  useScreenTrack={Boolean(
                    activeScreenSharer &&
                      activeScreenSharer.identity === spotlightParticipant.identity
                  )}
                  speakerOn={speakerOn}
                  isSpotlight
                  mirrorLocal={mirrorMyVideo && facingMode === 'user'}
                />
              </div>
              {participants.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 shrink-0">
                  {participants.map((p) => (
                    <LiveKitParticipantTile
                      key={p.identity}
                      participant={p}
                      speakerOn={speakerOn}
                      compact
                      mirrorLocal={mirrorMyVideo && facingMode === 'user'}
                      onSelectSpotlight={() => setSpotlightIdentity(p.identity)}
                    />
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 auto-rows-fr">
              {participants.map((p) => (
                <LiveKitParticipantTile
                  key={p.identity}
                  participant={p}
                  useScreenTrack={Boolean(p.screenTrack || p.fallbackScreenStream)}
                  speakerOn={speakerOn}
                  mirrorLocal={mirrorMyVideo && facingMode === 'user'}
                  onSelectSpotlight={() => {
                    setSpotlightIdentity(p.identity);
                    setLayoutMode('speaker');
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Live Room Chat / Participant List Drawer */}
        {activePanel !== 'none' && (
          <aside className="fixed inset-x-2 bottom-20 top-16 z-30 sm:static sm:inset-auto sm:w-80 bg-[#0d1f38]/95 backdrop-blur-2xl border border-[#38bdf8]/35 rounded-2xl flex flex-col overflow-hidden shadow-2xl">
            <div className="px-3.5 py-2.5 bg-[#0284c7]/25 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                {activePanel === 'chat' ? (
                  <MessageSquare className="w-4 h-4 text-[#38bdf8]" />
                ) : activePanel === 'settings' ? (
                  <Settings className="w-4 h-4 text-[#38bdf8]" />
                ) : (
                  <Users className="w-4 h-4 text-[#38bdf8]" />
                )}
                <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                  {activePanel === 'chat'
                    ? 'Live Room Chat'
                    : activePanel === 'settings'
                      ? 'In-Class Settings'
                      : `Participants (${participants.length})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActivePanel('none')}
                aria-label="Close side panel"
                className="p-1 rounded-lg hover:bg-white/15 text-sky-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activePanel === 'chat' ? (
              <>
                <div className="px-3 py-2 bg-[#091628]/80 border-b border-white/10 flex items-center justify-between gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAutoTranslateChat((v) => !v)}
                    className={`px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1 transition-colors ${
                      autoTranslateChat
                        ? 'bg-[#38bdf8] text-slate-950'
                        : 'bg-white/10 text-sky-100 hover:bg-white/20'
                    }`}
                  >
                    <Globe className="w-3 h-3" />
                    <span>{autoTranslateChat ? 'Translate ON' : 'Translate'}</span>
                  </button>
                  <select
                    aria-label="In-class chat translation language"
                    value={targetLangCode}
                    onChange={(e) => setTargetLangCode(e.target.value)}
                    className="px-2 py-1 rounded-lg bg-white/10 border border-white/15 text-white text-[11px] max-w-[140px]"
                  >
                    {WORLD_LANGUAGES_CATALOG.filter((l) => l.supported).map((l) => (
                      <option key={`pk_cls_lang_${l.code}`} value={l.code} className="bg-[#0b1628] text-white">
                        {l.name} ({l.nativeName})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {chatMessages.length === 0 ? (
                    <p className="text-center text-xs text-sky-200/70 py-8">
                      No messages yet. Say hello to everyone in the live class.
                    </p>
                  ) : (
                    chatMessages.map((msg) => {
                      const isMine = msg.senderId === effectiveUid;
                      const translated = autoTranslateChat
                        ? translatedChatMap[`${msg.id}_${targetLangCode}`]
                        : undefined;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          <span className="text-[10px] text-sky-200/80 mb-0.5 px-1">
                            {msg.senderName}
                            {msg.senderRole === 'host' ? ' · Host' : ''}
                          </span>
                          <div
                            className={`px-3 py-2 rounded-2xl text-xs max-w-[88%] break-words ${
                              isMine
                                ? 'bg-[#0284c7] text-white rounded-br-sm'
                                : 'bg-white/10 text-sky-50 border border-white/10 rounded-bl-sm'
                            }`}
                          >
                            <p>{msg.text}</p>
                            {translated && translated !== msg.text && (
                              <p className="mt-1 pt-1 border-t border-white/20 text-[11px] text-sky-100/95">
                                {translated}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatBottomRef} />
                </div>
                <form
                  onSubmit={(e) => void handleSendChat(e)}
                  className="p-2.5 border-t border-white/10 flex items-center gap-2 bg-[#091628]"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type a message..."
                    maxLength={2000}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs text-white placeholder:text-sky-200/60 focus:outline-none focus:border-[#38bdf8]"
                  />
                  <button
                    type="submit"
                    aria-label="Send live class message"
                    className="p-2 rounded-xl bg-[#0284c7] hover:bg-[#0369a1] text-white shrink-0"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            ) : activePanel === 'settings' ? (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs text-sky-50">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#38bdf8]">
                    Audio &amp; Video Controls
                  </p>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Room Speaker Output</span>
                    <input
                      type="checkbox"
                      checked={speakerOn}
                      onChange={handleToggleSpeaker}
                    />
                  </label>
                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Mirror My Front Camera</span>
                    <input
                      type="checkbox"
                      checked={mirrorMyVideo}
                      onChange={(e) => setMirrorMyVideo(e.target.checked)}
                    />
                  </label>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span>Camera Lens</span>
                    <button
                      type="button"
                      disabled={switchingCamera || !camOn}
                      onClick={() => void handleSwitchCamera()}
                      className="px-2.5 py-1 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-45 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCw className={`w-3 h-3 ${switchingCamera ? 'animate-spin' : ''}`} />
                      <span>{facingMode === 'user' ? 'Front · Flip' : 'Back · Flip'}</span>
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#38bdf8]">
                    Layout &amp; Live Translation
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setLayoutMode('speaker')}
                      className={`py-1.5 rounded-lg font-bold border ${
                        layoutMode === 'speaker'
                          ? 'bg-[#0284c7] border-[#38bdf8] text-white'
                          : 'bg-white/5 border-white/15 text-sky-100'
                      }`}
                    >
                      Speaker View
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayoutMode('grid')}
                      className={`py-1.5 rounded-lg font-bold border ${
                        layoutMode === 'grid'
                          ? 'bg-[#0284c7] border-[#38bdf8] text-white'
                          : 'bg-white/5 border-white/15 text-sky-100'
                      }`}
                    >
                      Grid View
                    </button>
                  </div>
                  <label className="flex items-center justify-between cursor-pointer pt-1">
                    <span>Auto-Translate Class Chat</span>
                    <input
                      type="checkbox"
                      checked={autoTranslateChat}
                      onChange={(e) => setAutoTranslateChat(e.target.checked)}
                    />
                  </label>
                  <div>
                    <label className="block text-[11px] text-sky-200/80 mb-1">
                      My Translation Language
                    </label>
                    <select
                      value={targetLangCode}
                      onChange={(e) => setTargetLangCode(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white/10 border border-white/15 text-white text-xs"
                    >
                      {WORLD_LANGUAGES_CATALOG.filter((l) => l.supported).map((l) => (
                        <option key={`pk_set_lang_${l.code}`} value={l.code} className="bg-[#0b1628] text-white">
                          {l.name} ({l.nativeName})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
                {participants.map((p) => (
                  <div
                    key={p.identity}
                    className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar name={p.name} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {p.name}
                          {p.isLocal ? ' (You)' : ''}
                        </p>
                        <p className="text-[10px] text-sky-200/80">
                          {p.isHost ? 'Host' : 'Participant'}
                          {p.isSpeaking ? ' · Speaking' : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {p.handRaised && <Hand className="w-3.5 h-3.5 text-amber-400" />}
                      {p.micOn ? (
                        <Mic className="w-3.5 h-3.5 text-[#38bdf8]" />
                      ) : (
                        <MicOff className="w-3.5 h-3.5 text-rose-400" />
                      )}
                      {p.camOn ? (
                        <Video className="w-3.5 h-3.5 text-[#38bdf8]" />
                      ) : (
                        <VideoOff className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Bottom LiveKit Controls Bar */}
      <footer className="px-3 py-3 bg-[#091628]/95 border-t border-white/10 flex flex-wrap items-center justify-center gap-2 sm:gap-3 shrink-0">
        <button
          type="button"
          onClick={() => void handleToggleMic()}
          aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
          className={`px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            micOn
              ? 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
              : 'bg-rose-600 hover:bg-rose-700 text-white'
          }`}
        >
          {micOn ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
          <span className="hidden sm:inline">{micOn ? 'Mute' : 'Unmute'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleCamera()}
          aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
          className={`px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            camOn
              ? 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
              : 'bg-rose-600 hover:bg-rose-700 text-white'
          }`}
        >
          {camOn ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
          <span className="hidden sm:inline">{camOn ? 'Camera On' : 'Camera Off'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleSwitchCamera()}
          disabled={switchingCamera || !camOn}
          aria-label="Switch camera"
          className="px-3 py-2.5 rounded-2xl bg-white/12 hover:bg-white/20 disabled:opacity-45 text-white border border-white/15 text-xs font-bold inline-flex items-center gap-1.5"
        >
          <RotateCw className={`w-4 h-4 ${switchingCamera ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Switch</span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleScreenShare()}
          aria-label={screenSharing ? 'Stop screen share' : 'Share screen'}
          className={`px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            screenSharing
              ? 'bg-[#0284c7] hover:bg-[#0369a1] text-white'
              : 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
          }`}
        >
          <MonitorUp className="w-4 h-4" />
          <span className="hidden sm:inline">{screenSharing ? 'Stop Share' : 'Share'}</span>
        </button>

        <button
          type="button"
          onClick={handleToggleHand}
          aria-label={handRaised ? 'Lower hand' : 'Raise hand'}
          className={`px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            handRaised
              ? 'bg-amber-400 text-slate-950'
              : 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
          }`}
        >
          <Hand className="w-4 h-4" />
          <span className="hidden md:inline">{handRaised ? 'Lower' : 'Hand'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'chat' ? 'none' : 'chat'))}
          aria-label="Toggle live room chat"
          className={`relative px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            activePanel === 'chat'
              ? 'bg-[#0284c7] text-white'
              : 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span className="hidden sm:inline">Chat</span>
          {unreadChatCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-extrabold">
              {unreadChatCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={handleToggleSpeaker}
          aria-label={speakerOn ? 'Mute speaker' : 'Turn speaker on'}
          className={`px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            speakerOn
              ? 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
              : 'bg-amber-500/85 text-slate-950'
          }`}
        >
          {speakerOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          <span className="hidden sm:inline">{speakerOn ? 'Speaker' : 'Muted'}</span>
        </button>

        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'participants' ? 'none' : 'participants'))}
          aria-label="Toggle participant list"
          className={`px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            activePanel === 'participants'
              ? 'bg-[#0284c7] text-white'
              : 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>{participants.length}</span>
        </button>

        <button
          type="button"
          onClick={() => setActivePanel((p) => (p === 'settings' ? 'none' : 'settings'))}
          aria-label="Toggle in-class settings"
          className={`px-3 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
            activePanel === 'settings'
              ? 'bg-[#0284c7] text-white'
              : 'bg-white/12 hover:bg-white/20 text-white border border-white/15'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span className="hidden md:inline">Settings</span>
        </button>

        {isHost && (
          <button
            type="button"
            disabled={endingClass}
            onClick={() => void handleEndClassForAll()}
            className="px-3.5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-lg"
          >
            <PhoneOff className="w-4 h-4" />
            <span>End Class</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void handleDisconnectAndExit(false)}
          className={`px-3.5 py-2.5 rounded-2xl text-xs font-bold inline-flex items-center gap-1.5 ${
            isHost
              ? 'bg-white/15 hover:bg-white/25 text-white border border-white/20'
              : 'bg-rose-600 hover:bg-rose-700 text-white shadow-lg'
          }`}
        >
          <PhoneOff className="w-4 h-4" />
          <span>Leave</span>
        </button>
      </footer>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
}

export const ZoomClassRoom = PkLiveClassRoom;
export default PkLiveClassRoom;
