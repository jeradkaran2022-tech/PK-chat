import type { RealtimeChannel } from '@supabase/supabase-js';
import { getLiveClassSupabaseClient } from './supabaseClient';
import { sanitizeSupabaseChannelKey } from './supabaseRealtime';
import type { WhiteboardStroke } from './classTranslation';

export interface LiveClassRoomRecord {
  roomId: string;
  roomCode: string;
  title: string;
  hostId: string;
  hostName: string;
  status: 'active' | 'ended';
  participantCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LiveClassRoomChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderRole: 'host' | 'participant';
  text: string;
  sentAtIso: string;
}

export interface LiveKitTokenResponse {
  ok: boolean;
  token?: string;
  serverUrl?: string;
  error?: string;
  edgeFunctionUnavailable?: boolean;
}

interface SupabaseRoomRow {
  id?: string;
  room_id?: string;
  room_code?: string;
  name?: string;
  title?: string;
  host_id?: string;
  host_name?: string;
  created_by?: string;
  status?: string;
  is_active?: boolean;
  participant_count?: number;
  created_at?: string;
  updated_at?: string;
}

const GLOBAL_ROOMS_TOPIC = 'pkchat:rooms:live';

export function sanitizeLiveRoomCode(raw?: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);
  return cleaned || 'pkc-global-class';
}

export function generateLiveRoomCode(): string {
  const rand = Math.random().toString(36).slice(2, 6);
  const stamp = Date.now().toString(36).slice(-4);
  return `pkc-${rand}-${stamp}`;
}

export function isValidLiveKitServerUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'wss:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function readOptionalLiveKitUrlEnv(): string {
  const metaEnv =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const procEnv =
    typeof process !== 'undefined' && process?.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  const raw = (metaEnv.VITE_LIVEKIT_URL || procEnv.VITE_LIVEKIT_URL || '').trim();
  return isValidLiveKitServerUrl(raw) ? raw : '';
}

export function mapSupabaseRowToLiveClassRoom(row: SupabaseRoomRow): LiveClassRoomRecord | null {
  const rawCode = String(row.room_code || row.room_id || row.id || '').trim();
  if (!rawCode) return null;
  const roomCode = sanitizeLiveRoomCode(rawCode);
  const roomId = String(row.room_id || row.id || roomCode).trim().slice(0, 128);
  const hostId = String(row.host_id || row.created_by || 'pkchat_host').trim().slice(0, 128);
  const status: 'active' | 'ended' =
    row.status === 'ended' || row.is_active === false ? 'ended' : 'active';
  const nowIso = new Date().toISOString();

  return {
    roomId,
    roomCode,
    title: String(row.title || row.name || 'PK Live Class').trim().slice(0, 120) || 'PK Live Class',
    hostId,
    hostName: String(row.host_name || 'PK Class Host').trim().slice(0, 100) || 'PK Class Host',
    status,
    participantCount:
      typeof row.participant_count === 'number' && Number.isFinite(row.participant_count)
        ? Math.max(0, Math.min(10000, Math.floor(row.participant_count)))
        : 1,
    createdAt: typeof row.created_at === 'string' && row.created_at ? row.created_at : nowIso,
    updatedAt: typeof row.updated_at === 'string' && row.updated_at ? row.updated_at : nowIso,
  };
}

const roomBroadcastCache = new Map<string, Promise<RealtimeChannel | null>>();

function getOrJoinRoomBroadcast(topic: string): Promise<RealtimeChannel | null> {
  const existing = roomBroadcastCache.get(topic);
  if (existing) return existing;

  const promise = new Promise<RealtimeChannel | null>((resolve) => {
    try {
      const client = getLiveClassSupabaseClient();
      const ch = client.channel(topic, {
        config: { broadcast: { self: false, ack: false } },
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
          roomBroadcastCache.delete(topic);
          resolve(null);
        }
      });
    } catch {
      roomBroadcastCache.delete(topic);
      resolve(null);
    }
  });

  roomBroadcastCache.set(topic, promise);
  return promise;
}

/**
 * Creates or activates a PK Live Class room in Supabase `public.rooms`
 * and broadcasts its live availability on Supabase Realtime.
 */
