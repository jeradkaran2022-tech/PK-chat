import { DisasterAlert } from '../types/pkchat';
import { getSupabaseClient } from './supabaseClient';
import { isAuthenticOfficialBulletin, isSafeOfficialGovHref } from './securityShield';

export const TAMIL_AREAS: readonly string[] = [
  'jaffna',
  'யாழ்ப்பாணம்',
  'vavuniya',
  'வவுனியா',
  'kilinochchi',
  'கிளிநொச்சி',
  'mannar',
  'மன்னார்',
  'mullaitivu',
  'முல்லைத்தீவு',
  'trincomalee',
  'திருகோணமலை',
  'batticaloa',
  'மட்டக்களப்பு',
  'ampara',
  'அம்பாறை',
  'nuwara eliya',
  'நுவரெலியா',
  'badulla',
  'பதுளை',
  'tamil nadu',
  'தமிழ்நாடு',
  'chennai',
  'madurai',
  'coimbatore',
  'trichy',
];

export type DisasterAlertLanguageCode = 'en' | 'ta' | 'si' | 'hi' | 'ar';

export const DISASTER_ALERT_LANGUAGES: ReadonlyArray<{
  code: DisasterAlertLanguageCode;
  label: string;
}> = [
  { code: 'ta', label: 'தமிழ்' },
  { code: 'en', label: 'English' },
  { code: 'si', label: 'සිංහල' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'ar', label: 'العربية' },
];

export const EMERGENCY_CHANNEL_PRIMARY_LANGUAGES: ReadonlyArray<{
  code: 'ta' | 'en' | 'si';
  label: string;
}> = [
  { code: 'ta', label: 'தமிழ்' },
  { code: 'en', label: 'English' },
  { code: 'si', label: 'සිංහල' },
];

export const PK_EMERGENCY_ALERT_OFFICIAL_NAME = 'PK Emergency Alert Official';
export const EMERGENCY_ALERT_READ_CHANGED_EVENT = 'pkchat-emergency-alert-read-changed';

export interface PKFamilyCareLocation {
  city?: string;
  region?: string;
  country?: string;
  language?: DisasterAlertLanguageCode;
}

export interface PKFamilyCareMessage {
  language: DisasterAlertLanguageCode;
  headline: string;
  subtext: string;
  signOff: string;
}

const LOCALIZED_SAFETY_CARE_PACKS: Record<
  DisasterAlertLanguageCode,
  Omit<PKFamilyCareMessage, 'language'>
> = {
  en: {
    headline: 'Please take care and stay safe with your family.',
    subtext: 'Follow official local guidance and tap SOS immediately if you need emergency help.',
    signOff: 'With care for your well-being — Prashanth Keransiya',
  },
  ta: {
    headline: 'தயவுசெய்து உங்கள் குடும்பத்துடன் கவனமாகவும் பாதுகாப்பாகவும் இருங்கள்.',
    subtext: 'அதிகாரப்பூர்வ உள்ளூர் வழிகாட்டுதலைப் பின்பற்றுங்கள்; அவசர உதவிக்கு SOS பொத்தானைப் பயன்படுத்துங்கள்.',
    signOff: 'உங்கள் நலனில் அக்கறையுடன் — Prashanth Keransiya',
  },
  si: {
    headline: 'කරුණාකර ඔබේ පවුලේ අය සමඟ ප්‍රවේශමෙන් හා ආරක්ෂිතව සිටින්න.',
    subtext: 'නිල දේශීය උපදෙස් පිළිපදින්න; හදිසි උපකාර සඳහා වහාම SOS භාවිතා කරන්න.',
    signOff: 'ඔබේ යහපැවැත්ම පතමින් — Prashanth Keransiya',
  },
  hi: {
    headline: 'कृपया अपने परिवार के साथ सावधानी बरतें और सुरक्षित रहें।',
    subtext: 'आधिकारिक स्थानीय निर्देशों का पालन करें और आपातकालीन मदद के लिए तुरंत SOS दबाएं।',
    signOff: 'आपकी सुरक्षा की कामना के साथ — Prashanth Keransiya',
  },
  ar: {
    headline: 'يرجى توخي الحذر والبقاء بأمان مع عائلتك.',
    subtext: 'اتبع الإرشادات الرسمية المحلية واضغط على SOS فوراً إذا احتجت إلى مساعدة طارئة.',
    signOff: 'مع أطيب التمنيات بسلامتكم — Prashanth Keransiya',
  },
};

