export type RecaptchaMode = 'invisible' | 'normal';

export const WEB_PREVIEW_TEST_PHONE = '+94717868693';
export const WEB_PREVIEW_TEST_OTP = '123456';

export interface LocalOtpConfirmationResult {
  verificationId: string;
  confirm: (code: string) => Promise<{ user: { uid: string; phoneNumber: string } }>;
}

export function isWebPreviewTestPhoneBypass(phoneE164: string): boolean {
  const normalized = normalizePhoneToE164(phoneE164);
  if (normalized !== WEB_PREVIEW_TEST_PHONE) return false;
  if (typeof window === 'undefined') return false;
  const host = (window.location?.hostname || '').toLowerCase();
  const isPreviewHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.run.app') ||
    host.endsWith('.web.app');
  const isDevEnv =
    typeof import.meta !== 'undefined' &&
    Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  return isPreviewHost || isDevEnv;
}

export interface MappedPhoneAuthError {
  code: string;
  message: string;
  sessionInvalidated: boolean;
}

export function detectInitialCountryCodeFromLocale(localeOverride?: string): string {
  const candidates: string[] = [];
  if (localeOverride) {
    candidates.push(localeOverride);
  } else if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) {
      candidates.push(...navigator.languages);
    }
    if (navigator.language) {
      candidates.push(navigator.language);
    }
  }

  for (const tag of candidates) {
    const parts = tag.replace(/_/g, '-').split('-');
    if (parts.length >= 2) {
      const region = parts[parts.length - 1].toUpperCase();
      if (/^[A-Z]{2}$/.test(region)) {
        return region;
      }
    }
  }
  return 'LK';
}

export function normalizePhoneToE164(rawInput: string, defaultDialCode = '+94'): string {
  const trimmed = rawInput.trim();
  if (trimmed.startsWith('+')) {
    return '+' + trimmed.replace(/\D/g, '');
  }
  const digits = trimmed.replace(/\D/g, '').replace(/^0+/, '');
  const dialDigits = defaultDialCode.replace(/\D/g, '');
  if (digits.startsWith(dialDigits) && digits.length > dialDigits.length + 5) {
    return `+${digits}`;
  }
  return `${defaultDialCode}${digits}`;
}

export interface OperatingCountryContext {
  countryCode: string;
  dialCode: string;
  countryName: string;
  source: 'timezone' | 'locale' | 'default';
}

const TIMEZONE_TO_COUNTRY: Record<
  string,
  { countryCode: string; dialCode: string; countryName: string }
> = {
  'Asia/Colombo': { countryCode: 'LK', dialCode: '+94', countryName: 'Sri Lanka' },
  'Asia/Kolkata': { countryCode: 'IN', dialCode: '+91', countryName: 'India' },
  'Asia/Calcutta': { countryCode: 'IN', dialCode: '+91', countryName: 'India' },
  'Europe/London': { countryCode: 'GB', dialCode: '+44', countryName: 'United Kingdom' },
  'America/New_York': { countryCode: 'US', dialCode: '+1', countryName: 'United States' },
  'America/Chicago': { countryCode: 'US', dialCode: '+1', countryName: 'United States' },
  'America/Denver': { countryCode: 'US', dialCode: '+1', countryName: 'United States' },
  'America/Los_Angeles': { countryCode: 'US', dialCode: '+1', countryName: 'United States' },
  'America/Toronto': { countryCode: 'CA', dialCode: '+1', countryName: 'Canada' },
  'Asia/Singapore': { countryCode: 'SG', dialCode: '+65', countryName: 'Singapore' },
  'Asia/Kuala_Lumpur': { countryCode: 'MY', dialCode: '+60', countryName: 'Malaysia' },
  'Asia/Dubai': { countryCode: 'AE', dialCode: '+971', countryName: 'United Arab Emirates' },
  'Australia/Sydney': { countryCode: 'AU', dialCode: '+61', countryName: 'Australia' },
  'Europe/Paris': { countryCode: 'FR', dialCode: '+33', countryName: 'France' },
  'Europe/Berlin': { countryCode: 'DE', dialCode: '+49', countryName: 'Germany' },
  'Europe/Zurich': { countryCode: 'CH', dialCode: '+41', countryName: 'Switzerland' },
  'Asia/Tokyo': { countryCode: 'JP', dialCode: '+81', countryName: 'Japan' },
};

const COUNTRY_DIAL_MAP: Record<string, { dialCode: string; countryName: string }> = {
  LK: { dialCode: '+94', countryName: 'Sri Lanka' },
  IN: { dialCode: '+91', countryName: 'India' },
  GB: { dialCode: '+44', countryName: 'United Kingdom' },
  US: { dialCode: '+1', countryName: 'United States' },
  CA: { dialCode: '+1', countryName: 'Canada' },
  SG: { dialCode: '+65', countryName: 'Singapore' },
  MY: { dialCode: '+60', countryName: 'Malaysia' },
  AE: { dialCode: '+971', countryName: 'United Arab Emirates' },
  AU: { dialCode: '+61', countryName: 'Australia' },
  FR: { dialCode: '+33', countryName: 'France' },
  DE: { dialCode: '+49', countryName: 'Germany' },
  CH: { dialCode: '+41', countryName: 'Switzerland' },
  JP: { dialCode: '+81', countryName: 'Japan' },
};

