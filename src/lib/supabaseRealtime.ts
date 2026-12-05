import type { RealtimeChannel } from '@supabase/supabase-js';
import type { CallRecord, ChatMessage, PhoneDirectoryEntry } from '../types/pkchat';
import { getSupabaseClient, VOICE_MESSAGES_BUCKET } from './supabaseClient';
import { sanitizeLocalPhoneNumber } from './pkLocalProfile';

export type SupabaseCallSignalEvent =
  | 'incoming-call'
  | 'call-accepted'
  | 'call-declined'
  | 'call-ended'
  | 'webrtc-offer'
  | 'webrtc-answer'
  | 'ice-candidate';

export interface SupabaseCallSignalPayload {
  callId: string;
  senderId: string;
  callerId?: string;
  callerName?: string;
  callerPhone?: string;
  targetName?: string;
  targetPhone?: string;
  participantIds?: string[];
  callType?: 'audio' | 'video';
  sourceLanguage?: string;
  targetLanguage?: string;
  durationSeconds?: number;
  offerSdp?: string;
  answerSdp?: string;
  candidate?: string;
  sentAtIso?: string;
}

export interface SupabaseUserPhoneProfile {
  uid: string;
  phoneNumber: string;
  fullName: string;
  country: string;
  dialCode: string;
  preferredLanguage: string;
  preferredLanguageName: string;
  discoverable: boolean;
  updatedAtIso: string;
}

interface SupabaseMessageRow {
  message_id?: string;
  id?: string;
  chat_id?: string;
  chat_type?: string;
  participant_ids?: string[] | null;
  sender_id?: string;
  sender_name?: string;
  sender_language?: string;
  message_type?: string;
  original_text?: string;
  media_url?: string | null;
  media_name?: string | null;
  media_mime_type?: string | null;
  reply_to_id?: string | null;
  reply_to_text?: string | null;
  delivered_to?: string[] | null;
  read_by?: string[] | null;
  created_at?: string;
}

const MAX_VOICE_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_VOICE_MIME_TYPES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
]);

export function sanitizeSupabaseChannelKey(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 96);
}

export function isValidHttpsMediaUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function normalizeAudioMimeType(raw?: string): string {
  const base = String(raw || 'audio/webm')
    .split(';')[0]
    .trim()
    .toLowerCase();
  return ALLOWED_VOICE_MIME_TYPES.has(base) ? base : 'audio/webm';
}

function audioExtensionForMime(mime: string): string {
  if (mime === 'audio/ogg') return 'ogg';
  if (mime === 'audio/mp4' || mime === 'audio/aac') return 'm4a';
  if (mime === 'audio/mpeg') return 'mp3';
  if (mime === 'audio/wav') return 'wav';
  return 'webm';
}

/**
 * Syncs the user's phone number and basic profile to Supabase `user_profiles` table
 * (silently falling back to localStorage when offline or before table creation).
 */
export async function savePhoneProfileToSupabase(
  profile: SupabaseUserPhoneProfile
): Promise<{ synced: boolean }> {
  const cleanPhone = sanitizeLocalPhoneNumber(profile.phoneNumber);
  const safeUid = sanitizeSupabaseChannelKey(profile.uid);
  if (!safeUid || !cleanPhone) return { synced: false };

  const row = {
    uid: safeUid,
    phone_number: cleanPhone,
    full_name: String(profile.fullName || 'PK Chat User').trim().slice(0, 100),
    country: String(profile.country || 'Sri Lanka').trim().slice(0, 80),
    dial_code: String(profile.dialCode || '+94').trim().slice(0, 12),
    preferred_language: String(profile.preferredLanguage || 'en').trim().slice(0, 16),
    preferred_language_name: String(profile.preferredLanguageName || 'English').trim().slice(0, 64),
    discoverable: Boolean(profile.discoverable),
    updated_at: profile.updatedAtIso || new Date().toISOString(),
  };

  try {
    const client = getSupabaseClient();
    const { error } = await client
      .from('user_profiles')
      .upsert(row, { onConflict: 'uid' });
    return { synced: !error };
  } catch {
    return { synced: false };
  }
}