export function getPKFamilyCareMessage({
  language = 'en',
}: PKFamilyCareLocation = {}): PKFamilyCareMessage {
  const safeLang: DisasterAlertLanguageCode =
    language && language in LOCALIZED_SAFETY_CARE_PACKS ? language : 'en';
  const pack = LOCALIZED_SAFETY_CARE_PACKS[safeLang];
  return {
    language: safeLang,
    headline: pack.headline,
    subtext: pack.subtext,
    signOff: pack.signOff,
  };
}

export type EmergencyAlertCategoryKind =
  | 'virus'
  | 'medical'
  | 'nasa'
  | 'earthquake'
  | 'tsunami'
  | 'weather'
  | 'government';

export interface MessengerDisasterAlertItem {
  id: string;
  title: string;
  description: string;
  country: string;
  region: string;
  source: string;
  sourceUrl?: string;
  issuedAt?: unknown;
  expiresAt?: string | null;
  category?: string;
  hazardType?: string;
  isMajor?: boolean;
  severity?: string;
  wideScale?: boolean;
  isVerified?: boolean;
  isActive?: boolean;
  distanceKm?: number;
  latitude?: number;
  longitude?: number;
  translations?: Partial<
    Record<
      'en' | 'ta' | 'si',
      {
        title?: string;
        description?: string;
      }
    >
  >;
}

export interface EmergencyAlertBadgeMeta {
  kind: EmergencyAlertCategoryKind;
  emoji: string;
  labels: Record<'en' | 'ta' | 'si' | 'hi' | 'ar', string>;
}

const CATEGORY_BADGE_MAP: Record<EmergencyAlertCategoryKind, EmergencyAlertBadgeMeta> = {
  virus: {
    kind: 'virus',
    emoji: '🦠',
    labels: {
      en: 'Virus / Outbreak Alert',
      ta: 'வைரஸ் / தொற்றுநோய் எச்சரிக்கை',
      si: 'වෛරස් / වසංගත අනතුරු ඇඟවීම',
      hi: 'वायरस / महामारी चेतावनी',
      ar: 'تنبيه فيروس / وباء',
    },
  },
  medical: {
    kind: 'medical',
    emoji: '🏥',
    labels: {
      en: 'Medical / Health Emergency',
      ta: 'மருத்துவ / சுகாதார அவசரம்',
      si: 'වෛද්‍ය / සෞඛ්‍ය හදිසි නිවේදනය',
      hi: 'चिकित्सा / स्वास्थ्य आपातकाल',
      ar: 'طوارئ طبية / صحية',
    },
  },
  nasa: {
    kind: 'nasa',
    emoji: '🛰️',
    labels: {
      en: 'NASA Earth & Space Alert',
      ta: 'NASA விண்வெளி / பூமி எச்சரிக்கை',
      si: 'NASA අභ්‍යවකාශ / පෘථිවි අනතුරු ඇඟවීම',
      hi: 'NASA उपग्रह चेतावनी',
      ar: 'تنبيه ناسا',
    },
  },
  earthquake: {
    kind: 'earthquake',
    emoji: '🌋',
    labels: {
      en: 'Earthquake / Volcano Alert',
      ta: 'நிலநடுக்கம் / எரிமலை எச்சரிக்கை',
      si: 'භූමිකම්පා / ගිනිකඳු අනතුරු ඇඟවීම',
      hi: 'भूकंप / ज्वालामुखी चेतावनी',
      ar: 'تنبيه زلزال / بركان',
    },
  },
  tsunami: {
    kind: 'tsunami',
    emoji: '🌊',
    labels: {
      en: 'Tsunami / Flood Alert',
      ta: 'சுனாமி / வெள்ள எச்சரிக்கை',
      si: 'සුනාමි / ගංවතුර අනතුරු ඇඟවීම',
      hi: 'सुनामी / बाढ़ चेतावनी',
      ar: 'تحذير تسونامي / فيضان',
    },
  },
  weather: {
    kind: 'weather',
    emoji: '🚨',
    labels: {
      en: 'Severe Weather Alert',
      ta: 'கடுமையான வானிலை எச்சரிக்கை',
      si: 'දැඩි කාලගුණ අනතුරු ඇඟවීම',
      hi: 'गंभीर मौसम चेतावनी',
      ar: 'تنبيه طقس شديد',
    },
  },
  government: {
    kind: 'government',
    emoji: '🚨',
    labels: {
      en: 'Government Emergency Alert',
      ta: 'அரசாங்க அவசர எச்சரிக்கை',
      si: 'රජයේ හදිසි අනතුරු ඇඟවීම',
      hi: 'सरकारी आपातकालीन चेतावनी',
      ar: 'طوارئ حكومية رسمية',
    },
  },
};

