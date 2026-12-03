/**
 * Per-Chat Theme Engine (Preset Sky-Blue Glass Wallpapers + <250KB Gallery Photo Compression)
 * Plus Local Chat Preferences (Muted Chats, Locked Chats Folder, Starred Messages, Local-Only Themes).
 */

export interface ChatThemeConfig {
  id: string;
  label: string;
  kind: 'preset' | 'photo';
  backgroundCss: string;
  photoDataUrl?: string;
  scope: 'self' | 'everyone';
  setByUid?: string;
  setByName?: string;
  updatedAtMs?: number;
}

export const CHAT_THEME_PRESETS: Array<{
  id: string;
  label: string;
  backgroundCss: string;
  previewSwatch: string;
}> = [
  {
    id: 'sky_doodle',
    label: 'Sky Doodle (Default)',
    backgroundCss: 'linear-gradient(160deg, #EAF6FF 0%, #DFF1FF 52%, #EEF8FF 100%)',
    previewSwatch: 'linear-gradient(135deg, #E0F2FE, #BAE6FD)',
  },
  {
    id: 'crystal_ice',
    label: 'Crystal Ice Glass',
    backgroundCss: 'linear-gradient(145deg, #F0F9FF 0%, #BAE6FD 50%, #E0F2FE 100%)',
    previewSwatch: 'linear-gradient(135deg, #F0F9FF, #7DD3FC)',
  },
  {
    id: 'azure_horizon',
    label: 'Azure Horizon',
    backgroundCss: 'linear-gradient(155deg, #E0F2FE 0%, #93C5FD 55%, #DBEAFE 100%)',
    previewSwatch: 'linear-gradient(135deg, #38BDF8, #60A5FA)',
  },
  {
    id: 'frost_lavender',
    label: 'Frost Sky Mist',
    backgroundCss: 'linear-gradient(150deg, #EEF2FF 0%, #E0F2FE 55%, #F0F9FF 100%)',
    previewSwatch: 'linear-gradient(135deg, #C7D2FE, #BAE6FD)',
  },
  {
    id: 'deep_ocean_night',
    label: 'Deep Ocean Night',
    backgroundCss: 'linear-gradient(160deg, #071A2F 0%, #0C2D48 55%, #0B192C 100%)',
    previewSwatch: 'linear-gradient(135deg, #0C4A6E, #082F49)',
  },
  {
    id: 'arctic_aurora',
    label: 'Arctic Cyan Glow',
    backgroundCss: 'linear-gradient(145deg, #ECFEFF 0%, #CFFAFE 48%, #E0F2FE 100%)',
    previewSwatch: 'linear-gradient(135deg, #67E8F9, #38BDF8)',
  },
];

export const CHAT_THEME_MAX_DATA_URL_CHARS = 248000; // Strictly < 250KB base64 for Firebase RTDB

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Could not read wallpaper image.'));
    reader.onerror = () => reject(new Error('Failed to read wallpaper image.'));
    reader.readAsDataURL(file);
  });
}

function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode wallpaper image.'));
    img.src = src;
  });
}

/**
 * Compresses a gallery wallpaper image to strictly < 250KB base64 JPEG for Firebase Realtime Database sync.
 */
export async function compressChatThemePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a JPEG, PNG, or WebP image.');
  }
  const raw = await readFileAsDataUrl(file);
  const img = await loadImg(raw);

  for (const maxDim of [1080, 840, 640, 480, 360]) {
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || maxDim) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxDim) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of [0.76, 0.62, 0.48, 0.36, 0.26]) {
      const encoded = canvas.toDataURL('image/jpeg', q);
      if (encoded.length <= CHAT_THEME_MAX_DATA_URL_CHARS) {
        return encoded;
      }
    }
  }
  throw new Error('Could not compress wallpaper under 250 KB.');
}

const LOCAL_THEMES_KEY = 'pkchat_local_chat_themes_v1';
const MUTED_CHATS_KEY = 'pkchat_muted_chats_v1';
const LOCKED_CHATS_KEY = 'pkchat_locked_chats_v1';
const STARRED_MSGS_KEY = 'pkchat_starred_messages_v1';

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadLocalChatThemes(): Record<string, ChatThemeConfig> {
  if (typeof window === 'undefined') return {};
  return safeJsonParse(window.localStorage.getItem(LOCAL_THEMES_KEY), {});
}

export function saveLocalChatTheme(chatId: string, theme: ChatThemeConfig | null): Record<string, ChatThemeConfig> {
  const current = loadLocalChatThemes();
  if (!theme) {
    delete current[chatId];
  } else {
    current[chatId] = theme;
  }
  try {
    window.localStorage.setItem(LOCAL_THEMES_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage quota issues
  }
  return current;
}

export function loadMutedChatIds(): string[] {
  if (typeof window === 'undefined') return [];
  return safeJsonParse(window.localStorage.getItem(MUTED_CHATS_KEY), []);
}

export function toggleMutedChatId(chatId: string): string[] {
  const current = new Set(loadMutedChatIds());
  if (current.has(chatId)) current.delete(chatId);
  else current.add(chatId);
  const next = Array.from(current);
  try {
    window.localStorage.setItem(MUTED_CHATS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadLockedChatIds(): string[] {
  if (typeof window === 'undefined') return [];
  return safeJsonParse(window.localStorage.getItem(LOCKED_CHATS_KEY), []);
}

export function toggleLockedChatId(chatId: string): string[] {
  const current = new Set(loadLockedChatIds());
  if (current.has(chatId)) current.delete(chatId);
  else current.add(chatId);
  const next = Array.from(current);
  try {
    window.localStorage.setItem(LOCKED_CHATS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function loadStarredMessageIds(): string[] {
  if (typeof window === 'undefined') return [];
  return safeJsonParse(window.localStorage.getItem(STARRED_MSGS_KEY), []);
}

export function toggleStarredMessageId(messageId: string): string[] {
  const current = new Set(loadStarredMessageIds());
  if (current.has(messageId)) current.delete(messageId);
  else current.add(messageId);
  const next = Array.from(current);
  try {
    window.localStorage.setItem(STARRED_MSGS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
