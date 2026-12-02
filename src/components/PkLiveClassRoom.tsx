import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Hand,
  LayoutGrid,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  RotateCw,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isTransientFirestoreError,
} from '../lib/firebase';
import { usePkChat } from '../context/PkChatContext';
import { buildSilentBeautyCssFilter, computeSilentNaturalLightProfile } from '../lib/silentBeautify';
import { buildRtcIceServers } from '../lib/webrtcConfig';
import {
  ensureFeaturePermissions,
  formatMediaPermissionError,
  isNativeAndroidBridgeAvailable,
  openAndroidAppSettings,
} from '../lib/androidPermissions';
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
}

interface ClassParticipantDoc {
  id: string;
  uid: string;
  roomId: string;
  name: string;
  photoURL?: string;
  role: 'host' | 'participant';
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
  joinedAt?: unknown;
}

interface ClassWaitingDoc {
  id: string;
  uid: string;
  roomId: string;
  name: string;
  photoURL?: string;
  requestedAt?: unknown;
}

interface ClassMessageDoc {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  text: string;
  sentAt?: unknown;
}

interface ClassSignalDoc {
  id: string;
  roomId: string;
  fromUid: string;
  toUid: string;
  type: 'offer' | 'answer' | 'ice' | 'bye';
  sdp?: string;
  candidate?: string;
  createdAt?: unknown;
}

function sanitizeRoomId(raw?: string): string {
  const cleaned = (raw || 'pkc-global-class').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
  return cleaned || 'pkc-global-class';
}

interface RemoteClassTileProps {
  person: ClassParticipantDoc;
  stream: MediaStream | undefined;
  speakerOn: boolean;
  mediaVersion: number;
  compact?: boolean;
  onSelectSpotlight?: () => void;
  isSpotlight?: boolean;
}

function RemoteClassTile({
  person,
  stream,
  speakerOn,
  mediaVersion,
  compact = false,
  onSelectSpotlight,
  isSpotlight = false,
}: RemoteClassTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const hasLiveVideoTrack = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const hasLiveAudioTrack = Boolean(
    stream && stream.getAudioTracks().some((t) => t.readyState === 'live')
  );

  useEffect(() => {
    const vEl = videoRef.current;
    if (vEl) {
      if (stream && hasLiveVideoTrack) {
        if (vEl.srcObject !== stream) {
          vEl.srcObject = stream;
        }
        vEl.play().catch(() => {});
      } else {
        vEl.srcObject = null;
      }
    }
    const aEl = audioRef.current;
    if (aEl) {
      aEl.muted = !speakerOn;
      aEl.volume = speakerOn ? 1 : 0;
      if (stream && hasLiveAudioTrack) {
        if (aEl.srcObject !== stream) {
          aEl.srcObject = stream;
        }
        aEl.play().catch(() => {});
      } else {
        aEl.srcObject = null;
      }
    }
  }, [stream, hasLiveVideoTrack, hasLiveAudioTrack, speakerOn, mediaVersion]);

  const showVideo = person.camOn && hasLiveVideoTrack;

  return (
    <div
      onClick={onSelectSpotlight}
      className={`relative bg-[#0b1628] rounded-2xl overflow-hidden flex items-center justify-center transition-all ${
        onSelectSpotlight ? 'cursor-pointer' : ''
      } ${
        isSpotlight
          ? 'w-full h-full border border-[#38bdf8]/45 shadow-[0_14px_40px_rgba(2,132,199,0.28)]'
          : compact
            ? 'w-36 sm:w-44 h-24 sm:h-28 shrink-0 border border-[#7dd3fc]/35 hover:border-[#38bdf8]'
            : 'min-h-[210px] border border-[#7dd3fc]/30'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`w-full h-full object-cover ${showVideo ? '' : 'hidden'}`}
      />
      <audio ref={audioRef} autoPlay playsInline muted={!speakerOn} className="hidden" />
      {!showVideo && (
        <UserAvatar
          src={person.photoURL}
          name={person.name}
          size={compact ? 'md' : 'xl'}
          className="ring-2 ring-[#38bdf8]/65"
        />
      )}
      {!compact && (
        <div className="absolute top-3 left-3 bg-black/55 backdrop-blur-md px-2.5 py-0.5 rounded-full text-[10px] font-semibold text-sky-100 flex items-center gap-1.5">
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              hasLiveAudioTrack || hasLiveVideoTrack ? 'bg-[#38bdf8]' : 'bg-sky-200/50'
            }`}
          />
          <span>{hasLiveAudioTrack || hasLiveVideoTrack ? 'Live' : 'Connected'}</span>
        </div>
      )}
      <div className="absolute bottom-2 left-2 bg-black/65 backdrop-blur-md px-2 py-0.5 rounded-md text-[11px] flex items-center gap-1.5 max-w-[calc(100%-1rem)]">
        {!person.micOn && <MicOff className="w-3 h-3 text-rose-400 shrink-0" />}
        <span className="truncate">
          {person.name} {person.role === 'host' ? '(Host)' : ''}
        </span>
      </div>
      {person.handRaised && (
        <div className="absolute top-2 right-2 bg-amber-400 text-slate-950 p-1 rounded-full shadow">
          <Hand className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );
}

