import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Clock,
  ExternalLink,
  Globe,
  MapPin,
  Navigation,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { usePkChat } from '../context/PkChatContext';
import { translateText } from '../lib/api';
import { isAuthenticOfficialBulletin, isSafeOfficialGovHref } from '../lib/securityShield';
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
  filterVerifiedBulletinsForUserLocation,
  formatOfficialStatementTimestamp,
  getEmergencyAlertCategoryLabel,
  getOfficialWarningLevelMeta,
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
  filterVerifiedBulletinsForUserLocation,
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
  hazardFilter?: string;
  selectedLanguage?: DisasterAlertLanguageCode;
  onLanguageChange?: (lang: DisasterAlertLanguageCode) => void;
  onOpenSos?: () => void;
  onShareLiveLocation?: () => void;
}

const LANG_NAME_MAP: Record<DisasterAlertLanguageCode, string> = {
  ta: 'Tamil',
  en: 'English',
  si: 'Sinhala',
  hi: 'Hindi',
  ar: 'Arabic',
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
  hazardFilter = 'all',
  selectedLanguage,
  onLanguageChange,
  onOpenSos,
  onShareLiveLocation,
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

  // Subscribe to Supabase Realtime `public.disaster_alerts` (verifiedOfficial, active, non-expired)
  useEffect(() => {
    if (alertsOverride) return undefined;
    const unsub = subscribeSupabaseDisasterAlerts((items) => {
      setSupabaseAlerts(items);
    });
    return () => unsub();
  }, [alertsOverride]);

  const resolvedLocation = useMemo(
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
      countryCode:
        consentedLocation?.countryCode ||
        userProfile?.countryCode ||
        '',
      latitude: consentedLocation?.latitude,
      longitude: consentedLocation?.longitude,
      language: alertLang,
    }),
    [
      alertLang,
      consentedLocation?.city,
      consentedLocation?.country,
      consentedLocation?.countryCode,
      consentedLocation?.district,
      consentedLocation?.latitude,
      consentedLocation?.longitude,
      consentedLocation?.province,
      userLocation?.city,
      userLocation?.country,
      userLocation?.region,
      userProfile?.country,
      userProfile?.countryCode,
    ]
  );

  // Strict unified official government bulletin filtering for user's current country & GPS location
  const relevantAlerts = useMemo(() => {
    const baseList = alertsOverride
      ? alertsOverride.filter(
          (a) =>
            isAuthenticOfficialBulletin({
              title: a.title,
              description: a.description,
              officialSource: a.source,
              sourceUrl: a.sourceUrl,
            }).authentic
        )
      : mergeGlobalEmergencyAlerts(supabaseAlerts, disasterAlerts, 'newest_first');

    const locationMatched = filterVerifiedBulletinsForUserLocation(baseList, {
      country: resolvedLocation.country,
      countryCode: resolvedLocation.countryCode,
      city: resolvedLocation.city,
      region: resolvedLocation.region,
      latitude: resolvedLocation.latitude,
      longitude: resolvedLocation.longitude,
    });

    const filteredByHazard =
      !hazardFilter || hazardFilter === 'all'
        ? locationMatched
        : locationMatched.filter((item) => {
            const blob = `${item.hazardType || ''} ${item.category || ''} ${item.title} ${item.description} ${item.source}`.toLowerCase();
            if (hazardFilter === 'virus_outbreak') {
              return (
                item.hazardType === 'virus_outbreak' ||
                /\b(virus|corona|covid|pandemic|epidemic|outbreak|dengue|influenza|flu|mpox|ebola|sars|mers)\b/i.test(blob)
              );
            }
            if (hazardFilter === 'medical_emergency') {
              return (
                item.hazardType === 'medical_emergency' ||
                item.hazardType === 'health_alert' ||
                /\b(hospital|medical|health|who\b|cdc\b|clinical|quarantine|vaccine)\b/i.test(blob)
              );
            }
            return item.hazardType === hazardFilter || item.category === hazardFilter;
          });

    return filteredByHazard.slice(0, maxVisible);
  }, [
    alertsOverride,
    disasterAlerts,
    hazardFilter,
    maxVisible,
    resolvedLocation.city,
    resolvedLocation.country,
    resolvedLocation.countryCode,
    resolvedLocation.latitude,
    resolvedLocation.longitude,
    resolvedLocation.region,
    supabaseAlerts,
  ]);

  // Translate visible official bulletins when user switches language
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
      for (const alert of pending.slice(0, 12)) {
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

  // Strict Zero-Dummy Rule: if no active official government bulletin exists for the user's location, display NOTHING.
  if (relevantAlerts.length === 0) {
    return null;
  }

  const handleSosAction = () => {
    if (onOpenSos) {
      onOpenSos();
    } else {
      setActiveScreen('sos_emergency');
    }
  };

  const handleShareLiveLocationAction = () => {
    if (onShareLiveLocation) {
      onShareLiveLocation();
    } else {
      setActiveScreen('sos_emergency');
    }
  };

  const containerWidthClass =
    variant === 'chat_message'
      ? 'max-w-[94%] sm:max-w-[82%]'
      : 'max-w-3xl w-full';

  const primaryLangKey: 'ta' | 'en' | 'si' =
    alertLang === 'ta' || alertLang === 'si' ? alertLang : 'en';

  return (
    <div
      className="space-y-3"
      aria-label="PK Chat Official 🛡️✓ Verified Official Government Bulletins"
      data-verified-official="true"
    >
      {relevantAlerts.map((alert) => {
        const categoryMeta = getEmergencyAlertCategoryLabel(alert, alertLang);
        const warningMeta = getOfficialWarningLevelMeta(alert.severity);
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

        const affectedPlace =
          [alert.region, alert.country]
            .filter((part, idx, arr) => {
              const clean = (part || '').trim();
              if (!clean) return false;
              return idx === 0 || !arr[0].toLowerCase().includes(clean.toLowerCase());
            })
            .join(', ') || resolvedLocation.country || 'Affected Region';

        const verifiedGovUrl = isSafeOfficialGovHref(alert.sourceUrl) ? alert.sourceUrl : undefined;
        const isExtreme = warningMeta.level === 'extreme';
        const isWarning = warningMeta.level === 'warning';

        const warningBadgeStyle = isExtreme
          ? 'bg-rose-600 text-white border-rose-700'
          : isWarning
            ? 'bg-amber-600 text-white border-amber-700'
            : 'bg-[#0284c7] text-white border-[#0369a1]';

        const frameBorderStyle = isExtreme
          ? 'border-rose-400/90 dark:border-rose-700/90'
          : 'border-[#7dd3fc]/90 dark:border-sky-800/80';

        return (
          <article
            key={alert.id}
            data-verified-official="verifiedOfficial"
            className={`${containerWidthClass} rounded-2xl overflow-hidden bg-white/95 dark:bg-[#18242e]/95 backdrop-blur-md border ${frameBorderStyle} shadow-sm text-slate-900 dark:text-slate-100`}
          >
            {/* Official Government Statement Header Band */}
            <div className="px-3.5 py-2.5 bg-[#e6f4ff]/95 dark:bg-[#102030] border-b border-[#bae6fd]/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#0284c7] text-white shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#0369a1] dark:text-[#38bdf8]">
                    PK Chat Official 🛡️✓ · Official Government Bulletin
                  </p>
                  <p className="text-[12.5px] font-extrabold text-slate-900 dark:text-white truncate flex items-center gap-1">
                    <Building2 className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
                    <span className="truncate">{alert.source}</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold uppercase tracking-wide ${warningBadgeStyle}`}
                >
                  {warningMeta.label}
                </span>

                {/* Language Switcher */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenGlobeAlertId((prev) => (prev === alert.id ? null : alert.id))
                    }
                    aria-expanded={openGlobeAlertId === alert.id}
                    aria-label="Translate official bulletin"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-800 hover:bg-sky-100 dark:hover:bg-slate-700 border border-[#bae6fd] dark:border-slate-700 text-[10.5px] font-bold text-[#0369a1] dark:text-sky-200 transition-colors"
                  >
                    <span>
                      {DISASTER_ALERT_LANGUAGES.find((l) => l.code === alertLang)?.label || 'English'}
                    </span>
                    <Globe className="w-3 h-3" />
                  </button>
                  {openGlobeAlertId === alert.id && (
                    <div
                      role="menu"
                      aria-label="Select official bulletin language"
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
            </div>

            {/* Structured Official Metadata Grid: Affected Region/District & Timestamp */}
            <div className="px-3.5 py-2 bg-[#f5fbff] dark:bg-[#13202a] border-b border-slate-200/70 dark:border-slate-700/60 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11.5px]">
              <div className="flex items-start gap-1.5 min-w-0">
                <MapPin className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#38bdf8] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-bold text-slate-500 dark:text-slate-400 uppercase text-[10px] block">
                    Affected Region / District
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                    {affectedPlace}
                    {typeof alert.distanceKm === 'number'
                      ? ` (${Math.round(alert.distanceKm)} km from GPS)`
                      : ''}
                  </span>
                </div>
              </div>
              <div className="flex items-start gap-1.5 min-w-0">
                <Clock className="w-3.5 h-3.5 text-[#0284c7] dark:text-[#38bdf8] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-bold text-slate-500 dark:text-slate-400 uppercase text-[10px] block">
                    Official Bulletin Timestamp
                  </span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {formatOfficialStatementTimestamp(alert.issuedAt)}
                  </span>
                  {alert.expiresAt && (
                    <span className="block text-[10.5px] text-slate-500 dark:text-slate-400">
                      Valid until {formatOfficialStatementTimestamp(alert.expiresAt)}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Official Bulletin Text */}
            <div className="px-3.5 py-3 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#0369a1] dark:text-[#38bdf8]">
                {categoryMeta.emoji} {categoryMeta.label}
              </p>
              <h3 className="text-[14px] font-bold text-slate-900 dark:text-white leading-snug">
                {displayTitle}
              </h3>
              {displayDescription && displayDescription !== displayTitle && (
                <p className="text-[12.5px] text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                  {displayDescription}
                </p>
              )}
              {isTranslating && (
                <p className="text-[11px] italic text-[#0284c7] dark:text-[#38bdf8]">
                  {TRANSLATING_LABEL[primaryLangKey]}
                </p>
              )}
              {verifiedGovUrl && (
                <div className="pt-1">
                  <a
                    href={verifiedGovUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#0284c7] dark:text-[#38bdf8] hover:underline"
                  >
                    <span>Verify Official Government Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              )}
            </div>

            {/* Quick Safety Action Bar: Existing 8-Hour Live Location & 3-Contact Personal SOS (Zero 119/1998) */}
            <div className="px-3.5 py-2.5 bg-[#edf7ff]/90 dark:bg-[#101c26] border-t border-[#bae6fd]/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleShareLiveLocationAction}
                className="flex-1 min-w-[165px] px-3 py-1.5 rounded-lg bg-[#0284c7] hover:bg-[#0369a1] text-white text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Navigation className="w-3.5 h-3.5 shrink-0" />
                <span>Share 8h Live Location</span>
              </button>
              <button
                type="button"
                onClick={handleSosAction}
                className="flex-1 min-w-[165px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Personal SOS (3 Contacts)</span>
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export default MessengerDisasterAlerts;
