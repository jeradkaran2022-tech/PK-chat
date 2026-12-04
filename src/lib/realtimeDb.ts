import {
  DataSnapshot,
  get,
  limitToLast,
  onChildAdded,
  onDisconnect,
  onValue,
  push,
  query,
  ref,
  remove,
  serverTimestamp as rtdbServerTimestamp,
  set,
  update,
} from 'firebase/database';
import { auth, rtdb } from './firebase';
import { CallRecord, ChatMessage, StatusUpdate } from '../types/pkchat';

export const RTDB_MAX_DATA_URL_CHARS = 250000;
const STATUS_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Firebase Realtime Database keys cannot contain `.`, `#`, `$`, `[`, `]`, or `/`.
 */
export function sanitizeRtdbKey(raw: string): string {
  return (raw || '').trim().replace(/[.#$/[\]\s]+/g, '_').slice(0, 128);
}

function buildBooleanMap(uids: string[]): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const uid of uids) {
    const clean = sanitizeRtdbKey(uid);
    if (clean) map[clean] = true;
  }
  return map;
}

function isSafeSmallDataUrl(dataUrl: string): boolean {
  return (
    typeof dataUrl === 'string' &&
    dataUrl.length > 0 &&
    dataUrl.length <= RTDB_MAX_DATA_URL_CHARS &&
    /^data:(image\/(jpeg|jpg|png|webp|gif)|audio\/[a-z0-9.+-]+|video\/(mp4|webm|quicktime)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(
      dataUrl
    )
  );
}

export interface RtdbMessageInput {
  messageId: string;
  chatId: string;
  chatType: 'direct' | 'group';
  participantIds: string[];
  senderId: string;
  senderName: string;
  senderLanguage: string;
  messageType: ChatMessage['messageType'];
  originalText: string;
  e2eeEnabled: boolean;
  encryptedPayload?: string;
  mediaName?: string;
  mediaMimeType?: string;
  mediaPreviewData?: string;
  replyToId?: string;
  replyToText?: string;
  forwardedFrom?: string;
  burnAfterSeconds?: number;
  expiresAtMs?: number;
}

/**
 * Writes a chat message directly to Firebase Realtime Database under
 * `rtdb_messages/{chatId}/{messageId}` for low-latency delivery without Firebase Storage.
 */
export async function publishMessageToRtdb(msg: RtdbMessageInput): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeChatId = sanitizeRtdbKey(msg.chatId);
  const safeMsgId = sanitizeRtdbKey(msg.messageId);
  if (!safeChatId || !safeMsgId) return false;

  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    messageId: msg.messageId,
    chatId: msg.chatId,
    chatType: msg.chatType,
    participantIds: msg.participantIds.slice(0, 100),
    participantsMap: buildBooleanMap(msg.participantIds),
    senderId: msg.senderId,
    senderName: msg.senderName.slice(0, 100),
    senderLanguage: msg.senderLanguage.slice(0, 16),
    messageType: msg.messageType || 'text',
    originalText: msg.originalText.slice(0, 10000),
    e2eeEnabled: Boolean(msg.e2eeEnabled),
    deleted: false,
    deliveredTo: [msg.senderId],
    readBy: [msg.senderId],
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };

  if (msg.encryptedPayload) payload.encryptedPayload = msg.encryptedPayload.slice(0, 16000);
  if (msg.mediaName) payload.mediaName = msg.mediaName.slice(0, 255);
  if (msg.mediaMimeType) payload.mediaMimeType = msg.mediaMimeType.slice(0, 100);
  if (msg.mediaPreviewData && msg.mediaPreviewData.length <= RTDB_MAX_DATA_URL_CHARS) {
    payload.mediaPreviewData = msg.mediaPreviewData;
  }
  if (msg.replyToId) payload.replyToId = msg.replyToId.slice(0, 128);
  if (msg.replyToText) payload.replyToText = msg.replyToText.slice(0, 300);
  if (msg.forwardedFrom) payload.forwardedFrom = msg.forwardedFrom.slice(0, 100);
  if (msg.burnAfterSeconds && msg.expiresAtMs) {
    payload.burnAfterSeconds = msg.burnAfterSeconds;
    payload.expiresAtMs = msg.expiresAtMs;
  }

  try {
    await set(ref(rtdb, `rtdb_messages/${safeChatId}/${safeMsgId}`), payload);
    return true;
  } catch {
    return false;
  }
}

/**
 * Subscribes to live chat messages from Firebase Realtime Database for an active chat thread.
 */