export function resolveEmergencyAlertCategory(
  alert: Pick<MessengerDisasterAlertItem, 'category' | 'hazardType' | 'source' | 'title' | 'description'>
): EmergencyAlertBadgeMeta {
  const combined = `${alert.category || ''} ${alert.hazardType || ''} ${alert.source || ''} ${alert.title || ''} ${alert.description || ''}`.toLowerCase();

  if (
    /\b(virus|corona|covid|covid-19|pandemic|epidemic|outbreak|ebola|marburg|mpox|dengue|influenza|flu|nipah|zika|measles|cholera|sars|mers|h5n1|avian|pathogen|infection|வைரஸ்|கொரோனா|தொற்று)\b/i.test(
      combined
    )
  ) {
    return CATEGORY_BADGE_MAP.virus;
  }
  if (
    /\b(medical|health|who\b|world health|cdc\b|hospital|clinical|disease|ministry of health|public health|biohazard|quarantine|vaccine|மருத்துவ|சுகாதார)\b/i.test(
      combined
    )
  ) {
    return CATEGORY_BADGE_MAP.medical;
  }
  if (/\b(nasa|eonet|solar\s*flare|geomagnetic|asteroid|satellite|space\s*weather)\b/i.test(combined)) {
    return CATEGORY_BADGE_MAP.nasa;
  }
  if (/\b(tsunami|tidal\s*wave|flood|coastal\s*inundation|சுனாமி|வெள்ளம்)\b/i.test(combined)) {
    return CATEGORY_BADGE_MAP.tsunami;
  }
  if (/\b(earthquake|seismic|volcan|tremor|eruption|landslide|நிலநடுக்கம்|எரிமலை)\b/i.test(combined)) {
    return CATEGORY_BADGE_MAP.earthquake;
  }
  if (/\b(cyclone|hurricane|typhoon|storm|weather|tornado|heatwave|wildfire|வானிலை|புயல்)\b/i.test(combined)) {
    return CATEGORY_BADGE_MAP.weather;
  }
  return CATEGORY_BADGE_MAP.government;
}

export function getEmergencyAlertCategoryLabel(
  alert: Pick<MessengerDisasterAlertItem, 'category' | 'hazardType' | 'source' | 'title' | 'description'>,
  lang: DisasterAlertLanguageCode = 'en'
): { emoji: string; label: string; kind: EmergencyAlertCategoryKind } {
  const meta = resolveEmergencyAlertCategory(alert);
  return {
    emoji: meta.emoji,
    label: meta.labels[lang] || meta.labels.en,
    kind: meta.kind,
  };
}

