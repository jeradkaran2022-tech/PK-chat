import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, PhoneCall } from 'lucide-react';
import { usePkChat } from '../context/PkChatContext';
import { translateText } from '../lib/api';
import { isAuthenticOfficialBulletin, isSafeOfficialGovHref } from '../lib/securityShield';
import { AlertLanguageDropdown } from './AlertLanguageDropdown';
import { PkGlobalAlertOfficialAvatar } from './OfficialChannelAvatars';
import {
  DISASTER_ALERT_LANGUAGES,
  DisasterAlertLanguageCode,
  EMERGENCY_CHANNEL_PRIMARY_LANGUAGES,
  MessengerDisasterAlertItem,
  OfficialEmergencyHelpline,
  PKFamilyCareLocation,
  PKFamilyCareMessage,
  PK_EMERGENCY_ALERT_OFFICIAL_NAME,
  PK_GLOBAL_ALERT_OFFICIAL_NAME,
  PK_GLOBAL_ALERT_SIGN_OFF,
  TAMIL_AREAS,
  filterRelevantMessengerAlerts,
  filterVerifiedBulletinsForUserLocation,
  formatMessengerAlertDateSeparator,
  formatMessengerAlertDateTimeLabel,
  getDisasterAlertLanguageMeta,
  getEmergencyAlertCategoryLabel,
  getMessengerAlertDayKey,
  getOfficialEmergencyHelplinesForAlert,
  getOfficialWarningLevelMeta,
  getPKFamilyCareMessage,
  isAppFounderGlobalAlertOwner,
  mapDisasterAlertToMessengerItem,
  mergeGlobalEmergencyAlerts,
  subscribeSupabaseVerifiedAlerts,
} from '../lib/messengerDisasterAlerts';