export function subscribeChatMessagesFromRtdb(
  chatId: string,
  onMessages: (msgs: ChatMessage[]) => void
): () => void {
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId || !auth.currentUser) return () => {};

  const msgQuery = query(ref(rtdb, `rtdb_messages/${safeChatId}`), limitToLast(100));
  const unsub = onValue(
    msgQuery,
    (snap: DataSnapshot) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      if (!val || typeof val !== 'object') return;
      const list: ChatMessage[] = [];
      for (const raw of Object.values(val)) {
        if (!raw || typeof raw !== 'object' || typeof raw.messageId !== 'string') continue;
        list.push({
          messageId: raw.messageId,
          chatId: typeof raw.chatId === 'string' ? raw.chatId : chatId,
          chatType: raw.chatType === 'group' ? 'group' : 'direct',
          participantIds: Array.isArray(raw.participantIds)
            ? (raw.participantIds as string[])
            : Object.keys((raw.participantsMap as Record<string, boolean>) || {}),
          senderId: String(raw.senderId || ''),
          senderName: String(raw.senderName || 'PK User'),
          senderLanguage: String(raw.senderLanguage || 'en'),
          messageType: (raw.messageType as ChatMessage['messageType']) || 'text',
          originalText: String(raw.originalText || ''),
          encryptedPayload:
            typeof raw.encryptedPayload === 'string' ? raw.encryptedPayload : undefined,
          e2eeEnabled: Boolean(raw.e2eeEnabled),
          mediaName: typeof raw.mediaName === 'string' ? raw.mediaName : undefined,
          mediaMimeType: typeof raw.mediaMimeType === 'string' ? raw.mediaMimeType : undefined,
          mediaPreviewData:
            typeof raw.mediaPreviewData === 'string' ? raw.mediaPreviewData : undefined,
          replyToId: typeof raw.replyToId === 'string' ? raw.replyToId : undefined,
          replyToText: typeof raw.replyToText === 'string' ? raw.replyToText : undefined,
          forwardedFrom: typeof raw.forwardedFrom === 'string' ? raw.forwardedFrom : undefined,
          burnAfterSeconds:
            typeof raw.burnAfterSeconds === 'number' ? raw.burnAfterSeconds : undefined,
          expiresAtMs: typeof raw.expiresAtMs === 'number' ? raw.expiresAtMs : undefined,
          deleted: Boolean(raw.deleted),
          deliveredTo: Array.isArray(raw.deliveredTo) ? (raw.deliveredTo as string[]) : [],
          readBy: Array.isArray(raw.readBy) ? (raw.readBy as string[]) : [],
          createdAt:
            typeof raw.createdAtMs === 'number'
              ? new Date(raw.createdAtMs).toISOString()
              : new Date().toISOString(),
        });
      }
      onMessages(list);
    },
    () => {
      // Non-fatal if RTDB rules or network are temporarily unavailable
    }
  );
  return unsub;
}

export interface RtdbCallInput {
  callId: string;
  callerId: string;
  callerName: string;
  callerPhone?: string;
  targetName?: string;
  targetPhone?: string;
  participantIds: string[];
  callType: 'audio' | 'video';
  status: CallRecord['status'];
  sourceLanguage: string;
  targetLanguage: string;
  durationSeconds: number;
  offerSdp?: string;
  answerSdp?: string;
}

/**
 * Publishes an active WebRTC call record into Firebase Realtime Database
 * (`rtdb_calls/{callId}` + `rtdb_user_calls/{uid}/{callId}`) for instant call signaling.
 */
export async function publishCallToRtdb(call: RtdbCallInput): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeCallId = sanitizeRtdbKey(call.callId);
  if (!safeCallId) return false;

  const serverTs = rtdbServerTimestamp();
  const participants = Array.from(new Set(call.participantIds.filter(Boolean))).slice(0, 20);
  const payload: Record<string, unknown> = {
    callId: call.callId,
    callerId: call.callerId,
    callerName: call.callerName.slice(0, 100),
    participantIds: participants,
    participantsMap: buildBooleanMap(participants),
    callType: call.callType,
    status: call.status,
    sourceLanguage: call.sourceLanguage.slice(0, 16),
    targetLanguage: call.targetLanguage.slice(0, 16),
    durationSeconds: Math.max(0, Math.floor(call.durationSeconds || 0)),
    createdAtMs: serverTs,
    updatedAtMs: serverTs,
  };
  if (call.callerPhone) payload.callerPhone = call.callerPhone.slice(0, 32);
  if (call.targetName) payload.targetName = call.targetName.slice(0, 100);
  if (call.targetPhone) payload.targetPhone = call.targetPhone.slice(0, 32);
  if (call.offerSdp) payload.offerSdp = call.offerSdp.slice(0, 32000);
  if (call.answerSdp) payload.answerSdp = call.answerSdp.slice(0, 32000);

  try {
    const multiPathUpdates: Record<string, unknown> = {
      [`calls/${safeCallId}`]: payload,
      [`rtdb_calls/${safeCallId}`]: payload,
    };
    for (const pid of participants) {
      const safePid = sanitizeRtdbKey(pid);
      if (safePid) {
        multiPathUpdates[`rtdb_user_calls/${safePid}/${safeCallId}`] = payload;
      }
    }
    await update(ref(rtdb), multiPathUpdates);
    return true;
  } catch {
    return false;
  }
}