/**
 * Fetches a previously saved phone profile from Supabase `user_profiles` if present.
 */
export async function fetchPhoneProfileFromSupabase(
  uid: string
): Promise<SupabaseUserPhoneProfile | null> {
  const safeUid = sanitizeSupabaseChannelKey(uid);
  if (!safeUid) return null;
  try {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('user_profiles')
      .select('uid,phone_number,full_name,country,dial_code,preferred_language,preferred_language_name,discoverable,updated_at')
      .eq('uid', safeUid)
      .maybeSingle();
    if (error || !data || typeof data.phone_number !== 'string') return null;
    const cleanPhone = sanitizeLocalPhoneNumber(data.phone_number);
    if (!cleanPhone) return null;
    return {
      uid: safeUid,
      phoneNumber: cleanPhone,
      fullName: String(data.full_name || 'PK Chat User').slice(0, 100),
      country: String(data.country || 'Sri Lanka').slice(0, 80),
      dialCode: String(data.dial_code || '+94').slice(0, 12),
      preferredLanguage: String(data.preferred_language || 'en').slice(0, 16),
      preferredLanguageName: String(data.preferred_language_name || 'English').slice(0, 64),
      discoverable: data.discoverable !== false,
      updatedAtIso: String(data.updated_at || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

export async function lookupPhoneProfileInSupabase(
  phoneRaw: string
): Promise<PhoneDirectoryEntry | null> {
  const cleanPhone = sanitizeLocalPhoneNumber(phoneRaw);
  if (!cleanPhone) return null;
  try {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('user_profiles')
      .select('uid,phone_number,full_name,country,preferred_language,preferred_language_name,discoverable')
      .eq('phone_number', cleanPhone)
      .eq('discoverable', true)
      .maybeSingle();
    if (error || !data || !data.uid) return null;
    return {
      phoneHash: sanitizeSupabaseChannelKey(cleanPhone),
      userId: String(data.uid),
      fullName: String(data.full_name || 'PK Chat User').slice(0, 100),
      country: String(data.country || 'Sri Lanka').slice(0, 80),
      preferredLanguage: String(data.preferred_language || 'en').slice(0, 16),
      preferredLanguageName: String(data.preferred_language_name || 'English').slice(0, 64),
      discoverable: true,
    };
  } catch {
    return null;
  }
}

function mapSupabaseRowToChatMessage(row: SupabaseMessageRow): ChatMessage | null {
  const messageId = String(row.message_id || row.id || '').trim();
  const chatId = String(row.chat_id || '').trim();
  const senderId = String(row.sender_id || '').trim();
  if (!messageId || !chatId || !senderId) return null;

  const validMessageTypes = new Set<ChatMessage['messageType']>([
    'text',
    'voice',
    'image',
    'video',
    'document',
    'sticker',
  ]);
  const rawType = String(row.message_type || 'text') as ChatMessage['messageType'];
  const messageType = validMessageTypes.has(rawType) ? rawType : 'text';
  const safeMediaUrl = isValidHttpsMediaUrl(row.media_url) ? row.media_url!.trim() : undefined;

  return {
    messageId,
    chatId,
    chatType: row.chat_type === 'group' ? 'group' : 'direct',
    participantIds: Array.isArray(row.participant_ids)
      ? row.participant_ids.filter((id): id is string => typeof id === 'string').slice(0, 100)
      : [senderId],
    senderId,
    senderName: String(row.sender_name || 'PK User').slice(0, 100),
    senderLanguage: String(row.sender_language || 'en').slice(0, 16),
    messageType,
    originalText: String(row.original_text || '').slice(0, 10000),
    e2eeEnabled: false,
    mediaName: row.media_name ? String(row.media_name).slice(0, 255) : undefined,
    mediaMimeType: row.media_mime_type ? String(row.media_mime_type).slice(0, 100) : undefined,
    mediaPreviewData: safeMediaUrl,
    replyToId: row.reply_to_id ? String(row.reply_to_id).slice(0, 128) : undefined,
    replyToText: row.reply_to_text ? String(row.reply_to_text).slice(0, 300) : undefined,
    deliveredTo: Array.isArray(row.delivered_to)
      ? row.delivered_to.filter((id): id is string => typeof id === 'string').slice(0, 100)
      : [senderId],
    readBy: Array.isArray(row.read_by)
      ? row.read_by.filter((id): id is string => typeof id === 'string').slice(0, 100)
      : [senderId],
    deleted: false,
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export async function uploadVoiceMessageToSupabase(params: {
  uid: string;
  chatId: string;
  blob: Blob;
  mimeType?: string;
}): Promise<{ publicUrl: string; storagePath: string } | null> {
  if (!params.blob || params.blob.size === 0 || params.blob.size > MAX_VOICE_UPLOAD_BYTES) {
    return null;
  }

  const safeUid = sanitizeSupabaseChannelKey(params.uid);
  const safeChat = sanitizeSupabaseChannelKey(params.chatId);
  if (!safeUid || !safeChat) return null;

  const contentType = normalizeAudioMimeType(params.mimeType || params.blob.type);
  const ext = audioExtensionForMime(contentType);
  const fileToken = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const storagePath = `${safeChat}/${safeUid}/${fileToken}.${ext}`;

  try {
    const client = getSupabaseClient();
    const { error } = await client.storage
      .from(VOICE_MESSAGES_BUCKET)
      .upload(storagePath, params.blob, {
        contentType,
        cacheControl: '3600',
        upsert: false,
      });

    if (error) return null;

    const { data } = client.storage.from(VOICE_MESSAGES_BUCKET).getPublicUrl(storagePath);
    if (!data?.publicUrl || !isValidHttpsMediaUrl(data.publicUrl)) {
      return null;
    }

    return {
      publicUrl: data.publicUrl,
      storagePath,
    };
  } catch {
    return null;
  }
}

const activeBroadcastChannels = new Map<string, Promise<RealtimeChannel | null>>();

function getOrJoinBroadcastChannel(channelName: string): Promise<RealtimeChannel | null> {
  const existing = activeBroadcastChannels.get(channelName);
  if (existing) return existing;

  const promise = new Promise<RealtimeChannel | null>((resolve) => {
    try {
      const client = getSupabaseClient();
      const ch = client.channel(channelName, {
        config: {
          broadcast: { self: false, ack: false },
        },
      });
      let settled = false;
      const timer = globalThis.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(ch);
        }
      }, 1500);
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED' && !settled) {
          settled = true;
          globalThis.clearTimeout(timer);
          resolve(ch);
        } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !settled) {
          settled = true;
          globalThis.clearTimeout(timer);
          activeBroadcastChannels.delete(channelName);
          resolve(null);
        }
      });
    } catch {
      activeBroadcastChannels.delete(channelName);
      resolve(null);
    }
  });

  activeBroadcastChannels.set(channelName, promise);
  return promise;
}

