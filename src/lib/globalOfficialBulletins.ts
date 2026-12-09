import crypto from 'node:crypto';
import {
  isAuthenticOfficialBulletin,
  isSafeOfficialGovHref,
  isVerifiedOfficialDisasterAgency,
} from './securityShield';

export type OfficialBulletinHazardType =
  | 'earthquake'
  | 'tsunami'
  | 'flood'
  | 'severe_weather'
  | 'cyclone'
  | 'landslide'
  | 'wildfire'
  | 'virus_outbreak'
  | 'medical_emergency'
  | 'health_alert'
  | 'nasa_alert'
  | 'government_emergency';

export interface IngestedOfficialBulletin {
  alertId: string;
  hazardType: OfficialBulletinHazardType;
  title: string;
  officialSource: string;
  sourceUrl: string;
  location: string;
  country?: string;
  regionCode?: string;
  latitude?: number;
  longitude?: number;
  expiresAt?: string;
  shelterAdvice?: string;
  evacuationInstructions?: string;
  severity: 'advisory' | 'watch' | 'warning' | 'extreme';
  issuedAt: string;
  status: 'active' | 'monitoring' | 'resolved';
}

export const OFFICIAL_GLOBAL_SOURCES_LIST: readonly string[] = [
  'Department of Meteorology (Sri Lanka) — meteo.gov.lk',
  'Disaster Management Centre (Sri Lanka) — dmc.gov.lk',
  'GDACS Global Disaster Alert & Coordination System (UN/EC)',
  'USGS Earthquake Hazards Program',
  'NOAA National Weather Service (CAP)',
  'NOAA Space Weather Prediction Center (SWPC)',
  'NASA EONET Earth Observatory',
  'NASA DONKI Space Weather Notifications',
  'MeteoAlarm EUMETNET (European Official National Weather Services)',
  'Japan Meteorological Agency (JMA)',
  'BMKG Indonesia',
  'WHO Disease Outbreak News',
  'ECDC Public Health Alerts',
];

const OFFICIAL_UA = 'PK-CHAT-OfficialBulletinMonitor/2.0 (verified-government-cap)';
const MAX_BULLETIN_AGE_MS = 72 * 60 * 60 * 1000;

const SRI_LANKA_DISTRICTS = [
  'Colombo',
  'Gampaha',
  'Kalutara',
  'Kandy',
  'Matale',
  'Nuwara Eliya',
  'Galle',
  'Matara',
  'Hambantota',
  'Jaffna',
  'Kilinochchi',
  'Mannar',
  'Vavuniya',
  'Mullaitivu',
  'Batticaloa',
  'Ampara',
  'Trincomalee',
  'Kurunegala',
  'Puttalam',
  'Anuradhapura',
  'Polonnaruwa',
  'Badulla',
  'Monaragala',
  'Ratnapura',
  'Kegalle',
];

export function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractXmlTag(block: string, tagName: string): string {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const m = block.match(regex);
  return m ? decodeXmlEntities(m[1]) : '';
}

export function extractXmlAttr(block: string, tagName: string, attrName: string): string {
  const escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedAttr = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`<${escapedTag}[^>]*\\s${escapedAttr}=["']([^"']+)["'][^>]*>`, 'i');
  const m = block.match(regex);
  return m ? decodeXmlEntities(m[1]) : '';
}

export function classifyOfficialHazardType(text: string): OfficialBulletinHazardType {
  const lower = text.toLowerCase();
  if (/\b(solar\s*storm|solar\s*flare|geomagnetic|coronal\s*mass\s*ejection|cme\b|space\s*weather|radiation\s*storm|radio\s*blackout|proton\s*event)\b/.test(lower)) {
    return 'nasa_alert';
  }
  if (/\b(tsunami|tidal\s*wave)\b/.test(lower)) return 'tsunami';
  if (/\b(earthquake|seismic|tremor|quake|gempa)\b/.test(lower)) return 'earthquake';
  if (/\b(cyclone|hurricane|typhoon|tropical\s*storm|depression)\b/.test(lower)) return 'cyclone';
  if (/\b(landslide|mudslide|earth\s*slip|slope)\b/.test(lower)) return 'landslide';
  if (/\b(flood|inundation|river\s*level|flash\s*flood|overflow)\b/.test(lower)) return 'flood';
  if (/\b(wildfire|bushfire|forest\s*fire)\b/.test(lower)) return 'wildfire';
  if (/\b(virus|covid|corona|ebola|marburg|mpox|dengue|influenza|nipah|cholera|outbreak)\b/.test(lower)) {
    return 'virus_outbreak';
  }
  if (/\b(medical|health|epidemic|hospital|ministry\s*of\s*health)\b/.test(lower)) {
    return 'medical_emergency';
  }
  return 'severe_weather';
}