/**
 * Updates call status, SDP answer/renegotiation offer, or duration across RTDB signaling nodes.
 * Automatically resolves full participantIds from `rtdb_calls/{callId}` if fewer than 2 UIDs
 * were passed so BOTH caller and receiver always receive state & SDP updates immediately.
 */
export async function updateCallInRtdb(params: {
  callId: string;
  participantIds: string[];
  status: CallRecord['status'];
  durationSeconds?: number;
  answerSdp?: string;
  offerSdp?: string;
  callType?: 'audio' | 'video';
}): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeCallId = sanitizeRtdbKey(params.callId);
  if (!safeCallId) return false;

  let resolvedParticipants = Array.from(
    new Set((params.participantIds || []).filter(Boolean))
  ).slice(0, 20);

  if (resolvedParticipants.length < 2) {
    try {
      const snap = await get(ref(rtdb, `rtdb_calls/${safeCallId}/participantIds`));
      const remoteIds = snap.val();
      if (Array.isArray(remoteIds)) {
        resolvedParticipants = Array.from(
          new Set([...remoteIds.filter((v): v is string => typeof v === 'string' && Boolean(v)), ...resolvedParticipants])
        ).slice(0, 20);
      }
    } catch {
      // Continue with provided participantIds if RTDB lookup is temporarily unavailable
    }
  }

  const patch: Record<string, unknown> = {
    status: params.status,
    durationSeconds: Math.max(0, Math.min(86400, Math.floor(params.durationSeconds || 0))),
    updatedAtMs: rtdbServerTimestamp(),
  };
  if (params.answerSdp) patch.answerSdp = params.answerSdp.slice(0, 32000);
  if (params.offerSdp) patch.offerSdp = params.offerSdp.slice(0, 32000);
  if (params.callType) patch.callType = params.callType;

  try {
    const multiUpdates: Record<string, unknown> = {};
    for (const [field, value] of Object.entries(patch)) {
      multiUpdates[`calls/${safeCallId}/${field}`] = value;
      multiUpdates[`rtdb_calls/${safeCallId}/${field}`] = value;
      for (const pid of resolvedParticipants) {
        const safePid = sanitizeRtdbKey(pid);
        if (safePid) {
          multiUpdates[`rtdb_user_calls/${safePid}/${safeCallId}/${field}`] = value;
        }
      }
    }
    await update(ref(rtdb), multiUpdates);
    return true;
  } catch {
    return false;
  }
}

/**
 * Subscribes to real-time incoming/active calls for `uid` in Firebase Realtime Database.
 */
export function subscribeUserCallsFromRtdb(
  uid: string,
  onCalls: (calls: CallRecord[]) => void
): () => void {
  const safeUid = sanitizeRtdbKey(uid);
  if (!safeUid || !auth.currentUser) return () => {};

  const callsQuery = query(ref(rtdb, `rtdb_user_calls/${safeUid}`), limitToLast(25));
  return onValue(
    callsQuery,
    (snap: DataSnapshot) => {
      const val = snap.val() as Record<string, Record<string, unknown>> | null;
      if (!val || typeof val !== 'object') {
        onCalls([]);
        return;
      }
      const list: CallRecord[] = [];
      for (const raw of Object.values(val)) {
        if (!raw || typeof raw !== 'object' || typeof raw.callId !== 'string') continue;
        list.push({
          callId: raw.callId,
          callerId: String(raw.callerId || ''),
          callerName: String(raw.callerName || 'PK User'),
          callerPhone: typeof raw.callerPhone === 'string' ? raw.callerPhone : undefined,
          targetName: typeof raw.targetName === 'string' ? raw.targetName : undefined,
          targetPhone: typeof raw.targetPhone === 'string' ? raw.targetPhone : undefined,
          participantIds: Array.isArray(raw.participantIds)
            ? (raw.participantIds as string[])
            : Object.keys((raw.participantsMap as Record<string, boolean>) || {}),
          callType: raw.callType === 'video' ? 'video' : 'audio',
          status: (raw.status as CallRecord['status']) || 'ringing',
          sourceLanguage: String(raw.sourceLanguage || 'en'),
          targetLanguage: String(raw.targetLanguage || 'en'),
          durationSeconds: typeof raw.durationSeconds === 'number' ? raw.durationSeconds : 0,
          offerSdp: typeof raw.offerSdp === 'string' ? raw.offerSdp : undefined,
          answerSdp: typeof raw.answerSdp === 'string' ? raw.answerSdp : undefined,
          createdAt:
            typeof raw.createdAtMs === 'number'
              ? new Date(raw.createdAtMs).toISOString()
              : new Date().toISOString(),
          updatedAt:
            typeof raw.updatedAtMs === 'number'
              ? new Date(raw.updatedAtMs).toISOString()
              : undefined,
        });
      }
      onCalls(list);
    },
    () => {
      // Non-fatal fallback to Firestore call_records
    }
  );
}