export async function publishMessageToSupabase(msg: {
  messageId: string;
  chatId: string;
  chatType: 'direct' | 'group';
  participantIds: string[];
  senderId: string;
  senderName: string;
  senderLanguage: string;
  messageType: ChatMessage['messageType'];
  originalText: string;
  mediaName?: string;
  mediaMimeType?: string;
  mediaUrl?: string;
  replyToId?: string;
  replyToText?: string;
}): Promise<boolean> {
  const safeChatId = sanitizeSupabaseChannelKey(msg.chatId);
  if (!safeChatId || !msg.messageId || !msg.senderId) return false;

  const createdAt = new Date().toISOString();
  const safeMediaUrl = isValidHttpsMediaUrl(msg.mediaUrl) ? msg.mediaUrl!.trim() : null;
  const rowPayload: SupabaseMessageRow = {
    message_id: msg.messageId.slice(0, 128),
    chat_id: msg.chatId.slice(0, 128),
    chat_type: msg.chatType === 'group' ? 'group' : 'direct',
    participant_ids: msg.participantIds.filter(Boolean).slice(0, 100),
    sender_id: msg.senderId.slice(0, 128),
    sender_name: msg.senderName.slice(0, 100),
    sender_language: msg.senderLanguage.slice(0, 16),
    message_type: msg.messageType || 'text',
    original_text: msg.originalText.slice(0, 10000),
    media_url: safeMediaUrl,
    media_name: msg.mediaName ? msg.mediaName.slice(0, 255) : null,
    media_mime_type: msg.mediaMimeType ? msg.mediaMimeType.slice(0, 100) : null,
    reply_to_id: msg.replyToId ? msg.replyToId.slice(0, 128) : null,
    reply_to_text: msg.replyToText ? msg.replyToText.slice(0, 300) : null,
    delivered_to: [msg.senderId],
    read_by: [msg.senderId],
    created_at: createdAt,
  };

  let broadcastOk = false;
  try {
    const ch = await getOrJoinBroadcastChannel(`pkchat:chat:${safeChatId}`);
    if (ch) {
      await ch.send({
        type: 'broadcast',
        event: 'new-message',
        payload: rowPayload,
      });
      broadcastOk = true;
    }
  } catch {
    // Non-fatal
  }

  let dbOk = false;
  try {
    const client = getSupabaseClient();
    const { error } = await client.from('messages').insert(rowPayload);
    if (!error) dbOk = true;
  } catch {
    // Non-fatal
  }

  return dbOk || broadcastOk;
}

