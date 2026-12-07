import React, { useEffect, useMemo, useState } from 'react';
import { Clock, Globe, MapPin, ShieldAlert } from 'lucide-react';
import { usePkChat } from '../context/PkChatContext';
import { translateText } from '../lib/api';
import {
  DISASTER_ALERT_LANGUAGES,
  DisasterAlertLanguageCode,
  EMERGENCY_CHANNEL_PRIMARY_LANGUAGES,
  MessengerDisasterAlertItem,
  PKFamilyCareLocation,
  PKFamilyCareMessage,
  PK_EMERGENCY_ALERT_OFFICIAL_NAME,
  TAMIL_AREAS,
  filterRelevantMessengerAlerts,
  formatMessengerAlertTimeLabel,
  getEmergencyAlertCategoryLabel,
  getPKFamilyCareMessage,
  mapDisasterAlertToMessengerItem,
  mergeGlobalEmergencyAlerts,
  subscribeSupabaseDisasterAlerts,
} from '../lib/messengerDisasterAlerts';

export {
  DISASTER_ALERT_LANGUAGES,
  EMERGENCY_CHANNEL_PRIMARY_LANGUAGES,
  PK_EMERGENCY_ALERT_OFFICIAL_NAME,
  TAMIL_AREAS,
  filterRelevantMessengerAlerts,
  getEmergencyAlertCategoryLabel,
  getPKFamilyCareMessage,
  mapDisasterAlertToMessengerItem,
  type DisasterAlertLanguageCode,
  type MessengerDisasterAlertItem,
  type PKFamilyCareLocation,
  type PKFamilyCareMessage,
};

export interface MessengerDisasterAlertsProps {
  userLocation?: PKFamilyCareLocation | null;
  alertsOverride?: MessengerDisasterAlertItem[];
  maxVisible?: number;
  variant?: 'chat_message' | 'card';
  showAllGlobal?: boolean;
  showEmptyState?: boolean;
  selectedLanguage?: DisasterAlertLanguageCode;
  onLanguageChange?: (lang: DisasterAlertLanguageCode) => void;
  onOpenSos?: () => void;
}

const LANG_NAME_MAP: Record<DisasterAlertLanguageCode, string> = {
  ta: 'Tamil',
  en: 'English',
  si: 'Sinhala',
  hi: 'Hindi',
  ar: 'Arabic',
};

const EMPTY_STATE_COPY: Record<'ta' | 'en' | 'si', { title: string; subtitle: string }> = {
  ta: {
    title: 'தற்போது செயலில் உள்ள அவசர எச்சரிக்கைகள் எதுவும் இல்லை',
    subtitle:
      'அரசாங்கம், நிலநடுக்கம், சுனாமி, வானிலை, NASA மற்றும் வைரஸ் / மருத்துவ எச்சரிக்கைகள் சரிபார்க்கப்பட்டவுடன் இங்கே குறுஞ்செய்திகளாக உடனடியாக வரும்.',
  },
  en: {
    title: 'No active emergency alerts right now',
    subtitle:
      'Verified Government, Earthquake, Tsunami, Weather, NASA, and Virus / Medical alerts will appear here live as chat messages.',
  },
  si: {
    title: 'දැනට සක්‍රීය හදිසි අනතුරු ඇඟවීම් නොමැත',
    subtitle:
      'තහවුරු කළ රජයේ, භූමිකම්පා, සුනාමි, කාලගුණ, NASA සහ වෛරස් / වෛද්‍ය අනතුරු ඇඟවීම් මෙහි සජීවී පණිවිඩ ලෙස පෙන්වයි.',
  },
};

const TRANSLATING_LABEL: Record<'ta' | 'en' | 'si', string> = {
  ta: 'தமிழில் மொழிபெயர்க்கப்படுகிறது...',
  en: 'Translating to English...',
  si: 'සිංහලට පරිවර්තනය වෙමින් පවතී...',
};

