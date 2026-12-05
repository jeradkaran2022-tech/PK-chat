import type { CallRecord, ChatMessage, ContactRecord, DirectChat } from '../types/pkchat';

export const PK_LOCAL_PHONE_KEY = 'pkchat_user_phone';
export const PK_LOCAL_PROFILE_KEY = 'pkchat_local_profile_v1';
export const PK_LOCAL_CALLS_KEY = 'pkchat_local_calls_v1';
export const PK_LOCAL_CHATS_KEY = 'pkchat_local_chats_v1';
export const PK_LOCAL_MESSAGES_KEY = 'pkchat_local_messages_v1';
export const PK_LOCAL_CONTACTS_KEY = 'pkchat_local_contacts_v1';

export interface PkLocalProfileSnapshot {
  uid: string;
  phoneNumber: string;
  fullName: string;
  about: string;
  bio: string;
  statusMessage: string;
  avatarUrl: string;
  country: string;
  countryCode: string;
  dialCode: string;
  preferredLanguage: string;
  preferredLanguageName: string;
  updatedAtIso: string;
}

const DEFAULT_LOCAL_PROFILE: PkLocalProfileSnapshot = {
  uid: 'pkchat_local_user',
  phoneNumber: '',
  fullName: 'PK Chat User',
  about: 'Hey there! I am using PK Chat.',
  bio: '',
  statusMessage: '',
  avatarUrl: '',
  country: 'Sri Lanka',
  countryCode: 'LK',
  dialCode: '+94',
  preferredLanguage: 'en',
  preferredLanguageName: 'English',
  updatedAtIso: new Date().toISOString(),
};

function safeGetStorageItem(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {
    // Ignore storage access restrictions
  }
  return null;
}

function safeSetStorageItem(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore quota or storage restrictions
  }
}

export function sanitizeLocalPhoneNumber(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const hasLeadingPlus = trimmed.startsWith('+');
  const digitsAndSpaces = trimmed.replace(/[^\d\s-]/g, '').replace(/\s+/g, ' ').trim();
  const compactDigits = digitsAndSpaces.replace(/\D/g, '');
  if (!compactDigits) return '';
  return (hasLeadingPlus ? '+' : '') + digitsAndSpaces.slice(0, 24);
}

export function loadLocalProfileSnapshot(): PkLocalProfileSnapshot {
  const directPhone = sanitizeLocalPhoneNumber(safeGetStorageItem(PK_LOCAL_PHONE_KEY) || '');
  const rawProfile = safeGetStorageItem(PK_LOCAL_PROFILE_KEY);
  if (rawProfile) {
    try {
      const parsed = JSON.parse(rawProfile) as Partial<PkLocalProfileSnapshot>;
      const mergedPhone = sanitizeLocalPhoneNumber(parsed.phoneNumber || directPhone);
      return {
        ...DEFAULT_LOCAL_PROFILE,
        ...parsed,
        uid: parsed.uid || DEFAULT_LOCAL_PROFILE.uid,
        phoneNumber: mergedPhone,
        fullName: (parsed.fullName || DEFAULT_LOCAL_PROFILE.fullName).trim().slice(0, 100),
        about: (parsed.about || DEFAULT_LOCAL_PROFILE.about).slice(0, 240),
        bio: (parsed.bio || '').slice(0, 300),
        statusMessage: (parsed.statusMessage || '').slice(0, 240),
        avatarUrl: (parsed.avatarUrl || '').slice(0, 200000),
        preferredLanguage: (parsed.preferredLanguage || 'en').slice(0, 16),
        preferredLanguageName: (parsed.preferredLanguageName || 'English').slice(0, 64),
      };
    } catch {
      // Fall through to default with directPhone
    }
  }
  return {
    ...DEFAULT_LOCAL_PROFILE,
    phoneNumber: directPhone,
  };
}

export function saveLocalProfileSnapshot(
  patch: Partial<PkLocalProfileSnapshot>
): PkLocalProfileSnapshot {
  const current = loadLocalProfileSnapshot();
  const nextPhone =
    patch.phoneNumber !== undefined
      ? sanitizeLocalPhoneNumber(patch.phoneNumber)
      : current.phoneNumber;
  const next: PkLocalProfileSnapshot = {
    ...current,
    ...patch,
    phoneNumber: nextPhone,
    fullName: (patch.fullName ?? current.fullName).trim().slice(0, 100) || 'PK Chat User',
    about: (patch.about ?? current.about).slice(0, 240),
    bio: (patch.bio ?? current.bio).slice(0, 300),
    statusMessage: (patch.statusMessage ?? current.statusMessage).slice(0, 240),
    avatarUrl: (patch.avatarUrl ?? current.avatarUrl).slice(0, 200000),
    updatedAtIso: new Date().toISOString(),
  };
  safeSetStorageItem(PK_LOCAL_PHONE_KEY, next.phoneNumber);
  safeSetStorageItem(PK_LOCAL_PROFILE_KEY, JSON.stringify(next));
  return next;
}