export async function fetchChatMessagesFromSupabase(
  chatId: string,
  limitCount = 60
): Promise<ChatMessage[]> {
  const cleanChatId = String(chatId || '').trim();
  if (!cleanChatId) return [];
  try {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('messages')
      .select('*')
      .eq('chat_id', cleanChatId)
      .order('created_at', { ascending: true })
      .limit(Math.max(1, Math.min(200, limitCount)));
    if (error || !Array.isArray(data)) return [];
    return data
      .map((row) => mapSupabaseRowToChatMessage(row as SupabaseMessageRow))
      .filter((m): m is ChatMessage => m !== null);
  } catch {
    return [];
  }
}

export function subscribeChatMessagesFromSupabase(
  chatId: string,
  onMessage: (message: ChatMessage) => void
): () => void {
  const safeChatId = sanitizeSupabaseChannelKey(chatId);
  if (!safeChatId) return () => {};

  const safeFilterChatId = String(chatId || '').trim().replace(/[^a-zA-Z0-9_:@.-]/g, '');
  const sharedTopic = `pkchat:chat:${safeChatId}`;
  const client = getSupabaseClient();
  const channel = client
    .channel(`${sharedTopic}:sub_${Math.random().toString(36).slice(2, 7)}`, {
      config: { broadcast: { self: false } },
    })
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `chat_id=eq.${safeFilterChatId}`,
      },
      (payload) => {
        const mapped = mapSupabaseRowToChatMessage((payload.new || {}) as SupabaseMessageRow);
        if (mapped) onMessage(mapped);
      }
    )
    .on('broadcast', { event: 'new-message' }, (payload) => {
      const mapped = mapSupabaseRowToChatMessage((payload.payload || {}) as SupabaseMessageRow);
      if (mapped && mapped.chatId === chatId) onMessage(mapped);
    })
    .subscribe();

  const broadcastRoom = client
    .channel(sharedTopic, {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'new-message' }, (payload) => {
      const mapped = mapSupabaseRowToChatMessage((payload.payload || {}) as SupabaseMessageRow);
      if (mapped && mapped.chatId === chatId) onMessage(mapped);
    })
    .subscribe();

  return () => {
    activeBroadcastChannels.delete(sharedTopic);
    try {
      void client.removeChannel(channel);
    } catch {
      // ignore cleanup errors
    }
    try {
      void client.removeChannel(broadcastRoom);
    } catch {
      // ignore cleanup errors
    }
  };
}