export function toAlertTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof val === 'object') {
    const rec = val as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof rec.toMillis === 'function') return rec.toMillis();
    if (typeof rec.toDate === 'function') return rec.toDate().getTime();
    if (typeof rec.seconds === 'number') return rec.seconds * 1000;
  }
  return 0;
}

export function isEmergencyAlertActiveAndUnexpired(
  alert: Pick<MessengerDisasterAlertItem, 'expiresAt' | 'isActive' | 'isVerified'>,
  nowMs = Date.now()
): boolean {
  if (alert.isVerified === false) return false;
  if (alert.isActive === false) return false;
  if (alert.expiresAt) {
    const expMs = toAlertTimestampMs(alert.expiresAt);
    if (expMs > 0 && expMs <= nowMs) return false;
  }
  return true;
}

export function formatMessengerAlertTimeLabel(issuedAt: unknown): string {
  const ms = toAlertTimestampMs(issuedAt);
  if (!ms) return 'Live';
  try {
    return new Date(ms).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Live';
  }
}

export function formatOfficialStatementTimestamp(issuedAt: unknown): string {
  const ms = toAlertTimestampMs(issuedAt);
  if (!ms) return 'Issued Live';
  try {
    return new Date(ms).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Issued Live';
  }
}

export function getOfficialWarningLevelMeta(severity?: string): {
  label: string;
  level: 'extreme' | 'warning' | 'watch' | 'advisory';
} {
  const s = (severity || '').trim().toLowerCase();
  if (s === 'extreme' || s === 'critical' || s === 'red' || s === 'major') {
    return { label: 'RED ALERT · EXTREME WARNING', level: 'extreme' };
  }
  if (s === 'warning' || s === 'severe' || s === 'high' || s === 'amber' || s === 'orange') {
    return { label: 'OFFICIAL WARNING', level: 'warning' };
  }
  if (s === 'watch' || s === 'moderate') {
    return { label: 'OFFICIAL WATCH', level: 'watch' };
  }
  return { label: 'OFFICIAL ADVISORY', level: 'advisory' };
}

export function mapDisasterAlertToMessengerItem(
  alert: DisasterAlert
): MessengerDisasterAlertItem {
  const description =
    alert.evacuationInstructions ||
    alert.shelterAdvice ||
    `${alert.hazardType.replace(/_/g, ' ')} official advisory for ${alert.location || alert.country || 'affected zone'}.`;

  return {
    id: alert.alertId,
    title: alert.title,
    description,
    country: alert.country || '',
    region: alert.location || alert.country || 'Affected Area',
    source: alert.officialSource || '',
    sourceUrl: isSafeOfficialGovHref(alert.sourceUrl) ? alert.sourceUrl : undefined,
    issuedAt: alert.issuedAt,
    expiresAt: alert.expiresAt || null,
    hazardType: alert.hazardType,
    category: alert.hazardType,
    isMajor: alert.severity === 'extreme' || alert.severity === 'warning',
    severity: alert.severity,
    wideScale: alert.severity === 'extreme',
    isVerified: alert.verifiedOfficial === true,
    isActive: alert.status !== 'resolved',
    distanceKm: alert.distanceKm,
    latitude: alert.latitude,
    longitude: alert.longitude,
  };
}

export interface SupabaseDisasterAlertRow {
  id?: string | number;
  alert_id?: string;
  title?: string;
  headline?: string;
  description?: string;
  message?: string;
  body?: string;
  details?: string;
  category?: string;
  hazard_type?: string;
  alert_type?: string;
  country?: string;
  affected_country?: string;
  region?: string;
  affected_region?: string;
  location?: string;
  area?: string;
  source?: string;
  official_source?: string;
  agency?: string;
  source_url?: string;
  severity?: string;
  is_verified?: boolean;
  is_active?: boolean;
  expires_at?: string | null;
  issued_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  title_en?: string | null;
  title_ta?: string | null;
  title_si?: string | null;
  description_en?: string | null;
  description_ta?: string | null;
  description_si?: string | null;
  message_en?: string | null;
  message_ta?: string | null;
  message_si?: string | null;
  body_en?: string | null;
  body_ta?: string | null;
  body_si?: string | null;
}