/**
 * Publishes a WebRTC trickle ICE candidate to Firebase Realtime Database for ultra-fast NAT traversal.
 */
export async function publishIceCandidateToRtdb(
  callId: string,
  senderId: string,
  candidateJson: string
): Promise<boolean> {
  if (!auth.currentUser || !candidateJson) return false;
  const safeCallId = sanitizeRtdbKey(callId);
  if (!safeCallId) return false;
  try {
    const listRef = ref(rtdb, `rtdb_call_candidates/${safeCallId}`);
    await push(listRef, {
      senderId,
      candidate: candidateJson.slice(0, 4096),
      createdAtMs: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Subscribes to remote WebRTC trickle ICE candidates in Firebase Realtime Database.
 */
export function subscribeIceCandidatesFromRtdb(
  callId: string,
  currentUid: string,
  onCandidate: (candidateId: string, candidateJson: string) => void
): () => void {
  const safeCallId = sanitizeRtdbKey(callId);
  if (!safeCallId || !auth.currentUser) return () => {};

  const listRef = ref(rtdb, `rtdb_call_candidates/${safeCallId}`);
  return onChildAdded(
    listRef,
    (snap: DataSnapshot) => {
      const data = snap.val() as { senderId?: string; candidate?: string } | null;
      if (!data || !data.candidate || data.senderId === currentUid) return;
      onCandidate(`rtdb_${snap.key || Date.now()}`, data.candidate);
    },
    () => {
      // Non-fatal fallback to Firestore trickle ICE listener
    }
  );
}

/**
 * Stores a small compressed status image (<= 340 KB data URL) directly in Firebase Realtime
 * Database without requiring Firebase Storage.
 */
export async function saveCompressedStatusImageToRtdb(params: {
  uid: string;
  dataUrl: string;
  mimeType: string;
  expiresAtMs?: number;
}): Promise<{ rtdbPath: string; savedToRtdb: boolean }> {
  const safeUid = sanitizeRtdbKey(params.uid);
  const mediaKey = `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const rtdbPath = `rtdb_status_media/${safeUid}/${mediaKey}`;
  if (!auth.currentUser || auth.currentUser.uid !== params.uid || !isSafeSmallDataUrl(params.dataUrl)) {
    return { rtdbPath: '', savedToRtdb: false };
  }
  const nowMs = Date.now();
  try {
    await set(ref(rtdb, rtdbPath), {
      uid: params.uid,
      mimeType: params.mimeType.slice(0, 64),
      dataUrl: params.dataUrl,
      createdAtMs: nowMs,
      expiresAtMs: params.expiresAtMs || nowMs + STATUS_TTL_MS,
    });
    return { rtdbPath, savedToRtdb: true };
  } catch {
    // Still return cleanly so compressed dataUrl persists in Firestore statuses/{statusId}
    return { rtdbPath: '', savedToRtdb: false };
  }
}

/**
 * Mirrors an active 24h status update (including small compressed image dataUrl) to Realtime Database.
 */
export async function publishStatusToRtdb(status: StatusUpdate): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== status.userId) return false;
  const safeStatusId = sanitizeRtdbKey(status.statusId);
  if (!safeStatusId) return false;

  const nowMs = Date.now();
  const payload: Record<string, unknown> = {
    statusId: status.statusId,
    userId: status.userId,
    authorName: status.authorName.slice(0, 100),
    mediaType: status.mediaType,
    privacyMode: status.privacyMode,
    authorizedViewers: buildBooleanMap(status.authorizedViewerIds || [status.userId]),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + STATUS_TTL_MS,
  };
  if (status.textContent) payload.textContent = status.textContent.slice(0, 700);
  if (status.backgroundColor) payload.backgroundColor = status.backgroundColor.slice(0, 32);
  if (status.caption) payload.caption = status.caption.slice(0, 500);
  if (status.mediaMimeType) payload.mediaMimeType = status.mediaMimeType.slice(0, 64);
  if (status.storagePath) payload.storagePath = status.storagePath.slice(0, 256);
  if (status.mediaUrl && status.mediaUrl.length <= RTDB_MAX_DATA_URL_CHARS) {
    payload.mediaUrl = status.mediaUrl;
  }

  try {
    await set(ref(rtdb, `rtdb_statuses/${safeStatusId}`), payload);
    return true;
  } catch {
    return false;
  }
}

export async function deleteStatusMediaFromRtdb(rtdbPath?: string): Promise<void> {
  if (!rtdbPath || !rtdbPath.startsWith('rtdb_status_media/') || !auth.currentUser) return;
  try {
    await remove(ref(rtdb, rtdbPath));
  } catch {
    // Best-effort cleanup
  }
}

export async function deleteStatusFromRtdb(statusId: string, rtdbMediaPath?: string): Promise<void> {
  if (!auth.currentUser) return;
  const safeStatusId = sanitizeRtdbKey(statusId);
  const ops: Promise<unknown>[] = [];
  if (safeStatusId) {
    ops.push(remove(ref(rtdb, `rtdb_statuses/${safeStatusId}`)).catch(() => {}));
  }
  if (rtdbMediaPath && rtdbMediaPath.startsWith('rtdb_status_media/')) {
    ops.push(remove(ref(rtdb, rtdbMediaPath)).catch(() => {}));
  }
  await Promise.allSettled(ops);
}

/**
 * Stores a small compressed profile avatar or cover photo in Firebase Realtime Database
 * without requiring Firebase Storage.
 */
export async function saveCompressedProfilePhotoToRtdb(params: {
  uid: string;
  kind: 'avatar' | 'cover';
  dataUrl: string;
}): Promise<{ rtdbPath: string; savedToRtdb: boolean }> {
  const safeUid = sanitizeRtdbKey(params.uid);
  const rtdbPath = `rtdb_profile_media/${safeUid}/${params.kind}`;
  if (!auth.currentUser || auth.currentUser.uid !== params.uid || !isSafeSmallDataUrl(params.dataUrl)) {
    return { rtdbPath: '', savedToRtdb: false };
  }
  try {
    await set(ref(rtdb, rtdbPath), {
      uid: params.uid,
      kind: params.kind,
      dataUrl: params.dataUrl,
      updatedAtMs: Date.now(),
    });
    return { rtdbPath, savedToRtdb: true };
  } catch {
    return { rtdbPath: '', savedToRtdb: false };
  }
}

export async function deleteProfilePhotoFromRtdb(
  uid: string,
  kind: 'avatar' | 'cover'
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const safeUid = sanitizeRtdbKey(uid);
  if (!safeUid) return;
  try {
    await remove(ref(rtdb, `rtdb_profile_media/${safeUid}/${kind}`));
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Stores a small compressed chat attachment or voice note (<= 340 KB encoded) in RTDB
 * without requiring Firebase Storage.
 */
export async function saveSmallChatMediaToRtdb(params: {
  uid: string;
  kind: 'vid' | 'aud' | 'doc' | 'img';
  dataUrl: string;
  mimeType: string;
  fileName: string;
}): Promise<{ rtdbPath: string; savedToRtdb: boolean }> {
  const safeUid = sanitizeRtdbKey(params.uid);
  const key = `${params.kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const rtdbPath = `rtdb_chat_media/${safeUid}/${key}`;
  if (!auth.currentUser || auth.currentUser.uid !== params.uid || !isSafeSmallDataUrl(params.dataUrl)) {
    return { rtdbPath: '', savedToRtdb: false };
  }
  try {
    await set(ref(rtdb, rtdbPath), {
      uid: params.uid,
      kind: params.kind,
      fileName: params.fileName.slice(0, 200),
      mimeType: params.mimeType.slice(0, 64),
      dataUrl: params.dataUrl,
      createdAtMs: Date.now(),
    });
    return { rtdbPath, savedToRtdb: true };
  } catch {
    return { rtdbPath: '', savedToRtdb: false };
  }
}

/**
 * Publishes real-time typing indicator for a chat room via Firebase Realtime Database (`rtdb_typing/{chatId}/{uid}`).
 */
export async function setChatTypingInRtdb(
  chatId: string,
  uid: string,
  isTyping: boolean
): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const safeChatId = sanitizeRtdbKey(chatId);
  const safeUid = sanitizeRtdbKey(uid);
  if (!safeChatId || !safeUid) return;
  const typingRef = ref(rtdb, `rtdb_typing/${safeChatId}/${safeUid}`);
  try {
    if (isTyping) {
      await onDisconnect(typingRef).remove().catch(() => {});
      await set(typingRef, {
        uid,
        typing: true,
        updatedAtMs: Date.now(),
      });
    } else {
      await remove(typingRef);
    }
  } catch {
    // Non-fatal fallback
  }
}

/**
 * Subscribes to live typing state for other participants in a chat via Firebase Realtime Database.
 */
export function subscribeChatTypingFromRtdb(
  chatId: string,
  currentUid: string,
  onTypingChange: (isOtherTyping: boolean) => void
): () => void {
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId || !auth.currentUser) return () => {};
  const chatTypingRef = ref(rtdb, `rtdb_typing/${safeChatId}`);
  return onValue(
    chatTypingRef,
    (snap: DataSnapshot) => {
      const val = snap.val() as Record<string, { uid?: string; typing?: boolean; updatedAtMs?: number }> | null;
      if (!val || typeof val !== 'object') {
        onTypingChange(false);
        return;
      }
      const now = Date.now();
      const otherTyping = Object.values(val).some(
        (entry) =>
          entry &&
          entry.typing === true &&
          entry.uid !== currentUid &&
          (!entry.updatedAtMs || now - entry.updatedAtMs < 15000)
      );
      onTypingChange(otherTyping);
    },
    () => {
      onTypingChange(false);
    }
  );
}

/**
 * Tracks live online/last-seen presence via Firebase Realtime Database (`rtdb_presence/{uid}`).
 */
export async function setUserOnlinePresenceInRtdb(uid: string, online: boolean): Promise<void> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  const safeUid = sanitizeRtdbKey(uid);
  if (!safeUid) return;
  const presenceRef = ref(rtdb, `rtdb_presence/${safeUid}`);
  try {
    if (online) {
      await onDisconnect(presenceRef)
        .set({ online: false, lastSeenMs: Date.now() })
        .catch(() => {});
    }
    await set(presenceRef, {
      online,
      lastSeenMs: Date.now(),
    });
  } catch {
    // Non-fatal presence update
  }
}

export function subscribeUserPresenceFromRtdb(
  uid: string,
  onPresence: (state: { online: boolean; lastSeenMs: number | null }) => void
): () => void {
  const safeUid = sanitizeRtdbKey(uid);
  if (!safeUid || !auth.currentUser) return () => {};
  const presenceRef = ref(rtdb, `rtdb_presence/${safeUid}`);
  return onValue(
    presenceRef,
    (snap: DataSnapshot) => {
      const val = snap.val() as { online?: boolean; lastSeenMs?: number } | null;
      if (!val || typeof val !== 'object') {
        onPresence({ online: false, lastSeenMs: null });
        return;
      }
      onPresence({
        online: Boolean(val.online),
        lastSeenMs: typeof val.lastSeenMs === 'number' ? val.lastSeenMs : null,
      });
    },
    () => {
      // Non-fatal fallback
    }
  );
}

/**
 * Shared Chat Theme synced in real time to BOTH users via Firebase Realtime Database (`rtdb_chat_themes/{chatId}`).
 */
export interface RtdbSharedChatTheme {
  id: string;
  label: string;
  kind: 'preset' | 'photo';
  backgroundCss: string;
  photoDataUrl?: string;
  setByUid: string;
  setByName: string;
  updatedAtMs: number;
}

export async function setSharedChatThemeInRtdb(
  chatId: string,
  theme: Omit<RtdbSharedChatTheme, 'updatedAtMs'>
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId) return false;
  if (theme.photoDataUrl && theme.photoDataUrl.length > RTDB_MAX_DATA_URL_CHARS) {
    return false;
  }
  const payload: Record<string, unknown> = {
    id: theme.id.slice(0, 64),
    label: theme.label.slice(0, 80),
    kind: theme.kind === 'photo' ? 'photo' : 'preset',
    backgroundCss: theme.backgroundCss.slice(0, 300),
    setByUid: theme.setByUid,
    setByName: theme.setByName.slice(0, 80),
    updatedAtMs: Date.now(),
  };
  if (theme.photoDataUrl) {
    payload.photoDataUrl = theme.photoDataUrl;
  }
  try {
    await set(ref(rtdb, `rtdb_chat_themes/${safeChatId}`), payload);
    return true;
  } catch {
    return false;
  }
}

export function subscribeSharedChatThemeFromRtdb(
  chatId: string,
  onTheme: (theme: RtdbSharedChatTheme | null) => void
): () => void {
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId || !auth.currentUser) return () => {};
  return onValue(
    ref(rtdb, `rtdb_chat_themes/${safeChatId}`),
    (snap: DataSnapshot) => {
      const val = snap.val() as Partial<RtdbSharedChatTheme> | null;
      if (!val || typeof val !== 'object' || !val.id) {
        onTheme(null);
        return;
      }
      onTheme({
        id: String(val.id),
        label: String(val.label || 'Shared Theme'),
        kind: val.kind === 'photo' ? 'photo' : 'preset',
        backgroundCss: String(val.backgroundCss || ''),
        photoDataUrl: typeof val.photoDataUrl === 'string' ? val.photoDataUrl : undefined,
        setByUid: String(val.setByUid || ''),
        setByName: String(val.setByName || 'Member'),
        updatedAtMs: typeof val.updatedAtMs === 'number' ? val.updatedAtMs : Date.now(),
      });
    },
    () => {
      // Non-fatal fallback
    }
  );
}