export async function broadcastSupabaseCallSignal(
  channelTopic: string,
  event: SupabaseCallSignalEvent,
  payload: SupabaseCallSignalPayload
): Promise<boolean> {
  const safeTopic = String(channelTopic || '').trim();
  if (!safeTopic || !payload.callId || !payload.senderId) return false;

  const cleanPayload: SupabaseCallSignalPayload = {
    callId: payload.callId.slice(0, 128),
    senderId: payload.senderId.slice(0, 128),
    ...(payload.callerId ? { callerId: payload.callerId.slice(0, 128) } : {}),
    ...(payload.callerName ? { callerName: payload.callerName.slice(0, 100) } : {}),
    ...(payload.callerPhone ? { callerPhone: payload.callerPhone.slice(0, 32) } : {}),
    ...(payload.targetName ? { targetName: payload.targetName.slice(0, 100) } : {}),
    ...(payload.targetPhone ? { targetPhone: payload.targetPhone.slice(0, 32) } : {}),
    ...(Array.isArray(payload.participantIds)
      ? { participantIds: payload.participantIds.filter(Boolean).slice(0, 20) }
      : {}),
    ...(payload.callType === 'audio' || payload.callType === 'video'
      ? { callType: payload.callType }
      : {}),
    ...(payload.sourceLanguage ? { sourceLanguage: payload.sourceLanguage.slice(0, 16) } : {}),
    ...(payload.targetLanguage ? { targetLanguage: payload.targetLanguage.slice(0, 16) } : {}),
    ...(typeof payload.durationSeconds === 'number'
      ? { durationSeconds: Math.max(0, Math.min(86400, Math.floor(payload.durationSeconds))) }
      : {}),
    ...(typeof payload.offerSdp === 'string' && payload.offerSdp.length > 0
      ? { offerSdp: payload.offerSdp.slice(0, 32000) }
      : {}),
    ...(typeof payload.answerSdp === 'string' && payload.answerSdp.length > 0
      ? { answerSdp: payload.answerSdp.slice(0, 32000) }
      : {}),
    ...(typeof payload.candidate === 'string' && payload.candidate.length > 0
      ? { candidate: payload.candidate.slice(0, 4096) }
      : {}),
    sentAtIso: new Date().toISOString(),
  };

  try {
    const ch = await getOrJoinBroadcastChannel(safeTopic);
    if (!ch) return false;
    await ch.send({
      type: 'broadcast',
      event,
      payload: cleanPayload,
    });
    return true;
  } catch {
    return false;
  }
}

export function buildUserCallSignalTopic(uid: string): string {
  return `pkchat:calls:${sanitizeSupabaseChannelKey(uid)}`;
}

export function buildActiveCallSignalTopic(callId: string): string {
  return `pkchat:call:${sanitizeSupabaseChannelKey(callId)}`;
}

const ALL_CALL_SIGNAL_EVENTS: readonly SupabaseCallSignalEvent[] = [
  'incoming-call',
  'call-accepted',
  'call-declined',
  'call-ended',
  'webrtc-offer',
  'webrtc-answer',
  'ice-candidate',
] as const;

