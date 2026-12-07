import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://qhyicdzlwtfhpaeglxfs.supabase.co';
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable__eLJklMSBFXq_jXt42hZvA_Xwb9MaGn';

export const VOICE_MESSAGES_BUCKET = 'voice-messages';
export const CHAT_MEDIA_BUCKET = 'chat-media';

function readOptionalEnv(key: string): string {
  const metaEnv =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const procEnv =
    typeof process !== 'undefined' && process?.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  return (metaEnv[key] || procEnv[key] || '').trim();
}

export function getSupabaseConfig(): { url: string; anonKey: string; publishableKey: string } {
  const rawUrl = readOptionalEnv('VITE_SUPABASE_URL') || DEFAULT_SUPABASE_URL;
  const rawKey =
    readOptionalEnv('VITE_SUPABASE_PUBLISHABLE_KEY') ||
    readOptionalEnv('VITE_SUPABASE_ANON_KEY') ||
    DEFAULT_SUPABASE_PUBLISHABLE_KEY;

  let safeUrl = DEFAULT_SUPABASE_URL;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      safeUrl = parsed.origin;
    }
  } catch {
    safeUrl = DEFAULT_SUPABASE_URL;
  }

  const resolvedKey = rawKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY;
  return {
    url: safeUrl,
    anonKey: resolvedKey,
    publishableKey: resolvedKey,
  };
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const { url, anonKey } = getSupabaseConfig();
  const safeStorage =
    typeof window !== 'undefined' && window.localStorage ? window.localStorage : undefined;
  cachedClient = createClient(url, anonKey, {
    auth: {
      storageKey: 'pkchat_supabase_auth_v1',
      storage: safeStorage,
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    realtime: {
      params: {
        eventsPerSecond: 20,
      },
    },
  });
  return cachedClient;
}

export const supabase: SupabaseClient = getSupabaseClient();

// ---------------------------------------------------------------------------
// Dedicated Second Supabase Client for PK Live Class
// (live_classes, live_class_participants, live_class_messages)
// Falls back cleanly to primary client only when Live Class env vars are unset.
// ---------------------------------------------------------------------------

export function getLiveClassSupabaseConfig(): {
  url: string;
  anonKey: string;
  isDedicated: boolean;
} {
  const rawUrl = readOptionalEnv('VITE_LIVE_CLASS_SUPABASE_URL');
  const rawKey = readOptionalEnv('VITE_LIVE_CLASS_SUPABASE_ANON_KEY');

  if (rawUrl && rawKey) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:') {
        return {
          url: parsed.origin,
          anonKey: rawKey,
          isDedicated: true,
        };
      }
    } catch {
      // Fall back to primary config cleanly if URL is malformed
    }
  }

  const primary = getSupabaseConfig();
  return {
    url: primary.url,
    anonKey: primary.anonKey,
    isDedicated: false,
  };
}

export function isSeparateLiveClassSupabaseConfigured(): boolean {
  return getLiveClassSupabaseConfig().isDedicated;
}

let cachedLiveClassClient: SupabaseClient | null = null;

export function getLiveClassSupabaseClient(): SupabaseClient {
  if (cachedLiveClassClient) return cachedLiveClassClient;
  const cfg = getLiveClassSupabaseConfig();
  if (!cfg.isDedicated) {
    cachedLiveClassClient = getSupabaseClient();
    return cachedLiveClassClient;
  }

  cachedLiveClassClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      storageKey: 'pk_live_class_supabase_auth',
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    realtime: {
      params: {
        eventsPerSecond: 20,
      },
    },
  });
  return cachedLiveClassClient;
}

export const liveClassSupabase: SupabaseClient = getLiveClassSupabaseClient();