export {
  DISASTER_ALERT_LANGUAGES,
  EMERGENCY_CHANNEL_PRIMARY_LANGUAGES,
  PK_EMERGENCY_ALERT_OFFICIAL_NAME,
  PK_GLOBAL_ALERT_OFFICIAL_NAME,
  PK_GLOBAL_ALERT_SIGN_OFF,
  TAMIL_AREAS,
  filterRelevantMessengerAlerts,
  filterVerifiedBulletinsForUserLocation,
  getEmergencyAlertCategoryLabel,
  getOfficialEmergencyHelplinesForAlert,
  getPKFamilyCareMessage,
  isAppFounderGlobalAlertOwner,
  mapDisasterAlertToMessengerItem,
  type DisasterAlertLanguageCode,
  type MessengerDisasterAlertItem,
  type OfficialEmergencyHelpline,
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

const TRANSLATING_LABEL: Record<'ta' | 'en' | 'si', string> = {
  ta: 'தமிழில் மொழிபெயர்க்கப்படுகிறது...',
  en: 'Translating to English...',
  si: 'සිංහලට පරිවර්තනය වෙමින් පවතී...',
};

export function MessengerDisasterAlerts({
  userLocation,
  alertsOverride,
  maxVisible = 20,
  showAllGlobal = false,
  hazardFilter = 'all',
  selectedLanguage,
  onLanguageChange,
}: MessengerDisasterAlertsProps) {
  const {
    disasterAlerts,
    consentedLocation,
    userProfile,
    userAccount,
    supabaseUser,
    selectedCountry,
    isAdminUser,
  } = usePkChat();

  const [internalLang, setInternalLang] = useState<DisasterAlertLanguageCode>('en');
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

  // Subscribe directly to Supabase Realtime `public.verified_alerts` (is_official_verified = true, created_at ASC)
  useEffect(() => {
    if (alertsOverride) return undefined;
    const unsub = subscribeSupabaseVerifiedAlerts((items) => {
      setSupabaseAlerts(items);
    });
    return () => unsub();
  }, [alertsOverride]);

  const isFounderGlobal = useMemo(
    () =>
      Boolean(showAllGlobal) ||
      isAppFounderGlobalAlertOwner({
        phoneNumber: userAccount?.phoneNumber || supabaseUser?.phone || null,
        isVipFounder: isAdminUser,
      }),
    [isAdminUser, showAllGlobal, supabaseUser?.phone, userAccount?.phoneNumber]
  );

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
        selectedCountry?.name ||
        '',
      countryCode:
        consentedLocation?.countryCode ||
        userProfile?.countryCode ||
        selectedCountry?.code ||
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
      selectedCountry?.code,
      selectedCountry?.name,
      userLocation?.city,
      userLocation?.country,
      userLocation?.region,
      userProfile?.country,
      userProfile?.countryCode,
    ]
  );

  // Strict official verification + Founder Global / Traveler GPS location routing (created_at ascending)
  const relevantAlerts = useMemo(() => {
    const baseList = alertsOverride
      ? alertsOverride.filter(
          (a) =>
            (a.fromVerifiedAlertsTable === true && a.isVerified === true) ||
            isAuthenticOfficialBulletin({
              title: a.title,
              description: a.description,
              officialSource: a.source,
              sourceUrl: a.sourceUrl,
            }).authentic
        )
      : mergeGlobalEmergencyAlerts(supabaseAlerts, disasterAlerts, 'chat_chronological');

    const locationMatched = filterVerifiedBulletinsForUserLocation(
      baseList,
      {
        country: resolvedLocation.country,
        countryCode: resolvedLocation.countryCode,
        city: resolvedLocation.city,
        region: resolvedLocation.region,
        latitude: resolvedLocation.latitude,
        longitude: resolvedLocation.longitude,
      },
      { isFounderGlobal, sortOrder: 'asc' }
    );

    const filteredByHazard =
      !hazardFilter || hazardFilter === 'all'
        ? locationMatched
        : locationMatched.filter((item) => {
            const blob = `${item.hazardType || ''} ${item.category || ''} ${item.title} ${item.description} ${item.source}`.toLowerCase();
            if (hazardFilter === 'virus_outbreak') {
              return (
                item.hazardType === 'virus_outbreak' ||
                /\b(virus|corona|covid|pandemic|epidemic|outbreak|dengue|influenza|flu|mpox|ebola|sars|mers)\b/i.test(
                  blob
                )
              );
            }
            if (hazardFilter === 'medical_emergency') {
              return (
                item.hazardType === 'medical_emergency' ||
                item.hazardType === 'health_alert' ||
                /\b(hospital|medical|health|who\b|cdc\b|ecdc\b|clinical|quarantine|vaccine)\b/i.test(blob)
              );
            }
            if (hazardFilter === 'nasa_alert') {
              return (
                item.hazardType === 'nasa_alert' ||
                /\b(nasa|swpc|donki|solar|geomagnetic|space\s*weather|cme\b|eonet)\b/i.test(blob)
              );
            }
            return item.hazardType === hazardFilter || item.category === hazardFilter;
          });

    return filteredByHazard.length > maxVisible
      ? filteredByHazard.slice(-maxVisible)
      : filteredByHazard;
  }, [
    alertsOverride,
    disasterAlerts,
    hazardFilter,
    isFounderGlobal,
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
    const langMeta = getDisasterAlertLanguageMeta(langKey);
    const langName = langMeta.name || 'English';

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

  // Strict Zero-Dummy Rule: if no active official bulletin exists, render NOTHING.
  if (relevantAlerts.length === 0) {
    return null;
  }

  const primaryLangKey: 'ta' | 'en' | 'si' =
    alertLang === 'ta' || alertLang === 'si' ? alertLang : 'en';

  return (
    <div
      className="flex flex-col items-start gap-2.5 w-full"
      aria-label={`${PK_GLOBAL_ALERT_OFFICIAL_NAME} verified official alerts`}
      data-verified-official="true"
    >
      {relevantAlerts.map((alert, idx) => {
        const dayKey = getMessengerAlertDayKey(alert.createdAt, alert.issuedAt);
        const prevDayKey =
          idx > 0
            ? getMessengerAlertDayKey(relevantAlerts[idx - 1].createdAt, relevantAlerts[idx - 1].issuedAt)
            : null;
        const showDateSeparator = idx === 0 || dayKey !== prevDayKey;
        const exactDateTimeLabel = formatMessengerAlertDateTimeLabel(alert.createdAt, alert.issuedAt);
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
            .join(', ') || resolvedLocation.country || 'Affected Area';

        const verifiedGovUrl = isSafeOfficialGovHref(alert.sourceUrl) ? alert.sourceUrl : undefined;
        const helplines =
          alert.customHelplines && alert.customHelplines.length > 0
            ? alert.customHelplines
            : getOfficialEmergencyHelplinesForAlert(
                alert,
                resolvedLocation.country,
                resolvedLocation.countryCode
              );
        const isExtreme = warningMeta.level === 'extreme';
        const isWarning = warningMeta.level === 'warning';

        const severityTagClass = isExtreme
          ? 'text-rose-700 dark:text-rose-300'
          : isWarning
            ? 'text-amber-700 dark:text-amber-300'
            : 'text-[#0369a1] dark:text-[#38bdf8]';

        const shortDesc =
          displayDescription && displayDescription !== displayTitle
            ? displayDescription.length > 260
              ? `${displayDescription.slice(0, 257).trimEnd()}...`
              : displayDescription
            : '';

        return (
          <React.Fragment key={alert.id}>
            {showDateSeparator && (
              <div className="w-full flex justify-center my-0.5">
                <span className="px-3 py-0.5 rounded-full bg-[#e0f2fe]/95 dark:bg-[#182229]/95 border border-[#7dd3fc]/80 dark:border-slate-700 text-[11px] font-semibold text-[#000000] dark:text-[#d1d7db] shadow-2xs">
                  {formatMessengerAlertDateSeparator(alert.createdAt, alert.issuedAt)}
                </span>
              </div>
            )}
            <article
              data-verified-official="verifiedOfficial"
              className="w-fit max-w-[92%] sm:max-w-[78%] rounded-[14px] rounded-tl-[4px] px-3 py-2 pk-received-bubble-glass text-[#000000] dark:text-[#e9edef] space-y-1.5"
            >
            {/* Compact Sender Line + Inline Language Globe */}
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-[#0369a1] dark:text-[#38bdf8] flex items-center gap-1.5 min-w-0 truncate">
                <PkGlobalAlertOfficialAvatar size="xs" />
                <span className="truncate">{PK_GLOBAL_ALERT_OFFICIAL_NAME}</span>
                <span className={`font-extrabold ${severityTagClass}`}>
                  · {categoryMeta.emoji}
                </span>
              </p>

              <AlertLanguageDropdown
                selectedCode={alertLang}
                onSelect={handleLanguageSelect}
                variant="bubble"
                ariaLabel="Translate official alert"
              />
            </div>

            {/* Concise Official Alert Text */}
            <p className="text-[13px] font-bold leading-snug text-[#000000] dark:text-white break-words">
              {displayTitle}
            </p>
            {shortDesc && (
              <p className="text-[12.5px] leading-snug text-[#000000] dark:text-[#e9edef] break-words">
                {shortDesc}
              </p>
            )}
            {isTranslating && (
              <p className="text-[10.5px] italic text-[#0369a1] dark:text-[#38bdf8]">
                {alertLang === 'ta' || alertLang === 'si'
                  ? TRANSLATING_LABEL[primaryLangKey]
                  : `Translating to ${getDisasterAlertLanguageMeta(alertLang).name}...`}
              </p>
            )}

            {/* Compact Area + Official Source */}
            <p className="text-[11px] text-[#000000]/80 dark:text-[#aebac1] leading-snug">
              📍 {affectedPlace}
              {typeof alert.distanceKm === 'number' ? ` (${Math.round(alert.distanceKm)} km)` : ''} · 🏛️{' '}
              {verifiedGovUrl ? (
                <a
                  href={verifiedGovUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#0369a1] dark:text-[#38bdf8] hover:underline inline-flex items-center gap-0.5"
                >
                  <span>{alert.source}</span>
                  <ExternalLink className="w-2.5 h-2.5 inline" />
                </a>
              ) : (
                <span className="font-semibold">{alert.source}</span>
              )}
            </p>

            {/* Clickable Official Government Emergency Helplines */}
            {helplines.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] pt-0.5">
                <span className="font-semibold text-[#000000] dark:text-slate-200 inline-flex items-center gap-1">
                  <PhoneCall className="w-3 h-3 text-[#0284c7] dark:text-[#38bdf8] shrink-0" />
                  <span>Official Helpline:</span>
                </span>
                {helplines.map((h) => (
                  <a
                    key={`${alert.id}_${h.number}`}
                    href={`tel:${h.number.replace(/[^0-9+]/g, '')}`}
                    className="font-bold text-[#0369a1] dark:text-[#38bdf8] underline decoration-[#0284c7]/50 hover:text-[#0284c7] tabular-nums"
                  >
                    {h.label} ({h.number})
                  </a>
                ))}
              </div>
            )}

            {/* Mandatory Official Closing Sign-off + Exact Alert Date & Time */}
            <div className="pt-1 border-t border-sky-200/70 dark:border-white/10 space-y-1">
              <p className="text-[11.5px] leading-snug text-[#000000] dark:text-[#d1d7db] font-medium">
                {PK_GLOBAL_ALERT_SIGN_OFF}
              </p>
              <div className="flex justify-end">
                <time
                  dateTime={String(alert.createdAt || alert.issuedAt || '')}
                  className="text-[10.5px] font-semibold text-[#000000] dark:text-[#d1d7db] tabular-nums whitespace-nowrap"
                >
                  {exactDateTimeLabel}
                </time>
              </div>
            </div>
            </article>
          </React.Fragment>
        );
      })}
    </div>
  );
}

export default MessengerDisasterAlerts;