export function MessengerDisasterAlerts({
  userLocation,
  alertsOverride,
  maxVisible = 20,
  variant = 'chat_message',
  showAllGlobal = false,
  showEmptyState = false,
  selectedLanguage,
  onLanguageChange,
  onOpenSos,
}: MessengerDisasterAlertsProps) {
  const { disasterAlerts, consentedLocation, userProfile, setActiveScreen } = usePkChat();

  const [internalLang, setInternalLang] = useState<DisasterAlertLanguageCode>('en');
  const [openGlobeAlertId, setOpenGlobeAlertId] = useState<string | null>(null);
  const [supabaseAlerts, setSupabaseAlerts] = useState<MessengerDisasterAlertItem[]>([]);
  const [translationCache, setTranslationCache] = useState<
    Record<string, { title: string; description: string }>
  >({});
  const [translatingKeys, setTranslatingKeys] = useState<Record<string, boolean>>({});

  const alertLang = selectedLanguage ?? internalLang;

  const handleLanguageSelect = (nextLang: DisasterAlertLanguageCode) => {
    if (onLanguageChange) {
      onLanguageChange(nextLang);
    } else {
      setInternalLang(nextLang);
    }
  };

  // Subscribe to Supabase Realtime `public.disaster_alerts` (is_verified=true, is_active=true, unexpired)
  useEffect(() => {
    if (alertsOverride) return undefined;
    const unsub = subscribeSupabaseDisasterAlerts((items) => {
      setSupabaseAlerts(items);
    });
    return () => unsub();
  }, [alertsOverride]);

  const resolvedLocation: PKFamilyCareLocation = useMemo(
    () => ({
      city:
        userLocation?.city ||
        consentedLocation?.city ||
        consentedLocation?.district ||
        '',
      region:
        userLocation?.region ||
        consentedLocation?.province ||
        consentedLocation?.district ||
        '',
      country:
        userLocation?.country ||
        consentedLocation?.country ||
        userProfile?.country ||
        '',
      language: alertLang,
    }),
    [
      alertLang,
      consentedLocation?.city,
      consentedLocation?.country,
      consentedLocation?.district,
      consentedLocation?.province,
      userLocation?.city,
      userLocation?.country,
      userLocation?.region,
      userProfile?.country,
    ]
  );

  const userCountry = resolvedLocation.country || '';
  const familyCareMsg = useMemo(
    () => getPKFamilyCareMessage({ ...resolvedLocation, language: alertLang }),
    [alertLang, resolvedLocation]
  );

  const relevantAlerts = useMemo(() => {
    if (alertsOverride) {
      const list = showAllGlobal
        ? [...alertsOverride]
        : filterRelevantMessengerAlerts(alertsOverride, userCountry);
      return list.slice(0, maxVisible);
    }

    const merged = mergeGlobalEmergencyAlerts(
      supabaseAlerts,
      disasterAlerts,
      showAllGlobal ? 'chat_chronological' : 'newest_first'
    );

    if (showAllGlobal) {
      return merged.slice(-maxVisible);
    }

    return filterRelevantMessengerAlerts(merged, userCountry).slice(0, maxVisible);
  }, [alertsOverride, disasterAlerts, maxVisible, showAllGlobal, supabaseAlerts, userCountry]);

  // Translate visible alerts into selected language (ta / en / si / hi / ar) when pre-translated columns aren't already provided
  useEffect(() => {
    if (relevantAlerts.length === 0) return;
    let cancelled = false;

    const langKey = alertLang;
    const langName = LANG_NAME_MAP[langKey] || 'English';

    const pending = relevantAlerts.filter((alert) => {
      if (langKey === 'en') {
        const hasNonAscii = /[^\x20-\x7E]/.test(`${alert.title} ${alert.description}`);
        if (!hasNonAscii) return false;
      }
      if (
        (langKey === 'en' || langKey === 'ta' || langKey === 'si') &&
        alert.translations?.[langKey]?.title &&
        alert.translations?.[langKey]?.description
      ) {
        return false;
      }
      const cacheKey = `${alert.id}::${langKey}`;
      return !translationCache[cacheKey];
    });

    if (pending.length === 0) return;

    const runTranslations = async () => {
      for (const alert of pending.slice(0, 15)) {
        if (cancelled) return;
        const cacheKey = `${alert.id}::${langKey}`;
        setTranslatingKeys((prev) => ({ ...prev, [cacheKey]: true }));
        try {
          const [tTitle, tDesc] = await Promise.all([
            translateText({
              text: alert.title,
              targetLanguage: langKey,
              targetLanguageName: langName,
            }).catch(() => null),
            alert.description
              ? translateText({
                  text: alert.description,
                  targetLanguage: langKey,
                  targetLanguageName: langName,
                }).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (cancelled) return;
          setTranslationCache((prev) => ({
            ...prev,
            [cacheKey]: {
              title: tTitle?.translatedText?.trim() || alert.title,
              description: tDesc?.translatedText?.trim() || alert.description,
            },
          }));
        } finally {
          if (!cancelled) {
            setTranslatingKeys((prev) => {
              const next = { ...prev };
              delete next[cacheKey];
              return next;
            });
          }
        }
      }
    };

    void runTranslations();

    return () => {
      cancelled = true;
    };
  }, [alertLang, relevantAlerts, translationCache]);

  if (relevantAlerts.length === 0) {
    if (!showEmptyState) return null;
    const primaryLang: 'ta' | 'en' | 'si' =
      alertLang === 'ta' || alertLang === 'si' ? alertLang : 'en';
    const emptyCopy = EMPTY_STATE_COPY[primaryLang];
    return (
      <div className="flex items-end gap-2 justify-start">
        <div className="max-w-[88%] sm:max-w-[76%] rounded-2xl rounded-tl-sm px-3.5 py-2.5 bg-white/92 dark:bg-[#202c33]/92 border border-[#7dd3fc]/60 dark:border-slate-700 text-slate-800 dark:text-slate-100 shadow-xs space-y-1">
          <p className="text-[12px] font-bold text-[#0284c7] dark:text-[#38bdf8]">
            🚨 {PK_EMERGENCY_ALERT_OFFICIAL_NAME} ✓
          </p>
          <p className="text-[13px] font-semibold text-slate-900 dark:text-white">
            {emptyCopy.title}
          </p>
          <p className="text-[12px] text-slate-600 dark:text-slate-300 leading-relaxed">
            {emptyCopy.subtitle}
          </p>
        </div>
      </div>
    );
  }

  const handleSosAction = () => {
    if (onOpenSos) {
      onOpenSos();
    } else {
      setActiveScreen('sos_emergency');
    }
  };

  const bubbleWidthClass =
    variant === 'chat_message'
      ? 'max-w-[90%] sm:max-w-[78%]'
      : 'max-w-2xl';

  const primaryLangKey: 'ta' | 'en' | 'si' =
    alertLang === 'ta' || alertLang === 'si' ? alertLang : 'en';

  return (
    <div className="space-y-2.5" aria-label="PK Emergency Alert Official Chat Messages">
      {relevantAlerts.map((alert) => {
        const categoryMeta = getEmergencyAlertCategoryLabel(alert, alertLang);
        const cacheKey = `${alert.id}::${alertLang}`;
        const preTranslated =
          alertLang === 'en' || alertLang === 'ta' || alertLang === 'si'
            ? alert.translations?.[alertLang]
            : undefined;
        const cached = translationCache[cacheKey];
        const displayTitle = preTranslated?.title || cached?.title || alert.title;
        const displayDescription =
          preTranslated?.description || cached?.description || alert.description;
        const isTranslating = Boolean(translatingKeys[cacheKey]);

        const isLocalCountry =
          Boolean(userCountry) &&
          Boolean(alert.country) &&
          alert.country.trim().toLowerCase() === userCountry.trim().toLowerCase();

        const affectedPlace = [alert.country, alert.region]
          .filter((part, idx, arr) => {
            const clean = (part || '').trim();
            if (!clean) return false;
            return idx === 0 || clean.toLowerCase() !== (arr[0] || '').trim().toLowerCase();
          })
          .join(' · ') || 'Global';

        return (
          <div key={alert.id} className="flex items-end gap-2 justify-start">
            <div
              className={`${bubbleWidthClass} rounded-2xl rounded-tl-sm px-3.5 py-2.5 bg-white/95 dark:bg-[#202c33]/95 backdrop-blur-md border border-[#bae6fd]/80 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 shadow-xs space-y-1.5`}
            >
              {/* Message Sender + Category Marker + Affected Country/Region */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="text-[12px] font-bold text-[#0284c7] dark:text-[#38bdf8]">
                    {categoryMeta.emoji} {PK_EMERGENCY_ALERT_OFFICIAL_NAME} ✓
                  </span>
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-sky-200 inline-flex items-center gap-1">
                    {isLocalCountry ? (
                      <MapPin className="w-3 h-3 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
                    ) : (
                      <Globe className="w-3 h-3 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
                    )}
                    <span>{affectedPlace}</span>
                  </span>
                </div>

                {/* Single English + Globe (🌐) Language Switcher (Default English, Zero Hardcoded 3-Language Bar) */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGlobeAlertId((prev) => (prev === alert.id ? null : alert.id))
                    }
                    aria-expanded={openGlobeAlertId === alert.id}
                    aria-label="Switch emergency alert language"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#e8f5ff] dark:bg-slate-800/90 hover:bg-sky-100 dark:hover:bg-slate-700 border border-[#bae6fd]/80 dark:border-slate-700 text-[10.5px] font-bold text-[#0369a1] dark:text-sky-200 transition-colors"
                  >
                    <span>
                      {DISASTER_ALERT_LANGUAGES.find((l) => l.code === alertLang)?.label || 'English'}
                    </span>
                    <Globe className="w-3 h-3" />
                  </button>
                  {openGlobeAlertId === alert.id && (
                    <div
                      role="menu"
                      aria-label="Select alert language"
                      className="absolute right-0 mt-1 w-36 max-h-48 overflow-y-auto rounded-xl bg-white dark:bg-[#182229] border border-sky-200 dark:border-slate-700 shadow-lg py-1 z-20"
                    >
                      {DISASTER_ALERT_LANGUAGES.map((lang) => {
                        const active = alertLang === lang.code;
                        return (
                          <button
                            key={lang.code}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              handleLanguageSelect(lang.code);
                              setOpenGlobeAlertId(null);
                            }}
                            className={`w-full px-2.5 py-1 text-left text-[11px] flex items-center justify-between gap-1.5 transition-colors ${
                              active
                                ? 'bg-sky-50 dark:bg-sky-950/60 font-bold text-[#0284c7] dark:text-[#38bdf8]'
                                : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="truncate">{lang.label}</span>
                            {active && <span>✓</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Plain Sequential Chat Message Text */}
              <div className="space-y-1 text-[13.5px] leading-relaxed">
                <p className="text-[11.5px] font-bold text-rose-700 dark:text-rose-300">
                  {categoryMeta.emoji} {categoryMeta.label}
                </p>
                <p className="font-semibold text-slate-900 dark:text-white leading-snug">
                  {displayTitle}
                </p>
                {displayDescription && (
                  <p className="text-[13px] text-slate-700 dark:text-slate-200 whitespace-pre-line">
                    {displayDescription}
                  </p>
                )}
                {isTranslating && (
                  <p className="text-[11px] italic text-[#0284c7] dark:text-[#38bdf8]">
                    {TRANSLATING_LABEL[primaryLangKey]}
                  </p>
                )}
                <p className="text-[12px] text-slate-600 dark:text-slate-300 pt-0.5">
                  {familyCareMsg.headline}
                </p>
              </div>

              {/* Compact Chat Bubble Footer: Verified Source, Quick SOS & Double-Tick Timestamp */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="truncate max-w-[65%]">
                  ✓ {alert.source || 'Official Authority'}
                </span>
                <div className="flex items-center gap-2 shrink-0 ml-auto">
                  <button
                    type="button"
                    onClick={handleSosAction}
                    className="px-2 py-0.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10.5px] font-bold inline-flex items-center gap-1"
                  >
                    <ShieldAlert className="w-3 h-3" />
                    <span>SOS</span>
                  </button>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="w-3 h-3" />
                    <span>{formatMessengerAlertTimeLabel(alert.issuedAt)}</span>
                    <span className="text-[#0284c7] dark:text-[#38bdf8] font-bold">✓✓</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default MessengerDisasterAlerts;