export function mapSupabaseDisasterAlertRow(
  row: SupabaseDisasterAlertRow
): MessengerDisasterAlertItem | null {
  if (!row || typeof row !== 'object') return null;
  if (row.is_verified !== true || row.is_active !== true) return null;

  const expiresAt = typeof row.expires_at === 'string' && row.expires_at.trim() ? row.expires_at : null;
  if (expiresAt) {
    const expMs = Date.parse(expiresAt);
    if (!Number.isNaN(expMs) && expMs <= Date.now()) {
      return null;
    }
  }

  const rawId = row.alert_id ?? row.id;
  if (rawId === undefined || rawId === null || String(rawId).trim() === '') return null;

  const title = String(row.title || row.headline || row.title_en || 'Official Emergency Alert').trim();
  const description = String(
    row.description ||
      row.message ||
      row.body ||
      row.details ||
      row.description_en ||
      row.message_en ||
      row.body_en ||
      ''
  ).trim();
  const country = String(row.country || row.affected_country || 'Global').trim();
  const region = String(row.region || row.affected_region || row.location || row.area || country || 'Global').trim();
  const source = String(row.official_source || row.source || row.agency || 'Official Emergency Authority').trim();
  const category = String(row.category || row.hazard_type || row.alert_type || 'government_emergency').trim();
  const severity = String(row.severity || 'warning').trim().toLowerCase();

  const translations: MessengerDisasterAlertItem['translations'] = {};
  const enTitle = row.title_en || row.title || row.headline;
  const enDesc = row.description_en || row.message_en || row.body_en || description;
  if (enTitle || enDesc) {
    translations.en = {
      title: enTitle ? String(enTitle).trim() : undefined,
      description: enDesc ? String(enDesc).trim() : undefined,
    };
  }
  const taTitle = row.title_ta;
  const taDesc = row.description_ta || row.message_ta || row.body_ta;
  if (taTitle || taDesc) {
    translations.ta = {
      title: taTitle ? String(taTitle).trim() : undefined,
      description: taDesc ? String(taDesc).trim() : undefined,
    };
  }
  const siTitle = row.title_si;
  const siDesc = row.description_si || row.message_si || row.body_si;
  if (siTitle || siDesc) {
    translations.si = {
      title: siTitle ? String(siTitle).trim() : undefined,
      description: siDesc ? String(siDesc).trim() : undefined,
    };
  }

  const rawSourceUrl = typeof row.source_url === 'string' ? row.source_url.trim() : '';
  const authCheck = isAuthenticOfficialBulletin({
    title,
    description,
    officialSource: source,
    sourceUrl: rawSourceUrl,
  });
  if (!authCheck.authentic) {
    return null;
  }

  return {
    id: `sb_${String(rawId).trim()}`,
    title,
    description:
      description ||
      `Official government bulletin for ${region || country}. Follow local authority instructions immediately.`,
    country,
    region,
    source,
    sourceUrl: isSafeOfficialGovHref(rawSourceUrl) ? rawSourceUrl : undefined,
    issuedAt: row.issued_at || row.created_at || row.updated_at || new Date().toISOString(),
    expiresAt,
    category,
    hazardType: row.hazard_type || category,
    isMajor: severity === 'extreme' || severity === 'critical' || severity === 'high' || severity === 'warning',
    severity,
    wideScale: severity === 'extreme' || severity === 'critical',
    isVerified: true,
    isActive: true,
    translations: Object.keys(translations).length > 0 ? translations : undefined,
  };
}

/**
 * Fetches verified, active, non-expired emergency alerts from Supabase `public.disaster_alerts`
 * (project: pkchat calls / qhyicdzlwtfhpaeglxfs).
 */