/**
 * Per-message real-time metadata: Emoji Reactions, Edited Text, Delete for Everyone, Poll Votes (`rtdb_message_meta/{chatId}/{messageId}`).
 */
export interface RtdbMessageMeta {
  reactions?: Record<string, string>; // sanitizedUid -> emoji
  editedText?: string;
  editedAtMs?: number;
  deletedForEveryone?: boolean;
  pollVotes?: Record<string, number>; // sanitizedUid -> optionIndex
}

export function subscribeChatMessageMetaFromRtdb(
  chatId: string,
  onMetaMap: (map: Record<string, RtdbMessageMeta>) => void
): () => void {
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId || !auth.currentUser) return () => {};
  return onValue(
    ref(rtdb, `rtdb_message_meta/${safeChatId}`),
    (snap: DataSnapshot) => {
      const val = snap.val() as Record<string, RtdbMessageMeta> | null;
      onMetaMap(val && typeof val === 'object' ? val : {});
    },
    () => {
      // Non-fatal fallback
    }
  );
}

export async function toggleMessageReactionInRtdb(
  chatId: string,
  messageId: string,
  uid: string,
  emoji: string | null
): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  const safeMsgId = sanitizeRtdbKey(messageId);
  const safeUid = sanitizeRtdbKey(uid);
  if (!safeChatId || !safeMsgId || !safeUid) return false;
  const reactRef = ref(rtdb, `rtdb_message_meta/${safeChatId}/${safeMsgId}/reactions/${safeUid}`);
  try {
    if (!emoji) {
      await remove(reactRef);
    } else {
      await set(reactRef, emoji.slice(0, 16));
    }
    return true;
  } catch {
    return false;
  }
}