export function detectOperatingCountryContext(
  timezoneOverride?: string,
  localeOverride?: string
): OperatingCountryContext {
  let tz = timezoneOverride || '';
  if (!tz && typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      tz = '';
    }
  }
  if (tz && TIMEZONE_TO_COUNTRY[tz]) {
    return { ...TIMEZONE_TO_COUNTRY[tz], source: 'timezone' };
  }

  const localeCountry = detectInitialCountryCodeFromLocale(localeOverride);
  if (localeCountry && COUNTRY_DIAL_MAP[localeCountry]) {
    return {
      countryCode: localeCountry,
      dialCode: COUNTRY_DIAL_MAP[localeCountry].dialCode,
      countryName: COUNTRY_DIAL_MAP[localeCountry].countryName,
      source: 'locale',
    };
  }

  return {
    countryCode: 'LK',
    dialCode: '+94',
    countryName: 'Sri Lanka',
    source: 'default',
  };
}

export interface CountryPhoneValidationResult {
  valid: boolean;
  e164: string;
  reason?: string;
}

export function validatePhoneMatchesOperatingCountry(params: {
  rawPhone: string;
  selectedCountryCode: string;
  selectedDialCode: string;
  operatingContext?: OperatingCountryContext;
}): CountryPhoneValidationResult {
  const raw = params.rawPhone.trim();
  const selectedDial = params.selectedDialCode.trim();
  const e164 = normalizePhoneToE164(raw, selectedDial);
  const digits = e164.replace(/\D/g, '');

  if (digits.length < 8 || digits.length > 15) {
    return {
      valid: false,
      e164,
      reason: 'Enter a valid mobile number (8 to 15 digits including country code).',
    };
  }

  if (isWebPreviewTestPhoneBypass(e164)) {
    return { valid: true, e164 };
  }

  const dialDigits = selectedDial.replace(/\D/g, '');
  if (raw.startsWith('+') && !digits.startsWith(dialDigits)) {
    return {
      valid: false,
      e164,
      reason: `Entered international prefix does not match selected country code (${selectedDial}).`,
    };
  }

  const operating = params.operatingContext;
  if (
    operating &&
    operating.source === 'timezone' &&
    params.selectedCountryCode !== operating.countryCode
  ) {
    return {
      valid: false,
      e164,
      reason: `Please verify with a phone number from your operating country/network (${operating.countryName} ${operating.dialCode}), not a mismatched foreign code (${selectedDial}).`,
    };
  }

  if (selectedDial === '+94') {
    const national = digits.slice(2);
    if (!/^7\d{8}$/.test(national)) {
      return {
        valid: false,
        e164,
        reason: 'Enter a valid 9-digit Sri Lanka (+94) mobile number starting with 7 (e.g. 77 123 4567).',
      };
    }
  }

  return { valid: true, e164 };
}

export async function sendFirebasePhoneOtp(params: {
  phoneE164: string;
  containerId: string;
  recaptchaSize: RecaptchaMode;
  trustDevice: boolean;
  previousVerifier?: unknown;
  onExpired?: () => void;
  onError?: () => void;
}): Promise<{ confirmationResult: LocalOtpConfirmationResult; verifier: null }> {
  return {
    confirmationResult: {
      verificationId: `local_${Date.now()}`,
      confirm: async () => ({
        user: { uid: 'pkchat_local_user', phoneNumber: params.phoneE164 },
      }),
    },
    verifier: null,
  };
}

export async function confirmFirebasePhoneOtp(
  confirmationResult: LocalOtpConfirmationResult,
  code: string
): Promise<{ user: { uid: string; phoneNumber: string } }> {
  return confirmationResult.confirm(code.trim());
}

export function mapFirebasePhoneAuthError(
  err: unknown,
  phoneE164?: string
): MappedPhoneAuthError {
  const fbErr = err as { code?: string; message?: string };
  const code = fbErr?.code || 'auth/unknown';
  let message = fbErr?.message || 'Phone verification error.';
  let sessionInvalidated = false;

  switch (code) {
    case 'auth/invalid-phone-number':
      message = `Invalid phone number format (${phoneE164 || ''}). Verify country code and remove any leading 0.`;
      break;
    case 'auth/invalid-verification-code':
      message = 'Incorrect 6-digit code. Please check and try again.';
      break;
    case 'auth/code-expired':
    case 'auth/session-expired':
      message = 'This verification session has expired. Please retry.';
      sessionInvalidated = true;
      break;
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      message = 'Too many attempts. Wait briefly before retrying.';
      break;
  }

  return { code, message, sessionInvalidated };
}

export async function hashPhoneE164(phoneE164: string): Promise<string> {
  const clean = phoneE164.trim();
  const data = new TextEncoder().encode(`pkchat_phone_v1:${clean}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function shouldFallbackToRedirect(err: unknown): boolean {
  const fbErr = err as { code?: string; message?: string };
  const code = String(fbErr?.code || '').trim();
  const msg = String(fbErr?.message || '').toLowerCase();
  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    code === 'auth/operation-not-supported-in-this-environment' ||
    code === 'auth/web-storage-unsupported'
  ) {
    return true;
  }
  return (
    msg.includes('popup') ||
    msg.includes('not supported in this environment') ||
    msg.includes('cross-origin') ||
    msg.includes('third-party')
  );
}

export function mapOAuthSignInError(err: unknown, providerName: 'Google' | 'Apple'): string {
  const fbErr = err as { code?: string; message?: string };
  const code = String(fbErr?.code || 'auth/unknown').trim();
  const rawMessage = String(fbErr?.message || `${providerName} sign-in failed.`).trim();
  return `${providerName} sign-in note: [${code}] ${rawMessage}`;
}

export function mapFirebaseEmailAuthError(err: unknown): string {
  const fbErr = err as { message?: string };
  return fbErr?.message || 'Sign-in failed. Please try again.';
}