export async function createLiveClassRoomInSupabase(params: {
  roomCode?: string;
  title: string;
  hostId: string;
  hostName: string;
}): Promise<LiveClassRoomRecord> {
  const roomCode = sanitizeLiveRoomCode(params.roomCode || generateLiveRoomCode());
  const title = String(params.title || 'PK Live Class').trim().slice(0, 120) || 'PK Live Class';
  const hostId = String(params.hostId || 'pkchat_local_user').trim().slice(0, 128);
  const hostName = String(params.hostName || 'PK Class Host').trim().slice(0, 100) || 'PK Class Host';
  const nowIso = new Date().toISOString();

  const record: LiveClassRoomRecord = {
    roomId: roomCode,
    roomCode,
    title,
    hostId,
    hostName,
    status: 'active',
    participantCount: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const liveClassRow = {
    room_code: roomCode,
    title,
    host_id: hostId,
    host_name: hostName,
    status: 'active',
    participant_count: 1,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const fullRow: SupabaseRoomRow = {
    ...liveClassRow,
    name: title,
  };

  try {
    const client = getLiveClassSupabaseClient();
    const { error: lcErr } = await client
      .from('live_classes')
      .upsert(liveClassRow, { onConflict: 'room_code' });

    if (!lcErr) {
      // Register host inside public.live_class_participants
      await client.from('live_class_participants').upsert(
        {
          id: `${roomCode}_${sanitizeSupabaseChannelKey(hostId)}`,
          room_code: roomCode,
          user_id: hostId,
          display_name: hostName,
          role: 'host',
          hand_raised: false,
          left_at: null,
          updated_at: nowIso,
        },
        { onConflict: 'id' }
      );
    } else {
      // Backward-compatible fallback to legacy `rooms` table if live_classes hasn't been migrated yet
      const { error } = await client.from('rooms').upsert(fullRow, { onConflict: 'room_code' });
      if (error) {
        await client.from('rooms').upsert(
          {
            id: roomCode,
            room_code: roomCode,
            title,
            host_id: hostId,
            status: 'active',
            updated_at: nowIso,
          },
          { onConflict: 'id' }
        );
      }
    }
  } catch {
    // Non-fatal: Realtime broadcast below still propagates the active room immediately
  }

  try {
    const ch = await getOrJoinRoomBroadcast(GLOBAL_ROOMS_TOPIC);
    if (ch) {
      await ch.send({
        type: 'broadcast',
        event: 'room-upserted',
        payload: fullRow,
      });
    }
  } catch {
    // ignore broadcast error
  }

  return record;
}

/**
 * Marks a PK Live Class room as ended in Supabase `public.rooms` and notifies all room participants.
 */
export async function endLiveClassRoomInSupabase(
  roomCodeRaw: string,
  hostId?: string
): Promise<boolean> {
  const roomCode = sanitizeLiveRoomCode(roomCodeRaw);
  const nowIso = new Date().toISOString();
  let dbOk = false;

  try {
    const client = getLiveClassSupabaseClient();
    const { error: lcErr } = await client
      .from('live_classes')
      .update({ status: 'ended', updated_at: nowIso })
      .eq('room_code', roomCode);
    if (!lcErr) {
      dbOk = true;
    } else {
      const { error } = await client
        .from('rooms')
        .update({ status: 'ended', updated_at: nowIso })
        .eq('room_code', roomCode);
      if (!error) {
        dbOk = true;
      } else {
        const { error: idErr } = await client
          .from('rooms')
          .update({ status: 'ended', updated_at: nowIso })
          .eq('id', roomCode);
        if (!idErr) dbOk = true;
      }
    }
  } catch {
    // Non-fatal
  }

  const roomTopic = `pkchat:room:${sanitizeSupabaseChannelKey(roomCode)}`;
  await Promise.allSettled([
    getOrJoinRoomBroadcast(GLOBAL_ROOMS_TOPIC).then((ch) =>
      ch?.send({
        type: 'broadcast',
        event: 'room-ended',
        payload: { room_code: roomCode, host_id: hostId || '', updated_at: nowIso },
      })
    ),
    getOrJoinRoomBroadcast(roomTopic).then((ch) =>
      ch?.send({
        type: 'broadcast',
        event: 'room-ended',
        payload: { roomCode, hostId: hostId || '', endedAtIso: nowIso },
      })
    ),
  ]);

  return dbOk;
}

/**
 * Fetches currently active PK Live Class rooms from dedicated Live Class Supabase `public.live_classes`
 * (falling back cleanly to `public.rooms` if not yet migrated).
 */
export async function fetchActiveLiveClassRoomsFromSupabase(): Promise<LiveClassRoomRecord[]> {
  try {
    const client = getLiveClassSupabaseClient();
    const { data, error } = await client
      .from('live_classes')
      .select('*')
      .eq('status', 'active')
      .order('updated_at', { ascending: false })
      .limit(40);
    if (!error && Array.isArray(data)) {
      return data
        .map((r) => mapSupabaseRowToLiveClassRoom(r as SupabaseRoomRow))
        .filter((r): r is LiveClassRoomRecord => r !== null && r.status === 'active');
    }
    const { data: legacyData, error: legacyErr } = await client
      .from('rooms')
      .select('*')
      .eq('status', 'active')
      .order('updated_at', { ascending: false })
      .limit(40);
    if (legacyErr || !Array.isArray(legacyData)) return [];
    return legacyData
      .map((r) => mapSupabaseRowToLiveClassRoom(r as SupabaseRoomRow))
      .filter((r): r is LiveClassRoomRecord => r !== null && r.status === 'active');
  } catch {
    return [];
  }
}

/**
 * Subscribes to live active room changes from `public.live_classes` + Realtime broadcasts.
 */
export function subscribeLiveClassRoomsFromSupabase(handlers: {
  onUpsert: (room: LiveClassRoomRecord) => void;
  onEnded: (roomCode: string) => void;
}): () => void {
  const client = getLiveClassSupabaseClient();

  const dbChannel = client
    .channel(`${GLOBAL_ROOMS_TOPIC}:db_${Math.random().toString(36).slice(2, 7)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'live_classes' }, (change) => {
      if (change.eventType === 'DELETE') {
        const oldRow = (change.old || {}) as SupabaseRoomRow;
        const code = sanitizeLiveRoomCode(oldRow.room_code || oldRow.id || '');
        if (code) handlers.onEnded(code);
        return;
      }
      const mapped = mapSupabaseRowToLiveClassRoom((change.new || {}) as SupabaseRoomRow);
      if (!mapped) return;
      if (mapped.status === 'ended') {
        handlers.onEnded(mapped.roomCode);
      } else {
        handlers.onUpsert(mapped);
      }
    })
    .subscribe();

  const broadcastChannel = client
    .channel(GLOBAL_ROOMS_TOPIC, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'room-upserted' }, (msg) => {
      const mapped = mapSupabaseRowToLiveClassRoom((msg.payload || {}) as SupabaseRoomRow);
      if (mapped && mapped.status === 'active') {
        handlers.onUpsert(mapped);
      }
    })
    .on('broadcast', { event: 'room-ended' }, (msg) => {
      const rec = (msg.payload || {}) as { room_code?: string; roomCode?: string };
      const code = sanitizeLiveRoomCode(rec.room_code || rec.roomCode || '');
      if (code) handlers.onEnded(code);
    })
    .subscribe();

  return () => {
    roomBroadcastCache.delete(GLOBAL_ROOMS_TOPIC);
    try {
      void client.removeChannel(dbChannel);
    } catch {
      // ignore
    }
    try {
      void client.removeChannel(broadcastChannel);
    } catch {
      // ignore
    }
  };
}

/**
 * Persists a participant join/update row inside `public.live_class_participants`.
 */
export async function syncLiveClassParticipantInSupabase(params: {
  roomCode: string;
  userId: string;
  displayName: string;
  role: 'host' | 'participant';
  handRaised?: boolean;
  left?: boolean;
}): Promise<boolean> {
  const roomCode = sanitizeLiveRoomCode(params.roomCode);
  const safeUid = sanitizeSupabaseChannelKey(params.userId);
  if (!roomCode || !safeUid) return false;
  const nowIso = new Date().toISOString();
  try {
    const client = getLiveClassSupabaseClient();
    const { error } = await client.from('live_class_participants').upsert(
      {
        id: `${roomCode}_${safeUid}`,
        room_code: roomCode,
        user_id: params.userId.trim().slice(0, 128),
        display_name: String(params.displayName || 'Student').trim().slice(0, 100),
        role: params.role === 'host' ? 'host' : 'participant',
        hand_raised: Boolean(params.handRaised),
        left_at: params.left ? nowIso : null,
        updated_at: nowIso,
      },
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

/**
 * Persists an in-class chat message inside `public.live_class_messages`.
 */
export async function saveLiveClassMessageInSupabase(
  msg: LiveClassRoomChatMessage
): Promise<boolean> {
  const roomCode = sanitizeLiveRoomCode(msg.roomId);
  if (!roomCode || !msg.id || !msg.text.trim()) return false;
  try {
    const client = getLiveClassSupabaseClient();
    const { error } = await client.from('live_class_messages').upsert(
      {
        id: String(msg.id).slice(0, 128),
        room_code: roomCode,
        sender_id: String(msg.senderId).slice(0, 128),
        sender_name: String(msg.senderName || 'Student').slice(0, 100),
        sender_role: msg.senderRole === 'host' ? 'host' : 'participant',
        message_text: String(msg.text).trim().slice(0, 2000),
        sent_at: msg.sentAtIso || new Date().toISOString(),
      },
      { onConflict: 'id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export async function broadcastLiveClassRoomEvent(
  roomCodeRaw: string,
  event:
    | 'room-chat'
    | 'hand-raise'
    | 'room-ended'
    | 'wb-stroke'
    | 'wb-clear'
    | 'wb-undo'
    | 'wb-lock',
  payload: Record<string, unknown>
): Promise<boolean> {
  const roomCode = sanitizeLiveRoomCode(roomCodeRaw);
  const topic = `pkchat:room:${sanitizeSupabaseChannelKey(roomCode)}`;
  try {
    // Also persist room-chat and hand-raise events to dedicated Live Class tables
    if (event === 'room-chat') {
      const p = payload as Partial<LiveClassRoomChatMessage>;
      if (p.id && p.text && p.senderId) {
        void saveLiveClassMessageInSupabase({
          id: String(p.id),
          roomId: roomCode,
          senderId: String(p.senderId),
          senderName: String(p.senderName || 'Student'),
          senderRole: p.senderRole === 'host' ? 'host' : 'participant',
          text: String(p.text),
          sentAtIso: typeof p.sentAtIso === 'string' ? p.sentAtIso : new Date().toISOString(),
        });
      }
    } else if (event === 'hand-raise') {
      const p = payload as { uid?: string; name?: string; raised?: boolean };
      if (p.uid) {
        void syncLiveClassParticipantInSupabase({
          roomCode,
          userId: String(p.uid),
          displayName: String(p.name || 'Student'),
          role: 'participant',
          handRaised: Boolean(p.raised),
        });
      }
    }
    const ch = await getOrJoinRoomBroadcast(topic);
    if (!ch) return false;
    await ch.send({
      type: 'broadcast',
      event,
      payload,
    });
    return true;
  } catch {
    return false;
  }
}

export function subscribeLiveClassRoomChannel(
  roomCodeRaw: string,
  myUid: string,
  handlers: {
    onChatMessage?: (msg: LiveClassRoomChatMessage) => void;
    onHandRaise?: (uid: string, raised: boolean) => void;
    onRoomEnded?: (hostId: string) => void;
    onWhiteboardStroke?: (stroke: WhiteboardStroke) => void;
    onWhiteboardClear?: () => void;
    onWhiteboardUndo?: (strokeId: string) => void;
    onBoardLock?: (locked: boolean) => void;
  }
): () => void {
  const roomCode = sanitizeLiveRoomCode(roomCodeRaw);
  const topic = `pkchat:room:${sanitizeSupabaseChannelKey(roomCode)}`;
  const client = getLiveClassSupabaseClient();

  const ch = client
    .channel(`${topic}:sub_${Math.random().toString(36).slice(2, 7)}`, {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'room-chat' }, (msg) => {
      const p = (msg.payload || {}) as Partial<LiveClassRoomChatMessage>;
      if (!p.id || !p.text || !p.senderId || p.senderId === myUid) return;
      handlers.onChatMessage?.({
        id: String(p.id).slice(0, 128),
        roomId: roomCode,
        senderId: String(p.senderId).slice(0, 128),
        senderName: String(p.senderName || 'Student').slice(0, 100),
        senderRole: p.senderRole === 'host' ? 'host' : 'participant',
        text: String(p.text).slice(0, 2000),
        sentAtIso: typeof p.sentAtIso === 'string' ? p.sentAtIso : new Date().toISOString(),
      });
    })
    .on('broadcast', { event: 'hand-raise' }, (msg) => {
      const p = (msg.payload || {}) as { uid?: string; raised?: boolean };
      if (!p.uid || p.uid === myUid) return;
      handlers.onHandRaise?.(String(p.uid), Boolean(p.raised));
    })
    .on('broadcast', { event: 'room-ended' }, (msg) => {
      const p = (msg.payload || {}) as { hostId?: string };
      handlers.onRoomEnded?.(String(p.hostId || ''));
    })
    .on('broadcast', { event: 'wb-stroke' }, (msg) => {
      const p = (msg.payload || {}) as { stroke?: WhiteboardStroke; senderId?: string };
      if (!p.stroke || !p.stroke.strokeId || p.senderId === myUid) return;
      handlers.onWhiteboardStroke?.(p.stroke);
    })
    .on('broadcast', { event: 'wb-clear' }, (msg) => {
      const p = (msg.payload || {}) as { senderId?: string };
      if (p.senderId === myUid) return;
      handlers.onWhiteboardClear?.();
    })
    .on('broadcast', { event: 'wb-undo' }, (msg) => {
      const p = (msg.payload || {}) as { strokeId?: string; senderId?: string };
      if (!p.strokeId || p.senderId === myUid) return;
      handlers.onWhiteboardUndo?.(String(p.strokeId));
    })
    .on('broadcast', { event: 'wb-lock' }, (msg) => {
      const p = (msg.payload || {}) as { locked?: boolean; senderId?: string };
      if (p.senderId === myUid) return;
      handlers.onBoardLock?.(Boolean(p.locked));
    })
    .subscribe();

  const sharedRoomChannel = client
    .channel(topic, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'room-chat' }, (msg) => {
      const p = (msg.payload || {}) as Partial<LiveClassRoomChatMessage>;
      if (!p.id || !p.text || !p.senderId || p.senderId === myUid) return;
      handlers.onChatMessage?.({
        id: String(p.id).slice(0, 128),
        roomId: roomCode,
        senderId: String(p.senderId).slice(0, 128),
        senderName: String(p.senderName || 'Student').slice(0, 100),
        senderRole: p.senderRole === 'host' ? 'host' : 'participant',
        text: String(p.text).slice(0, 2000),
        sentAtIso: typeof p.sentAtIso === 'string' ? p.sentAtIso : new Date().toISOString(),
      });
    })
    .on('broadcast', { event: 'hand-raise' }, (msg) => {
      const p = (msg.payload || {}) as { uid?: string; raised?: boolean };
      if (!p.uid || p.uid === myUid) return;
      handlers.onHandRaise?.(String(p.uid), Boolean(p.raised));
    })
    .on('broadcast', { event: 'room-ended' }, (msg) => {
      const p = (msg.payload || {}) as { hostId?: string };
      handlers.onRoomEnded?.(String(p.hostId || ''));
    })
    .on('broadcast', { event: 'wb-stroke' }, (msg) => {
      const p = (msg.payload || {}) as { stroke?: WhiteboardStroke; senderId?: string };
      if (!p.stroke || !p.stroke.strokeId || p.senderId === myUid) return;
      handlers.onWhiteboardStroke?.(p.stroke);
    })
    .on('broadcast', { event: 'wb-clear' }, (msg) => {
      const p = (msg.payload || {}) as { senderId?: string };
      if (p.senderId === myUid) return;
      handlers.onWhiteboardClear?.();
    })
    .on('broadcast', { event: 'wb-undo' }, (msg) => {
      const p = (msg.payload || {}) as { strokeId?: string; senderId?: string };
      if (!p.strokeId || p.senderId === myUid) return;
      handlers.onWhiteboardUndo?.(String(p.strokeId));
    })
    .on('broadcast', { event: 'wb-lock' }, (msg) => {
      const p = (msg.payload || {}) as { locked?: boolean; senderId?: string };
      if (p.senderId === myUid) return;
      handlers.onBoardLock?.(Boolean(p.locked));
    })
    .subscribe();

  return () => {
    roomBroadcastCache.delete(topic);
    try {
      void client.removeChannel(ch);
    } catch {
      // ignore
    }
    try {
      void client.removeChannel(sharedRoomChannel);
    } catch {
      // ignore
    }
  };
}

export interface LiveClassPresenceMember {
  identity: string;
  name: string;
  isHost: boolean;
  micOn: boolean;
  camOn: boolean;
  handRaised: boolean;
  joinedAtIso: string;
}

/**
 * Fetches recent in-class chat messages from `public.live_class_messages`.
 */
export async function fetchLiveClassMessagesFromSupabase(
  roomCodeRaw: string
): Promise<LiveClassRoomChatMessage[]> {
  const roomCode = sanitizeLiveRoomCode(roomCodeRaw);
  if (!roomCode) return [];
  try {
    const client = getLiveClassSupabaseClient();
    const { data, error } = await client
      .from('live_class_messages')
      .select('id, room_code, sender_id, sender_name, sender_role, message_text, sent_at')
      .eq('room_code', roomCode)
      .order('sent_at', { ascending: true })
      .limit(100);
    if (error || !Array.isArray(data)) return [];
    return data
      .filter((row) => row && typeof row.message_text === 'string' && row.message_text.trim())
      .map((row) => ({
        id: String(row.id || `db_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
        roomId: roomCode,
        senderId: String(row.sender_id || 'participant'),
        senderName: String(row.sender_name || 'Student'),
        senderRole: row.sender_role === 'host' ? 'host' : 'participant',
        text: String(row.message_text),
        sentAtIso: typeof row.sent_at === 'string' ? row.sent_at : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

/**
 * Subscribes to live room presence on Supabase Realtime so participants see each other
 * in real time even when LiveKit SFU Edge Function is not deployed yet.
 */
export function subscribeLiveClassPresence(
  roomCodeRaw: string,
  selfMember: LiveClassPresenceMember,
  onSync: (members: LiveClassPresenceMember[]) => void
): {
  updateSelf: (patch: Partial<LiveClassPresenceMember>) => void;
  unsubscribe: () => void;
} {
  const roomCode = sanitizeLiveRoomCode(roomCodeRaw);
  const topic = `pkchat:presence:${sanitizeSupabaseChannelKey(roomCode)}`;
  const client = getLiveClassSupabaseClient();
  let currentSelf: LiveClassPresenceMember = { ...selfMember };
  let isSubscribed = false;

  const ch = client.channel(topic, {
    config: {
      presence: {
        key: sanitizeSupabaseChannelKey(selfMember.identity) || `pk_${Date.now()}`,
      },
    },
  });

  const emitPresence = () => {
    try {
      const state = ch.presenceState<LiveClassPresenceMember>();
      const byIdentity = new Map<string, LiveClassPresenceMember>();
      Object.values(state).forEach((entries) => {
        if (!Array.isArray(entries)) return;
        entries.forEach((entry) => {
          if (entry && typeof entry.identity === 'string' && entry.identity) {
            byIdentity.set(entry.identity, {
              identity: entry.identity,
              name: String(entry.name || 'Student'),
              isHost: Boolean(entry.isHost),
              micOn: Boolean(entry.micOn),
              camOn: Boolean(entry.camOn),
              handRaised: Boolean(entry.handRaised),
              joinedAtIso:
                typeof entry.joinedAtIso === 'string'
                  ? entry.joinedAtIso
                  : new Date().toISOString(),
            });
          }
        });
      });
      onSync(Array.from(byIdentity.values()));
    } catch {
      // ignore presence parse errors
    }
  };

  ch.on('presence', { event: 'sync' }, emitPresence)
    .on('presence', { event: 'join' }, emitPresence)
    .on('presence', { event: 'leave' }, emitPresence)
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        isSubscribed = true;
        void ch.track(currentSelf).catch(() => {});
      }
    });

  return {
    updateSelf: (patch) => {
      currentSelf = { ...currentSelf, ...patch };
      if (isSubscribed) {
        void ch.track(currentSelf).catch(() => {});
      }
    },
    unsubscribe: () => {
      isSubscribed = false;
      try {
        void ch.untrack();
      } catch {
        // ignore
      }
      try {
        void client.removeChannel(ch);
      } catch {
        // ignore
      }
    },
  };
}

/**
 * Requests a short-lived LiveKit access token from the Supabase Edge Function
 * `generate-livekit-token`. LiveKit API credentials stay strictly server-side.
 */
export async function requestLiveKitRoomToken(params: {
  roomName: string;
  participantIdentity: string;
  participantName: string;
  isHost: boolean;
}): Promise<LiveKitTokenResponse> {
  const safeRoom = sanitizeLiveRoomCode(params.roomName);
  const safeIdentity = sanitizeSupabaseChannelKey(params.participantIdentity) || `pk_${Date.now()}`;
  const safeName = String(params.participantName || 'PK Class Member').trim().slice(0, 100);

  try {
    const client = getLiveClassSupabaseClient();
    const { data, error } = await client.functions.invoke('generate-livekit-token', {
      body: {
        roomName: safeRoom,
        roomId: safeRoom,
        room: safeRoom,
        participantIdentity: safeIdentity,
        identity: safeIdentity,
        participantName: safeName,
        name: safeName,
        isHost: Boolean(params.isHost),
        role: params.isHost ? 'host' : 'participant',
      },
    });

    if (error) {
      const msg = error.message || '';
      const isFetchOrMissing =
        /failed to send a request to the edge function/i.test(msg) ||
        /edge function returned a non-2xx/i.test(msg) ||
        /404|not found|network|fetch/i.test(msg);
      return {
        ok: false,
        edgeFunctionUnavailable: isFetchOrMissing,
        error:
          msg ||
          'Unable to fetch LiveKit room token from Supabase Edge Function `generate-livekit-token`.',
      };
    }

    const parsed = (typeof data === 'string' ? JSON.parse(data) : data || {}) as Record<
      string,
      unknown
    >;
    const token =
      typeof parsed.token === 'string'
        ? parsed.token.trim()
        : typeof parsed.accessToken === 'string'
          ? parsed.accessToken.trim()
          : '';
    const candidateUrl = [
      parsed.url,
      parsed.serverUrl,
      parsed.wsUrl,
      parsed.livekitUrl,
      readOptionalLiveKitUrlEnv(),
    ].find((u) => typeof u === 'string' && isValidLiveKitServerUrl(u)) as string | undefined;

    if (!token) {
      return {
        ok: false,
        edgeFunctionUnavailable: true,
        error:
          typeof parsed.error === 'string' && parsed.error
            ? parsed.error
            : 'Supabase Edge Function `generate-livekit-token` did not return a valid token.',
      };
    }

    if (!candidateUrl) {
      return {
        ok: false,
        edgeFunctionUnavailable: true,
        error:
          'LiveKit server URL missing. Return `url` (wss://...) from `generate-livekit-token` or set `VITE_LIVEKIT_URL`.',
      };
    }

    return {
      ok: true,
      token,
      serverUrl: candidateUrl,
    };
  } catch (err) {
    return {
      ok: false,
      edgeFunctionUnavailable: true,
      error:
        err instanceof Error
          ? err.message
          : 'Failed to reach Supabase Edge Function `generate-livekit-token`.',
    };
  }
}
