import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://qhyicdzlwtfhpacglxfs.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable__eLJklMSBFXq_jXt42hZvA_Xwb9MaGn';

export const VOICE_MESSAGES_BUCKET = 'voice-messages';

function readOptionalEnv(key: string): string {
  const metaEnv =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  const procEnv =
    typeof process !== 'undefined' && process?.env
      ? (process.env as Record<string, string | undefined>)
      : {};
  return (metaEnv[key] || procEnv[key] || '').trim();
}

export function getSupabaseConfig(): { url: string; anonKey: string } {
  const rawUrl = readOptionalEnv('VITE_SUPABASE_URL') || DEFAULT_SUPABASE_URL;
  const rawKey = readOptionalEnv('VITE_SUPABASE_ANON_KEY') || DEFAULT_SUPABASE_ANON_KEY;

  let safeUrl = DEFAULT_SUPABASE_URL;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') {
      safeUrl = parsed.origin;
    }
  } catch {
    safeUrl = DEFAULT_SUPABASE_URL;
  }

  return {
    url: safeUrl,
    anonKey: rawKey || DEFAULT_SUPABASE_ANON_KEY,
  };
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const { url, anonKey } = getSupabaseConfig();
  cachedClient = createClient(url, anonKey, {
    auth: {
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