export async function fetchSupabaseDisasterAlerts(): Promise<MessengerDisasterAlertItem[]> {
  try {
    const client = getSupabaseClient();
    const nowIso = new Date().toISOString();
    const { data, error } = await client
      .from('disaster_alerts')
      .select('*')
      .eq('is_verified', true)
      .eq('is_active', true)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .limit(100);

    if (error || !Array.isArray(data)) {
      return [];
    }

    return data
      .map((row) => mapSupabaseDisasterAlertRow(row as SupabaseDisasterAlertRow))
      .filter((item): item is MessengerDisasterAlertItem => item !== null)
      .sort((a, b) => toAlertTimestampMs(b.issuedAt) - toAlertTimestampMs(a.issuedAt));
  } catch {
    return [];
  }
}

/**
 * Subscribes to Supabase Realtime (`public.disaster_alerts`) so every verified, active,
 * non-expired global emergency alert streams directly to all users' PK Emergency Alert Official chat box.
 */
export function subscribeSupabaseDisasterAlerts(
  onUpdate: (alerts: MessengerDisasterAlertItem[]) => void
): () => void {
  let active = true;
  const byId = new Map<string, MessengerDisasterAlertItem>();

  const emitSorted = () => {
    if (!active) return;
    const nowMs = Date.now();
    const list: MessengerDisasterAlertItem[] = [];
    byId.forEach((item, key) => {
      if (isEmergencyAlertActiveAndUnexpired(item, nowMs)) {
        list.push(item);
      } else {
        byId.delete(key);
      }
    });
    list.sort((a, b) => toAlertTimestampMs(b.issuedAt) - toAlertTimestampMs(a.issuedAt));
    onUpdate(list);
  };

  void fetchSupabaseDisasterAlerts().then((initial) => {
    if (!active) return;
    initial.forEach((item) => byId.set(item.id, item));
    emitSorted();
  });

  const client = getSupabaseClient();
  const channelName = `pkchat_disaster_alerts_${Math.random().toString(36).slice(2, 8)}`;
  const channel = client
    .channel(channelName)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'disaster_alerts' },
      (payload) => {
        if (!active) return;
        if (payload.eventType === 'DELETE') {
          const oldRec = (payload.old || {}) as SupabaseDisasterAlertRow;
          const oldKey = oldRec.alert_id ?? oldRec.id;
          if (oldKey !== undefined && oldKey !== null) {
            byId.delete(`sb_${String(oldKey).trim()}`);
            emitSorted();
          }
          return;
        }
        const newRec = (payload.new || {}) as SupabaseDisasterAlertRow;
        const rawKey = newRec.alert_id ?? newRec.id;
        const mapped = mapSupabaseDisasterAlertRow(newRec);
        if (mapped) {
          byId.set(mapped.id, mapped);
        } else if (rawKey !== undefined && rawKey !== null) {
          byId.delete(`sb_${String(rawKey).trim()}`);
        }
        emitSorted();
      }
    )
    .subscribe();

  // Periodic expiration sweep every 60s so expired alerts drop cleanly without reload
  const sweepTimer =
    typeof window !== 'undefined'
      ? window.setInterval(() => {
          emitSorted();
        }, 60_000)
      : null;

  return () => {
    active = false;
    if (sweepTimer !== null) {
      window.clearInterval(sweepTimer);
    }
    try {
      void client.removeChannel(channel);
    } catch {
      // ignore cleanup error
    }
  };
}