export function saveLocalPhoneNumber(rawPhone: string): PkLocalProfileSnapshot {
  const cleanPhone = sanitizeLocalPhoneNumber(rawPhone);
  return saveLocalProfileSnapshot({ phoneNumber: cleanPhone });
}

export function loadLocalCallRecords(): CallRecord[] {
  const raw = safeGetStorageItem(PK_LOCAL_CALLS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed.slice(0, 80) as CallRecord[])
      .filter((r) => Boolean(r && typeof r === 'object'))
      .map((r, idx) => ({
        ...r,
        callId:
          typeof r.callId === 'string' && r.callId.trim()
            ? r.callId.trim()
            : `local_call_${idx}_${Date.now()}`,
        participantIds: Array.isArray(r.participantIds) ? r.participantIds : [],
      }));
  } catch {
    return [];
  }
}

export function saveLocalCallRecords(records: CallRecord[]): void {
  safeSetStorageItem(PK_LOCAL_CALLS_KEY, JSON.stringify(records.slice(0, 80)));
}

export function loadLocalDirectChats(uid: string): DirectChat[] {
  const raw = safeGetStorageItem(PK_LOCAL_CHATS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.slice(0, 60) as DirectChat[];
      }
    } catch {
      // Fall through to defaults
    }
  }
  const nowIso = new Date().toISOString();
  return [
    {
      chatId: 'pk_chat_arun',
      participantIds: [uid, 'pk_contact_arun'],
      createdBy: uid,
      title: 'Arun Kumar',
      lastMessage: 'Hi! Ready for a quick PK Chat call?',
      lastSenderId: 'pk_contact_arun',
      updatedAt: nowIso,
      e2eeEnabled: true,
    },
    {
      chatId: 'pk_chat_meera',
      participantIds: [uid, 'pk_contact_meera'],
      createdBy: uid,
      title: 'Meera Nair',
      lastMessage: 'Good morning! Send me a voice note when free.',
      lastSenderId: 'pk_contact_meera',
      updatedAt: nowIso,
      e2eeEnabled: true,
    },
    {
      chatId: 'pk_chat_family',
      participantIds: [uid, 'pk_contact_karthik'],
      createdBy: uid,
      title: 'Karthik Raj',
      lastMessage: 'See you this evening! 👋',
      lastSenderId: 'pk_contact_karthik',
      updatedAt: nowIso,
      e2eeEnabled: true,
    },
  ];
}

export function saveLocalDirectChats(chats: DirectChat[]): void {
  safeSetStorageItem(PK_LOCAL_CHATS_KEY, JSON.stringify(chats.slice(0, 60)));
}

export function loadLocalContacts(uid: string): ContactRecord[] {
  const raw = safeGetStorageItem(PK_LOCAL_CONTACTS_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return (parsed.slice(0, 120) as ContactRecord[])
          .filter((c) => Boolean(c && typeof c === 'object'))
          .map((c, idx) => ({
            ...c,
            id:
              typeof c.id === 'string' && c.id.trim()
                ? c.id.trim()
                : `local_contact_id_${idx}`,
            contactUid:
              typeof c.contactUid === 'string' && c.contactUid.trim()
                ? c.contactUid.trim()
                : `local_contact_uid_${idx}`,
          }));
      }
    } catch {
      // Fall through to built-in starter contacts
    }
  }
  return [
    {
      id: 'pk_contact_rec_arun',
      ownerId: uid,
      contactUid: 'pk_contact_arun',
      displayName: 'Arun Kumar',
      phoneMasked: '+94 77 234 5678',
      country: 'Sri Lanka',
      preferredLanguage: 'en',
      blocked: false,
      reported: false,
    },
    {
      id: 'pk_contact_rec_meera',
      ownerId: uid,
      contactUid: 'pk_contact_meera',
      displayName: 'Meera Nair',
      phoneMasked: '+94 71 456 7890',
      country: 'Sri Lanka',
      preferredLanguage: 'ta',
      blocked: false,
      reported: false,
    },
    {
      id: 'pk_contact_rec_karthik',
      ownerId: uid,
      contactUid: 'pk_contact_karthik',
      displayName: 'Karthik Raj',
      phoneMasked: '+91 98401 22334',
      country: 'India',
      preferredLanguage: 'ta',
      blocked: false,
      reported: false,
    },
  ];
}

export function saveLocalContacts(contacts: ContactRecord[]): void {
  safeSetStorageItem(PK_LOCAL_CONTACTS_KEY, JSON.stringify(contacts.slice(0, 120)));
}

export function loadLocalMessages(): ChatMessage[] {
  const raw = safeGetStorageItem(PK_LOCAL_MESSAGES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-300) as ChatMessage[];
  } catch {
    return [];
  }
}

export function saveLocalMessages(messages: ChatMessage[]): void {
  // Strip overly large inline data payloads if quota is tight
  const trimmed = messages.slice(-250);
  safeSetStorageItem(PK_LOCAL_MESSAGES_KEY, JSON.stringify(trimmed));
}