export async function editMessageInRtdb(
  chatId: string,
  messageId: string,
  editedText: string
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  const safeMsgId = sanitizeRtdbKey(messageId);
  if (!safeChatId || !safeMsgId || !editedText.trim()) return false;
  try {
    await update(ref(rtdb, `rtdb_message_meta/${safeChatId}/${safeMsgId}`), {
      editedText: editedText.trim().slice(0, 4000),
      editedAtMs: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteMessageForEveryoneInRtdb(
  chatId: string,
  messageId: string
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  const safeMsgId = sanitizeRtdbKey(messageId);
  if (!safeChatId || !safeMsgId) return false;
  try {
    await update(ref(rtdb, `rtdb_message_meta/${safeChatId}/${safeMsgId}`), {
      deletedForEveryone: true,
      editedAtMs: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function votePollInRtdb(
  chatId: string,
  messageId: string,
  uid: string,
  optionIndex: number
): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== uid) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  const safeMsgId = sanitizeRtdbKey(messageId);
  const safeUid = sanitizeRtdbKey(uid);
  if (!safeChatId || !safeMsgId || !safeUid) return false;
  try {
    await set(
      ref(rtdb, `rtdb_message_meta/${safeChatId}/${safeMsgId}/pollVotes/${safeUid}`),
      Math.max(0, Math.floor(optionIndex))
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Per-chat shared settings: Pinned Message & Disappearing Messages Timer (`rtdb_chat_settings/{chatId}`).
 */
export type DisappearingTimerOption = 'off' | '24h' | '7d' | '90d';

export interface RtdbChatSettings {
  pinnedMessageId?: string;
  pinnedMessageText?: string;
  pinnedByName?: string;
  disappearingTimer?: DisappearingTimerOption;
  updatedAtMs?: number;
}

export function subscribeChatSettingsFromRtdb(
  chatId: string,
  onSettings: (settings: RtdbChatSettings) => void
): () => void {
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId || !auth.currentUser) return () => {};
  return onValue(
    ref(rtdb, `rtdb_chat_settings/${safeChatId}`),
    (snap: DataSnapshot) => {
      const val = snap.val() as RtdbChatSettings | null;
      onSettings(val && typeof val === 'object' ? val : {});
    },
    () => {
      // Non-fatal fallback
    }
  );
}

export async function setChatPinnedMessageInRtdb(
  chatId: string,
  pin: { messageId: string; text: string; byName: string } | null
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId) return false;
  try {
    await update(ref(rtdb, `rtdb_chat_settings/${safeChatId}`), {
      pinnedMessageId: pin ? pin.messageId : null,
      pinnedMessageText: pin ? pin.text.slice(0, 240) : null,
      pinnedByName: pin ? pin.byName.slice(0, 80) : null,
      updatedAtMs: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function setChatDisappearingTimerInRtdb(
  chatId: string,
  timer: DisappearingTimerOption
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId) return false;
  try {
    await update(ref(rtdb, `rtdb_chat_settings/${safeChatId}`), {
      disappearingTimer: timer,
      updatedAtMs: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Full-Screen Emoji Effect & Soundmoji live broadcast to BOTH users (`rtdb_chat_effects/{chatId}`).
 */
export interface RtdbChatEffectEvent {
  effectId: string;
  effectType: 'rain' | 'night' | 'hearts' | 'confetti' | 'sparks' | 'weather';
  emoji: string;
  soundmojiId?: string;
  senderUid: string;
  createdAtMs: number;
}

export async function triggerChatEffectInRtdb(
  chatId: string,
  payload: Omit<RtdbChatEffectEvent, 'effectId' | 'createdAtMs'>
): Promise<boolean> {
  if (!auth.currentUser) return false;
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId) return false;
  try {
    const effectId = `ef_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    await set(ref(rtdb, `rtdb_chat_effects/${safeChatId}`), {
      effectId,
      effectType: payload.effectType,
      emoji: payload.emoji.slice(0, 16),
      soundmojiId: payload.soundmojiId || null,
      senderUid: payload.senderUid,
      createdAtMs: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export function subscribeChatEffectsFromRtdb(
  chatId: string,
  onEffect: (ev: RtdbChatEffectEvent) => void
): () => void {
  const safeChatId = sanitizeRtdbKey(chatId);
  if (!safeChatId || !auth.currentUser) return () => {};
  const mountedAt = Date.now();
  return onValue(
    ref(rtdb, `rtdb_chat_effects/${safeChatId}`),
    (snap: DataSnapshot) => {
      const val = snap.val() as Partial<RtdbChatEffectEvent> | null;
      if (!val || !val.effectId || !val.effectType || typeof val.createdAtMs !== 'number') return;
      if (val.createdAtMs < mountedAt - 4000) return;
      onEffect({
        effectId: val.effectId,
        effectType: val.effectType,
        emoji: String(val.emoji || '✨'),
        soundmojiId: typeof val.soundmojiId === 'string' ? val.soundmojiId : undefined,
        senderUid: String(val.senderUid || ''),
        createdAtMs: val.createdAtMs,
      });
    },
    () => {
      // Non-fatal fallback
    }
  );
}

/**
 * Mirrors scheduled birthday wishes & scheduled statuses into RTDB (`rtdb_scheduled_items/{uid}/{itemId}`)
 * alongside Firestore `scheduled_posts` so offline auto-delivery works seamlessly.
 */
export async function saveScheduledItemToRtdb(params: {
  uid: string;
  itemId: string;
  postType: 'chat_wish' | 'status';
  chatId?: string;
  message: string;
  emojiKey: string;
  scheduledAtMs: number;
}): Promise<boolean> {
  if (!auth.currentUser || auth.currentUser.uid !== params.uid) return false;
  const safeUid = sanitizeRtdbKey(params.uid);
  const safeId = sanitizeRtdbKey(params.itemId);
  if (!safeUid || !safeId) return false;
  try {
    await set(ref(rtdb, `rtdb_scheduled_items/${safeUid}/${safeId}`), {
      itemId: params.itemId,
      uid: params.uid,
      postType: params.postType,
      chatId: params.chatId || '',
      message: params.message.slice(0, 1000),
      emojiKey: params.emojiKey.slice(0, 16),
      scheduledAtMs: params.scheduledAtMs,
      status: 'pending',
      createdAtMs: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}