export function mergeGlobalEmergencyAlerts(
  supabaseAlerts: MessengerDisasterAlertItem[],
  contextAlerts: DisasterAlert[],
  order: 'newest_first' | 'chat_chronological' = 'newest_first'
): MessengerDisasterAlertItem[] {
  const nowMs = Date.now();
  const map = new Map<string, MessengerDisasterAlertItem>();

  for (const item of supabaseAlerts) {
    if (!isEmergencyAlertActiveAndUnexpired(item, nowMs)) continue;
    const authentic = isAuthenticOfficialBulletin({
      title: item.title,
      description: item.description,
      officialSource: item.source,
      sourceUrl: item.sourceUrl,
    }).authentic;
    if (!authentic) continue;
    map.set(item.id, item);
  }

  for (const raw of contextAlerts) {
    if (raw.verifiedOfficial !== true || raw.status === 'resolved') continue;
    const mapped = mapDisasterAlertToMessengerItem(raw);
    if (!isEmergencyAlertActiveAndUnexpired(mapped, nowMs)) continue;
    const authentic = isAuthenticOfficialBulletin({
      title: mapped.title,
      description: mapped.description,
      officialSource: mapped.source,
      sourceUrl: mapped.sourceUrl,
    }).authentic;
    if (!authentic) continue;
    if (!map.has(mapped.id) && !map.has(`sb_${mapped.id}`)) {
      map.set(mapped.id, mapped);
    }
  }

  const list = Array.from(map.values());
  list.sort((a, b) => {
    const diff = toAlertTimestampMs(a.issuedAt) - toAlertTimestampMs(b.issuedAt);
    return order === 'chat_chronological' ? diff : -diff;
  });
  return list;
}

const CLIENT_COUNTRY_ALIASES: Record<string, string[]> = {
  lk: ['sri lanka', 'lk', 'lka'],
  in: ['india', 'in', 'ind'],
  us: ['united states', 'united states of america', 'usa', 'us'],
  gb: ['united kingdom', 'uk', 'gb', 'great britain', 'england', 'scotland', 'wales'],
  au: ['australia', 'au', 'aus'],
  ca: ['canada', 'ca', 'can'],
  jp: ['japan', 'jp', 'jpn'],
  id: ['indonesia', 'id', 'idn'],
  sg: ['singapore', 'sg', 'sgp'],
  my: ['malaysia', 'my', 'mys'],
  ae: ['united arab emirates', 'uae', 'ae', 'dubai', 'abu dhabi'],
  fr: ['france', 'fr', 'fra'],
  de: ['germany', 'de', 'deu'],
  it: ['italy', 'it', 'ita'],
  es: ['spain', 'es', 'esp'],
  nz: ['new zealand', 'nz', 'nzl'],
  ph: ['philippines', 'ph', 'phl'],
  th: ['thailand', 'th', 'tha'],
  bd: ['bangladesh', 'bd', 'bgd'],
  pk: ['pakistan', 'pk', 'pak'],
  za: ['south africa', 'za', 'zaf'],
};

function haversineClientKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Strict location + authenticity filter for the unified global official government bulletin system.
 * Returns ONLY active, authentic official government bulletins matching the user's current
 * country/district or within 450 km GPS proximity. Returns [] when none exist.
 */