export function mapSupabaseSignalToCallRecord(
  event: SupabaseCallSignalEvent,
  payload: SupabaseCallSignalPayload,
  recipientUid: string
): CallRecord | null {
  if (!payload?.callId || !payload?.senderId) return null;
  if (event === 'ice-candidate') return null;

  let status: CallRecord['status'] = 'ringing';
  if (event === 'call-accepted' || event === 'webrtc-answer') {
    status = 'active';
  } else if (event === 'call-declined' || event === 'call-ended') {
    status = 'ended';
  }

  const participants = Array.from(
    new Set([
      ...(Array.isArray(payload.participantIds) ? payload.participantIds : []),
      payload.callerId || payload.senderId,
      recipientUid,
    ].filter(Boolean))
  ).slice(0, 20);

  const nowIso = payload.sentAtIso || new Date().toISOString();
  return {
    callId: payload.callId,
    callerId: payload.callerId || payload.senderId,
    callerName: payload.callerName || 'PK Chat Caller',
    ...(payload.callerPhone ? { callerPhone: payload.callerPhone } : {}),
    ...(payload.targetName ? { targetName: payload.targetName } : {}),
    ...(payload.targetPhone ? { targetPhone: payload.targetPhone } : {}),
    participantIds: participants,
    callType: payload.callType === 'video' ? 'video' : 'audio',
    status,
    sourceLanguage: payload.sourceLanguage || 'en',
    targetLanguage: payload.targetLanguage || 'en',
    durationSeconds: payload.durationSeconds || 0,
    ...(payload.offerSdp ? { offerSdp: payload.offerSdp } : {}),
    ...(payload.answerSdp ? { answerSdp: payload.answerSdp } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function subscribeUserCallSignalsFromSupabase(
  uid: string,
  onSignal: (event: SupabaseCallSignalEvent, payload: SupabaseCallSignalPayload, record: CallRecord | null) => void
): () => void {
  const safeUid = sanitizeSupabaseChannelKey(uid);
  if (!safeUid) return () => {};

  const client = getSupabaseClient();
  const topic = buildUserCallSignalTopic(safeUid);
  let channel = client.channel(topic, {
    config: { broadcast: { self: false } },
  });

  for (const eventName of ALL_CALL_SIGNAL_EVENTS) {
    channel = channel.on('broadcast', { event: eventName }, (msg) => {
      const payload = (msg.payload || {}) as SupabaseCallSignalPayload;
      if (!payload.callId || !payload.senderId || payload.senderId === uid) return;
      const record = mapSupabaseSignalToCallRecord(eventName, payload, uid);
      onSignal(eventName, payload, record);
    });
  }

  channel.subscribe();

  return () => {
    activeBroadcastChannels.delete(topic);
    try {
      void client.removeChannel(channel);
    } catch {
      // ignore cleanup errors
    }
  };
}

export function subscribeCallPeerSignalsFromSupabase(
  callId: string,
  myUid: string,
  handlers: {
    onIceCandidate?: (candId: string, candidateJson: string) => void;
    onOffer?: (offerSdp: string, callType?: 'audio' | 'video') => void;
    onAnswer?: (answerSdp: string) => void;
    onAccepted?: () => void;
    onDeclined?: () => void;
    onEnded?: () => void;
  }
): () => void {
  const safeCallId = sanitizeSupabaseChannelKey(callId);
  if (!safeCallId || !myUid) return () => {};

  const client = getSupabaseClient();
  const topic = buildActiveCallSignalTopic(safeCallId);
  let seq = 0;

  const channel = client
    .channel(topic, {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'ice-candidate' }, (msg) => {
      const payload = (msg.payload || {}) as SupabaseCallSignalPayload;
      if (!payload.candidate || payload.callId !== callId || payload.senderId === myUid) return;
      seq += 1;
      handlers.onIceCandidate?.(`sb_${safeCallId}_${seq}_${payload.candidate.slice(0, 24)}`, payload.candidate);
    })
    .on('broadcast', { event: 'webrtc-offer' }, (msg) => {
      const payload = (msg.payload || {}) as SupabaseCallSignalPayload;
      if (!payload.offerSdp || payload.callId !== callId || payload.senderId === myUid) return;
      handlers.onOffer?.(payload.offerSdp, payload.callType);
    })
    .on('broadcast', { event: 'webrtc-answer' }, (msg) => {
      const payload = (msg.payload || {}) as SupabaseCallSignalPayload;
      if (!payload.answerSdp || payload.callId !== callId || payload.senderId === myUid) return;
      handlers.onAnswer?.(payload.answerSdp);
    })
    .on('broadcast', { event: 'call-accepted' }, (msg) => {
      const payload = (msg.payload || {}) as SupabaseCallSignalPayload;
      if (payload.callId !== callId || payload.senderId === myUid) return;
      handlers.onAccepted?.();
    })
    .on('broadcast', { event: 'call-declined' }, (msg) => {
      const payload = (msg.payload || {}) as SupabaseCallSignalPayload;
      if (payload.callId !== callId || payload.senderId === myUid) return;
      handlers.onDeclined?.();
    })
    .on('broadcast', { event: 'call-ended' }, (msg) => {
      const payload = (msg.payload || {}) as SupabaseCallSignalPayload;
      if (payload.callId !== callId || payload.senderId === myUid) return;
      handlers.onEnded?.();
    })
    .subscribe();

  return () => {
    activeBroadcastChannels.delete(topic);
    try {
      void client.removeChannel(channel);
    } catch {
      // ignore cleanup errors
    }
  };
}