function sha1Short(input: string): string {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 16);
}

/**
 * Fetches verified official government disaster & weather bulletins in parallel
 * from Sri Lanka (meteo.gov.lk, dmc.gov.lk) and international official national CAP/RSS/JSON feeds.
 * Strictly blocks all social media, blogs, unverified news, and dummy/placeholder entries.
 */
export async function fetchAllOfficialGovernmentFeeds(): Promise<{
  bulletins: IngestedOfficialBulletin[];
  feedErrors: string[];
}> {
  const bulletins: IngestedOfficialBulletin[] = [];
  const feedErrors: string[] = [];

  const pushIfAuthentic = (item: IngestedOfficialBulletin) => {
    const check = isAuthenticOfficialBulletin({
      title: item.title,
      description: item.evacuationInstructions || item.shelterAdvice || '',
      officialSource: item.officialSource,
      sourceUrl: item.sourceUrl,
    });
    if (check.authentic) {
      bulletins.push(item);
    }
  };

  const tasks: Array<Promise<void>> = [
    // 1. Sri Lanka Department of Meteorology (meteo.gov.lk)
    (async () => {
      try {
        const res = await fetch(
          'https://meteo.gov.lk/index.php?option=com_content&view=category&id=11&format=feed&type=rss',
          {
            headers: { 'User-Agent': OFFICIAL_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
            signal: AbortSignal.timeout(4500),
          }
        );
        if (!res.ok) {
          feedErrors.push(`meteo.gov.lk HTTP ${res.status}`);
          return;
        }
        const xml = await res.text();
        const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
        for (const item of items.slice(0, 8)) {
          const title = extractXmlTag(item, 'title');
          const description = extractXmlTag(item, 'description');
          const link = extractXmlTag(item, 'link') || 'https://meteo.gov.lk/';
          const pubDate = extractXmlTag(item, 'pubDate');
          const issuedMs = pubDate ? Date.parse(pubDate) : Date.now();
          if (!title || (Number.isFinite(issuedMs) && Date.now() - issuedMs > MAX_BULLETIN_AGE_MS)) {
            continue;
          }
          const combinedText = `${title} ${description}`;
          if (
            !/\b(warning|advisory|red|amber|orange|cyclone|heavy\s*rain|strong\s*wind|lightning|thunder|rough\s*sea|flood|storm|heat|tsunami)\b/i.test(
              combinedText
            )
          ) {
            continue;
          }
          const matchedDistricts = SRI_LANKA_DISTRICTS.filter((d) =>
            new RegExp(`\\b${d}\\b`, 'i').test(combinedText)
          );
          const locationLabel =
            matchedDistricts.length > 0
              ? `${matchedDistricts.slice(0, 5).join(', ')} — Sri Lanka`
              : 'Sri Lanka (Islandwide Official Bulletin)';
          const isExtreme = /\b(red\s*alert|red\s*warning|extreme|severe\s*cyclone|tsunami)\b/i.test(combinedText);
          const isWarning = isExtreme || /\b(warning|amber|orange|strong\s*wind|heavy\s*rain)\b/i.test(combinedText);
          const safeIssued = Number.isFinite(issuedMs) ? issuedMs : Date.now();

          pushIfAuthentic({
            alertId: `lk_meteo_${sha1Short(`${title}:${pubDate}`)}`,
            hazardType: classifyOfficialHazardType(combinedText),
            title,
            officialSource: 'Department of Meteorology (Sri Lanka)',
            sourceUrl: isSafeOfficialGovHref(link) ? link : 'https://meteo.gov.lk/',
            location: locationLabel,
            country: 'Sri Lanka',
            regionCode: 'LK',
            latitude: 7.8731,
            longitude: 80.7718,
            shelterAdvice: description || title,
            severity: isExtreme ? 'extreme' : isWarning ? 'warning' : 'advisory',
            issuedAt: new Date(safeIssued).toISOString(),
            expiresAt: new Date(safeIssued + 24 * 60 * 60 * 1000).toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`meteo.gov.lk unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 2. Sri Lanka Disaster Management Centre (dmc.gov.lk)
    (async () => {
      try {
        const res = await fetch(
          'https://www.dmc.gov.lk/index.php?option=com_dmcreports&view=reports&Itemid=273&lang=en&format=feed&type=rss',
          {
            headers: { 'User-Agent': OFFICIAL_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
            signal: AbortSignal.timeout(4500),
          }
        );
        if (!res.ok) {
          feedErrors.push(`dmc.gov.lk HTTP ${res.status}`);
          return;
        }
        const xml = await res.text();
        const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
        for (const item of items.slice(0, 8)) {
          const title = extractXmlTag(item, 'title');
          const description = extractXmlTag(item, 'description');
          const link = extractXmlTag(item, 'link') || 'https://www.dmc.gov.lk/';
          const pubDate = extractXmlTag(item, 'pubDate');
          const issuedMs = pubDate ? Date.parse(pubDate) : Date.now();
          if (!title || (Number.isFinite(issuedMs) && Date.now() - issuedMs > MAX_BULLETIN_AGE_MS)) {
            continue;
          }
          const combinedText = `${title} ${description}`;
          if (
            !/\b(warning|alert|landslide|flood|evacuat|cyclone|tsunami|red|amber|river|reservoir|spill|disaster)\b/i.test(
              combinedText
            )
          ) {
            continue;
          }
          const matchedDistricts = SRI_LANKA_DISTRICTS.filter((d) =>
            new RegExp(`\\b${d}\\b`, 'i').test(combinedText)
          );
          const locationLabel =
            matchedDistricts.length > 0
              ? `${matchedDistricts.slice(0, 5).join(', ')} — Sri Lanka`
              : 'Sri Lanka — Disaster Management Centre Advisory Zone';
          const isExtreme = /\b(level\s*3|red\s*alert|evacuat|tsunami|major\s*flood)\b/i.test(combinedText);
          const safeIssued = Number.isFinite(issuedMs) ? issuedMs : Date.now();

          pushIfAuthentic({
            alertId: `lk_dmc_${sha1Short(`${title}:${pubDate}`)}`,
            hazardType: classifyOfficialHazardType(combinedText),
            title,
            officialSource: 'Disaster Management Centre (Sri Lanka)',
            sourceUrl: isSafeOfficialGovHref(link) ? link : 'https://www.dmc.gov.lk/',
            location: locationLabel,
            country: 'Sri Lanka',
            regionCode: 'LK',
            latitude: 7.8731,
            longitude: 80.7718,
            evacuationInstructions: description || title,
            severity: isExtreme ? 'extreme' : 'warning',
            issuedAt: new Date(safeIssued).toISOString(),
            expiresAt: new Date(safeIssued + 24 * 60 * 60 * 1000).toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`dmc.gov.lk unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 3. GDACS (UN/EC Global Disaster Alert and Coordination System — All Countries Worldwide)
    (async () => {
      try {
        const res = await fetch('https://www.gdacs.org/xml/rss.xml', {
          headers: { 'User-Agent': OFFICIAL_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) {
          feedErrors.push(`GDACS HTTP ${res.status}`);
          return;
        }
        const xml = await res.text();
        const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
        for (const item of items.slice(0, 20)) {
          const title = extractXmlTag(item, 'title');
          const description = extractXmlTag(item, 'description');
          const link = extractXmlTag(item, 'link') || 'https://www.gdacs.org/';
          const pubDate = extractXmlTag(item, 'pubDate');
          const alertLevel = extractXmlTag(item, 'gdacs:alertlevel').toLowerCase();
          const country = extractXmlTag(item, 'gdacs:country');
          const eventId = extractXmlTag(item, 'gdacs:eventid');
          const eventType = extractXmlTag(item, 'gdacs:eventtype').toUpperCase();
          const toDate = extractXmlTag(item, 'gdacs:todate');
          const rawLat = Number(extractXmlTag(item, 'geo:lat'));
          const rawLng = Number(extractXmlTag(item, 'geo:long'));
          if (!title) continue;

          const issuedMs = pubDate ? Date.parse(pubDate) : Date.now();
          if (alertLevel === 'green' && Number.isFinite(issuedMs) && Date.now() - issuedMs > 24 * 60 * 60 * 1000) {
            continue;
          }
          if (toDate && Number.isFinite(Date.parse(toDate)) && Date.parse(toDate) < Date.now() - 12 * 60 * 60 * 1000) {
            continue;
          }

          const hazardMap: Record<string, OfficialBulletinHazardType> = {
            EQ: 'earthquake',
            TC: 'cyclone',
            FL: 'flood',
            VO: 'earthquake',
            TS: 'tsunami',
            WF: 'wildfire',
            DR: 'severe_weather',
          };
          const hazardType = hazardMap[eventType] || classifyOfficialHazardType(`${title} ${description}`);
          const severity: IngestedOfficialBulletin['severity'] =
            alertLevel === 'red' ? 'extreme' : alertLevel === 'orange' ? 'warning' : 'advisory';

          pushIfAuthentic({
            alertId: `gdacs_${eventType || 'ev'}_${eventId || sha1Short(title)}`,
            hazardType,
            title,
            officialSource: 'GDACS Official Disaster Feed',
            sourceUrl: isSafeOfficialGovHref(link) ? link : 'https://www.gdacs.org/',
            location: country || 'Global Monitored Zone',
            country: country || undefined,
            regionCode: 'GLOBAL',
            latitude: Number.isFinite(rawLat) ? rawLat : undefined,
            longitude: Number.isFinite(rawLng) ? rawLng : undefined,
            shelterAdvice: description || title,
            severity,
            issuedAt: Number.isFinite(issuedMs) ? new Date(issuedMs).toISOString() : new Date().toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`GDACS feed unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 4. USGS Earthquake Hazards Program
    (async () => {
      try {
        const res = await fetch('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson', {
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) {
          feedErrors.push(`USGS HTTP ${res.status}`);
          return;
        }
        const data = (await res.json()) as {
          features?: Array<{
            id: string;
            geometry?: { coordinates?: [number, number, number?] };
            properties: {
              title: string;
              place: string;
              time: number;
              mag: number;
              tsunami: number;
              url: string;
            };
          }>;
        };
        for (const f of (data.features || []).slice(0, 12)) {
          const p = f.properties;
          const coords = f.geometry?.coordinates;
          const qLng = Array.isArray(coords) ? coords[0] : undefined;
          const qLat = Array.isArray(coords) ? coords[1] : undefined;
          const isTsunami = p.tsunami === 1;
          const placeStr = p.place || 'Global Seismic Region';
          const commaParts = placeStr.split(',').map((s) => s.trim()).filter(Boolean);
          const inferredCountry = commaParts.length > 1 ? commaParts[commaParts.length - 1] : undefined;
          pushIfAuthentic({
            alertId: `usgs_${f.id}`,
            hazardType: isTsunami ? 'tsunami' : 'earthquake',
            title: p.title || `M${p.mag} Earthquake`,
            officialSource: 'USGS Earthquake Hazards Program',
            sourceUrl: p.url || 'https://earthquake.usgs.gov/',
            location: placeStr,
            country: inferredCountry,
            regionCode: 'GLOBAL',
            latitude: qLat,
            longitude: qLng,
            shelterAdvice: isTsunami
              ? `Magnitude ${p.mag} seismic event with official tsunami advisory near ${placeStr}. Move inland and to higher ground immediately.`
              : `Magnitude ${p.mag} earthquake recorded by USGS near ${placeStr}. Drop, Cover, and Hold On during shaking and stay clear of damaged structures.`,
            severity: p.mag >= 6.5 ? 'extreme' : p.mag >= 5.5 ? 'warning' : 'advisory',
            issuedAt: new Date(p.time || Date.now()).toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`USGS feed unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 5. NOAA National Weather Service CAP Alerts (United States)
    (async () => {
      try {
        const res = await fetch('https://api.weather.gov/alerts/active?status=actual&severity=Extreme,Severe', {
          headers: { 'User-Agent': OFFICIAL_UA },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) {
          feedErrors.push(`NOAA NWS HTTP ${res.status}`);
          return;
        }
        const data = (await res.json()) as {
          features?: Array<{
            id: string;
            properties: {
              event: string;
              headline: string;
              description?: string;
              areaDesc: string;
              severity: string;
              sent: string;
              expires?: string;
              instruction?: string;
              '@id'?: string;
            };
          }>;
        };
        const currentMs = Date.now();
        for (const f of (data.features || []).slice(0, 12)) {
          const p = f.properties;
          if (p.expires && Date.parse(p.expires) <= currentMs) continue;
          const ev = (p.event || '').toLowerCase();
          const hazardType: OfficialBulletinHazardType = ev.includes('flood')
            ? 'flood'
            : ev.includes('tsunami')
              ? 'tsunami'
              : ev.includes('hurricane') || ev.includes('cyclone') || ev.includes('typhoon')
                ? 'cyclone'
                : 'severe_weather';
          const cleanId = `noaa_${(f.id || sha1Short(`${p.event}:${p.areaDesc}`)).slice(-24)}`;
          const bulletinBody = (p.instruction || p.description || '').replace(/\s+/g, ' ').trim();
          pushIfAuthentic({
            alertId: cleanId,
            hazardType,
            title: p.headline || p.event || 'Severe Weather Alert',
            officialSource: 'NOAA National Weather Service',
            sourceUrl: p['@id'] || 'https://www.weather.gov/',
            location: (p.areaDesc || 'United States').slice(0, 180),
            country: 'United States',
            regionCode: 'US',
            expiresAt: p.expires,
            evacuationInstructions: bulletinBody ? bulletinBody.slice(0, 520) : undefined,
            severity: p.severity === 'Extreme' ? 'extreme' : 'warning',
            issuedAt: p.sent || new Date().toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`NOAA feed unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 6. MeteoAlarm / EUMETNET (Official European National Meteorological Services CAP/Atom)
    (async () => {
      try {
        const res = await fetch('https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-europe', {
          headers: { 'User-Agent': OFFICIAL_UA, Accept: 'application/atom+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) {
          feedErrors.push(`MeteoAlarm HTTP ${res.status}`);
          return;
        }
        const xml = await res.text();
        const entries = xml.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
        for (const entry of entries.slice(0, 16)) {
          const title = extractXmlTag(entry, 'title');
          const event = extractXmlTag(entry, 'cap:event');
          const areaDesc = extractXmlTag(entry, 'cap:areaDesc');
          const severityRaw = extractXmlTag(entry, 'cap:severity').toLowerCase();
          const expires = extractXmlTag(entry, 'cap:expires');
          const sent = extractXmlTag(entry, 'cap:sent') || extractXmlTag(entry, 'updated');
          const author = extractXmlTag(entry, 'name') || 'MeteoAlarm (EUMETNET Official National Weather Services)';
          const link = extractXmlAttr(entry, 'link', 'href') || 'https://www.meteoalarm.org/';
          const entryId = extractXmlTag(entry, 'id');
          if (!title && !event) continue;
          if (expires && Number.isFinite(Date.parse(expires)) && Date.parse(expires) <= Date.now()) continue;
          if (severityRaw !== 'extreme' && severityRaw !== 'severe') continue;

          const safeUrl = isSafeOfficialGovHref(link) ? link : 'https://www.meteoalarm.org/';
          const agencyName = isVerifiedOfficialDisasterAgency(author, safeUrl).verified
            ? author
            : 'MeteoAlarm (EUMETNET Official National Weather Services)';

          pushIfAuthentic({
            alertId: `meteoalarm_${sha1Short(entryId || `${title}:${areaDesc}`)}`,
            hazardType: classifyOfficialHazardType(`${event} ${title}`),
            title: title || event,
            officialSource: agencyName,
            sourceUrl: safeUrl,
            location: areaDesc || 'Europe Official Warning Area',
            regionCode: 'GLOBAL',
            shelterAdvice: `${event || title}${areaDesc ? ` — Affected area: ${areaDesc}` : ''}`,
            severity: severityRaw === 'extreme' ? 'extreme' : 'warning',
            issuedAt: sent && Number.isFinite(Date.parse(sent)) ? new Date(sent).toISOString() : new Date().toISOString(),
            expiresAt: expires && Number.isFinite(Date.parse(expires)) ? new Date(expires).toISOString() : undefined,
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`MeteoAlarm feed unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 7. BMKG Indonesia Official Seismic/Tsunami Feed
    (async () => {
      try {
        const res = await fetch('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', {
          headers: { 'User-Agent': OFFICIAL_UA },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          Infogempa?: {
            gempa?: {
              DateTime?: string;
              Magnitude?: string;
              Wilayah?: string;
              Potensi?: string;
              Coordinates?: string;
            };
          };
        };
        const g = json.Infogempa?.gempa;
        if (!g?.DateTime || !g?.Wilayah) return;
        const issuedMs = Date.parse(g.DateTime);
        if (Number.isFinite(issuedMs) && Date.now() - issuedMs > MAX_BULLETIN_AGE_MS) return;
        const mag = Number(g.Magnitude || 0);
        if (mag < 5.0) return;
        const [latRaw, lngRaw] = (g.Coordinates || '').split(',').map(Number);
        pushIfAuthentic({
          alertId: `bmkg_${sha1Short(`${g.DateTime}:${g.Wilayah}`)}`,
          hazardType:
            /tsunami/i.test(g.Potensi || '') && !/tidak\s+berpotensi/i.test(g.Potensi || '')
              ? 'tsunami'
              : 'earthquake',
          title: `M${g.Magnitude} Earthquake — ${g.Wilayah}`,
          officialSource: 'BMKG Indonesia',
          sourceUrl: 'https://data.bmkg.go.id/',
          location: `${g.Wilayah}, Indonesia`,
          country: 'Indonesia',
          regionCode: 'ID',
          latitude: Number.isFinite(latRaw) ? latRaw : undefined,
          longitude: Number.isFinite(lngRaw) ? lngRaw : undefined,
          shelterAdvice: g.Potensi || `Official BMKG seismic bulletin for ${g.Wilayah}.`,
          severity: mag >= 6.5 ? 'extreme' : 'warning',
          issuedAt: Number.isFinite(issuedMs) ? new Date(issuedMs).toISOString() : new Date().toISOString(),
          status: 'active',
        });
      } catch {
        // Non-blocking regional feed
      }
    })(),

    // 8. NASA EONET Earth Observatory
    (async () => {
      try {
        const res = await fetch('https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=12', {
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) {
          feedErrors.push(`NASA EONET HTTP ${res.status}`);
          return;
        }
        const eData = (await res.json()) as {
          events?: Array<{
            id: string;
            title: string;
            link?: string;
            categories?: Array<{ id: string; title: string }>;
            sources?: Array<{ id: string; url: string }>;
            geometry?: Array<{ date: string; coordinates?: number[] }>;
          }>;
        };
        for (const ev of (eData.events || []).slice(0, 10)) {
          const catId = (ev.categories?.[0]?.id || '').toLowerCase();
          const hazardType: OfficialBulletinHazardType =
            catId === 'floods'
              ? 'flood'
              : catId === 'severestorms'
                ? 'cyclone'
                : catId === 'landslides'
                  ? 'landslide'
                  : catId === 'wildfires'
                    ? 'wildfire'
                    : 'severe_weather';
          const latestGeo = ev.geometry?.[ev.geometry.length - 1];
          const coords = latestGeo?.coordinates;
          const eLng = Array.isArray(coords) && typeof coords[0] === 'number' ? coords[0] : undefined;
          const eLat = Array.isArray(coords) && typeof coords[1] === 'number' ? coords[1] : undefined;
          const candidateUrl = ev.sources?.[0]?.url || ev.link || 'https://eonet.gsfc.nasa.gov/';
          const verifiedUrl = isSafeOfficialGovHref(candidateUrl)
            ? candidateUrl
            : 'https://eonet.gsfc.nasa.gov/';
          pushIfAuthentic({
            alertId: `eonet_${ev.id}`,
            hazardType,
            title: ev.title,
            officialSource: 'NASA EONET Earth Observatory',
            sourceUrl: verifiedUrl,
            location:
              typeof eLat === 'number' && typeof eLng === 'number'
                ? `${ev.title} (${eLat.toFixed(2)}, ${eLng.toFixed(2)})`
                : ev.title,
            regionCode: 'GLOBAL',
            latitude: eLat,
            longitude: eLng,
            severity: 'watch',
            issuedAt: latestGeo?.date || new Date().toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`NASA EONET feed unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 9. World Health Organization (WHO) Disease Outbreak News
    (async () => {
      try {
        const res = await fetch(
          'https://www.who.int/api/news/diseaseoutbreaknews?$orderby=PublicationDate%20desc&$top=8',
          {
            headers: { Accept: 'application/json', 'User-Agent': OFFICIAL_UA },
            signal: AbortSignal.timeout(4500),
          }
        );
        if (!res.ok) {
          feedErrors.push(`WHO HTTP ${res.status}`);
          return;
        }
        const whoData = (await res.json()) as {
          value?: Array<{
            Id?: string;
            DonId?: string;
            Title?: string;
            OverrideTitle?: string;
            Summary?: string;
            PublicationDate?: string;
            UrlName?: string;
          }>;
        };
        for (const item of (whoData.value || []).slice(0, 8)) {
          const rawTitle = String(item.OverrideTitle || item.Title || '').trim();
          if (!rawTitle) continue;
          const lower = rawTitle.toLowerCase();
          const isVirus =
            /\b(virus|covid|corona|ebola|marburg|mpox|flu|influenza|dengue|zika|nipah|measles|polio|mers|sars|avian|h5n1|chikungunya|lassa)\b/i.test(
              lower
            );
          const cleanSummary = String(item.Summary || '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 420);
          const dashParts = rawTitle.split(/\s*[–—-]\s*/);
          const inferredCountry =
            dashParts.length > 1 ? dashParts[dashParts.length - 1].trim().slice(0, 80) : '';
          const donSlug = item.UrlName ? String(item.UrlName).replace(/^\/+/, '') : '';
          pushIfAuthentic({
            alertId: `who_${String(item.DonId || item.Id || sha1Short(rawTitle)).slice(0, 60)}`,
            hazardType: isVirus ? 'virus_outbreak' : 'medical_emergency',
            title: rawTitle.slice(0, 180),
            officialSource: 'WHO Disease Outbreak News',
            sourceUrl: donSlug
              ? `https://www.who.int/emergencies/disease-outbreak-news/item/${donSlug}`
              : 'https://www.who.int/emergencies/disease-outbreak-news',
            location: inferredCountry || 'International Health Bulletin',
            country: inferredCountry || undefined,
            regionCode: 'GLOBAL',
            shelterAdvice:
              cleanSummary ||
              'Follow World Health Organization (WHO) and local Ministry of Health official guidance.',
            severity: 'warning',
            issuedAt: item.PublicationDate || new Date().toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`WHO feed unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 10. NOAA Space Weather Prediction Center (SWPC) — Official Solar Storm & Geomagnetic Alerts (Worldwide)
    (async () => {
      try {
        const res = await fetch('https://services.swpc.noaa.gov/products/alerts.json', {
          headers: { Accept: 'application/json', 'User-Agent': OFFICIAL_UA },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) {
          feedErrors.push(`NOAA SWPC HTTP ${res.status}`);
          return;
        }
        const rows = (await res.json()) as Array<{
          product_id?: string;
          issue_datetime?: string;
          message?: string;
        }>;
        const nowMs = Date.now();
        for (const row of (Array.isArray(rows) ? rows : []).slice(0, 10)) {
          const msg = String(row.message || '').trim();
          if (!msg) continue;
          const issuedStr = row.issue_datetime ? `${row.issue_datetime.replace(' ', 'T')}Z` : '';
          const issuedMs = issuedStr ? Date.parse(issuedStr) : nowMs;
          if (Number.isFinite(issuedMs) && nowMs - issuedMs > MAX_BULLETIN_AGE_MS) continue;
          const isSignificant =
            /\b(WARNING|ALERT|WATCH)\b/i.test(msg) &&
            /\b(Geomagnetic|K-index|Solar\s*Radiation|Radio\s*Blackout|X-ray\s*Flux|Proton|CME|G[2-5]|S[2-5]|R[2-5])\b/i.test(
              msg
            );
          if (!isSignificant) continue;

          const lines = msg
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          const headlineLine =
            lines.find((l) => /^(ALERT|WARNING|WATCH):/i.test(l)) ||
            lines.find((l) => /Geomagnetic|Solar|Radio Blackout|Proton/i.test(l)) ||
            'NOAA Space Weather Alert';
          const cleanTitle = headlineLine.replace(/^(ALERT|WARNING|WATCH):\s*/i, '').slice(0, 180);
          const summaryLines = lines
            .filter(
              (l) =>
                !/^(Space Weather Message Code|Serial Number|Issue Time|NOAA Space Weather Scale|www\.swpc)/i.test(l)
            )
            .slice(0, 4)
            .join(' ')
            .slice(0, 380);
          const isExtreme = /\b(G4|G5|S4|S5|R4|R5|EXTREME|SEVERE)\b/i.test(msg);
          const isWarning = isExtreme || /\b(WARNING|ALERT|G3|S3|R3)\b/i.test(msg);

          pushIfAuthentic({
            alertId: `swpc_${sha1Short(`${row.product_id || ''}:${row.issue_datetime || ''}:${cleanTitle}`)}`,
            hazardType: 'nasa_alert',
            title: `Space Weather: ${cleanTitle}`.slice(0, 180),
            officialSource: 'NOAA Space Weather Prediction Center (SWPC)',
            sourceUrl: 'https://www.swpc.noaa.gov/',
            location: 'Global (Earth Space Weather)',
            country: 'Global (Worldwide)',
            regionCode: 'GLOBAL',
            shelterAdvice:
              summaryLines ||
              'Official NOAA SWPC solar-storm / geomagnetic advisory. Minor GPS, radio, or satellite disruptions are possible.',
            severity: isExtreme ? 'extreme' : isWarning ? 'warning' : 'watch',
            issuedAt: Number.isFinite(issuedMs) ? new Date(issuedMs).toISOString() : new Date().toISOString(),
            expiresAt: new Date((Number.isFinite(issuedMs) ? issuedMs : nowMs) + 24 * 60 * 60 * 1000).toISOString(),
            status: 'active',
          });
        }
      } catch (err) {
        feedErrors.push(`NOAA SWPC unavailable: ${err instanceof Error ? err.message : 'network error'}`);
      }
    })(),

    // 11. NASA DONKI Official Space Weather Notifications (Solar Flares, CME, Geomagnetic Storms — Worldwide)
    (async () => {
      try {
        const startDate = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString().slice(0, 10);
        const res = await fetch(
          `https://kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get/notifications?startDate=${startDate}&type=all`,
          {
            headers: { Accept: 'application/json', 'User-Agent': OFFICIAL_UA },
            signal: AbortSignal.timeout(4500),
          }
        );
        if (!res.ok) return;
        const list = (await res.json()) as Array<{
          messageID?: string;
          messageType?: string;
          messageIssueTime?: string;
          messageURL?: string;
          messageBody?: string;
        }>;
        for (const item of (Array.isArray(list) ? list : []).slice(0, 6)) {
          const msgType = String(item.messageType || '').trim();
          if (!/^(CME|FLR|GST|SEP|RBE|IPS)$/i.test(msgType)) continue;
          const issuedMs = item.messageIssueTime ? Date.parse(item.messageIssueTime) : Date.now();
          if (Number.isFinite(issuedMs) && Date.now() - issuedMs > MAX_BULLETIN_AGE_MS) continue;
          const rawBody = String(item.messageBody || '').replace(/\s+/g, ' ').trim();
          const summaryMatch = rawBody.match(/##\s*Summary:\s*([^#]+)/i);
          const conciseSummary = (summaryMatch?.[1] || rawBody).trim().slice(0, 320);
          const typeLabels: Record<string, string> = {
            CME: 'Coronal Mass Ejection (CME)',
            FLR: 'Solar Flare Activity',
            GST: 'Geomagnetic Storm',
            SEP: 'Solar Energetic Particle Event',
            RBE: 'Radiation Belt Enhancement',
            IPS: 'Interplanetary Shock',
          };
          const url = item.messageURL && isSafeOfficialGovHref(item.messageURL)
            ? item.messageURL
            : 'https://kauai.ccmc.gsfc.nasa.gov/DONKI/';

          pushIfAuthentic({
            alertId: `nasa_donki_${sha1Short(item.messageID || `${msgType}:${item.messageIssueTime}`)}`,
            hazardType: 'nasa_alert',
            title: `NASA Space Weather: ${typeLabels[msgType.toUpperCase()] || msgType}`,
            officialSource: 'NASA DONKI Space Weather',
            sourceUrl: url,
            location: 'Global (Earth Space Weather)',
            country: 'Global (Worldwide)',
            regionCode: 'GLOBAL',
            shelterAdvice:
              conciseSummary ||
              'Official NASA DONKI space weather notification. Monitor official meteorological and aviation advisories.',
            severity: msgType.toUpperCase() === 'GST' ? 'warning' : 'watch',
            issuedAt: Number.isFinite(issuedMs) ? new Date(issuedMs).toISOString() : new Date().toISOString(),
            expiresAt: new Date((Number.isFinite(issuedMs) ? issuedMs : Date.now()) + 36 * 60 * 60 * 1000).toISOString(),
            status: 'active',
          });
        }
      } catch {
        // Non-blocking official NASA feed
      }
    })(),

    // 12. ECDC Official Public Health & Communicable Disease Threats Feed
    (async () => {
      try {
        const res = await fetch('https://www.ecdc.europa.eu/en/taxonomy/term/1505/feed', {
          headers: { 'User-Agent': OFFICIAL_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) return;
        const xml = await res.text();
        const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
        for (const item of items.slice(0, 5)) {
          const title = extractXmlTag(item, 'title');
          const description = extractXmlTag(item, 'description');
          const link = extractXmlTag(item, 'link') || 'https://www.ecdc.europa.eu/';
          const pubDate = extractXmlTag(item, 'pubDate');
          const issuedMs = pubDate ? Date.parse(pubDate) : Date.now();
          if (!title || (Number.isFinite(issuedMs) && Date.now() - issuedMs > MAX_BULLETIN_AGE_MS * 2)) continue;
          const combined = `${title} ${description}`;
          if (!/\b(outbreak|virus|threat|epidemic|disease|influenza|mpox|dengue|cholera|measles|health|alert)\b/i.test(combined)) {
            continue;
          }
          pushIfAuthentic({
            alertId: `ecdc_${sha1Short(`${title}:${pubDate}`)}`,
            hazardType: /\b(virus|influenza|mpox|dengue|measles|covid|ebola|outbreak)\b/i.test(combined)
              ? 'virus_outbreak'
              : 'medical_emergency',
            title: title.slice(0, 180),
            officialSource: 'ECDC Public Health Alerts',
            sourceUrl: isSafeOfficialGovHref(link) ? link : 'https://www.ecdc.europa.eu/',
            location: 'Europe / International Health Advisory',
            country: 'Global (Worldwide)',
            regionCode: 'GLOBAL',
            shelterAdvice:
              description.slice(0, 340) ||
              'Follow official ECDC and national Ministry of Health guidelines.',
            severity: 'advisory',
            issuedAt: Number.isFinite(issuedMs) ? new Date(issuedMs).toISOString() : new Date().toISOString(),
            status: 'active',
          });
        }
      } catch {
        // Non-blocking official health feed
      }
    })(),
  ];

  await Promise.allSettled(tasks);
  return { bulletins, feedErrors };
}