export function filterVerifiedBulletinsForUserLocation(
  allAlerts: MessengerDisasterAlertItem[],
  userLoc: {
    country?: string;
    countryCode?: string;
    city?: string;
    region?: string;
    latitude?: number;
    longitude?: number;
  }
): MessengerDisasterAlertItem[] {
  const nowMs = Date.now();
  const cleanCountry = (userLoc.country || '').trim().toLowerCase();
  const cleanCode = (userLoc.countryCode || '').trim().toLowerCase();
  const cleanCity = (userLoc.city || '').trim().toLowerCase();
  const cleanRegion = (userLoc.region || '').trim().toLowerCase();
  const hasGps =
    typeof userLoc.latitude === 'number' &&
    typeof userLoc.longitude === 'number' &&
    Number.isFinite(userLoc.latitude) &&
    Number.isFinite(userLoc.longitude);

  const tokens = new Set<string>();
  if (cleanCountry) tokens.add(cleanCountry);
  if (cleanCode) tokens.add(cleanCode);
  for (const [code, aliases] of Object.entries(CLIENT_COUNTRY_ALIASES)) {
    if (cleanCode === code || (cleanCountry && aliases.includes(cleanCountry))) {
      tokens.add(code);
      aliases.forEach((a) => tokens.add(a));
    }
  }
  const matchTokens = Array.from(tokens).filter((t) => t.length >= 3);

  // If no location info exists at all yet, never display unrelated global noise
  if (matchTokens.length === 0 && !cleanCity && !cleanRegion && !hasGps) {
    return [];
  }

  const matched: MessengerDisasterAlertItem[] = [];
  for (const alert of allAlerts) {
    if (!isEmergencyAlertActiveAndUnexpired(alert, nowMs)) continue;
    const auth = isAuthenticOfficialBulletin({
      title: alert.title,
      description: alert.description,
      officialSource: alert.source,
      sourceUrl: alert.sourceUrl,
    });
    if (!auth.authentic) continue;

    let distKm = alert.distanceKm;
    if (
      distKm === undefined &&
      hasGps &&
      typeof alert.latitude === 'number' &&
      typeof alert.longitude === 'number'
    ) {
      distKm = haversineClientKm(
        userLoc.latitude as number,
        userLoc.longitude as number,
        alert.latitude,
        alert.longitude
      );
    }

    const withinGpsRadius = typeof distKm === 'number' && distKm <= 450;
    const hay = `${alert.country || ''} ${alert.region || ''} ${alert.title || ''} ${alert.source || ''}`.toLowerCase();
    const areaMatch =
      (cleanCity.length >= 3 && hay.includes(cleanCity)) ||
      (cleanRegion.length >= 3 && hay.includes(cleanRegion)) ||
      matchTokens.some((tok) => new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(hay));

    if (withinGpsRadius || areaMatch) {
      matched.push(distKm !== undefined ? { ...alert, distanceKm: distKm } : alert);
    }
  }

  return matched.sort((a, b) => toAlertTimestampMs(b.issuedAt) - toAlertTimestampMs(a.issuedAt));
}

export function filterRelevantMessengerAlerts(
  allAlerts: MessengerDisasterAlertItem[],
  userCountry: string
): MessengerDisasterAlertItem[] {
  const normalizedUserCountry = userCountry.trim().toLowerCase();
  const nowMs = Date.now();

  return [...allAlerts]
    .filter((alert) => {
      if (!isEmergencyAlertActiveAndUnexpired(alert, nowMs)) return false;

      const alertCountry = (alert.country || '').trim().toLowerCase();
      const isSameCountry =
        Boolean(normalizedUserCountry) &&
        Boolean(alertCountry) &&
        (alertCountry === normalizedUserCountry ||
          alertCountry.includes(normalizedUserCountry) ||
          normalizedUserCountry.includes(alertCountry));

      const isMajorWideAlert =
        alert.isMajor === true ||
        alert.severity === 'major' ||
        alert.severity === 'extreme' ||
        alert.severity === 'critical' ||
        alert.severity === 'high' ||
        alert.severity === 'warning' ||
        alert.wideScale === true;

      const catKind = resolveEmergencyAlertCategory(alert).kind;
      const isGlobalHealthOrNasa = catKind === 'virus' || catKind === 'medical' || catKind === 'nasa';

      return isSameCountry || isMajorWideAlert || isGlobalHealthOrNasa;
    })
    .sort((a, b) => toAlertTimestampMs(b.issuedAt) - toAlertTimestampMs(a.issuedAt));
}

function getLocalStorageSafe(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function getReadEmergencyAlertIds(uid?: string): string[] {
  const key = `pk_emergency_alert_read_${uid || 'default'}`;
  const raw = getLocalStorageSafe()?.getItem(key);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function markEmergencyAlertIdsRead(uid: string | undefined, ids: string[]): string[] {
  const cleanIds = ids.filter((id) => typeof id === 'string' && id.trim().length > 0);
  const existing = getReadEmergencyAlertIds(uid);
  const merged = Array.from(new Set([...existing, ...cleanIds])).slice(-400);
  try {
    getLocalStorageSafe()?.setItem(`pk_emergency_alert_read_${uid || 'default'}`, JSON.stringify(merged));
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(EMERGENCY_ALERT_READ_CHANGED_EVENT, { detail: merged }));
    }
  } catch {
    // ignore quota errors
  }
  return merged;
}