export function PkLiveClassRoom({
  roomId: propRoomId,
  roomTitle = 'PK Live Class',
  currentUser: propUser,
  isHost = false,
  onLeave,
}: PkLiveClassRoomProps) {
  const pkChat = usePkChat();
  const cleanRoomId = useMemo(() => sanitizeRoomId(propRoomId), [propRoomId]);

  const effectiveUid =
    propUser?.uid || auth.currentUser?.uid || pkChat.userProfile?.uid || '';
  const effectiveName =
    propUser?.displayName ||
    propUser?.fullName ||
    pkChat.userProfile?.fullName ||
    (isHost ? 'Host' : 'Student');
  const effectivePhoto =
    propUser?.photoURL ||
    propUser?.avatarUrl ||
    pkChat.profileMedia?.avatarDataUrl ||
    pkChat.userProfile?.avatarUrl ||
    '';

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [beautyEnabled, setBeautyEnabled] = useState(true);
  const [layoutMode, setLayoutMode] = useState<'speaker' | 'grid'>('speaker');
  const [pinnedUid, setPinnedUid] = useState<string | null>(null);

  const [participants, setParticipants] = useState<ClassParticipantDoc[]>([]);
  const [waitingList, setWaitingList] = useState<ClassWaitingDoc[]>([]);
  const [chatMessages, setChatMessages] = useState<ClassMessageDoc[]>([]);
  const [chatInput, setChatInput] = useState('');

  const [activeSidePanel, setActiveSidePanel] = useState<'participants' | 'chat' | null>(null);
  const [admitted, setAdmitted] = useState<boolean>(isHost);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [mediaPermDenied, setMediaPermDenied] = useState(false);
  const [mediaRetryTick, setMediaRetryTick] = useState(0);
  const [roomEnded, setRoomEnded] = useState(false);
  const [remoteMediaVersion, setRemoteMediaVersion] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const processedSignalIdsRef = useRef<Set<string>>(new Set());
  const micOnRef = useRef(micOn);
  micOnRef.current = micOn;

  const beautyFilter = useMemo(
    () => buildSilentBeautyCssFilter(computeSilentNaturalLightProfile(null, effectiveName)),
    [effectiveName]
  );

  const sendSignal = useCallback(
    async (
      toUid: string,
      type: 'offer' | 'answer' | 'ice' | 'bye',
      payload?: { sdp?: string; candidate?: string }
    ) => {
      if (!cleanRoomId || !effectiveUid || !toUid || toUid === effectiveUid || !auth.currentUser) {
        return;
      }
      const sigRef = doc(collection(db, 'classes', cleanRoomId, 'signals'));
      const data: Record<string, unknown> = {
        id: sigRef.id,
        roomId: cleanRoomId,
        fromUid: effectiveUid,
        toUid,
        type,
        createdAt: serverTimestamp(),
      };
      if (payload?.sdp) {
        data.sdp = payload.sdp.slice(0, 32000);
      }
      if (payload?.candidate) {
        data.candidate = payload.candidate.slice(0, 4000);
      }
      try {
        await setDoc(sigRef, data);
      } catch {
        // Ignore transient signaling errors
      }
    },
    [cleanRoomId, effectiveUid]
  );

  const closePeerConnection = useCallback((peerUid: string) => {
    const pc = peerConnectionsRef.current.get(peerUid);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // ignore close errors
      }
      peerConnectionsRef.current.delete(peerUid);
    }
    remoteStreamsRef.current.delete(peerUid);
    pendingIceRef.current.delete(peerUid);
    setRemoteMediaVersion((v) => v + 1);
  }, []);

  const closeAllPeerConnections = useCallback(
    (notifyPeers = false) => {
      const peerUids = Array.from(peerConnectionsRef.current.keys());
      for (const peerUid of peerUids) {
        if (notifyPeers) {
          void sendSignal(peerUid, 'bye');
        }
        const pc = peerConnectionsRef.current.get(peerUid);
        if (pc) {
          pc.onicecandidate = null;
          pc.ontrack = null;
          pc.onconnectionstatechange = null;
          try {
            pc.close();
          } catch {
            // ignore
          }
        }
      }
      peerConnectionsRef.current.clear();
      remoteStreamsRef.current.clear();
      pendingIceRef.current.clear();
      processedSignalIdsRef.current.clear();
      setRemoteMediaVersion((v) => v + 1);
    },
    [sendSignal]
  );

  const stopAllMediaTracks = useCallback(() => {
    closeAllPeerConnections(false);
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
  }, [closeAllPeerConnections]);

  const getActiveLocalVideoTrack = useCallback((): MediaStreamTrack | null => {
    const screenTrack = screenStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
    if (screenTrack) return screenTrack;
    const camTrack = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
    return camTrack || null;
  }, []);

  const getOrCreatePeerConnection = useCallback(
    (peerUid: string): RTCPeerConnection | null => {
      if (typeof RTCPeerConnection === 'undefined') return null;
      const existing = peerConnectionsRef.current.get(peerUid);
      if (existing && existing.connectionState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection({ iceServers: buildRtcIceServers() });
      peerConnectionsRef.current.set(peerUid, pc);

      const localAudioTrack = localStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live');
      if (localAudioTrack && localStreamRef.current) {
        pc.addTrack(localAudioTrack, localStreamRef.current);
      }
      const activeVideoTrack = getActiveLocalVideoTrack();
      const videoSourceStream =
        screenStreamRef.current && screenStreamRef.current.getVideoTracks().includes(activeVideoTrack as MediaStreamTrack)
          ? screenStreamRef.current
          : localStreamRef.current;
      if (activeVideoTrack && videoSourceStream) {
        pc.addTrack(activeVideoTrack, videoSourceStream);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void sendSignal(peerUid, 'ice', {
            candidate: JSON.stringify(ev.candidate.toJSON()),
          });
        }
      };

      pc.ontrack = (ev) => {
        let remoteStream = remoteStreamsRef.current.get(peerUid);
        if (!remoteStream) {
          remoteStream = new MediaStream();
          remoteStreamsRef.current.set(peerUid, remoteStream);
        }
        if (ev.streams && ev.streams[0]) {
          ev.streams[0].getTracks().forEach((track) => {
            if (!remoteStream!.getTracks().some((t) => t.id === track.id)) {
              remoteStream!.addTrack(track);
            }
          });
        } else if (ev.track && !remoteStream.getTracks().some((t) => t.id === ev.track.id)) {
          remoteStream.addTrack(ev.track);
        }
        ev.track.onended = () => {
          setRemoteMediaVersion((v) => v + 1);
        };
        setRemoteMediaVersion((v) => v + 1);
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          if (effectiveUid < peerUid && pc.signalingState === 'stable') {
            pc.createOffer({ iceRestart: true })
              .then((offer) => pc.setLocalDescription(offer).then(() => offer))
              .then((offer) => {
                if (offer.sdp) {
                  void sendSignal(peerUid, 'offer', { sdp: offer.sdp });
                }
              })
              .catch(() => {});
          }
        } else if (pc.connectionState === 'closed') {
          remoteStreamsRef.current.delete(peerUid);
          setRemoteMediaVersion((v) => v + 1);
        }
      };

      return pc;
    },
    [effectiveUid, getActiveLocalVideoTrack, sendSignal]
  );

  // Sync local audio/video/screen tracks to all active peers and renegotiate cleanly when a new sender is added
  const syncLocalTracksToAllPeers = useCallback(
    async (videoTrackOverride?: MediaStreamTrack | null, videoStreamOverride?: MediaStream | null) => {
      const localAudioTrack =
        localStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live') || null;
      const targetVideoTrack =
        videoTrackOverride !== undefined ? videoTrackOverride : getActiveLocalVideoTrack();
      const targetVideoStream =
        videoStreamOverride !== undefined
          ? videoStreamOverride
          : screenStreamRef.current?.getVideoTracks().includes(targetVideoTrack as MediaStreamTrack)
            ? screenStreamRef.current
            : localStreamRef.current;

      for (const [peerUid, pc] of peerConnectionsRef.current.entries()) {
        if (pc.connectionState === 'closed') continue;
        let needsRenegotiation = false;

        try {
          if (localAudioTrack && localStreamRef.current) {
            const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
            if (audioSender) {
              if (audioSender.track !== localAudioTrack) {
                await audioSender.replaceTrack(localAudioTrack);
              }
            } else {
              pc.addTrack(localAudioTrack, localStreamRef.current);
              needsRenegotiation = true;
            }
          }

          const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (videoSender) {
            if (videoSender.track !== targetVideoTrack) {
              await videoSender.replaceTrack(targetVideoTrack);
            }
          } else if (targetVideoTrack && targetVideoStream) {
            pc.addTrack(targetVideoTrack, targetVideoStream);
            needsRenegotiation = true;
          }

          if (needsRenegotiation && pc.signalingState === 'stable') {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            if (offer.sdp) {
              await sendSignal(peerUid, 'offer', { sdp: offer.sdp });
            }
          }
        } catch {
          // Keep remaining peer connections unaffected
        }
      }
    },
    [getActiveLocalVideoTrack, sendSignal]
  );

  // Attach active video stream whenever video element toggles between camera, screen share, or layout
  const syncVideoElement = useCallback(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (isScreenSharing && screenStreamRef.current) {
      el.srcObject = screenStreamRef.current;
      el.play().catch(() => {});
    } else if (localStreamRef.current) {
      el.srcObject = localStreamRef.current;
      el.play().catch(() => {});
    }
  }, [isScreenSharing]);

  useEffect(() => {
    syncVideoElement();
  }, [admitted, camOn, isScreenSharing, layoutMode, pinnedUid, participants.length, syncVideoElement]);

  // 1. Start local camera and microphone when admitted to classroom
  useEffect(() => {
    if (!admitted) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatusNotice('Camera/microphone preview requires secure browser device permissions.');
      return;
    }

    let active = true;
    const startMedia = async () => {
      try {
        setMediaPermDenied(false);
        const permCheck = await ensureFeaturePermissions('call_video');
        if (!active) return;
        if (permCheck.nativeAndroid && !permCheck.granted) {
          setCamOn(false);
          setMediaPermDenied(true);
          setStatusNotice(
            permCheck.deniedMessage ||
              'Camera/Microphone permission denied; joined in listen-only mode.'
          );
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
          },
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream.getAudioTracks().forEach((t) => {
          t.enabled = micOnRef.current;
        });
        localStreamRef.current = stream;
        setCamOn(true);
        setStatusNotice(null);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }
        await syncLocalTracksToAllPeers();
      } catch (err) {
        setCamOn(false);
        setMediaPermDenied(true);
        setStatusNotice(
          `${formatMediaPermissionError(err, 'camera_and_mic')} Joined in listen-only mode.`
        );
      }
    };

    void startMedia();

    return () => {
      active = false;
      stopAllMediaTracks();
    };
  }, [admitted, mediaRetryTick, stopAllMediaTracks, syncLocalTracksToAllPeers]);

  // 2. Host initializes room + joins participants; Student enters Waiting Room cleanly
  useEffect(() => {
    if (!cleanRoomId || !effectiveUid || !auth.currentUser) return;
    let cancelled = false;
    let unsubStudentRoom: (() => void) | null = null;
    let waitingSubmitted = false;

    const joinClass = async () => {
      const classRef = doc(db, 'classes', cleanRoomId);
      try {
        if (isHost) {
          const existingSnap = await getDoc(classRef);
          if (!existingSnap.exists()) {
            await setDoc(classRef, {
              roomId: cleanRoomId,
              hostUid: effectiveUid,
              hostName: effectiveName.slice(0, 100),
              title: roomTitle.slice(0, 120),
              status: 'active',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else if (existingSnap.data()?.status === 'ended') {
            setRoomEnded(true);
            return;
          }

          if (cancelled) return;
          const partPath = `classes/${cleanRoomId}/participants/${effectiveUid}`;
          try {
            await setDoc(doc(db, 'classes', cleanRoomId, 'participants', effectiveUid), {
              uid: effectiveUid,
              roomId: cleanRoomId,
              name: effectiveName.slice(0, 100),
              photoURL: effectivePhoto,
              role: 'host',
              micOn: true,
              camOn: true,
              handRaised: false,
              joinedAt: serverTimestamp(),
            });
          } catch (err) {
            if (!isTransientFirestoreError(err)) {
              handleFirestoreError(err, OperationType.WRITE, partPath);
            }
          }
          setAdmitted(true);
        } else {
          // Real-time student join via onSnapshot(doc(db, 'classes', cleanRoomId)) into waitingRoom
          unsubStudentRoom = onSnapshot(
            doc(db, 'classes', cleanRoomId),
            async (roomSnap) => {
              if (cancelled) return;
              if (!roomSnap.exists()) {
                setStatusNotice('Waiting for host to open this PK Live Class room...');
                return;
              }
              if (roomSnap.data()?.status === 'ended') {
                setRoomEnded(true);
                return;
              }

              const selfPartSnap = await getDoc(
                doc(db, 'classes', cleanRoomId, 'participants', effectiveUid)
              ).catch(() => null);
              if (cancelled) return;
              if (selfPartSnap?.exists()) {
                setStatusNotice(null);
                setAdmitted(true);
                return;
              }

              if (waitingSubmitted) return;
              waitingSubmitted = true;
              const waitPath = `classes/${cleanRoomId}/waitingRoom/${effectiveUid}`;
              try {
                await setDoc(doc(db, 'classes', cleanRoomId, 'waitingRoom', effectiveUid), {
                  uid: effectiveUid,
                  roomId: cleanRoomId,
                  name: effectiveName.slice(0, 100),
                  photoURL: effectivePhoto,
                  requestedAt: serverTimestamp(),
                });
                setStatusNotice('In waiting room — waiting for host to admit you...');
              } catch (err) {
                waitingSubmitted = false;
                if (!isTransientFirestoreError(err)) {
                  handleFirestoreError(err, OperationType.WRITE, waitPath);
                }
              }
            },
            (err) => {
              if (!isTransientFirestoreError(err)) {
                setStatusNotice(err.message || 'Unable to connect to classroom.');
              }
            }
          );
        }
      } catch (err) {
        if (!isTransientFirestoreError(err)) {
          setStatusNotice(err instanceof Error ? err.message : 'Unable to connect to classroom.');
        }
      }
    };

    void joinClass();
    return () => {
      cancelled = true;
      unsubStudentRoom?.();
    };
  }, [cleanRoomId, effectiveName, effectivePhoto, effectiveUid, isHost, roomTitle]);

  // 3. Real-time room lifecycle + self admission watcher
  useEffect(() => {
    if (!cleanRoomId || !effectiveUid || !auth.currentUser) return;

    const unsubRoom = onSnapshot(
      doc(db, 'classes', cleanRoomId),
      (snap) => {
        if (snap.exists() && snap.data()?.status === 'ended') {
          setRoomEnded(true);
          stopAllMediaTracks();
        }
      },
      (err) => {
        if (!isTransientFirestoreError(err)) {
          setStatusNotice(err.message);
        }
      }
    );

    const selfPartRef = doc(db, 'classes', cleanRoomId, 'participants', effectiveUid);
    const unsubSelf = onSnapshot(
      selfPartRef,
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as ClassParticipantDoc;
          setAdmitted(true);
          if (!data.micOn && micOnRef.current) {
            if (localStreamRef.current) {
              localStreamRef.current.getAudioTracks().forEach((t) => {
                t.enabled = false;
              });
            }
            setMicOn(false);
            setStatusNotice('Host muted participants.');
          }
        }
      },
      () => {
        // Ignore until admitted
      }
    );

    return () => {
      unsubRoom();
      unsubSelf();
    };
  }, [cleanRoomId, effectiveUid, stopAllMediaTracks]);

  // 4. Real-time Participants, Host Waiting Room, and In-Class Chat (only after admission)
  useEffect(() => {
    if (!cleanRoomId || !auth.currentUser) return;

    let unsubWaiting: (() => void) | null = null;
    if (isHost) {
      const waitPath = `classes/${cleanRoomId}/waitingRoom`;
      unsubWaiting = onSnapshot(
        collection(db, waitPath),
        (snap) => {
          setWaitingList(
            snap.docs.map((d) => ({
              ...(d.data() as Omit<ClassWaitingDoc, 'id'>),
              id: d.id,
            }))
          );
        },
        (err) => {
          if (!isTransientFirestoreError(err)) {
            handleFirestoreError(err, OperationType.LIST, waitPath);
          }
        }
      );
    }

    if (!admitted) {
      return () => {
        unsubWaiting?.();
      };
    }

    const partPath = `classes/${cleanRoomId}/participants`;
    const unsubParticipants = onSnapshot(
      collection(db, partPath),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as Omit<ClassParticipantDoc, 'id'>),
          id: d.id,
        }));
        setParticipants(list);
      },
      (err) => {
        if (!isTransientFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, partPath);
        }
      }
    );

    const msgPath = `classes/${cleanRoomId}/messages`;
    const chatQ = query(collection(db, msgPath), orderBy('sentAt', 'asc'));
    const unsubChat = onSnapshot(
      chatQ,
      (snap) => {
        setChatMessages(
          snap.docs.map((d) => ({
            ...(d.data() as Omit<ClassMessageDoc, 'id'>),
            id: d.id,
          }))
        );
      },
      (err) => {
        if (!isTransientFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, msgPath);
        }
      }
    );

    return () => {
      unsubWaiting?.();
      unsubParticipants();
      unsubChat();
    };
  }, [admitted, cleanRoomId, isHost]);

  // 5. Real-time Multi-Peer WebRTC Mesh Management for Admitted Participants
  useEffect(() => {
    if (!admitted || !effectiveUid || !auth.currentUser || typeof RTCPeerConnection === 'undefined') {
      return;
    }
    const activeRemoteUids = new Set(
      participants.filter((p) => p.uid && p.uid !== effectiveUid).map((p) => p.uid)
    );

    for (const peerUid of activeRemoteUids) {
      if (!peerConnectionsRef.current.has(peerUid)) {
        const pc = getOrCreatePeerConnection(peerUid);
        if (pc && effectiveUid < peerUid) {
          void (async () => {
            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              if (offer.sdp) {
                await sendSignal(peerUid, 'offer', { sdp: offer.sdp });
              }
            } catch {
              // Peer will recover on next renegotiation or offer
            }
          })();
        }
      }
    }

    for (const existingPeerUid of Array.from(peerConnectionsRef.current.keys())) {
      if (!activeRemoteUids.has(existingPeerUid)) {
        closePeerConnection(existingPeerUid);
      }
    }
  }, [admitted, closePeerConnection, effectiveUid, getOrCreatePeerConnection, participants, sendSignal]);

  // 6. Real-time WebRTC Signaling Listener (classes/{roomId}/signals filtered to toUid == effectiveUid)
  useEffect(() => {
    if (
      !admitted ||
      !cleanRoomId ||
      !effectiveUid ||
      !auth.currentUser ||
      typeof RTCPeerConnection === 'undefined'
    ) {
      return;
    }

    const sigPath = `classes/${cleanRoomId}/signals`;
    const sigQ = query(collection(db, sigPath), where('toUid', '==', effectiveUid));

    const unsubSignals = onSnapshot(
      sigQ,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added') return;
          const sigDoc = change.doc;
          if (processedSignalIdsRef.current.has(sigDoc.id)) return;
          processedSignalIdsRef.current.add(sigDoc.id);

          const signal = sigDoc.data() as ClassSignalDoc;
          const fromUid = signal.fromUid;
          if (!fromUid || fromUid === effectiveUid) {
            void deleteDoc(sigDoc.ref).catch(() => {});
            return;
          }

          void (async () => {
            try {
              if (signal.type === 'bye') {
                closePeerConnection(fromUid);
              } else if (signal.type === 'offer' && signal.sdp) {
                const pc = getOrCreatePeerConnection(fromUid);
                if (!pc) return;
                if (pc.signalingState !== 'stable') {
                  if (effectiveUid < fromUid) {
                    return;
                  }
                  await pc.setLocalDescription({ type: 'rollback' });
                }
                await pc.setRemoteDescription(
                  new RTCSessionDescription({ type: 'offer', sdp: signal.sdp })
                );
                const queued = pendingIceRef.current.get(fromUid) || [];
                pendingIceRef.current.delete(fromUid);
                for (const cand of queued) {
                  await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                }
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                if (answer.sdp) {
                  await sendSignal(fromUid, 'answer', { sdp: answer.sdp });
                }
              } else if (signal.type === 'answer' && signal.sdp) {
                const pc = peerConnectionsRef.current.get(fromUid);
                if (pc && pc.signalingState === 'have-local-offer') {
                  await pc.setRemoteDescription(
                    new RTCSessionDescription({ type: 'answer', sdp: signal.sdp })
                  );
                  const queued = pendingIceRef.current.get(fromUid) || [];
                  pendingIceRef.current.delete(fromUid);
                  for (const cand of queued) {
                    await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
                  }
                }
              } else if (signal.type === 'ice' && signal.candidate) {
                const parsed = JSON.parse(signal.candidate) as RTCIceCandidateInit;
                const pc = peerConnectionsRef.current.get(fromUid);
                if (pc && pc.remoteDescription) {
                  await pc.addIceCandidate(new RTCIceCandidate(parsed)).catch(() => {});
                } else {
                  const list = pendingIceRef.current.get(fromUid) || [];
                  list.push(parsed);
                  pendingIceRef.current.set(fromUid, list);
                }
              }
            } catch {
              // Ignore stale/malformed signal packet
            } finally {
              void deleteDoc(sigDoc.ref).catch(() => {});
            }
          })();
        });
      },
      (err) => {
        if (!isTransientFirestoreError(err)) {
          handleFirestoreError(err, OperationType.LIST, sigPath);
        }
      }
    );

    return () => {
      unsubSignals();
    };
  }, [admitted, cleanRoomId, closePeerConnection, effectiveUid, getOrCreatePeerConnection, sendSignal]);

  const toggleMic = async () => {
    const nextState = !micOn;
    setMicOn(nextState);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = nextState;
      });
    }
    if (!effectiveUid || !admitted) return;
    const path = `classes/${cleanRoomId}/participants/${effectiveUid}`;
    try {
      await updateDoc(doc(db, 'classes', cleanRoomId, 'participants', effectiveUid), {
        micOn: nextState,
      });
    } catch (err) {
      if (!isTransientFirestoreError(err)) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  };

  const toggleCamera = async () => {
    const nextState = !camOn;
    setCamOn(nextState);
    if (nextState) {
      const hasLiveCam = Boolean(
        localStreamRef.current?.getVideoTracks().some((t) => t.readyState === 'live')
      );
      if (hasLiveCam) {
        localStreamRef.current?.getVideoTracks().forEach((t) => {
          t.enabled = true;
        });
      } else if (navigator.mediaDevices?.getUserMedia) {
        try {
          const camStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: cameraFacing } },
            audio: false,
          });
          const newCamTrack = camStream.getVideoTracks()[0];
          if (newCamTrack) {
            if (localStreamRef.current) {
              localStreamRef.current.addTrack(newCamTrack);
            } else {
              localStreamRef.current = camStream;
            }
            if (localVideoRef.current && !isScreenSharing) {
              localVideoRef.current.srcObject = localStreamRef.current;
              localVideoRef.current.play().catch(() => {});
            }
            if (!isScreenSharing) {
              await syncLocalTracksToAllPeers(newCamTrack, localStreamRef.current);
            }
          }
        } catch {
          setCamOn(false);
          setStatusNotice('Unable to enable camera on this device.');
          return;
        }
      }
    } else if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = false;
      });
    }

    if (!effectiveUid || !admitted) return;
    const path = `classes/${cleanRoomId}/participants/${effectiveUid}`;
    try {
      await updateDoc(doc(db, 'classes', cleanRoomId, 'participants', effectiveUid), {
        camOn: nextState,
      });
    } catch (err) {
      if (!isTransientFirestoreError(err)) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  };

  // Switch between Front and Back camera cleanly during live class
  const handleSwitchCamera = async () => {
    if (switchingCamera || isScreenSharing || !camOn || !navigator.mediaDevices?.getUserMedia) {
      return;
    }
    const nextFacing: 'user' | 'environment' = cameraFacing === 'user' ? 'environment' : 'user';
    setSwitchingCamera(true);
    try {
      const currentStream = localStreamRef.current;
      currentStream?.getVideoTracks().forEach((t) => {
        t.stop();
        currentStream.removeTrack(t);
      });
      const newCamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newTrack = newCamStream.getVideoTracks()[0];
      if (newTrack) {
        if (localStreamRef.current) {
          localStreamRef.current.addTrack(newTrack);
        } else {
          localStreamRef.current = newCamStream;
        }
        setCameraFacing(nextFacing);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
          localVideoRef.current.play().catch(() => {});
        }
        await syncLocalTracksToAllPeers(newTrack, localStreamRef.current);
      }
    } catch {
      setStatusNotice('Only one camera is available on this device.');
    } finally {
      setSwitchingCamera(false);
    }
  };

  const restoreCameraTrackAfterShare = useCallback(async () => {
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    setIsScreenSharing(false);
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play().catch(() => {});
    }
    const camTrack = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') || null;
    await syncLocalTracksToAllPeers(camTrack, localStreamRef.current);
  }, [syncLocalTracksToAllPeers]);

  const toggleScreenShare = async () => {
    try {
      if (!isScreenSharing) {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          setStatusNotice('Screen sharing is not supported in this browser preview.');
          return;
        }
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
        });
        screenStreamRef.current = screenStream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = screenStream;
          localVideoRef.current.play().catch(() => {});
        }
        setIsScreenSharing(true);

        const firstTrack = screenStream.getVideoTracks()[0];
        if (firstTrack) {
          await syncLocalTracksToAllPeers(firstTrack, screenStream);
          firstTrack.onended = () => {
            void restoreCameraTrackAfterShare();
          };
        }
      } else {
        await restoreCameraTrackAfterShare();
      }
    } catch {
      setStatusNotice('Screen share was cancelled.');
    }
  };

  const toggleRaiseHand = async () => {
    const nextHand = !handRaised;
    setHandRaised(nextHand);
    if (!effectiveUid || !admitted) return;
    const path = `classes/${cleanRoomId}/participants/${effectiveUid}`;
    try {
      await updateDoc(doc(db, 'classes', cleanRoomId, 'participants', effectiveUid), {
        handRaised: nextHand,
      });
    } catch (err) {
      if (!isTransientFirestoreError(err)) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    }
  };

  const admitStudent = async (student: ClassWaitingDoc) => {
    if (!isHost) return;
    const batch = writeBatch(db);
    batch.set(doc(db, 'classes', cleanRoomId, 'participants', student.uid), {
      uid: student.uid,
      roomId: cleanRoomId,
      name: student.name.slice(0, 100),
      photoURL: student.photoURL || '',
      role: 'participant',
      micOn: false,
      camOn: true,
      handRaised: false,
      joinedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'classes', cleanRoomId, 'waitingRoom', student.uid));
    try {
      await batch.commit();
      setStatusNotice(`Admitted ${student.name} to PK Live Class.`);
    } catch (err) {
      if (!isTransientFirestoreError(err)) {
        handleFirestoreError(err, OperationType.WRITE, `classes/${cleanRoomId}/participants/${student.uid}`);
      }
    }
  };

  const denyStudent = async (student: ClassWaitingDoc) => {
    if (!isHost) return;
    const waitPath = `classes/${cleanRoomId}/waitingRoom/${student.uid}`;
    try {
      await deleteDoc(doc(db, 'classes', cleanRoomId, 'waitingRoom', student.uid));
      setStatusNotice(`Removed ${student.name} from the Waiting Room.`);
    } catch (err) {
      if (!isTransientFirestoreError(err)) {
        handleFirestoreError(err, OperationType.DELETE, waitPath);
      }
    }
  };

  const muteAllParticipants = async () => {
    if (!isHost) return;
    const targets = participants.filter((p) => p.role !== 'host' && p.micOn);
    if (targets.length === 0) return;
    const batch = writeBatch(db);
    for (const p of targets) {
      batch.update(doc(db, 'classes', cleanRoomId, 'participants', p.uid), {
        micOn: false,
      });
    }
    try {
      await batch.commit();
      setStatusNotice('All students muted.');
    } catch (err) {
      if (!isTransientFirestoreError(err)) {
        handleFirestoreError(err, OperationType.UPDATE, `classes/${cleanRoomId}/participants`);
      }
    }
  };

  const sendClassMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = chatInput.trim().slice(0, 2000);
    if (!cleanText || !effectiveUid || !admitted) return;

    const msgRef = doc(collection(db, 'classes', cleanRoomId, 'messages'));
    const path = `classes/${cleanRoomId}/messages/${msgRef.id}`;
    try {
      await setDoc(msgRef, {
        id: msgRef.id,
        roomId: cleanRoomId,
        senderId: effectiveUid,
        senderName: effectiveName.slice(0, 100),
        text: cleanText,
        sentAt: serverTimestamp(),
      });
      setChatInput('');
    } catch (err) {
      if (!isTransientFirestoreError(err)) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }
  };

  const handleLeaveClass = async () => {
    closeAllPeerConnections(true);
    stopAllMediaTracks();
    if (effectiveUid) {
      try {
        if (isHost) {
          await updateDoc(doc(db, 'classes', cleanRoomId), {
            status: 'ended',
            updatedAt: serverTimestamp(),
          });
        }
        await deleteDoc(doc(db, 'classes', cleanRoomId, 'participants', effectiveUid)).catch(
          () => {}
        );
        await deleteDoc(doc(db, 'classes', cleanRoomId, 'waitingRoom', effectiveUid)).catch(
          () => {}
        );
      } catch {
        // Ignore cleanup errors on exit
      }
    }
    if (onLeave) {
      onLeave();
    } else {
      pkChat.setActiveScreen('home');
    }
  };

  const renderPortal = (node: React.ReactNode) => {
    if (typeof document !== 'undefined' && document.body) {
      return createPortal(node, document.body);
    }
    return node;
  };

  if (roomEnded) {
    return renderPortal(
      <div className="fixed inset-0 w-screen h-[100dvh] z-[92] bg-gradient-to-br from-[#021b38] via-[#0a2342] to-[#0f172a] text-white flex flex-col items-center justify-center p-6 text-center">
        <ShieldCheck className="w-14 h-14 text-[#38bdf8] mb-4" />
        <h2 className="text-xl font-bold mb-2">This PK Live Class has ended</h2>
        <p className="text-sm text-sky-200 mb-6">Room ID: {cleanRoomId}</p>
        <button
          type="button"
          onClick={() => (onLeave ? onLeave() : pkChat.setActiveScreen('home'))}
          className="px-6 py-2.5 bg-[#0284c7] hover:bg-[#0369a1] rounded-2xl text-sm font-semibold text-white"
        >
          Return to PK Chat
        </button>
      </div>
    );
  }

  if (!admitted) {
    return renderPortal(
      <div className="fixed inset-0 w-screen h-[100dvh] z-[92] bg-gradient-to-br from-[#021b38] via-[#0a2342] to-[#0f172a] text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full rounded-3xl bg-[#e3f3ff]/15 backdrop-blur-2xl border border-[#7dd3fc]/40 p-8 shadow-2xl space-y-4">
          <ShieldCheck className="w-14 h-14 text-[#38bdf8] mx-auto animate-pulse" />
          <h2 className="text-xl font-bold">
            Please wait, the class host will let you in soon
          </h2>
          <p className="text-sm text-sky-100">
            PK Live Class • Room ID: {cleanRoomId}
          </p>
          {statusNotice && (
            <p className="text-xs text-amber-200 bg-amber-500/20 border border-amber-400/30 rounded-xl px-3 py-2">
              {statusNotice}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleLeaveClass()}
            className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 rounded-xl text-sm font-semibold text-white"
          >
            Leave Waiting Room
          </button>
        </div>
      </div>
    );
  }

  const remoteParticipants = participants.filter((p) => p.uid !== effectiveUid);
  const spotlightRemote =
    layoutMode === 'speaker' && !isScreenSharing && remoteParticipants.length > 0
      ? remoteParticipants.find((p) => p.uid === pinnedUid) ||
        remoteParticipants.find((p) => p.role === 'host') ||
        remoteParticipants[0]
      : null;
  const thumbnailRemotes = spotlightRemote
    ? remoteParticipants.filter((p) => p.uid !== spotlightRemote.uid)
    : remoteParticipants;

  const renderLocalTile = (compact: boolean) => (
    <div
      onClick={() => {
        if (compact) setPinnedUid(null);
      }}
      className={`relative bg-[#0b1628] rounded-2xl overflow-hidden flex items-center justify-center transition-all ${
        compact
          ? 'w-36 sm:w-44 h-24 sm:h-28 shrink-0 border border-[#7dd3fc]/45 cursor-pointer hover:border-[#38bdf8]'
          : layoutMode === 'speaker'
            ? 'w-full h-full border border-[#38bdf8]/40'
            : 'min-h-[210px] border border-[#7dd3fc]/35'
      }`}
    >
      <video
        ref={localVideoRef}
        autoPlay
        muted
        playsInline
        style={beautyEnabled && !isScreenSharing ? { filter: beautyFilter } : undefined}
        className={`w-full h-full ${
          isScreenSharing
            ? 'object-contain bg-black'
            : cameraFacing === 'user'
              ? 'object-cover -scale-x-100'
              : 'object-cover'
        } ${!camOn && !isScreenSharing ? 'hidden' : ''}`}
      />
      {!camOn && !isScreenSharing && (
        <UserAvatar
          src={effectivePhoto}
          name={effectiveName}
          size={compact ? 'md' : 'xl'}
          className="ring-2 ring-[#38bdf8]"
        />
      )}
      <div className="absolute bottom-2 left-2 bg-black/65 backdrop-blur-md px-2 py-0.5 rounded-md text-[11px] flex items-center gap-1.5 max-w-[calc(100%-1rem)]">
        {!micOn && <MicOff className="w-3 h-3 text-rose-400 shrink-0" />}
        <span className="truncate">
          {effectiveName} {isHost ? '(Host · You)' : '(You)'}
        </span>
      </div>
      {handRaised && (
        <div className="absolute top-2 right-2 bg-amber-400 text-slate-950 p-1 rounded-full shadow">
          <Hand className="w-3.5 h-3.5" />
        </div>
      )}
    </div>
  );

  return renderPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="PK Live Class Meeting Room"
      className="fixed inset-0 w-screen h-[100dvh] z-[92] bg-[#061221] text-white flex flex-col overflow-hidden"
    >
      {/* Top Meeting Bar: Room Info, Beauty, Speaker/Gallery Switch, Leave/End */}
      <div className="h-13 shrink-0 flex items-center justify-between px-3 sm:px-4 bg-[#081a30]/95 backdrop-blur-xl border-b border-[#7dd3fc]/20">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-[#38bdf8] shrink-0" />
          <span className="font-bold text-sm truncate">{roomTitle}</span>
          <span className="hidden sm:inline-block text-[11px] bg-[#0284c7]/35 border border-[#7dd3fc]/35 text-sky-100 px-2 py-0.5 rounded-full shrink-0">
            ID: {cleanRoomId}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setBeautyEnabled((b) => !b)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border ${
              beautyEnabled
                ? 'bg-[#0284c7] border-[#7dd3fc] text-white'
                : 'bg-white/10 border-white/15 text-sky-100'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{beautyEnabled ? 'Beauty On' : 'Beauty Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => setLayoutMode((m) => (m === 'grid' ? 'speaker' : 'grid'))}
            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold flex items-center gap-1 text-sky-100"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {layoutMode === 'grid' ? 'Grid View' : 'Speaker View'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleLeaveClass()}
            className="bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5"
          >
            <PhoneOff className="w-3.5 h-3.5" />
            <span>{isHost ? 'End' : 'Leave'}</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          role="alert"
          className="mx-3 mt-2 px-3 py-2 rounded-xl bg-[#0284c7]/35 border border-[#7dd3fc]/40 text-sky-100 text-xs flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <span className="flex-1 min-w-[180px]">{statusNotice}</span>
          <div className="flex items-center gap-2 shrink-0">
            {mediaPermDenied && (
              <>
                <button
                  type="button"
                  onClick={() => setMediaRetryTick((t) => t + 1)}
                  className="px-2.5 py-1 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-[11px] font-bold"
                >
                  Retry Camera/Mic
                </button>
                {isNativeAndroidBridgeAvailable() && (
                  <button
                    type="button"
                    onClick={() => openAndroidAppSettings()}
                    className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold"
                  >
                    Open App Settings
                  </button>
                )}
              </>
            )}
            <button type="button" onClick={() => setStatusNotice(null)} aria-label="Dismiss notice">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Meeting Stage: Speaker Spotlight + Strip OR Gallery Grid + Slide-in Side Panel */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {layoutMode === 'speaker' ? (
          <div className="flex-1 flex flex-col p-3 gap-2.5 min-w-0 min-h-0">
            {/* Main Spotlight Video Stage */}
            <div className="flex-1 min-h-0">
              {spotlightRemote ? (
                <RemoteClassTile
                  key={`spot_${spotlightRemote.uid}`}
                  person={spotlightRemote}
                  stream={remoteStreamsRef.current.get(spotlightRemote.uid)}
                  speakerOn={speakerOn}
                  mediaVersion={remoteMediaVersion}
                  isSpotlight
                />
              ) : (
                renderLocalTile(false)
              )}
            </div>

            {/* Bottom Participant Strip (shown whenever 1+ remote participants are present) */}
            {remoteParticipants.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5 shrink-0">
                {spotlightRemote && renderLocalTile(true)}
                {thumbnailRemotes.map((person) => (
                  <RemoteClassTile
                    key={`thumb_${person.uid}`}
                    person={person}
                    stream={remoteStreamsRef.current.get(person.uid)}
                    speakerOn={speakerOn}
                    mediaVersion={remoteMediaVersion}
                    compact
                    onSelectSpotlight={() => setPinnedUid(person.uid)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 p-3 grid gap-2.5 overflow-y-auto grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-fr">
            {renderLocalTile(false)}
            {remoteParticipants.map((person) => (
              <RemoteClassTile
                key={person.uid}
                person={person}
                stream={remoteStreamsRef.current.get(person.uid)}
                speakerOn={speakerOn}
                mediaVersion={remoteMediaVersion}
                onSelectSpotlight={() => {
                  setPinnedUid(person.uid);
                  setLayoutMode('speaker');
                }}
              />
            ))}
          </div>
        )}

        {/* Light-Blue Frosted Glass Side Panel: Participants or In-Class Chat */}
        {activeSidePanel && (
          <div className="w-80 max-w-[85vw] bg-[#e3f3ff]/96 dark:bg-slate-900 backdrop-blur-2xl border-l border-[#7dd3fc]/70 dark:border-slate-800 text-slate-900 dark:text-white flex flex-col shrink-0">
            <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-[#0284c7] to-[#0369a1] text-white">
              <span className="font-bold text-sm">
                {activeSidePanel === 'participants'
                  ? `Participants (${participants.length})`
                  : 'In-Class Chat'}
              </span>
              <button
                type="button"
                onClick={() => setActiveSidePanel(null)}
                className="p-1 rounded-full bg-white/15 hover:bg-white/25"
                aria-label="Close side panel"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeSidePanel === 'participants' ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-4">
                {isHost && waitingList.length > 0 && (
                  <div className="bg-[#d2ecff]/80 dark:bg-slate-800/80 border border-[#7dd3fc]/70 rounded-2xl p-3 space-y-2">
                    <p className="text-xs font-bold text-[#0284c7] dark:text-[#38bdf8]">
                      Waiting Room ({waitingList.length})
                    </p>
                    {waitingList.map((student) => (
                      <div
                        key={student.uid}
                        className="flex items-center justify-between gap-2 py-1"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <UserAvatar src={student.photoURL} name={student.name} size="xs" />
                          <span className="text-xs font-medium truncate">{student.name}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void admitStudent(student)}
                            className="bg-[#0284c7] hover:bg-[#0369a1] text-white text-xs font-semibold px-2.5 py-1 rounded-lg flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" /> Admit
                          </button>
                          <button
                            type="button"
                            onClick={() => void denyStudent(student)}
                            aria-label={`Deny ${student.name}`}
                            className="bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold px-2 py-1 rounded-lg flex items-center gap-0.5"
                          >
                            <X className="w-3 h-3" /> Deny
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  {participants.map((p) => (
                    <div
                      key={p.uid}
                      className="flex items-center justify-between py-2 px-2.5 rounded-xl bg-[#d2ecff]/60 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar src={p.photoURL} name={p.name} size="xs" />
                        <span className="text-xs font-semibold truncate">
                          {p.name} {p.role === 'host' ? '(Host)' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {p.handRaised && <Hand className="w-3.5 h-3.5 text-amber-500" />}
                        {p.micOn ? (
                          <Mic className="w-3.5 h-3.5 text-[#0284c7]" />
                        ) : (
                          <MicOff className="w-3.5 h-3.5 text-rose-500" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {isHost && (
                  <button
                    type="button"
                    onClick={() => void muteAllParticipants()}
                    className="w-full py-2.5 bg-[#0284c7] hover:bg-[#0369a1] text-white rounded-xl text-xs font-bold shadow-sm"
                  >
                    Mute All
                  </button>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                  {chatMessages.length === 0 ? (
                    <p className="text-center text-xs text-slate-500 py-8">
                      No messages yet. Say hello to the class!
                    </p>
                  ) : (
                    chatMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className="bg-[#d2ecff]/80 dark:bg-slate-800 rounded-2xl p-2.5 border border-[#7dd3fc]/50 dark:border-slate-700"
                      >
                        <p className="text-[11px] font-bold text-[#0284c7] dark:text-[#38bdf8]">
                          {msg.senderName}
                        </p>
                        <p className="text-xs text-slate-800 dark:text-slate-100 mt-0.5 break-words">
                          {msg.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={sendClassMessage}
                  className="p-2.5 border-t border-[#7dd3fc]/60 dark:border-slate-800 flex gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder="Type message to class..."
                    className="flex-1 bg-white/80 dark:bg-slate-800 border border-[#7dd3fc]/70 text-xs text-slate-900 dark:text-white rounded-xl px-3 py-2 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!chatInput.trim()}
                    className="bg-[#0284c7] hover:bg-[#0369a1] disabled:opacity-50 text-white p-2 rounded-xl"
                    aria-label="Send class chat message"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Meeting Controls Bar (Mic, Video, Flip Camera, Speaker, Share Screen, Participants, Chat, Raise Hand) */}
      <div className="shrink-0 bg-[#081a30]/96 backdrop-blur-xl border-t border-[#7dd3fc]/20 px-2 sm:px-4 py-2.5 flex items-center justify-center gap-2 sm:gap-5 overflow-x-auto">
        <button
          type="button"
          onClick={() => void toggleMic()}
          className="flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white shrink-0 min-w-[52px]"
        >
          <div className={`p-2.5 rounded-xl ${micOn ? 'bg-white/12' : 'bg-rose-600'}`}>
            {micOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          </div>
          <span>{micOn ? 'Mute' : 'Unmute'}</span>
        </button>

        <button
          type="button"
          onClick={() => void toggleCamera()}
          className="flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white shrink-0 min-w-[52px]"
        >
          <div className={`p-2.5 rounded-xl ${camOn ? 'bg-white/12' : 'bg-rose-600'}`}>
            {camOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
          </div>
          <span>{camOn ? 'Stop Video' : 'Start Video'}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleSwitchCamera()}
          disabled={switchingCamera || !camOn || isScreenSharing}
          aria-label="Switch Camera"
          className="flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white disabled:opacity-45 shrink-0 min-w-[52px]"
        >
          <div className="p-2.5 rounded-xl bg-white/12">
            <RotateCw className={`w-5 h-5 ${switchingCamera ? 'animate-spin' : ''}`} />
          </div>
          <span>Flip</span>
        </button>

        <button
          type="button"
          onClick={() => setSpeakerOn((prev) => !prev)}
          className="flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white shrink-0 min-w-[52px]"
        >
          <div className={`p-2.5 rounded-xl ${speakerOn ? 'bg-white/12' : 'bg-rose-600'}`}>
            {speakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </div>
          <span>{speakerOn ? 'Speaker' : 'Muted'}</span>
        </button>

        <button
          type="button"
          onClick={() => void toggleScreenShare()}
          className="flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white shrink-0 min-w-[52px]"
        >
          <div
            className={`p-2.5 rounded-xl ${
              isScreenSharing
                ? 'bg-[#0284c7] text-white'
                : 'bg-white/12 text-[#38bdf8]'
            }`}
          >
            <MonitorUp className="w-5 h-5" />
          </div>
          <span>{isScreenSharing ? 'Stop Share' : 'Share'}</span>
        </button>

        <button
          type="button"
          onClick={() =>
            setActiveSidePanel((prev) =>
              prev === 'participants' ? null : 'participants'
            )
          }
          className="relative flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white shrink-0 min-w-[52px]"
        >
          <div
            className={`p-2.5 rounded-xl ${
              activeSidePanel === 'participants' ? 'bg-[#0284c7] text-white' : 'bg-white/12'
            }`}
          >
            <Users className="w-5 h-5" />
          </div>
          <span>People ({participants.length})</span>
          {isHost && waitingList.length > 0 && (
            <span className="absolute -top-1 right-0.5 bg-amber-400 text-slate-950 text-[10px] font-bold px-1.5 rounded-full">
              {waitingList.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() =>
            setActiveSidePanel((prev) => (prev === 'chat' ? null : 'chat'))
          }
          className="flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white shrink-0 min-w-[52px]"
        >
          <div
            className={`p-2.5 rounded-xl ${
              activeSidePanel === 'chat' ? 'bg-[#0284c7] text-white' : 'bg-white/12'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
          </div>
          <span>Chat</span>
        </button>

        <button
          type="button"
          onClick={() => void toggleRaiseHand()}
          className="flex flex-col items-center gap-1 text-[11px] text-sky-100 hover:text-white shrink-0 min-w-[52px]"
        >
          <div
            className={`p-2.5 rounded-xl ${
              handRaised ? 'bg-amber-400 text-slate-950' : 'bg-white/12'
            }`}
          >
            <Hand className="w-5 h-5" />
          </div>
          <span>Hand</span>
        </button>
      </div>
    </div>
  );
}

export const ZoomClassRoom = PkLiveClassRoom;
export default PkLiveClassRoom;
