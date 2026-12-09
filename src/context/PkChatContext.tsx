import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ConfirmationResult,
  GoogleAuthProvider,
  RecaptchaVerifier,
  Timestamp,
  User,
  browserLocalPersistence,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getRedirectResult,
  limit,
  onAuthStateChanged,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  setPersistence,
  signInAnonymously,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateDoc,
  where,
} from '../lib/firebase';
import {
  broadcastChatActivityToSupabase,
  broadcastDeleteMessageForEveryoneInSupabase,
  broadcastEditMessageInSupabase,
  broadcastSupabaseCallSignal,
  buildActiveCallSignalTopic,
  buildUserCallSignalTopic,
  deleteStatusInSupabase,
  deleteTemporaryCompletedCallFromSupabase,
  deleteTemporaryDeliveredMessageFromSupabase,
  fetchActiveStatusesFromSupabase,
  fetchChatMessagesFromSupabase,
  fetchPendingScheduledMessagesFromSupabase,
  fetchPhoneProfileFromSupabase,
  fetchProfileFromSupabase,
  fetchRecentCallsFromSupabase,
  fetchRecentUserMessagesFromSupabase,
  fetchStatusLikesFromSupabase,
  lookupPhoneProfileInSupabase,
  markMessageDeliveredInSupabase,
  markMessageReadInSupabase,
  publishMessageToSupabase,
  publishStatusToSupabase,
  savePhoneProfileToSupabase,
  saveProfileToSupabase,
  saveScheduledMessageToSupabase,
  saveSosAlertToSupabase,
  saveStatusLikeToSupabase,
  sendEmailOtpWithSupabase,
  subscribeAllUserMessagesFromSupabase,
  subscribeChatMessagesFromSupabase,
  subscribeGlobalOnlinePresenceInSupabase,
  subscribeStatusLikesFromSupabase,
  subscribeStatusesFromSupabase,
  subscribeUserCallSignalsFromSupabase,
  updateScheduledMessageStatusInSupabase,
  updateSosAlertInSupabase,
  updateStatusInSupabase,
  updateUserLastSeenInSupabase,
  uploadVerifiedEyePhotoToSupabaseStorage,
  verifyEmailOtpWithSupabase,
  type ChatActivityEvent,
  type ChatActivityKind,
  type MessageMutationEvent,
} from '../lib/supabaseRealtime';
import {
  applyLocalDeleteForEveryone,
  applyLocalMessageEdit,
  loadLocalFirstCalls,
  loadLocalFirstMessages,
  mergeMessageListsSafely,
  mergeMessageRecord,
  persistCallAndAckCleanup,
  persistMessageAndAckCleanup,
  saveLocalFirstCall,
  saveLocalFirstMessage,
  saveLocalFirstMessagesBatch,
} from '../lib/localFirstStorage';
import { PK_BACKUP_RESTORED_EVENT } from '../lib/backupRestore';
import {
  isValidFaceDescriptor,
  loadLocalRegisteredPhotoAccounts,
  saveRegisteredPhotoAccountLocally,
  type RegisteredPhotoAccount,
} from '../lib/photoFaceMatcher';
import {
  ENABLE_QA_BOT,
  QA_BOT_CHAT_ID,
  QA_BOT_NAME,
  QA_BOT_TOGGLE_EVENT,
  QA_BOT_UID,
  buildQaBotContact,
  buildQaBotDirectChat,
  buildQaBotProfile,
  buildQaBotWelcomeMessage,
  generateQaBotReplyText,
  isQaBotEnabled,
} from '../lib/qaTestBot';
import {
  initiateSosPhoneDial,
  resolveSosEmergencyDialNumber,
} from '../hooks/useCompassAndSos';
import {
  ALL_SCREENS_META,
  BUILT_IN_WALLPAPERS,
  COUNTRIES,
  LANGUAGES,
} from '../data/constants';
import {
  AllowlistedRemediationAction,
  CallRecord,
  ChatMessage,
  ConsentedLocation,
  ContactRecord,
  ContactRequest,
  CountryOption,
  DirectChat,
  DisasterAlert,
  EmergencyContact,
  GlobalSecurityState,
  GmailApprovalRequest,
  GroupChat,
  GuardianScanResult,
  LanguageOption,
  LanguagePreference,
  LocationConsentRecord,
  PaymentRecord,
  PhoneDirectoryEntry,
  PrivacyVisibilityOption,
  ProfileMediaRecord,
  ScheduledPost,
  ScreenId,
  SecurityAuditLog,
  SecurityIncident,
  SecurityLogItem,
  SosAlert,
  StatusPrivacyMode,
  StatusReactionRecord,
  StatusUpdate,
  StatusViewerRecord,
  SubscriptionRecord,
  TranslatedMessage,
  UserAccount,
  UserDevice,
  UserProfile,
  PkChatUserMode,
  UserSettings,
  WallpaperItem,
} from '../types/pkchat';
import { WORLD_LANGUAGES_CATALOG } from '../data/worldLanguages';
import {
  OperationType,
  auth,
  authPersistenceReady,
  createGoogleAuthProvider,
  db,
  handleFirestoreError,
  isTransientFirestoreError,
  testFirestoreConnection,
} from '../lib/firebase';
import {
  detectPlatformLabel,
  encryptE2eeText,
  getOrCreateDeviceId,
  getOrCreateE2eeKeyPair,
  hashPin,
  isMessageExpiredByBurnTimer,
  secureShredMediaObjectUrl,
  secureShredTextPayload,
  verifyPin,
} from '../lib/crypto';
import { initNativePushNotifications } from '../lib/nativePushNotifications';
import {
  isNativeCapacitorApp,
  signInWithSupabaseGoogleOAuth,
  signOutNativeFirebaseAuth,
} from '../lib/nativeGoogleAuth';
import { getSupabaseClient } from '../lib/supabaseClient';
import {
  OtpReadinessStatus,
  fetchOfficialDisasters,
  fetchOtpStatus,
  fetchSecurityStatus,
  fetchWorldLanguagesCatalog,
  isStaticHostedWithoutApi,
  recheckSecurityStatus,
  refreshWorldLanguagesCatalog,
  requestSmsGatewayOtp,
  requestVoiceCallOtp,
  resolveAdminThreat,
  resolveApiUrl,
  runGuardianAudit,
  sendGmailApprovalRequest,
  translateBatch,
  translateText,
  triggerAdminTestIncident,
  validateProfileImageUpload,
  validateSubscriptionAction,
  verifyGatewayOtp,
  verifyGmailApprovalReply,
} from '../lib/api';
import { getSecurityCopyForLanguage } from '../lib/securityTranslations';
import { isAuthenticOfficialBulletin } from '../lib/securityShield';
import { announceSecurityStatusVoice } from '../lib/securityTts';
import { playNotificationTone, startUrgentSosSiren, stopUrgentSosSiren } from '../lib/audioTones';
import {
  PK_APP_EXPERIENCE,
  loginWithFirebasePhoneOrEmail,
} from '../lib/pkExperienceController';
import { markOfficialIdsRead } from '../lib/officialInboxEngine';
import {
  EMERGENCY_SIREN_CHANNEL,
  EMERGENCY_SIREN_EVENT,
  EmergencySirenAlertPayload,
  dispatchLocalEmergencySirenBroadcast,
  formatSosOnTheWayMessage,
  formatSosSirenChatPayload,
  getFastAccurateGps,
  isIntentionalDataOff,
  isLowDataPackageActive,
  parseSosSirenChatPayload,
  setIntentionalDataOff,
} from '../lib/connectivityAndDnd';
import { triggerOfflineSimSmsSos } from '../lib/offlineSmsSos';
import {
  OfflineQueuedMessageRecord,
  enqueueOfflineMessage,
  getOfflineOutbox,
  queuedRecordToChatMessage,
  removeOfflineOutboxItem,
} from '../lib/offlineOutbox';
import {
  WEATHER_UPDATED_EVENT,
  WeatherSnapshot,
  getInstantWeatherSnapshot,
  refreshWeatherSnapshotIfNeeded,
} from '../lib/weatherService';
import {
  WEB_PREVIEW_TEST_OTP,
  confirmFirebasePhoneOtp,
  detectInitialCountryCodeFromLocale,
  hashPhoneE164,
  isValidVerifiedPhone,
  isWebPreviewTestPhoneBypass,
  mapFirebasePhoneAuthError,
  mapOAuthSignInError,
  normalizePhoneToE164,
  sendFirebasePhoneOtp,
  shouldFallbackToRedirect,
} from '../lib/phoneAuth';
import {
  isVipFounderFreeNumber,
  setActiveUserMode,
  STANDARD_FREE_TRIAL_DAYS,
} from '../lib/subscriptionBilling';
import { deleteProfilePhotosFromStorage, uploadProfilePhotoToStorage } from '../lib/profileStorage';
import {
  STATUS_TTL_MS,
  computeAuthorizedViewerIds,
  deleteStatusMediaFromStorage,
  isStatusActive,
  loadLocalStatuses,
  saveLocalStatuses,
  toEpochMs,
  uploadStatusMedia,
} from '../lib/statusMedia';
import {
  deleteMessageForEveryoneInRtdb,
  deleteStatusFromRtdb,
  editMessageInRtdb,
  publishCallToRtdb,
  publishMessageToRtdb,
  publishStatusToRtdb,
  setChatTypingInRtdb,
  setUserOnlinePresenceInRtdb,
  subscribeChatMessagesFromRtdb,
  subscribeUserCallsFromRtdb,
  updateCallInRtdb,
} from '../lib/realtimeDb';
import { mergeCallRecordLists } from '../lib/callSignaling';
import {
  loadLocalCallRecords,
  loadLocalContacts,
  loadLocalDirectChats,
  loadLocalMessages,
  loadLocalProfileSnapshot,
  saveLocalCallRecords,
  saveLocalContacts,
  saveLocalDirectChats,
  saveLocalMessages,
  saveLocalPhoneNumber,
  saveLocalProfileSnapshot,
  sanitizeLocalPhoneNumber,
} from '../lib/pkLocalProfile';
import { reverseGeocodeConsentedCoords } from '../lib/emergencyService';
import {
  autoDeleteCountryEmergencyData,
  clearLegacySosPreseedCaches,
} from '../lib/countryEmergencyCleanup';
import {
  analyzeImageDataUrlForExplicitContent,
  detectExplicitSexualContent,
} from '../lib/securityShield';

const DEFAULT_SECURITY_STATE: GlobalSecurityState = {
  stateId: 'global',
  status: 'NORMAL',
  threatLevel: 'low',
  reasonCode: 'SYSTEM_HEALTHY',
  restrictLogin: false,
  restrictMessages: false,
  restrictAccountChanges: false,
  restrictCalls: false,
  recheckIntervalSeconds: 10,
  threatResolved: true,
  lockdownStartedAt: null,
  recoveringStartedAt: null,
  updatedBy: 'system',
};

const OWNER_EMAILS = new Set(['jeradkaran2022@gmail.com', 'jeradprasanth27@gmail.com']);

function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const rKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * rKm * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidHardenedGpsFix(lat?: number, lng?: number, accuracyMeters?: number): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) return false;
  if (typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters) && accuracyMeters > 50_000) {
    return false;
  }
  return true;
}

export interface HomeLocationCoords {
  latitude: number;
  longitude: number;
  label?: string;
  savedAtIso: string;
}

const HOME_LOCATION_STORAGE_KEY = 'pk_home_location_v1';

function readStoredHomeLocation(): HomeLocationCoords | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(HOME_LOCATION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<HomeLocationCoords>;
    if (!isValidHardenedGpsFix(parsed?.latitude, parsed?.longitude)) return null;
    return {
      latitude: Number(parsed.latitude!.toFixed(5)),
      longitude: Number(parsed.longitude!.toFixed(5)),
      label: typeof parsed.label === 'string' && parsed.label.trim() ? parsed.label.trim().slice(0, 80) : 'Home',
      savedAtIso: typeof parsed.savedAtIso === 'string' ? parsed.savedAtIso : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

interface PkChatContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  firestoreConnected: boolean;
  networkError: string | null;
  clearNetworkError: () => void;
  retryConnection: () => Promise<void>;
  activeScreen: ScreenId;
  setActiveScreen: (screen: ScreenId) => void;
  selectedCountry: CountryOption;
  setSelectedCountry: (country: CountryOption) => void;
  pendingPhone: string;
  setPendingPhone: (phone: string) => void;
  otpConfirmation: ConfirmationResult | null;
  otpChannelMode: 'firebase' | 'gateway' | 'preview_test';
  otpReadiness: OtpReadinessStatus | null;
  refreshOtpReadiness: (dialCode?: string) => Promise<OtpReadinessStatus | null>;
  isWebPreviewTestSession: boolean;
  isLocalPreviewSession: boolean;
  otpStatusMessage: string | null;
  otpError: string | null;
  otpErrorCode: string | null;
  sendPhoneOtp: (
    phoneE164: string,
    recaptchaContainerId: string,
    recaptchaSize?: 'invisible' | 'normal',
    trustedDevice?: boolean
  ) => Promise<boolean>;
  sendVoiceCallOtp: (phoneE164: string) => Promise<boolean>;
  verifyPhoneOtp: (code: string) => Promise<boolean>;
  supabaseUser: { id: string; email?: string | null; phone?: string | null } | null;
  isSessionLocked: boolean;
  sendEmailOtp: (email: string) => Promise<{ ok: boolean; email: string; error?: string }>;
  verifyEmailOtp: (params: {
    email: string;
    token: string;
    fullName?: string;
    phoneNumber?: string;
    avatarUrl?: string;
    enterChatsImmediately?: boolean;
    mode?: 'new_user' | 'old_user';
  }) => Promise<{ ok: boolean; error?: string; isReturningUser?: boolean }>;
  startTrialWithLanguage: (params: {
    languageCode: string;
    languageName: string;
    fullName?: string;
    userMode?: PkChatUserMode;
  }) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  logoutUser: () => Promise<void>;
  deleteAccountAndData: () => Promise<{ ok: boolean; error?: string }>;

  // User records
  userAccount: UserAccount | null;
  userAccountLoaded: boolean;
  userProfile: UserProfile | null;
  directoryProfiles: UserProfile[];
  languagePref: LanguagePreference | null;
  userSettings: UserSettings | null;
  userDevices: UserDevice[];
  currentDeviceId: string;
  e2eeFingerprint: string;

  // Onboarding & Dynamic All-World Languages
  worldLanguages: LanguageOption[];
  worldLanguagesVersion: string;
  refreshLanguageCatalog: () => Promise<void>;
  appLanguage: string;
  appLanguageName: string;
  updateAppLanguage: (code: string, name: string) => Promise<void>;
  completeOnboardingProfile: (params: {
    fullName: string;
    avatarUrl?: string;
    country: CountryOption;
    preferredLanguageCode: string;
    preferredLanguageName: string;
    trusted?: boolean;
    phoneNumber?: string;
    phoneCountryCode?: string;
    detectedCountry?: string;
    irisVerified?: boolean;
    eyeVerified?: boolean;
    eyePhotoUrl?: string;
    eyeDescriptor?: Record<string, unknown> | null;
    photoVerifiedAtIso?: string;
    verificationMetadata?: Record<string, unknown>;
    allowPhoneDiscovery?: boolean;
    userMode?: PkChatUserMode;
    allowLocalFallback?: boolean;
  }) => Promise<void>;
  signInMatchedOldUserByPhoto: (
    matchedAccount: RegisteredPhotoAccount,
    liveCaptureDataUrl?: string
  ) => Promise<{
    ok: boolean;
    requiresEmailOtp?: boolean;
    email?: string;
    matchedName?: string;
    error?: string;
  }>;
  updatePreferredLanguage: (code: string, name: string) => Promise<void>;
  updateLanguageSettings: (patch: Partial<LanguagePreference>) => Promise<void>;
  updateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  updateUserSettings: (patch: Partial<UserSettings>) => Promise<void>;

  // Personal Profile Customization, Privacy & Multi-Device Media Sync
  profileMedia: ProfileMediaRecord | null;
  profileMediaCache: Record<string, ProfileMediaRecord | null>;
  profileSyncLoading: boolean;
  profileSyncError: string | null;
  saveProfileCustomization: (params: {
    fullName?: string;
    phoneNumber?: string;
    about?: string;
    bio?: string;
    statusMessage?: string;
    country?: string;
    countryCode?: string;
    avatarDataUrl?: string;
    coverDataUrl?: string;
    avatarMimeType?: string;
    coverMimeType?: string;
    profileVisibility?: PrivacyVisibilityOption;
    profilePhotoVisibility?: PrivacyVisibilityOption;
    aboutVisibility?: PrivacyVisibilityOption;
    blockedUserIds?: string[];
  }) => Promise<void>;
  loadContactProfileMedia: (targetUid: string) => Promise<ProfileMediaRecord | null>;
  blockUserByUid: (targetUid: string, displayName?: string) => Promise<void>;
  unblockUserByUid: (targetUid: string) => Promise<void>;

  // Messaging
  contacts: ContactRecord[];
  directChats: DirectChat[];
  groupChats: GroupChat[];
  messages: ChatMessage[];
  translations: TranslatedMessage[];
  activeChatId: string | null;
  activeChatType: 'direct' | 'group';
  setActiveChat: (chatId: string | null, type?: 'direct' | 'group') => void;
  addContact: (params: {
    contactUid: string;
    displayName: string;
    country: string;
    preferredLanguage: string;
    preferredLanguageName: string;
    phoneMasked?: string;
  }) => Promise<void>;
  toggleBlockContact: (contactId: string, blocked: boolean) => Promise<void>;
  reportContact: (contactId: string, reason: string) => Promise<void>;
  incomingContactRequests: ContactRequest[];
  outgoingContactRequests: ContactRequest[];
  linkPhoneForDiscovery: (phoneRaw: string, discoverable: boolean, dialCode?: string) => Promise<void>;
  lookupUserByPhone: (phoneRaw: string, dialCode?: string) => Promise<PhoneDirectoryEntry | null>;
  sendContactRequest: (target: PhoneDirectoryEntry) => Promise<void>;
  respondToContactRequest: (request: ContactRequest, decision: 'accepted' | 'cancelled' | 'declined') => Promise<void>;
  startDirectChat: (targetUser: UserProfile) => Promise<string>;
  createGroupChat: (params: { name: string; description?: string; memberIds: string[] }) => Promise<string>;
  sendMessage: (params: {
    chatId: string;
    chatType: 'direct' | 'group';
    participantIds: string[];
    text: string;
    messageType?: ChatMessage['messageType'];
    e2eeEnabled?: boolean;
    mediaName?: string;
    mediaMimeType?: string;
    mediaPreviewData?: string;
    replyToId?: string;
    replyToText?: string;
    forwardedFrom?: string;
    burnAfterSeconds?: number;
    simulateIncomingReplyFrom?: { uid: string; name: string; languageCode: string; languageName: string };
  }) => Promise<void>;
  editMessage: (messageId: string, newText: string) => Promise<boolean>;
  deleteMessage: (messageId: string) => Promise<void>;
  deleteMessageForMe: (messageId: string) => Promise<void>;
  deletedForMeIds: string[];
  markMessageRead: (message: ChatMessage) => Promise<void>;
  setTypingStatus: (chatId: string, isTyping: boolean, participantIds?: string[]) => Promise<void>;
  setChatActivity: (chatId: string, activity: ChatActivityKind, participantIds?: string[]) => Promise<void>;
  onlineUserIds: string[];
  lastSeenByUid: Record<string, number>;
  chatActivities: Record<string, { userId: string; userName?: string; activity: 'typing' | 'recording'; ts: number }>;
  offlineOutboxCount: number;
  flushOfflineOutbox: () => Promise<number>;
  unreadMessagesCount: number;

  // Calls
  callRecords: CallRecord[];
  ringingAckCallIds: string[];
  unseenMissedCallsCount: number;
  markMissedCallsSeen: () => void;
  activeCall: CallRecord | null;
  setActiveCallId: (callId: string | null) => void;
  startCall: (params: {
    participantIds: string[];
    callType: 'audio' | 'video';
    targetLanguage: string;
    targetName?: string;
    targetPhone?: string;
    offerSdp?: string;
  }) => Promise<CallRecord>;
  updateCallStatus: (
    callId: string,
    status: CallRecord['status'],
    durationSeconds?: number,
    answerSdp?: string,
    renegotiation?: {
      callType?: 'audio' | 'video';
      offerSdp?: string;
      sourceLanguage?: string;
      targetLanguage?: string;
    },
    participantIdsOverride?: string[]
  ) => Promise<void>;

  // Wallpapers
  wallpapers: WallpaperItem[];
  uploadCustomWallpaper: (title: string, dataUrl: string) => Promise<string>;

  // Safety, Location Consent, Emergency Reports & Disasters
  locationConsent: LocationConsentRecord | null;
  consentedLocation: ConsentedLocation | null;
  locationLoading: boolean;
  locationError: string | null;
  grantGpsLocation: (autoTravelUpdate?: boolean) => Promise<ConsentedLocation | null>;
  setManualConsentedLocation: (loc: {
    country: string;
    countryCode: string;
    province?: string;
    district?: string;
    city?: string;
    latitude?: number;
    longitude?: number;
  }) => Promise<ConsentedLocation>;
  stopLocationSharing: () => Promise<void>;
  toggleAutoTravelUpdate: (enabled: boolean) => Promise<void>;
  emergencyContacts: EmergencyContact[];
  sosAlerts: SosAlert[];
  disasterAlerts: DisasterAlert[];
  disasterFeedErrors: string[];
  refreshDisasterAlerts: (forceRefresh?: boolean) => Promise<void>;
  addEmergencyContact: (contact: Omit<EmergencyContact, 'id' | 'userId' | 'createdAt'>) => Promise<void>;
  removeEmergencyContact: (id: string) => Promise<void>;
  clearAllEmergencyContacts: () => Promise<number>;
  triggerSosAlert: (params: {
    alertId?: string;
    shareLiveLocation: boolean;
    latitude?: number;
    longitude?: number;
    note?: string;
    initiateEmergencyCall?: boolean;
    preferredCallNumber?: string;
    skipSupabaseWrite?: boolean;
  }) => Promise<void>;
  resolveSosAlert: (
    alertId: string,
    status: 'resolved' | 'cancelled',
    sendSafeAlert?: boolean
  ) => Promise<{ safeNotifiedCount: number }>;
  sosTrackingExpiresAtMs: number | null;
  sosLastTrackSyncAtMs: number | null;
  homeLocation: HomeLocationCoords | null;
  saveHomeLocation: (coords: { latitude: number; longitude: number; label?: string }) => HomeLocationCoords | null;
  clearHomeLocation: () => void;
  publishOfficialDisasterAlert: (alert: Omit<DisasterAlert, 'alertId' | 'verifiedOfficial'>) => Promise<void>;

  // Billing
  subscription: SubscriptionRecord | null;
  paymentRecords: PaymentRecord[];
  performSubscriptionAction: (
    action: 'start_trial' | 'subscribe_monthly' | 'subscribe_annual' | 'cancel' | 'verify_vip_founder',
    provider?: string
  ) => Promise<void>;

  // Security & App Lock
  securityLogs: SecurityLogItem[];
  logSecurityEvent: (eventType: string, severity: 'info' | 'warning' | 'critical', detail: string) => Promise<void>;
  revokeDevice: (deviceId: string) => Promise<void>;
  isAppLocked: boolean;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithBiometric: (credentialIdBase64?: string) => Promise<boolean>;
  lockAppNow: () => void;
  setPinLock: (pin: string | null) => Promise<void>;
  isAdminUser: boolean;
  adminMfaVerified: boolean;
  setAdminMfaVerified: (verified: boolean) => void;
  allUsersCount: number;
  allSubscriptionsCount: number;
  notifications: Array<{ id: string; category: string; title: string; body: string; read: boolean; createdAt?: unknown }>;
  markNotificationRead: (id: string) => Promise<void>;
  scheduledPosts: ScheduledPost[];
  schedulePKPost: (params: {
    postType: 'chat_wish' | 'status';
    receiverId: string;
    chatId: string;
    message: string;
    emojiKey: string;
    mediaUrl: string;
    wishTime: Date;
  }) => Promise<void>;
  cancelScheduledPost: (postId: string) => Promise<void>;

  // WhatsApp-style 24-hour Status / Updates
  statuses: StatusUpdate[];
  unseenStatusCount: number;
  statusPrivacyDefault: StatusPrivacyMode;
  statusExcludedDefault: string[];
  statusAllowedDefault: string[];
  saveStatusPrivacyPreferences: (prefs: {
    privacyMode: StatusPrivacyMode;
    excludedViewerIds: string[];
    allowedViewerIds: string[];
  }) => void;
  createStatusUpdate: (params: {
    mediaType: 'text' | 'image' | 'video';
    fileOrBlob?: File | Blob;
    directMediaUrl?: string;
    mimeTypeOverride?: string;
    textContent?: string;
    backgroundColor?: string;
    fontStyle?: 'sans' | 'serif' | 'mono';
    caption?: string;
    privacyMode?: StatusPrivacyMode;
    excludedViewerIds?: string[];
    allowedViewerIds?: string[];
    onProgress?: (pct: number) => void;
  }) => Promise<StatusUpdate>;
  markStatusViewed: (statusId: string) => Promise<void>;
  reactToStatus: (statusId: string, emoji: string) => Promise<void>;
  replyToStatus: (status: StatusUpdate, replyText: string) => Promise<string>;
  deleteStatusUpdate: (status: StatusUpdate) => Promise<void>;
  updateStatusPrivacy: (params: {
    statusId: string;
    privacyMode: StatusPrivacyMode;
    excludedViewerIds: string[];
    allowedViewerIds: string[];
  }) => Promise<void>;

  // Multi-Language Security Protection, 10s Recheck, PKC Security Shield & Gmail Owner Approval
  globalSecurityState: GlobalSecurityState;
  securityIncidents: SecurityIncident[];
  securityAuditLogs: SecurityAuditLog[];
  gmailApprovals: GmailApprovalRequest[];
  recheckCountdown: number;
  isVoiceSpeaking: boolean;
  gmailAccessToken: string | null;
  connectOwnerGmail: () => Promise<boolean>;
  disconnectOwnerGmail: () => void;
  refreshSecurityStatus: () => Promise<void>;
  playCurrentSecurityVoiceAlert: () => Promise<void>;
  runSecurityGuardianScan: () => Promise<GuardianScanResult>;
  triggerSecurityLockdownDrill: (category?: SecurityIncident['category'], summary?: string) => Promise<void>;
  resolveSecurityThreatAdmin: (immediateNormal?: boolean) => Promise<void>;
  requestOwnerGmailApproval: (params: {
    incidentId: string;
    riskLevel: 'HIGH' | 'CRITICAL' | 'MEDIUM';
    explanation: string;
    proposedChanges: string;
    proposedCodeDiff: string;
    testResults: string;
    actionId: AllowlistedRemediationAction;
  }) => Promise<{ approval: GmailApprovalRequest; instructions: string }>;
  checkOwnerGmailApprovalReply: (approvalId: string) => Promise<{
    verified: boolean;
    decision?: 'APPROVE' | 'REJECT';
    message?: string;
  }>;

  // Weather, Intentional Data-Off, Dual SOS Modes (1-Tap & 1s Long Press Siren) & 100+ Contact Photo Share
  weatherSnapshot: WeatherSnapshot;
  refreshWeatherNow: () => Promise<void>;
  intentionalDataOff: boolean;
  toggleIntentionalDataOff: (next: boolean) => Promise<void>;
  incomingSosSiren: EmergencySirenAlertPayload | null;
  dismissIncomingSosSiren: () => void;
  acknowledgeOnTheWaySosSiren: () => Promise<void>;
  triggerQuickSosOneTap: () => Promise<{ sentContacts: number; hasGps: boolean; offlineSmsDispatched: boolean }>;
  triggerLongPressSosSiren: (options?: { demoLocalPreview?: boolean }) => Promise<{
    sentContacts: number;
    hasGps: boolean;
    offlineSmsDispatched: boolean;
    alertId: string;
  }>;
  sharePhotoToManyContacts: (params: {
    recipients: Array<{
      uid: string;
      fullName?: string;
      preferredLanguage?: string;
      preferredLanguageName?: string;
    }>;
    photoDataUrl: string;
    mediaName?: string;
    mediaType?: 'image' | 'photo' | 'video';
    caption?: string;
  }) => Promise<{ deliveredCount: number; failedCount: number }>;
}

const PkChatContext = createContext<PkChatContextValue | undefined>(undefined);

function isVerifiedAccountUser(user: User | null): boolean {
  return Boolean(user && user.uid);
}

export function PkChatProvider({ children }: { children: React.ReactNode }) {
  const initialLocalProfile = useMemo(() => loadLocalProfileSnapshot(), []);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [supabaseUser, setSupabaseUser] = useState<{
    id: string;
    email?: string | null;
    phone?: string | null;
  } | null>(null);
  const [isSessionLocked, setIsSessionLocked] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pkchat_session_locked_v1') === '1';
    } catch {
      return false;
    }
  });
  const [firestoreConnected, setFirestoreConnected] = useState(true);
  const [activeScreen, setActiveScreenState] = useState<ScreenId>(() => {
    try {
      const locked = window.localStorage.getItem('pkchat_session_locked_v1') === '1';
      const loggedOut = window.localStorage.getItem('pkchat_logged_out_v1') === '1';
      return locked && !loggedOut ? 'chat_list' : 'welcome';
    } catch {
      return 'welcome';
    }
  });
  const [selectedCountry, setSelectedCountry] = useState<CountryOption>(() => {
    const savedPhone = String(initialLocalProfile?.phoneNumber || '').replace(/[\s\-()]/g, '');
    if (savedPhone.startsWith('+')) {
      const byDial = [...COUNTRIES]
        .sort((a, b) => b.dialCode.length - a.dialCode.length)
        .find((c) => savedPhone.startsWith(c.dialCode));
      if (byDial) return byDial;
    }
    if (initialLocalProfile?.countryCode) {
      const byIso = COUNTRIES.find((c) => c.code === initialLocalProfile.countryCode);
      if (byIso) return byIso;
    }
    return (
      COUNTRIES.find((c) => c.code === 'US') ||
      COUNTRIES[0]
    );
  });
  const selectedCountryRef = useRef(selectedCountry);
  selectedCountryRef.current = selectedCountry;
  const [pendingPhone, setPendingPhoneState] = useState(() => {
    try {
      return sessionStorage.getItem('pk_pending_phone') || '';
    } catch {
      return '';
    }
  });
  const pendingPhoneRef = useRef(pendingPhone);
  const setPendingPhone = useCallback((phone: string) => {
    pendingPhoneRef.current = phone;
    setPendingPhoneState(phone);
    try {
      if (phone) {
        sessionStorage.setItem('pk_pending_phone', phone);
      } else {
        sessionStorage.removeItem('pk_pending_phone');
      }
    } catch {
      // Ignore storage errors
    }
  }, []);
  const pendingFullNameRef = useRef('');
  const setPendingFullName = useCallback((name: string) => {
    pendingFullNameRef.current = name.trim().slice(0, 100);
    try {
      if (pendingFullNameRef.current) {
        sessionStorage.setItem('pk_pending_fullname', pendingFullNameRef.current);
      } else {
        sessionStorage.removeItem('pk_pending_fullname');
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);
  const pendingLangRef = useRef<{ code: string; name: string } | null>(null);
  const setPendingLang = useCallback((lang: { code: string; name: string } | null) => {
    pendingLangRef.current = lang;
    try {
      if (lang) {
        sessionStorage.setItem('pk_pending_lang', JSON.stringify(lang));
      } else {
        sessionStorage.removeItem('pk_pending_lang');
      }
    } catch {
      // Ignore storage restrictions
    }
  }, []);
  const [otpConfirmation, setOtpConfirmation] = useState<ConfirmationResult | null>(null);
  const [otpChannelMode, setOtpChannelMode] = useState<'firebase' | 'gateway' | 'preview_test'>('firebase');
  const [otpReadiness, setOtpReadiness] = useState<OtpReadinessStatus | null>(null);
  const [isWebPreviewTestSession, setIsWebPreviewTestSession] = useState(false);
  const [isLocalPreviewSession, setIsLocalPreviewSession] = useState(true);
  const [otpStatusMessage, setOtpStatusMessage] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpErrorCode, setOtpErrorCode] = useState<string | null>(null);
  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

  const currentDeviceId = useMemo(() => getOrCreateDeviceId(), []);
  const [e2eeFingerprint, setE2eeFingerprint] = useState('');
  const [e2eePubKey, setE2eePubKey] = useState('');
  const e2eePubKeyRef = useRef(e2eePubKey);
  e2eePubKeyRef.current = e2eePubKey;

  // Local-first & synced states (hydrated immediately from localStorage so PK Chat opens instantly)
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(() => ({
    uid: initialLocalProfile.uid,
    ...(initialLocalProfile.phoneNumber ? { phoneNumber: initialLocalProfile.phoneNumber } : {}),
    country: initialLocalProfile.country,
    countryDialCode: initialLocalProfile.dialCode,
    phoneDiscoveryEnabled: Boolean(initialLocalProfile.phoneNumber),
    accountStatus: 'active',
  }));
  const [userAccountLoaded, setUserAccountLoaded] = useState(true);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(() => ({
    uid: initialLocalProfile.uid,
    fullName: initialLocalProfile.fullName,
    about: initialLocalProfile.about,
    bio: initialLocalProfile.bio,
    statusMessage: initialLocalProfile.statusMessage,
    avatarUrl: initialLocalProfile.avatarUrl,
    country: initialLocalProfile.country,
    countryCode: initialLocalProfile.countryCode,
    preferredLanguage: initialLocalProfile.preferredLanguage,
    preferredLanguageName: initialLocalProfile.preferredLanguageName,
    profileVisibility: 'everyone',
    profilePhotoVisibility: 'everyone',
    aboutVisibility: 'everyone',
    blockedUserIds: [],
    onlineStatus: 'online',
  }));
  const [profileMedia, setProfileMedia] = useState<ProfileMediaRecord | null>(null);
  const [profileMediaCache, setProfileMediaCache] = useState<Record<string, ProfileMediaRecord | null>>({});
  const [profileSyncLoading, setProfileSyncLoading] = useState(false);
  const [profileSyncError, setProfileSyncError] = useState<string | null>(null);
  const [directoryProfiles, setDirectoryProfiles] = useState<UserProfile[]>([]);
  const [languagePref, setLanguagePref] = useState<LanguagePreference | null>(() => ({
    userId: initialLocalProfile.uid,
    primaryLanguage: initialLocalProfile.preferredLanguage,
    primaryLanguageName: initialLocalProfile.preferredLanguageName,
    autoDetect: true,
    preserveOriginal: true,
    defaultViewMode: 'translated',
    voiceTranslationEnabled: true,
    ttsVoice: 'Kore',
  }));
  const [userSettings, setUserSettings] = useState<UserSettings | null>(() => ({
    userId: initialLocalProfile.uid,
    theme: 'light',
    bubbleColor: 'sky_glass',
    wallpaperId: 'wp_world_peace',
    pinLockEnabled: false,
    biometricEnabled: false,
    readReceipts: true,
    lastSeenVisible: true,
    notificationsEnabled: true,
    voiceSecurityAlertsEnabled: true,
    autoFestivalGreetEnabled: true,
    appLanguage: initialLocalProfile.preferredLanguage,
    appLanguageName: initialLocalProfile.preferredLanguageName,
  }));
  const [userDevices, setUserDevices] = useState<UserDevice[]>([]);
  const [contacts, setContacts] = useState<ContactRecord[]>(() =>
    loadLocalContacts(initialLocalProfile.uid)
  );
  const [directChats, setDirectChats] = useState<DirectChat[]>(() =>
    loadLocalDirectChats(initialLocalProfile.uid)
  );
  const [groupChats, setGroupChats] = useState<GroupChat[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadLocalMessages());
  const [translations, setTranslations] = useState<TranslatedMessage[]>([]);
  const [callRecords, setCallRecords] = useState<CallRecord[]>(() => loadLocalCallRecords());
  const [customWallpapers, setCustomWallpapers] = useState<WallpaperItem[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionRecord | null>(() => ({
    userId: initialLocalProfile.uid,
    plan: 'free',
    status: 'active',
    monthlyPriceUsd: 0,
    autoRenew: false,
    paymentMode: 'test',
  }));
  const [paymentRecords, setPaymentRecords] = useState<PaymentRecord[]>([]);
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContact[]>([]);
  const [locationConsent, setLocationConsent] = useState<LocationConsentRecord | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const autoCleanedCountryEmergencyUidRef = useRef<string | null>(null);
  const [worldLanguages, setWorldLanguages] = useState<LanguageOption[]>(WORLD_LANGUAGES_CATALOG);
  const [worldLanguagesVersion, setWorldLanguagesVersion] = useState<string>('v1-base');
  const [appLanguageLocal, setAppLanguageLocal] = useState<string | null>(() => {
    try {
      return localStorage.getItem('pk_app_language_v1');
    } catch {
      return null;
    }
  });
  const [appLanguageNameLocal, setAppLanguageNameLocal] = useState<string | null>(() => {
    try {
      return localStorage.getItem('pk_app_language_name_v1');
    } catch {
      return null;
    }
  });
  const lastTravelGeoAtRef = useRef<number>(0);
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [firestoreDisasters, setFirestoreDisasters] = useState<DisasterAlert[]>([]);
  const [officialFeedDisasters, setOfficialFeedDisasters] = useState<DisasterAlert[]>([]);
  const [disasterFeedErrors, setDisasterFeedErrors] = useState<string[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogItem[]>([]);
  const [notifications, setNotifications] = useState<
    Array<{ id: string; category: string; title: string; body: string; read: boolean; createdAt?: unknown }>
  >([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
  const [incomingContactRequests, setIncomingContactRequests] = useState<ContactRequest[]>([]);
  const [outgoingContactRequests, setOutgoingContactRequests] = useState<ContactRequest[]>([]);
  const [ownStatuses, setOwnStatuses] = useState<StatusUpdate[]>([]);
  const [sharedStatuses, setSharedStatuses] = useState<StatusUpdate[]>([]);
  const [statusNowMs, setStatusNowMs] = useState<number>(() => Date.now());
  const [msgNowMs, setMsgNowMs] = useState<number>(() => Date.now());
  const [statusPrivacyDefault, setStatusPrivacyDefault] = useState<StatusPrivacyMode>(() => {
    try {
      const saved = localStorage.getItem('pk_status_privacy_mode');
      if (saved === 'contacts' || saved === 'contacts_except' || saved === 'only_share_with') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'contacts';
  });
  const [statusExcludedDefault, setStatusExcludedDefault] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('pk_status_excluded_uids');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [statusAllowedDefault, setStatusAllowedDefault] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('pk_status_allowed_uids');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeChatType, setActiveChatType] = useState<'direct' | 'group'>('direct');
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const callRecordsRef = useRef<CallRecord[]>([]);
  callRecordsRef.current = callRecords;
  const [isAppLocked, setIsAppLocked] = useState(false);
  const [adminMfaVerified, setAdminMfaVerified] = useState(false);

  // Global Security Lockdown & PKC Security Shield States (Gmail OAuth token kept STRICTLY in React memory)
  const [globalSecurityState, setGlobalSecurityState] = useState<GlobalSecurityState>(DEFAULT_SECURITY_STATE);
  const [securityIncidents, setSecurityIncidents] = useState<SecurityIncident[]>([]);
  const [securityAuditLogs, setSecurityAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [gmailApprovals, setGmailApprovals] = useState<GmailApprovalRequest[]>([]);
  const [recheckCountdown, setRecheckCountdown] = useState(10);
  const [isVoiceSpeaking, setIsVoiceSpeaking] = useState(false);
  const [gmailAccessToken, setGmailAccessToken] = useState<string | null>(null);
  const lastAnnouncedSecurityRef = useRef<string>('NORMAL');

  // Instant Weather, Intentional Data-Off & Incoming Urgent SOS Siren Alert States
  const [intentionalDataOff, setIntentionalDataOffState] = useState<boolean>(() => isIntentionalDataOff());
  const [weatherSnapshot, setWeatherSnapshot] = useState<WeatherSnapshot>(() =>
    getInstantWeatherSnapshot({ countryCode: selectedCountry.code })
  );
  const [incomingSosSiren, setIncomingSosSiren] = useState<EmergencySirenAlertPayload | null>(null);
  const seenSirenIdsRef = useRef<Set<string>>(new Set());
  const [offlineQueuedRecords, setOfflineQueuedRecords] = useState<OfflineQueuedMessageRecord[]>(() =>
    getOfflineOutbox()
  );
  const flushingOutboxRef = useRef(false);

  const isAdminUser = useMemo(() => {
    if (!firebaseUser?.email || !firebaseUser.emailVerified) return false;
    return OWNER_EMAILS.has(firebaseUser.email.trim().toLowerCase());
  }, [firebaseUser]);

  const setActiveScreen = useCallback((screen: ScreenId) => {
    setActiveScreenState(screen);
  }, []);

  const setActiveChat = useCallback((chatId: string | null, type: 'direct' | 'group' = 'direct') => {
    setActiveChatId(chatId);
    setActiveChatType(type);
  }, []);

  const clearNetworkError = useCallback(() => {
    setNetworkError(null);
  }, []);

  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const deliveredAckIdsRef = useRef<Set<string>>(new Set());
  const messagesInitializedRef = useRef(false);
  const activeChatIdRef = useRef<string | null>(activeChatId);
  const activeScreenRef = useRef<ScreenId>(activeScreen);
  const [lastViewedCallsAtMs, setLastViewedCallsAtMs] = useState<number>(0);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [lastSeenByUid, setLastSeenByUid] = useState<Record<string, number>>({});
  const [chatActivities, setChatActivities] = useState<
    Record<string, { userId: string; userName?: string; activity: 'typing' | 'recording'; ts: number }>
  >({});
  const [ringingAckCallIds, setRingingAckCallIds] = useState<string[]>([]);

  const handleChatActivityEvent = useCallback((ev: ChatActivityEvent) => {
    const selfUid =
      supabaseUser?.id || userProfile?.uid || userAccount?.uid || firebaseUser?.uid || '';
    if (!ev.chatId || !ev.userId || ev.userId === selfUid) return;
    setChatActivities((prev) => {
      if (ev.activity === 'idle') {
        const existing = prev[ev.chatId];
        if (!existing || existing.userId !== ev.userId) return prev;
        const next = { ...prev };
        delete next[ev.chatId];
        return next;
      }
      return {
        ...prev,
        [ev.chatId]: {
          userId: ev.userId,
          userName: ev.userName,
          activity: ev.activity,
          ts: ev.ts || Date.now(),
        },
      };
    });
  }, [firebaseUser?.uid, supabaseUser?.id, userAccount?.uid, userProfile?.uid]);

  // Auto-clear stale typing / recording indicators after 5.5s of silence
  useEffect(() => {
    const keys = Object.keys(chatActivities);
    if (keys.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setChatActivities((prev) => {
        let changed = false;
        const next: typeof prev = {};
        for (const [cid, entry] of Object.entries(prev)) {
          if (now - entry.ts < 5500) {
            next[cid] = entry;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1500);
    return () => window.clearInterval(timer);
  }, [chatActivities]);

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    activeScreenRef.current = activeScreen;
  }, [activeScreen]);

  const currentCallsSeenKey = useMemo(() => {
    const uid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || firebaseUser?.uid || 'local';
    return `pkchat_calls_seen_at_${uid}`;
  }, [firebaseUser?.uid, supabaseUser?.id, userAccount?.uid, userProfile?.uid]);

  useEffect(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const stored = Number(localStorage.getItem(currentCallsSeenKey) || '0');
        setLastViewedCallsAtMs(Number.isFinite(stored) && stored > 0 ? stored : 0);
      }
    } catch {
      setLastViewedCallsAtMs(0);
    }
  }, [currentCallsSeenKey]);

  const markMissedCallsSeen = useCallback(() => {
    const now = Date.now();
    setLastViewedCallsAtMs(now);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(currentCallsSeenKey, String(now));
      }
    } catch {
      // ignore storage errors
    }
  }, [currentCallsSeenKey]);

  useEffect(() => {
    if (activeScreen === 'audio_call' || activeScreen === 'video_call') {
      markMissedCallsSeen();
    }
  }, [activeScreen, markMissedCallsSeen]);

  const retryConnection = useCallback(async () => {
    const ok = await testFirestoreConnection();
    setFirestoreConnected(ok);
    if (ok) {
      setNetworkError(null);
    } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setNetworkError('Offline mode active. Queued messages will sync automatically when connected.');
    }
  }, []);

  // Boot connection test, online auto-recovery, OAuth redirect completion & E2EE keypair initialization
  useEffect(() => {
    testFirestoreConnection().then((ok) => {
      setFirestoreConnected(ok);
      if (ok) {
        setNetworkError(null);
      } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setNetworkError('Offline mode active. Queued messages will sync automatically when connected.');
      } else {
        // Keep persistent local cache silently active on slow/mobile networks without jarring warning banners
        setNetworkError(null);
      }
    });
    const onOnline = () => {
      void retryConnection();
    };
    window.addEventListener('online', onOnline);
    authPersistenceReady
      .then(() => getRedirectResult(auth))
      .then((redirectRes) => {
        if (redirectRes?.user) {
          setFirebaseUser(redirectRes.user);
          setOtpError(null);
          setOtpErrorCode(null);
          setOtpStatusMessage('Google Sign-In completed! Loading PK Chat...');
          setActiveScreenState('home');
        }
      })
      .catch((err) => {
        if (err && typeof err === 'object') {
          const fbErr = err as { code?: string; message?: string };
          const friendly = mapOAuthSignInError(fbErr, 'Google');
          setOtpErrorCode(fbErr.code || 'auth/redirect-failed');
          setOtpError(friendly);
        }
      });
    getOrCreateE2eeKeyPair()
      .then(({ publicKeyBase64, fingerprint }) => {
        setE2eePubKey(publicKeyBase64);
        e2eePubKeyRef.current = publicKeyBase64;
        setE2eeFingerprint(fingerprint);
      })
      .catch(() => {});
    return () => {
      window.removeEventListener('online', onOnline);
    };
  }, [retryConnection]);

  // Authenticated session resume check: enter PK Chat dashboard immediately after Google/Gmail or phone sign-in
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      if (activeScreen === 'splash') {
        setActiveScreenState('welcome');
      }
      return;
    }
    if (!isVerifiedAccountUser(firebaseUser)) {
      if (activeScreen === 'splash' || activeScreen === 'welcome') {
        setActiveScreenState('phone_register');
      }
      return;
    }
    try {
      const seqDone = localStorage.getItem(`pk_seq_onboarding_done_${firebaseUser.uid}`) === '1';
      const inActive3StepFlow =
        sessionStorage.getItem('pk_onboarding_3step_active') === '1' && !seqDone;
      const isGoogleOrEmailUser = Boolean(
        firebaseUser.email ||
          firebaseUser.providerData?.some((p) => p.providerId === 'google.com')
      );
      const hasRegisteredPhone = Boolean(userAccount?.phoneNumber || firebaseUser.phoneNumber);
      const hasCompleteCloudAccount = Boolean(
        userProfile && (hasRegisteredPhone || (isGoogleOrEmailUser && !inActive3StepFlow))
      );
      if (inActive3StepFlow && !hasRegisteredPhone && activeScreen === 'welcome') {
        // Keep new first-time user on the 3-step verification flow (Step 2 Photo -> Step 3 Phone)
        return;
      }
      if (
        (seqDone || hasCompleteCloudAccount || (isGoogleOrEmailUser && !inActive3StepFlow)) &&
        (activeScreen === 'splash' || activeScreen === 'welcome' || activeScreen === 'phone_register')
      ) {
        setActiveScreenState('home');
      }
    } catch {
      // Storage check skipped safely in restricted iframe previews
    }
  }, [authReady, firebaseUser, activeScreen, userProfile, userAccount?.phoneNumber]);

  // Permanent Light-Blue Frosted-Glass Theme Lock (Dark mode disabled across all screens)
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark');
  }, [userSettings?.theme]);

  const claimUniquePhoneTransaction = useCallback(
    async (params: {
      user: User;
      phoneRaw: string;
      dialCode: string;
      countryName: string;
      discoverable: boolean;
      fallbackName?: string;
      preferredLanguage?: string;
      preferredLanguageName?: string;
    }): Promise<{ validPhone: string; phoneHash: string }> => {
      const uid = params.user.uid;
      const normalized = normalizePhoneToE164(params.phoneRaw.trim(), params.dialCode);
      const digitCount = normalized.replace(/\D/g, '').length;
      if (!normalized || digitCount < 8 || digitCount > 15) {
        throw new Error(
          'Enter a valid mobile phone number (8 to 15 digits including country code).'
        );
      }
      const newHash = await hashPhoneE164(normalized);

      const userDocRef = doc(db, 'users', uid);
      const profileDocRef = doc(db, 'user_profiles', uid);
      const newDirRef = doc(db, 'phone_directory', newHash);

      await runTransaction(db, async (tx) => {
        const userSnap = await tx.get(userDocRef);
        const profileSnap = await tx.get(profileDocRef);

        const allowTestBypassOverride = isWebPreviewTestPhoneBypass(normalized);
        let dirAlreadyClaimedByAnother = false;
        let newDirSnap = null;
        try {
          newDirSnap = await tx.get(newDirRef);
          if (newDirSnap.exists() && newDirSnap.data()?.userId !== uid) {
            dirAlreadyClaimedByAnother = true;
          }
        } catch (err) {
          const code = (err as { code?: string })?.code || '';
          const msg = (err instanceof Error ? err.message : '').toLowerCase();
          if (code.includes('permission-denied') || msg.includes('permission')) {
            dirAlreadyClaimedByAnother = true;
          } else {
            throw err;
          }
        }

        if (dirAlreadyClaimedByAnother && !allowTestBypassOverride) {
          throw new Error(
            'This mobile phone number is already registered to another PK Chat account.'
          );
        }

        const prevPhone = userSnap.exists()
          ? String(userSnap.data()?.phoneNumber || '').trim()
          : '';
        let oldDirRef: ReturnType<typeof doc> | null = null;
        let oldDirSnap = null;
        if (prevPhone && prevPhone !== normalized) {
          const oldHash = await hashPhoneE164(prevPhone);
          oldDirRef = doc(db, 'phone_directory', oldHash);
          try {
            oldDirSnap = await tx.get(oldDirRef);
          } catch {
            oldDirSnap = null;
          }
        }

        const profData = profileSnap.exists() ? (profileSnap.data() as UserProfile) : null;
        const rawEmailName = params.user.email
          ? params.user.email.split('@')[0].replace(/[._-]+/g, ' ').trim()
          : '';
        const resolvedName = (
          params.fallbackName ||
          profData?.fullName ||
          params.user.displayName ||
          rawEmailName ||
          'PK Chat Member'
        )
          .trim()
          .slice(0, 100);
        const resolvedCountry =
          profData?.country || params.countryName || selectedCountryRef.current.name || 'Global';
        const resolvedLang = params.preferredLanguage || profData?.preferredLanguage || 'en';
        const resolvedLangName =
          params.preferredLanguageName || profData?.preferredLanguageName || 'English';

        if (oldDirRef && oldDirSnap && oldDirSnap.exists() && oldDirSnap.data()?.userId === uid) {
          tx.delete(oldDirRef);
        }

        if (!dirAlreadyClaimedByAnother) {
          if (newDirSnap && newDirSnap.exists()) {
            tx.update(newDirRef, {
              fullName: resolvedName,
              country: resolvedCountry,
              preferredLanguage: resolvedLang,
              preferredLanguageName: resolvedLangName,
              discoverable: params.discoverable,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(newDirRef, {
              phoneHash: newHash,
              userId: uid,
              fullName: resolvedName,
              country: resolvedCountry,
              preferredLanguage: resolvedLang,
              preferredLanguageName: resolvedLangName,
              discoverable: params.discoverable,
              updatedAt: serverTimestamp(),
            });
          }
        }

        if (userSnap.exists()) {
          tx.update(userDocRef, {
            phoneNumber: normalized,
            country: resolvedCountry,
            countryDialCode: params.dialCode,
            phoneDiscoveryEnabled: params.discoverable,
            ...(params.user.email
              ? { email: params.user.email, recoveryEmail: params.user.email }
              : {}),
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(userDocRef, {
            uid,
            ...(params.user.email
              ? { email: params.user.email, recoveryEmail: params.user.email }
              : {}),
            phoneNumber: normalized,
            country: resolvedCountry,
            countryDialCode: params.dialCode,
            phoneDiscoveryEnabled: params.discoverable,
            accountStatus: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });

      return { validPhone: normalized, phoneHash: newHash };
    },
    []
  );

  const provisionEmailVerifiedAccount = useCallback(
    async (user: User) => {
      const uid = user.uid;
      const countryCfg = selectedCountryRef.current;
      const pubKey = e2eePubKeyRef.current || '';
      const [profileSnap, userSnap, langSnap, settingsSnap, devSnap, subSnap] = await Promise.all([
        getDoc(doc(db, 'user_profiles', uid)),
        getDoc(doc(db, 'users', uid)),
        getDoc(doc(db, 'language_preferences', uid)),
        getDoc(doc(db, 'user_settings', uid)),
        getDoc(doc(db, 'user_devices', currentDeviceId)),
        getDoc(doc(db, 'subscriptions', uid)),
      ]);
      const existingPhone = userSnap.exists()
        ? (userSnap.data()?.phoneNumber as string | undefined)
        : undefined;
      const rawPending = (pendingPhoneRef.current || '').trim();
      const normalizedPending = rawPending
        ? normalizePhoneToE164(rawPending, countryCfg.dialCode)
        : '';
      const validPendingPhone =
        normalizedPending.replace(/\D/g, '').length >= 8 &&
        normalizedPending.replace(/\D/g, '').length <= 15
          ? normalizedPending
          : '';

      if (profileSnap.exists()) {
        const existingProfile = profileSnap.data() as UserProfile;
        if (devSnap.exists() && devSnap.data()?.trusted === false && devSnap.data()?.userId === uid) {
          await signOut(auth);
          setGmailAccessToken(null);
          setActiveScreenState('welcome');
          return;
        }
        if (devSnap.exists() && devSnap.data()?.trusted === true && devSnap.data()?.userId === uid) {
          updateDoc(doc(db, 'user_devices', currentDeviceId), { lastActiveAt: serverTimestamp() }).catch(() => {});
        }
        if (validPendingPhone) {
          try {
            await claimUniquePhoneTransaction({
              user,
              phoneRaw: validPendingPhone,
              dialCode: countryCfg.dialCode,
              countryName: existingProfile.country || countryCfg.name,
              discoverable: true,
              fallbackName: existingProfile.fullName,
              preferredLanguage: existingProfile.preferredLanguage,
              preferredLanguageName: existingProfile.preferredLanguageName,
            });
            setPendingPhone('');
          } catch (err) {
            setPendingPhone('');
            setOtpError(
              err instanceof Error
                ? err.message
                : 'Unable to claim phone number. Please enter a unique mobile number.'
            );
          }
        } else if (existingPhone && existingPhone.trim()) {
          // Ensure legacy accounts have an active uniqueness lock in phone_directory
          try {
            const existingHash = await hashPhoneE164(existingPhone.trim());
            const existingDirSnap = await getDoc(doc(db, 'phone_directory', existingHash));
            if (!existingDirSnap.exists()) {
              await setDoc(doc(db, 'phone_directory', existingHash), {
                phoneHash: existingHash,
                userId: uid,
                fullName: (existingProfile.fullName || 'PK Chat Member').slice(0, 100),
                country: existingProfile.country || countryCfg.name,
                preferredLanguage: existingProfile.preferredLanguage || 'en',
                preferredLanguageName: existingProfile.preferredLanguageName || 'English',
                discoverable: Boolean(userSnap.data()?.phoneDiscoveryEnabled ?? true),
                updatedAt: serverTimestamp(),
              });
            }
          } catch {
            // Non-blocking lock backfill
          }
        }

        const refreshedUserSnap = await getDoc(doc(db, 'users', uid));
        const refreshedUser = refreshedUserSnap.exists()
          ? (refreshedUserSnap.data() as UserAccount)
          : null;
        setUserAccount(refreshedUser);
        setUserAccountLoaded(true);
        setUserProfile(existingProfile);

        let inActive3StepFlow = false;
        let seqAlreadyCompleted = Boolean(refreshedUser?.phoneNumber || user.phoneNumber);
        try {
          const doneFlag = localStorage.getItem(`pk_seq_onboarding_done_${uid}`) === '1';
          inActive3StepFlow =
            sessionStorage.getItem('pk_onboarding_3step_active') === '1' && !doneFlag;
          if (doneFlag || seqAlreadyCompleted) {
            seqAlreadyCompleted = true;
            sessionStorage.removeItem('pk_onboarding_3step_active');
            localStorage.setItem(`pk_seq_onboarding_done_${uid}`, '1');
          } else if (
            !inActive3StepFlow &&
            (user.email || user.providerData?.some((p) => p.providerId === 'google.com'))
          ) {
            seqAlreadyCompleted = true;
            localStorage.setItem(`pk_seq_onboarding_done_${uid}`, '1');
          }
        } catch {
          // ignore storage limits
        }

        if (seqAlreadyCompleted) {
          setActiveScreenState((prev) =>
            prev === 'splash' ||
            prev === 'welcome' ||
            prev === 'phone_register' ||
            prev === 'profile_create' ||
            prev === 'language_select'
              ? 'home'
              : prev
          );
        }
        return;
      }

      if (isVerifiedAccountUser(user)) {
        const isApple = user.providerData.some((p) => p.providerId === 'apple.com');
        let storedPendingName = pendingFullNameRef.current;
        if (!storedPendingName) {
          try {
            storedPendingName = sessionStorage.getItem('pk_pending_fullname') || '';
          } catch {
            // ignore
          }
        }
        const cleanedEmailPrefix = user.email
          ? user.email.split('@')[0].replace(/[._-]+/g, ' ').trim()
          : '';
        const defaultName = (
          storedPendingName ||
          user.displayName ||
          cleanedEmailPrefix ||
          user.phoneNumber ||
          (isApple ? 'PK Chat Apple User' : 'PK Chat Member')
        )
          .trim()
          .slice(0, 100);
        setPendingFullName('');
        let chosenPendingLang = pendingLangRef.current;
        if (!chosenPendingLang) {
          try {
            const rawLang = sessionStorage.getItem('pk_pending_lang');
            if (rawLang) chosenPendingLang = JSON.parse(rawLang) as { code: string; name: string };
          } catch {
            // ignore
          }
        }
        const resolvedLangCode = chosenPendingLang?.code || 'en';
        const resolvedLangName = chosenPendingLang?.name || 'English';
        setPendingLang(null);
        const userPayload: Record<string, unknown> = {
          uid,
          country: countryCfg.name,
          countryDialCode: countryCfg.dialCode,
          phoneDiscoveryEnabled: false,
          accountStatus: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (user.email) {
          userPayload.email = user.email;
          userPayload.recoveryEmail = user.email;
        }
        const profilePayload: UserProfile = {
          uid,
          fullName: defaultName,
          about: 'Hey there! I am using PK CHAT.',
          avatarUrl: user.photoURL || '',
          country: countryCfg.name,
          countryCode: countryCfg.code,
          preferredLanguage: resolvedLangCode,
          preferredLanguageName: resolvedLangName,
          e2eePublicKey: pubKey,
          onlineStatus: isIntentionalDataOff() ? 'offline' : 'online',
        };

        const writes: Array<Promise<unknown>> = [];
        if (userSnap.exists()) {
          writes.push(
            updateDoc(doc(db, 'users', uid), {
              country: countryCfg.name,
              countryDialCode: countryCfg.dialCode,
              ...(user.email ? { email: user.email, recoveryEmail: user.email } : {}),
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          writes.push(setDoc(doc(db, 'users', uid), userPayload));
        }

        writes.push(
          setDoc(doc(db, 'user_profiles', uid), {
            ...profilePayload,
            lastSeen: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );

        if (!langSnap.exists()) {
          writes.push(
            setDoc(doc(db, 'language_preferences', uid), {
              userId: uid,
              primaryLanguage: resolvedLangCode,
              primaryLanguageName: resolvedLangName,
              autoDetect: true,
              preserveOriginal: true,
              defaultViewMode: 'translated',
              voiceTranslationEnabled: true,
              ttsVoice: 'Kore',
              updatedAt: serverTimestamp(),
            })
          );
        }

        if (!settingsSnap.exists()) {
          writes.push(
            setDoc(doc(db, 'user_settings', uid), {
              userId: uid,
              theme: 'light',
              bubbleColor: 'sky_glass',
              wallpaperId: 'wp_world_peace',
              pinLockEnabled: false,
              biometricEnabled: false,
              readReceipts: true,
              lastSeenVisible: true,
              notificationsEnabled: true,
              voiceSecurityAlertsEnabled: true,
              autoFestivalGreetEnabled: true,
              updatedAt: serverTimestamp(),
            })
          );
        }

        if (devSnap.exists() && devSnap.data()?.userId === uid) {
          writes.push(
            updateDoc(doc(db, 'user_devices', currentDeviceId), {
              lastActiveAt: serverTimestamp(),
            })
          );
        } else if (!devSnap.exists()) {
          writes.push(
            setDoc(doc(db, 'user_devices', currentDeviceId), {
              deviceId: currentDeviceId,
              userId: uid,
              deviceName: `${detectPlatformLabel()} Browser`,
              platform: detectPlatformLabel(),
              trusted: true,
              otpVerifiedAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
              createdAt: serverTimestamp(),
            })
          );
        }

        const bootstrapPhone = existingPhone || validPendingPhone || user.phoneNumber || '';
        const isVipFounderBootstrap = isVipFounderFreeNumber(bootstrapPhone);

        if (!subSnap.exists() || (isVipFounderBootstrap && subSnap.data()?.plan !== 'free')) {
          if (isVipFounderBootstrap) {
            writes.push(
              setDoc(
                doc(db, 'subscriptions', uid),
                {
                  userId: uid,
                  plan: 'free',
                  status: 'active',
                  monthlyPriceUsd: 0,
                  autoRenew: false,
                  paymentMode: 'test',
                  currentPeriodEnd: Timestamp.fromDate(new Date('2099-12-31T23:59:59.000Z')),
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              )
            );
          } else {
            writes.push(
              setDoc(doc(db, 'subscriptions', uid), {
                userId: uid,
                plan: 'trial',
                status: 'trialing',
                monthlyPriceUsd: 10,
                autoRenew: true,
                paymentMode: 'test',
                trialStartAt: serverTimestamp(),
                trialEndAt: Timestamp.fromDate(
                  new Date(Date.now() + STANDARD_FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000)
                ),
                currentPeriodEnd: Timestamp.fromDate(
                  new Date(Date.now() + STANDARD_FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000)
                ),
                updatedAt: serverTimestamp(),
              })
            );
          }
        }

        await Promise.all(writes);

        let claimedPhone = existingPhone || '';
        const phoneToClaim =
          validPendingPhone ||
          (!existingPhone && user.phoneNumber
            ? normalizePhoneToE164(user.phoneNumber, countryCfg.dialCode)
            : '');
        if (phoneToClaim) {
          try {
            const res = await claimUniquePhoneTransaction({
              user,
              phoneRaw: phoneToClaim,
              dialCode: countryCfg.dialCode,
              countryName: countryCfg.name,
              discoverable: true,
              fallbackName: defaultName,
              preferredLanguage: resolvedLangCode,
              preferredLanguageName: resolvedLangName,
            });
            claimedPhone = res.validPhone;
            setPendingPhone('');
          } catch (err) {
            setPendingPhone('');
            setOtpError(
              err instanceof Error
                ? err.message
                : 'This mobile phone number is already registered to another PK Chat account.'
            );
          }
        }

        try {
          if (!localStorage.getItem('pk_chat_trial_start')) {
            localStorage.setItem('pk_chat_trial_start', Date.now().toString());
          }
          if (!localStorage.getItem('pk_chat_language')) {
            localStorage.setItem('pk_chat_language', resolvedLangName);
          }
        } catch {
          // Ignore storage restrictions in preview mode
        }

        setUserAccount({
          uid,
          phoneNumber: claimedPhone || undefined,
          email: user.email || undefined,
          country: countryCfg.name,
          countryDialCode: countryCfg.dialCode,
          recoveryEmail: user.email || undefined,
          phoneDiscoveryEnabled: Boolean(claimedPhone),
          accountStatus: 'active',
        });
        setUserAccountLoaded(true);
        setUserProfile(profilePayload);
        let isRunningFirstTime3Step = false;
        try {
          const doneFlag = localStorage.getItem(`pk_seq_onboarding_done_${uid}`) === '1';
          isRunningFirstTime3Step =
            sessionStorage.getItem('pk_onboarding_3step_active') === '1' &&
            !doneFlag &&
            !claimedPhone;
        } catch {
          isRunningFirstTime3Step = false;
        }
        const isAuthenticatedReadyNow = Boolean(
          claimedPhone ||
            user.phoneNumber ||
            ((user.email ||
              user.isAnonymous ||
              user.providerData?.some((p) => p.providerId === 'google.com')) &&
              !isRunningFirstTime3Step)
        );
        if (isAuthenticatedReadyNow) {
          try {
            sessionStorage.removeItem('pk_onboarding_3step_active');
            localStorage.setItem(`pk_seq_onboarding_done_${uid}`, '1');
          } catch {
            // ignore storage errors
          }
          setActiveScreenState('home');
        }
      } else {
        setUserAccountLoaded(true);
        setUserProfile(null);
        setActiveScreenState('phone_register');
      }
    },
    [claimUniquePhoneTransaction, currentDeviceId, setPendingFullName, setPendingLang, setPendingPhone]
  );

  // Pure Supabase + localStorage session hydration (zero Firebase Auth or Firestore calls)
  useEffect(() => {
    let cancelled = false;
    const savedLocal = loadLocalProfileSnapshot();
    setFirebaseUser(null);
    setAuthReady(true);
    setIsLocalPreviewSession(true);
    setGmailAccessToken(null);
    setFirestoreConnected(true);
    setUserAccount((prev) => ({
      uid: prev?.uid || savedLocal.uid,
      ...(prev?.phoneNumber || savedLocal.phoneNumber
        ? { phoneNumber: prev?.phoneNumber || savedLocal.phoneNumber }
        : {}),
      country: prev?.country || savedLocal.country,
      countryDialCode: prev?.countryDialCode || savedLocal.dialCode,
      phoneDiscoveryEnabled: Boolean(prev?.phoneNumber || savedLocal.phoneNumber),
      accountStatus: 'active',
    }));
    setUserAccountLoaded(true);
    setUserProfile((prev) =>
      prev || {
        uid: savedLocal.uid,
        fullName: savedLocal.fullName,
        about: savedLocal.about,
        bio: savedLocal.bio,
        statusMessage: savedLocal.statusMessage,
        avatarUrl: savedLocal.avatarUrl,
        country: savedLocal.country,
        countryCode: savedLocal.countryCode,
        preferredLanguage: savedLocal.preferredLanguage,
        preferredLanguageName: savedLocal.preferredLanguageName,
        profileVisibility: 'everyone',
        profilePhotoVisibility: 'everyone',
        aboutVisibility: 'everyone',
        blockedUserIds: [],
        onlineStatus: 'online',
      }
    );
    setContacts((prev) => (prev.length > 0 ? prev : loadLocalContacts(savedLocal.uid)));
    setDirectChats((prev) => (prev.length > 0 ? prev : loadLocalDirectChats(savedLocal.uid)));
    setMessages((prev) => (prev.length > 0 ? prev : loadLocalMessages()));
    setCallRecords((prev) => (prev.length > 0 ? prev : loadLocalCallRecords()));
    setAdminMfaVerified(false);

    // Sync saved phone number bidirectionally with Supabase user_profiles (non-blocking)
    void (async () => {
      try {
        const remote = await fetchPhoneProfileFromSupabase(savedLocal.uid);
        if (cancelled) return;
        if (remote?.phoneNumber && !savedLocal.phoneNumber) {
          saveLocalPhoneNumber(remote.phoneNumber);
          setUserAccount((prev) => ({
            uid: prev?.uid || savedLocal.uid,
            ...(prev || {}),
            phoneNumber: remote.phoneNumber,
            country: remote.country || prev?.country || savedLocal.country,
            countryDialCode: remote.dialCode || prev?.countryDialCode || savedLocal.dialCode,
            phoneDiscoveryEnabled: remote.discoverable !== false,
            accountStatus: 'active',
          }));
        } else if (savedLocal.phoneNumber) {
          await savePhoneProfileToSupabase({
            uid: savedLocal.uid,
            phoneNumber: savedLocal.phoneNumber,
            fullName: savedLocal.fullName,
            country: savedLocal.country,
            dialCode: savedLocal.dialCode,
            preferredLanguage: savedLocal.preferredLanguage,
            preferredLanguageName: savedLocal.preferredLanguageName,
            discoverable: true,
            updatedAtIso: new Date().toISOString(),
          });
        }
      } catch {
        // Keep localStorage profile active even if offline
      }
    })();

    // Hydrate Supabase Auth session (Email OTP or OAuth) with WhatsApp-style Session Locking
    const applySupabaseAuthUser = (sbUser: {
      id: string;
      email?: string | null;
      phone?: string | null;
      user_metadata?: Record<string, unknown>;
    } | null) => {
      if (cancelled || !sbUser) return;
      const latestLocal = loadLocalProfileSnapshot();
      const meta = sbUser.user_metadata || {};
      const hasCustomLocalName =
        Boolean(latestLocal.fullName?.trim()) &&
        !/^pk\s*chat\s*user$/i.test(latestLocal.fullName.trim());
      const gmailFallbackName = String(
        meta.full_name ||
          meta.name ||
          (sbUser.email ? sbUser.email.split('@')[0].replace(/[._-]+/g, ' ').trim() : '') ||
          'PK Chat User'
      ).slice(0, 100);
      const displayName = hasCustomLocalName ? latestLocal.fullName.trim() : gmailFallbackName;
      const rawAvatar = typeof meta.avatar_url === 'string'
        ? meta.avatar_url
        : typeof meta.picture === 'string'
        ? meta.picture
        : '';
      const safeAvatar =
        latestLocal.avatarUrl ||
        (rawAvatar.startsWith('https://') ? rawAvatar : '');
      const cleanEmail = typeof sbUser.email === 'string' ? sbUser.email.trim().toLowerCase() : undefined;
      const resolvedPhone = latestLocal.phoneNumber || sbUser.phone || undefined;

      // Lock session like WhatsApp so app restarts open directly into Chats until explicit Logout
      try {
        window.localStorage.setItem('pkchat_session_locked_v1', '1');
        window.localStorage.removeItem('pkchat_logged_out_v1');
      } catch {
        // Non-fatal storage restriction
      }
      setSupabaseUser({ id: sbUser.id, email: cleanEmail || null, phone: resolvedPhone || null });
      setIsSessionLocked(true);
      setIsLocalPreviewSession(false);
      setAuthReady(true);

      saveLocalProfileSnapshot({
        uid: sbUser.id,
        fullName: displayName,
        ...(resolvedPhone ? { phoneNumber: resolvedPhone } : {}),
        ...(safeAvatar ? { avatarUrl: safeAvatar } : {}),
      });

      setUserAccount((prev) => ({
        uid: sbUser.id,
        ...(prev || {}),
        ...(cleanEmail ? { email: cleanEmail, recoveryEmail: cleanEmail } : {}),
        ...(prev?.phoneNumber || resolvedPhone
          ? { phoneNumber: prev?.phoneNumber || resolvedPhone }
          : {}),
        country: prev?.country || latestLocal.country,
        countryDialCode: prev?.countryDialCode || latestLocal.dialCode,
        phoneDiscoveryEnabled: Boolean(prev?.phoneNumber || resolvedPhone),
        accountStatus: 'active',
      }));
      setUserProfile((prev) => ({
        ...(prev || {
          uid: sbUser.id,
          fullName: displayName,
          about: latestLocal.about,
          bio: latestLocal.bio,
          statusMessage: latestLocal.statusMessage,
          avatarUrl: safeAvatar,
          country: latestLocal.country,
          countryCode: latestLocal.countryCode,
          preferredLanguage: latestLocal.preferredLanguage,
          preferredLanguageName: latestLocal.preferredLanguageName,
          profileVisibility: 'everyone',
          profilePhotoVisibility: 'everyone',
          aboutVisibility: 'everyone',
          blockedUserIds: [],
          onlineStatus: 'online' as const,
        }),
        uid: sbUser.id,
        fullName: displayName,
        ...(safeAvatar ? { avatarUrl: safeAvatar } : {}),
      }));
      let seqDoneForSupabaseUser = false;
      let inActiveOnboardingFlow = false;
      try {
        seqDoneForSupabaseUser =
          window.localStorage.getItem(`pk_seq_onboarding_done_${sbUser.id}`) === '1';
        inActiveOnboardingFlow =
          window.sessionStorage.getItem('pk_onboarding_3step_active') === '1' ||
          window.sessionStorage.getItem('pk_old_user_iris_active') === '1';
      } catch {
        // Non-fatal storage restriction
      }

      if (!inActiveOnboardingFlow && (seqDoneForSupabaseUser || Boolean(resolvedPhone))) {
        setActiveScreenState((prev) =>
          prev === 'splash' ||
          prev === 'welcome' ||
          prev === 'phone_register' ||
          prev === 'language_select'
            ? 'chat_list'
            : prev
        );
      }

      // Hydrate or auto-upsert `public.profiles` (id, email, display_name, phone_number, avatar_url, last_seen) on login
      void fetchProfileFromSupabase({ uid: sbUser.id, phoneNumber: resolvedPhone }).then((remote) => {
        if (cancelled) return;
        const nowIso = new Date().toISOString();
        if (!remote) {
          void saveProfileToSupabase({
            uid: sbUser.id,
            displayName,
            ...(cleanEmail ? { email: cleanEmail } : {}),
            ...(resolvedPhone ? { phoneNumber: resolvedPhone } : {}),
            ...(safeAvatar ? { avatarUrl: safeAvatar } : {}),
            about: latestLocal.about,
            bio: latestLocal.bio,
            statusMessage: latestLocal.statusMessage,
            country: latestLocal.country,
            dialCode: latestLocal.dialCode,
            preferredLanguage: latestLocal.preferredLanguage,
            preferredLanguageName: latestLocal.preferredLanguageName,
            lastSeenIso: nowIso,
          });
          return;
        }
        const remoteCustomName =
          remote.displayName && !/^pk\s*chat\s*user$/i.test(remote.displayName.trim())
            ? remote.displayName.trim()
            : '';
        const finalName = remoteCustomName || displayName;
        const finalPhone = remote.phoneNumber || resolvedPhone;
        const finalAvatar = remote.avatarUrl || safeAvatar;
        const finalCountry = remote.country || latestLocal.country;
        const finalLangCode = remote.preferredLanguage || latestLocal.preferredLanguage || 'en';
        const finalLangName =
          remote.preferredLanguageName || latestLocal.preferredLanguageName || 'English';
        saveLocalProfileSnapshot({
          uid: sbUser.id,
          fullName: finalName,
          ...(finalPhone ? { phoneNumber: finalPhone } : {}),
          ...(finalAvatar ? { avatarUrl: finalAvatar } : {}),
          ...(remote.about !== undefined ? { about: remote.about } : {}),
          ...(remote.bio !== undefined ? { bio: remote.bio } : {}),
          ...(remote.statusMessage !== undefined ? { statusMessage: remote.statusMessage } : {}),
          ...(finalCountry ? { country: finalCountry } : {}),
          preferredLanguage: finalLangCode,
          preferredLanguageName: finalLangName,
        });
        setAppLanguageLocal(finalLangCode);
        setAppLanguageNameLocal(finalLangName);
        setUserProfile((prev) =>
          prev
            ? {
                ...prev,
                fullName: finalName,
                ...(finalAvatar ? { avatarUrl: finalAvatar } : {}),
                ...(remote.about !== undefined ? { about: remote.about } : {}),
                ...(remote.bio !== undefined ? { bio: remote.bio } : {}),
                ...(remote.statusMessage !== undefined ? { statusMessage: remote.statusMessage } : {}),
                ...(finalCountry ? { country: finalCountry } : {}),
                preferredLanguage: finalLangCode,
                preferredLanguageName: finalLangName,
              }
            : prev
        );
        setLanguagePref((prev) =>
          prev
            ? {
                ...prev,
                primaryLanguage: finalLangCode,
                primaryLanguageName: finalLangName,
              }
            : {
                userId: sbUser.id,
                primaryLanguage: finalLangCode,
                primaryLanguageName: finalLangName,
                autoDetect: true,
                preserveOriginal: true,
                defaultViewMode: 'bilingual',
                voiceTranslationEnabled: true,
                ttsVoice: 'Kore',
              }
        );
        if (finalPhone || cleanEmail) {
          setUserAccount((prev) =>
            prev
              ? {
                  ...prev,
                  ...(cleanEmail ? { email: cleanEmail, recoveryEmail: cleanEmail } : {}),
                  ...(finalPhone ? { phoneNumber: finalPhone, phoneDiscoveryEnabled: true } : {}),
                }
              : prev
          );
        }
        // Always refresh `last_seen` and backfill any missing email/phone/avatar into `public.profiles`
        void saveProfileToSupabase({
          uid: sbUser.id,
          displayName: finalName,
          ...(cleanEmail || remote.email ? { email: cleanEmail || remote.email } : {}),
          ...(finalPhone ? { phoneNumber: finalPhone } : {}),
          ...(finalAvatar ? { avatarUrl: finalAvatar } : {}),
          ...(finalCountry ? { country: finalCountry } : {}),
          preferredLanguage: finalLangCode,
          preferredLanguageName: finalLangName,
          lastSeenIso: nowIso,
        });
      });
    };

    const sbClient = getSupabaseClient();
    const authBootFallback = window.setTimeout(() => {
      if (!cancelled) setAuthReady(true);
    }, 1200);

    void sbClient.auth
      .getSession()
      .then(({ data }) => {
        window.clearTimeout(authBootFallback);
        if (cancelled) return;
        if (data?.session?.user) {
          applySupabaseAuthUser(data.session.user);
        } else {
          setAuthReady(true);
          try {
            const locked = window.localStorage.getItem('pkchat_session_locked_v1') === '1';
            const loggedOut = window.localStorage.getItem('pkchat_logged_out_v1') === '1';
            if (!locked || loggedOut) {
              setIsLocalPreviewSession(false);
              setActiveScreenState((prev) =>
                prev === 'disaster_alerts' || prev === 'help_support' ? prev : 'welcome'
              );
            }
          } catch {
            // keep current state
          }
        }
      })
      .catch(() => {
        window.clearTimeout(authBootFallback);
        if (!cancelled) setAuthReady(true);
      });

    const { data: authSub } = sbClient.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (session?.user) {
        applySupabaseAuthUser(session.user);
      } else if (event === 'SIGNED_OUT') {
        setSupabaseUser(null);
        setIsSessionLocked(false);
        setIsLocalPreviewSession(false);
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(authBootFallback);
      try {
        authSub?.subscription?.unsubscribe();
      } catch {
        // ignore cleanup error
      }
    };
  }, []);

  // Keep Supabase `profiles.last_seen` continuously fresh AND track real-time global online Presence
  useEffect(() => {
    const activeUid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || '';
    if (!activeUid || activeUid === 'pkchat_local_user') return;
    const showOnline = userSettings?.lastSeenVisible !== false;

    void updateUserLastSeenInSupabase(activeUid);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void updateUserLastSeenInSupabase(activeUid);
      }
    }, 60_000);
    const onVisibility = () => {
      void updateUserLastSeenInSupabase(activeUid);
    };
    document.addEventListener('visibilitychange', onVisibility);

    const unsubPresence = subscribeGlobalOnlinePresenceInSupabase(
      activeUid,
      showOnline,
      ({ onlineUids, lastSeenByUid: nextLastSeen }) => {
        setOnlineUserIds(onlineUids);
        setLastSeenByUid((prev) => ({ ...prev, ...nextLastSeen }));
      }
    );

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      try {
        unsubPresence();
      } catch {
        // ignore cleanup error
      }
    };
  }, [supabaseUser?.id, userAccount?.uid, userProfile?.uid, userSettings?.lastSeenVisible]);

  // Keep localStorage synced whenever messages, chats, contacts, or call history change in public mode
  useEffect(() => {
    if (!firebaseUser && isLocalPreviewSession) {
      saveLocalMessages(messages);
    }
  }, [firebaseUser, isLocalPreviewSession, messages]);

  useEffect(() => {
    if (!firebaseUser && isLocalPreviewSession && directChats.length > 0) {
      saveLocalDirectChats(directChats);
    }
  }, [directChats, firebaseUser, isLocalPreviewSession]);

  useEffect(() => {
    if (!firebaseUser && isLocalPreviewSession && contacts.length > 0) {
      saveLocalContacts(contacts);
    }
  }, [contacts, firebaseUser, isLocalPreviewSession]);

  // Hydrate local-first IndexedDB + localStorage vault on boot so messages & calls stay preserved locally even after temporary server cleanup
  useEffect(() => {
    let cancelled = false;
    void loadLocalFirstMessages().then((localMsgs) => {
      if (cancelled || localMsgs.length === 0) return;
      localMsgs.forEach((m) => {
        if (m.messageId) knownMessageIdsRef.current.add(m.messageId);
      });
      setMessages((prev) => mergeMessageListsSafely(localMsgs, prev));
    });
    void loadLocalFirstCalls().then((localCalls) => {
      if (cancelled || localCalls.length === 0) return;
      setCallRecords((prev) => mergeCallRecordLists(prev, localCalls, 40));
    });
    const onBackupRestored = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          restoredMessages?: ChatMessage[];
          restoredCalls?: CallRecord[];
          unhiddenDeletedForMeIds?: string[];
        }>
      ).detail;
      if (!detail) return;
      if (Array.isArray(detail.restoredMessages) && detail.restoredMessages.length > 0) {
        detail.restoredMessages.forEach((m) => {
          if (m?.messageId) knownMessageIdsRef.current.add(m.messageId);
        });
        setMessages((prev) => mergeMessageListsSafely(prev, detail.restoredMessages!));
      }
      if (Array.isArray(detail.restoredCalls) && detail.restoredCalls.length > 0) {
        setCallRecords((prev) => mergeCallRecordLists(prev, detail.restoredCalls!, 100));
      }
      if (Array.isArray(detail.unhiddenDeletedForMeIds) && detail.unhiddenDeletedForMeIds.length > 0) {
        const unhideSet = new Set(detail.unhiddenDeletedForMeIds);
        setDeletedForMeIds((prev) => prev.filter((id) => !unhideSet.has(id)));
      }
    };
    window.addEventListener(PK_BACKUP_RESTORED_EVENT, onBackupRestored);

    return () => {
      cancelled = true;
      window.removeEventListener(PK_BACKUP_RESTORED_EVENT, onBackupRestored);
    };
  }, []);

  useEffect(() => {
    saveLocalCallRecords(callRecords);
    // Persist every call record locally first; delete temporary server row ONLY for terminal calls after ACK
    callRecords.forEach((call) => {
      if (!call?.callId) return;
      if (call.status === 'ended' || call.status === 'declined' || call.status === 'missed') {
        void persistCallAndAckCleanup({
          call,
          cleanupServerCall: (callId, status, ackConfirmed) =>
            deleteTemporaryCompletedCallFromSupabase({ callId, status, ackConfirmed }),
        });
      } else {
        void saveLocalFirstCall(call);
      }
    });
  }, [callRecords]);

  // Dedicated incoming & active call signaling listener over Supabase Realtime + `calls` table (zero Firebase calls)
  useEffect(() => {
    const uid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
    const ownPhone = userAccount?.phoneNumber || pendingPhoneRef.current || undefined;
    let cancelled = false;

    void fetchRecentCallsFromSupabase(uid, ownPhone).then((remoteCalls) => {
      if (cancelled || remoteCalls.length === 0) return;
      remoteCalls.forEach((c) => {
        void saveLocalFirstCall(c);
      });
      setCallRecords((prev) => mergeCallRecordLists(prev, remoteCalls, 40));
    });

    const unsubSupabaseCalls = subscribeUserCallSignalsFromSupabase(
      uid,
      (event, payload, incomingCall) => {
        if (event === 'call-ringing-ack' && payload?.callId) {
          setRingingAckCallIds((prev) =>
            prev.includes(payload.callId) ? prev : [...prev.slice(-24), payload.callId]
          );
          return;
        }
        if (!incomingCall) return;
        void saveLocalFirstCall(incomingCall);
        setCallRecords((prev) => mergeCallRecordLists(prev, [incomingCall], 40));
        // Receiver device confirms receipt immediately so caller transitions from "Calling..." -> "Ringing..."
        if (
          (event === 'incoming-call' || incomingCall.status === 'ringing') &&
          incomingCall.callerId &&
          incomingCall.callerId !== uid &&
          uid !== 'pkchat_local_user'
        ) {
          const ackPayload = {
            callId: incomingCall.callId,
            senderId: uid,
            callerId: incomingCall.callerId,
            participantIds: incomingCall.participantIds,
            callType: incomingCall.callType,
          };
          void broadcastSupabaseCallSignal(
            buildActiveCallSignalTopic(incomingCall.callId),
            'call-ringing-ack',
            ackPayload
          );
          void broadcastSupabaseCallSignal(
            buildUserCallSignalTopic(incomingCall.callerId),
            'call-ringing-ack',
            ackPayload
          );
        }
      },
      { phoneNumber: ownPhone }
    );

    return () => {
      cancelled = true;
      try {
        unsubSupabaseCalls();
      } catch {
        // ignore cleanup error
      }
    };
  }, [supabaseUser?.id, userAccount?.phoneNumber, userAccount?.uid, userProfile?.uid]);

  // Step 4: Apply remote Edit & Delete-for-Everyone mutations across both sides using the exact same messageId
  // (works even if already read AND even if the temporary server row was pruned after Step 3 ACK).
  const handleRemoteMessageMutation = useCallback((ev: MessageMutationEvent) => {
    const cleanMsgId = String(ev?.messageId || '').trim();
    if (!cleanMsgId) return;

    if (ev.action === 'delete_for_everyone') {
      const deletedAtMs =
        typeof ev.deletedAtMs === 'number' && Number.isFinite(ev.deletedAtMs)
          ? ev.deletedAtMs
          : Date.now();
      setMessages((prev) =>
        prev.map((m) => {
          if (m.messageId !== cleanMsgId) return m;
          secureShredMediaObjectUrl(m.mediaPreviewData);
          return {
            ...m,
            deleted: true,
            deletedForEveryone: true,
            deletedAtMs,
            originalText: 'This message was deleted',
            encryptedPayload: '',
            mediaPreviewData: '',
            mediaName: '',
            updatedAt: new Date(deletedAtMs).toISOString(),
          };
        })
      );
      if (ev.chatId) {
        void deleteMessageForEveryoneInRtdb(ev.chatId, cleanMsgId);
      }
      void applyLocalDeleteForEveryone({
        messageId: cleanMsgId,
        chatId: ev.chatId,
        deletedAtMs,
      });
      return;
    }

    if (ev.action === 'edit') {
      const cleanText = String(ev.newText || '').trim().slice(0, 4000);
      if (!cleanText) return;
      const editedAtMs =
        typeof ev.editedAtMs === 'number' && Number.isFinite(ev.editedAtMs)
          ? ev.editedAtMs
          : Date.now();
      setMessages((prev) =>
        prev.map((m) => {
          if (m.messageId !== cleanMsgId || m.deleted || m.deletedForEveryone) return m;
          return {
            ...m,
            originalText: cleanText,
            edited: true,
            editedAtMs,
            updatedAt: new Date(editedAtMs).toISOString(),
          };
        })
      );
      if (ev.chatId) {
        void editMessageInRtdb(ev.chatId, cleanMsgId, cleanText);
      }
      void applyLocalMessageEdit({
        messageId: cleanMsgId,
        chatId: ev.chatId,
        newText: cleanText,
        editedAtMs,
      });
    }
  }, []);

  // Global Supabase Realtime message listener across ALL user chats (notifications + unread counts + delivery acks + live typing/recording + edit/delete sync)
  useEffect(() => {
    const uid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || '';
    if (!uid || uid === 'pkchat_local_user') return;
    let cancelled = false;

    const acknowledgeDeliveryIfNeeded = (msg: ChatMessage) => {
      if (!msg.messageId || msg.deleted || !msg.senderId || msg.senderId === uid) return;
      if (Array.isArray(msg.deliveredTo) && msg.deliveredTo.includes(uid)) {
        void saveLocalFirstMessage(msg);
        return;
      }
      if (deliveredAckIdsRef.current.has(msg.messageId)) return;
      deliveredAckIdsRef.current.add(msg.messageId);
      const nextDelivered = Array.from(new Set([...(msg.deliveredTo || []), uid])).slice(0, 50);
      // Local-first pipeline: save on device FIRST -> emit delivery ACK -> delete temporary server copy ONLY after ACK
      void persistMessageAndAckCleanup({
        message: msg,
        receiverUid: uid,
        emitDeliveryAck: () =>
          markMessageDeliveredInSupabase({
            chatId: msg.chatId,
            messageId: msg.messageId,
            senderId: msg.senderId,
            deliveredTo: nextDelivered,
            readBy: msg.readBy || [],
          }),
        cleanupServerRecord: (messageId, chatId, ackConfirmed) =>
          deleteTemporaryDeliveredMessageFromSupabase({
            messageId,
            chatId,
            receiverUid: uid,
            ackConfirmed,
          }),
      });
    };

    const triggerIncomingMessageAlert = (incomingMsg: ChatMessage) => {
      if (!incomingMsg.messageId) return;
      if (knownMessageIdsRef.current.has(incomingMsg.messageId)) return;
      knownMessageIdsRef.current.add(incomingMsg.messageId);

      if (incomingMsg.deleted || !incomingMsg.senderId || incomingMsg.senderId === uid) return;

      const sirenMeta = parseSosSirenChatPayload(incomingMsg.originalText || '');
      if (sirenMeta && !seenSirenIdsRef.current.has(sirenMeta.alertId)) {
        seenSirenIdsRef.current.add(sirenMeta.alertId);
        setIncomingSosSiren({
          alertId: sirenMeta.alertId,
          senderUid: incomingMsg.senderId,
          senderName: sirenMeta.senderName || incomingMsg.senderName || 'Emergency Contact',
          latitude: sirenMeta.latitude,
          longitude: sirenMeta.longitude,
          accuracyMeters: sirenMeta.accuracyMeters,
          recipientUids: [uid],
          recipientPhones: [],
          createdAtMs: Date.now(),
          mode: 'urgent_siren',
        });
        startUrgentSosSiren();
        return;
      }

      const isActivelyViewingThread =
        activeChatIdRef.current === incomingMsg.chatId &&
        (activeScreenRef.current === 'individual_chat' || activeScreenRef.current === 'group_chat') &&
        (typeof document === 'undefined' || !document.hidden);

      if (!isActivelyViewingThread) {
        playNotificationTone(incomingMsg.chatType === 'group' ? 'group_message' : 'direct_message');
        try {
          if (
            typeof window !== 'undefined' &&
            'Notification' in window &&
            Notification.permission === 'granted'
          ) {
            const previewBody =
              incomingMsg.messageType === 'voice'
                ? 'Voice message'
                : incomingMsg.messageType === 'image'
                ? 'Photo'
                : incomingMsg.messageType === 'video'
                ? 'Video'
                : incomingMsg.messageType === 'document'
                ? incomingMsg.mediaName || 'Document'
                : (incomingMsg.originalText || 'New message').slice(0, 120);
            const notif = new Notification(incomingMsg.senderName || 'PK Chat', {
              body: previewBody,
              icon: '/icon-192.png',
              badge: '/icon-192.png',
              tag: `pkchat-msg-${incomingMsg.chatId}`,
            });
            notif.onclick = () => {
              try {
                window.focus();
                setActiveChatId(incomingMsg.chatId);
                setActiveChatType(incomingMsg.chatType === 'group' ? 'group' : 'direct');
                setActiveScreenState(incomingMsg.chatType === 'group' ? 'group_chat' : 'individual_chat');
                notif.close();
              } catch {
                // ignore focus errors
              }
            };
          }
        } catch {
          // Non-fatal in environments restricting Notification constructor
        }
      }
    };

    void fetchRecentUserMessagesFromSupabase(uid, 150).then((remoteMsgs) => {
      if (cancelled || remoteMsgs.length === 0) return;
      remoteMsgs.forEach((m) => {
        if (m.messageId) knownMessageIdsRef.current.add(m.messageId);
        acknowledgeDeliveryIfNeeded(m);
      });
      setMessages((prev) => mergeMessageListsSafely(prev, remoteMsgs));
    });

    const unsubAllChats = subscribeAllUserMessagesFromSupabase(
      uid,
      (incomingMsg) => {
        acknowledgeDeliveryIfNeeded(incomingMsg);
        triggerIncomingMessageAlert(incomingMsg);
        const normalizedIncoming: ChatMessage =
          incomingMsg.senderId && incomingMsg.senderId !== uid && !incomingMsg.deliveredTo?.includes(uid)
            ? {
                ...incomingMsg,
                deliveredTo: Array.from(new Set([...(incomingMsg.deliveredTo || []), uid])),
              }
            : incomingMsg;
        setMessages((prev) =>
          prev.some((m) => m.messageId === normalizedIncoming.messageId)
            ? prev.map((m) =>
                m.messageId === normalizedIncoming.messageId
                  ? mergeMessageRecord(m, normalizedIncoming)
                  : m
              )
            : [...prev, normalizedIncoming]
        );
        if (normalizedIncoming.chatType === 'direct' && normalizedIncoming.chatId) {
          setDirectChats((prev) =>
            prev.map((chat) =>
              chat.chatId === normalizedIncoming.chatId
                ? {
                    ...chat,
                    lastMessage: (
                      normalizedIncoming.originalText ||
                      normalizedIncoming.mediaName ||
                      'Message'
                    ).slice(0, 120),
                    lastSenderId: normalizedIncoming.senderId,
                    updatedAt: normalizedIncoming.createdAt,
                  }
                : chat
            )
          );
        }
      },
      (receipt) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.messageId === receipt.messageId
              ? {
                  ...m,
                  deliveredTo: Array.from(
                    new Set([...(m.deliveredTo || []), ...receipt.deliveredTo])
                  ),
                  readBy: Array.from(new Set([...(m.readBy || []), ...receipt.readBy])),
                }
              : m
          )
        );
      },
      handleChatActivityEvent,
      handleRemoteMessageMutation
    );

    return () => {
      cancelled = true;
      try {
        unsubAllChats();
      } catch {
        // ignore cleanup error
      }
    };
  }, [
    handleChatActivityEvent,
    handleRemoteMessageMutation,
    supabaseUser?.id,
    userAccount?.uid,
    userProfile?.uid,
  ]);

  // Active chat Supabase Realtime + DB message sync (merged cleanly with localStorage — never loses local messages on server pruning)
  useEffect(() => {
    if (!activeChatId) return;
    const uid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || '';
    let cancelled = false;

    void loadLocalFirstMessages(activeChatId).then((localChatMsgs) => {
      if (cancelled || localChatMsgs.length === 0) return;
      setMessages((prev) => mergeMessageListsSafely(localChatMsgs, prev));
    });

    void fetchChatMessagesFromSupabase(activeChatId, 100).then((remoteMsgs) => {
      if (cancelled || remoteMsgs.length === 0) return;
      remoteMsgs.forEach((m) => {
        if (m.messageId) knownMessageIdsRef.current.add(m.messageId);
      });
      void saveLocalFirstMessagesBatch(remoteMsgs);
      setMessages((prev) => mergeMessageListsSafely(prev, remoteMsgs));
    });

    const unsubChat = subscribeChatMessagesFromSupabase(
      activeChatId,
      (incomingMsg) => {
        if (incomingMsg.messageId) {
          knownMessageIdsRef.current.add(incomingMsg.messageId);
        }
        if (
          uid &&
          uid !== 'pkchat_local_user' &&
          incomingMsg.senderId &&
          incomingMsg.senderId !== uid &&
          !incomingMsg.deleted &&
          !incomingMsg.deliveredTo?.includes(uid) &&
          !deliveredAckIdsRef.current.has(incomingMsg.messageId)
        ) {
          deliveredAckIdsRef.current.add(incomingMsg.messageId);
          void persistMessageAndAckCleanup({
            message: incomingMsg,
            receiverUid: uid,
            emitDeliveryAck: () =>
              markMessageDeliveredInSupabase({
                chatId: incomingMsg.chatId,
                messageId: incomingMsg.messageId,
                senderId: incomingMsg.senderId,
                deliveredTo: Array.from(new Set([...(incomingMsg.deliveredTo || []), uid])),
                readBy: incomingMsg.readBy || [],
              }),
            cleanupServerRecord: (messageId, chatId, ackConfirmed) =>
              deleteTemporaryDeliveredMessageFromSupabase({
                messageId,
                chatId,
                receiverUid: uid,
                ackConfirmed,
              }),
          });
        } else {
          void saveLocalFirstMessage(incomingMsg);
        }
        setMessages((prev) =>
          prev.some((m) => m.messageId === incomingMsg.messageId) ? prev : [...prev, incomingMsg]
        );
      },
      (receipt) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.messageId === receipt.messageId
              ? {
                  ...m,
                  deliveredTo: Array.from(
                    new Set([...(m.deliveredTo || []), ...receipt.deliveredTo])
                  ),
                  readBy: Array.from(new Set([...(m.readBy || []), ...receipt.readBy])),
                }
              : m
          )
        );
      },
      handleChatActivityEvent,
      handleRemoteMessageMutation
    );

    return () => {
      cancelled = true;
      try {
        unsubChat();
      } catch {
        // ignore cleanup error
      }
    };
  }, [
    activeChatId,
    handleChatActivityEvent,
    handleRemoteMessageMutation,
    supabaseUser?.id,
    userAccount?.uid,
    userProfile?.uid,
  ]);

  // Supabase Statuses hydration + Realtime subscription (merged cleanly with localStorage)
  useEffect(() => {
    const myUid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
    let cancelled = false;

    const applyStatusList = (incoming: StatusUpdate[]) => {
      const now = Date.now();
      const active = incoming.filter((s) => isStatusActive(s, now));
      const mine = active.filter((s) => s.userId === myUid);
      const others = active.filter((s) => s.userId !== myUid);
      setOwnStatuses((prev) => {
        const byId = new Map<string, StatusUpdate>();
        prev.filter((s) => isStatusActive(s, now)).forEach((s) => byId.set(s.statusId, s));
        mine.forEach((s) => byId.set(s.statusId, s));
        const merged = Array.from(byId.values()).sort(
          (a, b) => toEpochMs(a.createdAt) - toEpochMs(b.createdAt)
        );
        return merged;
      });
      setSharedStatuses((prev) => {
        const byId = new Map<string, StatusUpdate>();
        prev.filter((s) => isStatusActive(s, now)).forEach((s) => byId.set(s.statusId, s));
        others.forEach((s) => byId.set(s.statusId, s));
        return Array.from(byId.values()).sort(
          (a, b) => toEpochMs(a.createdAt) - toEpochMs(b.createdAt)
        );
      });
    };

    const cached = loadLocalStatuses();
    if (cached.length > 0) {
      applyStatusList(cached);
    }

    const mergeStatusLikeIntoList = (like: {
      statusId: string;
      userId: string;
      userName: string;
      emoji: string;
      createdAt: string;
    }) => {
      const mergeInto = (prev: StatusUpdate[]) =>
        prev.map((st) => {
          if (st.statusId !== like.statusId) return st;
          const nextReactions = [
            ...(st.reactions || []).filter((r) => !(r.userId === like.userId && r.emoji === like.emoji)),
            {
              userId: like.userId,
              userName: like.userName,
              emoji: like.emoji,
              reactedAt: like.createdAt,
            },
          ].slice(0, 200);
          return { ...st, reactions: nextReactions };
        });
      setOwnStatuses(mergeInto);
      setSharedStatuses(mergeInto);
    };

    void fetchActiveStatusesFromSupabase().then((remote) => {
      if (cancelled || remote.length === 0) return;
      applyStatusList(remote);
      void fetchStatusLikesFromSupabase(remote.map((s) => s.statusId)).then((likes) => {
        if (cancelled || likes.length === 0) return;
        likes.forEach((lk) => mergeStatusLikeIntoList(lk));
      });
    });

    const unsubStatuses = subscribeStatusesFromSupabase({
      onUpsert: (st) => {
        if (cancelled || !isStatusActive(st)) return;
        applyStatusList([st]);
      },
      onDelete: (statusId) => {
        if (cancelled) return;
        setOwnStatuses((prev) => prev.filter((s) => s.statusId !== statusId));
        setSharedStatuses((prev) => prev.filter((s) => s.statusId !== statusId));
      },
    });

    const unsubStatusLikes = subscribeStatusLikesFromSupabase((like) => {
      if (cancelled) return;
      mergeStatusLikeIntoList(like);
    });

    return () => {
      cancelled = true;
      try {
        unsubStatuses();
      } catch {
        // ignore cleanup error
      }
      try {
        unsubStatusLikes();
      } catch {
        // ignore cleanup error
      }
    };
  }, [userAccount?.uid, userProfile?.uid]);

  useEffect(() => {
    saveLocalStatuses([...ownStatuses, ...sharedStatuses]);
  }, [ownStatuses, sharedStatuses]);

  // Firestore real-time listeners (strictly gated on authReady && firebaseUser)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;
    knownMessageIdsRef.current = new Set();
    messagesInitializedRef.current = false;

    const markCloudConnected = (fromCache: boolean) => {
      if (!fromCache) {
        setFirestoreConnected(true);
        setNetworkError(null);
      }
    };

    // Automatically remove legacy government/country emergency records on sign-in while keeping Personal SOS Contacts safe
    if (autoCleanedCountryEmergencyUidRef.current !== uid) {
      autoCleanedCountryEmergencyUidRef.current = uid;
      autoDeleteCountryEmergencyData(uid).catch((err) => {
        console.warn('Legacy country emergency auto-delete skipped:', err);
      });
    }

    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          markCloudConnected(snap.metadata.fromCache);
          setUserAccount(snap.exists() ? (snap.data() as UserAccount) : null);
          setUserAccountLoaded(true);
        },
        (err) => {
          setUserAccountLoaded(true);
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'user_profiles', uid),
        (snap) => setUserProfile(snap.exists() ? (snap.data() as UserProfile) : null),
        (err) => handleFirestoreError(err, OperationType.GET, `user_profiles/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'profile_media', uid),
        (snap) => {
          if (snap.exists()) {
            const media = snap.data() as ProfileMediaRecord;
            setProfileMedia(media);
            setProfileMediaCache((prev) => ({ ...prev, [uid]: media }));
          } else {
            setProfileMedia(null);
          }
        },
        () => {
          // Graceful fallback before initial profile_media document creation
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'user_profiles'), limit(50)),
        (snap) => setDirectoryProfiles(snap.docs.map((d) => d.data() as UserProfile)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'user_profiles')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'language_preferences', uid),
        (snap) => setLanguagePref(snap.exists() ? (snap.data() as LanguagePreference) : null),
        (err) => handleFirestoreError(err, OperationType.GET, `language_preferences/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'user_settings', uid),
        (snap) => {
          if (snap.exists()) {
            const s = snap.data() as UserSettings;
            setUserSettings(s);
            if (s.pinLockEnabled && s.appLockPinHash && !sessionStorage.getItem(`pk_unlocked_${uid}`)) {
              setIsAppLocked(true);
            }
          } else {
            setUserSettings(null);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `user_settings/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'user_devices'), where('userId', '==', uid)),
        (snap) => setUserDevices(snap.docs.map((d) => d.data() as UserDevice)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'user_devices')
      )
    );

    let pushCleanup: (() => Promise<void>) | null = null;
    let pushCancelled = false;
    void initNativePushNotifications({
      uid,
      deviceId: currentDeviceId,
      onIncomingCallPush: (payload) => {
        setActiveCallId(payload.callId);
        setActiveScreenState(payload.callType === 'video' ? 'video_call' : 'audio_call');
      },
    }).then((cleanup) => {
      if (pushCancelled) {
        void cleanup();
      } else {
        pushCleanup = cleanup;
      }
    });
    unsubs.push(() => {
      pushCancelled = true;
      if (pushCleanup) {
        void pushCleanup();
      }
    });

    unsubs.push(
      onSnapshot(
        query(collection(db, 'contacts'), where('ownerId', '==', uid)),
        (snap) =>
          setContacts(snap.docs.map((d) => ({ ...(d.data() as Omit<ContactRecord, 'id'>), id: d.id }))),
        (err) => handleFirestoreError(err, OperationType.LIST, 'contacts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'chats'), where('participantIds', 'array-contains', uid)),
        (snap) => setDirectChats(snap.docs.map((d) => d.data() as DirectChat)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'chats')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'group_chats'), where('memberIds', 'array-contains', uid)),
        (snap) => setGroupChats(snap.docs.map((d) => d.data() as GroupChat)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'group_chats')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'messages'), where('participantIds', 'array-contains', uid), limit(200)),
        (snap) => {
          markCloudConnected(snap.metadata.fromCache);
          const list = snap.docs.map((d) => d.data() as ChatMessage);
          list.sort((a, b) => {
            const ta = a.createdAt instanceof Timestamp ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt instanceof Timestamp ? b.createdAt.toMillis() : 0;
            return ta - tb;
          });
          if (!messagesInitializedRef.current) {
            list.forEach((m) => {
              if (m.messageId) knownMessageIdsRef.current.add(m.messageId);
            });
            messagesInitializedRef.current = true;
          } else {
            let incomingChannel: 'direct_message' | 'group_message' | null = null;
            for (const msg of list) {
              if (!msg.messageId || knownMessageIdsRef.current.has(msg.messageId)) continue;
              knownMessageIdsRef.current.add(msg.messageId);
              if (!msg.deleted && msg.senderId && msg.senderId !== uid) {
                const sirenMeta = parseSosSirenChatPayload(msg.originalText || '');
                if (sirenMeta && !seenSirenIdsRef.current.has(sirenMeta.alertId)) {
                  seenSirenIdsRef.current.add(sirenMeta.alertId);
                  setIncomingSosSiren({
                    alertId: sirenMeta.alertId,
                    senderUid: msg.senderId,
                    senderName: sirenMeta.senderName || msg.senderName || 'Emergency Contact',
                    latitude: sirenMeta.latitude,
                    longitude: sirenMeta.longitude,
                    accuracyMeters: sirenMeta.accuracyMeters,
                    recipientUids: [uid],
                    recipientPhones: [],
                    createdAtMs: Date.now(),
                    mode: 'urgent_siren',
                  });
                  startUrgentSosSiren();
                } else {
                  incomingChannel = msg.chatType === 'group' ? 'group_message' : 'direct_message';
                }
              }
            }
            if (incomingChannel) {
              playNotificationTone(incomingChannel);
            }
          }
          // Never overwrite locally saved device messages when server snapshots prune temporary records
          setMessages((prev) => mergeMessageListsSafely(prev, list));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'messages')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'translated_messages'), where('participantIds', 'array-contains', uid), limit(300)),
        (snap) =>
          setTranslations(
            snap.docs.map((d) => ({ ...(d.data() as Omit<TranslatedMessage, 'id'>), id: d.id }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'translated_messages')
      )
    );

    // Incoming/active call_records (Firestore + RTDB) are subscribed in the dedicated immediate post-login effect above.

    unsubs.push(
      onSnapshot(
        query(collection(db, 'wallpapers'), where('ownerId', '==', uid)),
        (snap) => setCustomWallpapers(snap.docs.map((d) => d.data() as WallpaperItem)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'wallpapers')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'subscriptions', uid),
        (snap) => setSubscription(snap.exists() ? (snap.data() as SubscriptionRecord) : null),
        (err) => handleFirestoreError(err, OperationType.GET, `subscriptions/${uid}`)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'payment_records'), where('userId', '==', uid)),
        (snap) => setPaymentRecords(snap.docs.map((d) => d.data() as PaymentRecord)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'payment_records')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'emergency_contacts'), where('userId', '==', uid)),
        (snap) =>
          setEmergencyContacts(
            snap.docs.map((d) => ({ ...(d.data() as Omit<EmergencyContact, 'id'>), id: d.id }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'emergency_contacts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'sos_alerts'), where('userId', '==', uid)),
        (snap) => setSosAlerts(snap.docs.map((d) => d.data() as SosAlert)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'sos_alerts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'disaster_alerts'), where('verifiedOfficial', '==', true), limit(25)),
        (snap) => setFirestoreDisasters(snap.docs.map((d) => d.data() as DisasterAlert)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'disaster_alerts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'security_logs'), where('userId', '==', uid), orderBy('createdAt', 'desc'), limit(40)),
        (snap) =>
          setSecurityLogs(
            snap.docs.map((d) => ({ ...(d.data() as Omit<SecurityLogItem, 'id'>), id: d.id }))
          ),
        (err) => {
          // Fallback if index isn't built yet
          console.warn('security_logs ordered query fallback:', err);
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', uid), limit(30)),
        (snap) =>
          setNotifications(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as { category: string; title: string; body: string; read: boolean; createdAt?: unknown }),
            }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'scheduled_posts'), where('senderId', '==', uid), limit(30)),
        (snap) =>
          setScheduledPosts(
            snap.docs.map((d) => ({ ...(d.data() as Omit<ScheduledPost, 'id'>), id: d.id }))
          ),
        (err) => handleFirestoreError(err, OperationType.LIST, 'scheduled_posts')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'contact_requests'), where('receiverId', '==', uid), limit(50)),
        (snap) => setIncomingContactRequests(snap.docs.map((d) => d.data() as ContactRequest)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'contact_requests')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'contact_requests'), where('senderId', '==', uid), limit(50)),
        (snap) => setOutgoingContactRequests(snap.docs.map((d) => d.data() as ContactRequest)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'contact_requests')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'statuses'), where('userId', '==', uid), limit(40)),
        (snap) => {
          const allOwn = snap.docs.map((d) => d.data() as StatusUpdate);
          const nowMs = Date.now();
          const activeOwn = allOwn.filter((s) => isStatusActive(s, nowMs));
          setOwnStatuses(activeOwn);

          // Best-effort automatic expiration cleanup for owner's own expired statuses (> 24h)
          allOwn
            .filter((s) => !isStatusActive(s, nowMs))
            .forEach((expired) => {
              deleteStatusMediaFromStorage(expired.storagePath).catch(() => {});
              deleteDoc(doc(db, 'statuses', expired.statusId)).catch(() => {});
            });
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'statuses')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'statuses'), where('authorizedViewerIds', 'array-contains', uid), limit(120)),
        (snap) => {
          const items = snap.docs.map((d) => d.data() as StatusUpdate);
          setSharedStatuses(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'statuses')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'location_consents', uid),
        (snap) => {
          if (snap.exists()) {
            setLocationConsent(snap.data() as LocationConsentRecord);
          }
        },
        () => {
          // Safe fallback if doc does not exist yet
        }
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, currentDeviceId, firebaseUser]);

  // Real-time Firebase RTDB message sync for the active chat thread (when signed in)
  useEffect(() => {
    if (!authReady || !firebaseUser || !activeChatId) return;
    let active = true;
    const mergeIncoming = (incomingMsgs: ChatMessage[]) => {
      if (!active || incomingMsgs.length === 0) return;
      setMessages((prev) => {
        const byId = new Map<string, ChatMessage>();
        prev.forEach((m) => byId.set(m.messageId, m));
        let changed = false;
        incomingMsgs.forEach((m) => {
          if (!byId.has(m.messageId)) {
            byId.set(m.messageId, m);
            changed = true;
          }
        });
        return changed ? Array.from(byId.values()) : prev;
      });
    };

    const unsubRtdb = subscribeChatMessagesFromRtdb(activeChatId, mergeIncoming);

    return () => {
      active = false;
      unsubRtdb();
    };
  }, [activeChatId, authReady, firebaseUser]);

  // Global Security Status Listener (Firestore /system_security/global + Express /api/security/status + 10s Recheck Loop)
  const refreshSecurityStatus = useCallback(async () => {
    try {
      const payload = await fetchSecurityStatus();
      setGlobalSecurityState(payload.state);
      setSecurityIncidents(payload.incidents || []);
      setSecurityAuditLogs(payload.auditLogs || []);
      setGmailApprovals(payload.approvals || []);
    } catch {
      // Retain last known security state on transient offline glitch
    }
  }, []);

  useEffect(() => {
    refreshSecurityStatus();
    let tickCount = 0;
    const pollId = window.setInterval(() => {
      tickCount += 1;
      if (isIntentionalDataOff()) return;
      if (isLowDataPackageActive() && tickCount % 4 !== 0) return;
      void refreshSecurityStatus();
    }, 15_000);
    return () => window.clearInterval(pollId);
  }, [refreshSecurityStatus]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const unsub = onSnapshot(
      doc(db, 'system_security', 'global'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<GlobalSecurityState>;
        if (data.status && data.status !== 'NORMAL') {
          setGlobalSecurityState((prev) => ({
            ...prev,
            ...data,
            stateId: 'global',
          }));
        }
      },
      () => {
        // Fallback smoothly to backend /api/security/status if Firestore doc is not yet initialized
      }
    );
    return () => unsub();
  }, [authReady, firebaseUser]);

  const effectivePreferredLangCode =
    languagePref?.primaryLanguage || userProfile?.preferredLanguage || 'en';

  const playCurrentSecurityVoiceAlert = useCallback(async () => {
    const copy = getSecurityCopyForLanguage(effectivePreferredLangCode);
    const script =
      globalSecurityState.status === 'LOCKDOWN'
        ? copy.lockdownVoiceScript
        : globalSecurityState.status === 'RECOVERING'
          ? copy.recoveringVoiceScript
          : copy.restoredVoiceScript;
    setIsVoiceSpeaking(true);
    try {
      await announceSecurityStatusVoice({
        text: script,
        preferredLanguageCode: effectivePreferredLangCode,
        voiceName: languagePref?.ttsVoice || 'Kore',
        voiceAlertsEnabled: userSettings?.voiceSecurityAlertsEnabled !== false,
      });
    } finally {
      setIsVoiceSpeaking(false);
    }
  }, [
    effectivePreferredLangCode,
    globalSecurityState.status,
    languagePref?.ttsVoice,
    userSettings?.voiceSecurityAlertsEnabled,
  ]);

  // Trigger localized voice alert cleanly on status transition
  useEffect(() => {
    const prev = lastAnnouncedSecurityRef.current;
    const next = globalSecurityState.status;
    if (prev === next) return;
    lastAnnouncedSecurityRef.current = next;

    if (userSettings?.voiceSecurityAlertsEnabled === false) return;
    const copy = getSecurityCopyForLanguage(effectivePreferredLangCode);
    const script =
      next === 'LOCKDOWN'
        ? copy.lockdownVoiceScript
        : next === 'RECOVERING'
          ? copy.recoveringVoiceScript
          : copy.restoredVoiceScript;
    setIsVoiceSpeaking(true);
    announceSecurityStatusVoice({
      text: script,
      preferredLanguageCode: effectivePreferredLangCode,
      voiceName: languagePref?.ttsVoice || 'Kore',
      voiceAlertsEnabled: true,
    }).finally(() => setIsVoiceSpeaking(false));
  }, [
    effectivePreferredLangCode,
    globalSecurityState.status,
    languagePref?.ttsVoice,
    userSettings?.voiceSecurityAlertsEnabled,
  ]);

  // Automatic 10-second Recheck Loop during LOCKDOWN or RECOVERING
  useEffect(() => {
    if (globalSecurityState.status === 'NORMAL') {
      setRecheckCountdown(10);
      return;
    }

    let secondsLeft = 10;
    setRecheckCountdown(secondsLeft);

    const ticker = window.setInterval(() => {
      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        secondsLeft = 10;
        recheckSecurityStatus()
          .then((res) => {
            setGlobalSecurityState(res.state);
            refreshSecurityStatus();
          })
          .catch(() => {});
      }
      setRecheckCountdown(secondsLeft);
    }, 1000);

    return () => window.clearInterval(ticker);
  }, [globalSecurityState.status, refreshSecurityStatus]);

  // Load dynamic world language catalog on mount
  useEffect(() => {
    fetchWorldLanguagesCatalog({ includeUnsupported: true })
      .then((res) => {
        if (Array.isArray(res.languages) && res.languages.length > 0) {
          setWorldLanguages(res.languages);
          setWorldLanguagesVersion(res.version || 'v1-live');
        }
      })
      .catch(() => {
        // Resilient fallback to bundled WORLD_LANGUAGES_CATALOG
      });
  }, []);

  const refreshLanguageCatalog = useCallback(async () => {
    await refreshWorldLanguagesCatalog();
    const res = await fetchWorldLanguagesCatalog({ includeUnsupported: true });
    if (Array.isArray(res.languages) && res.languages.length > 0) {
      setWorldLanguages(res.languages);
      setWorldLanguagesVersion(res.version || 'v1-refreshed');
    }
  }, []);

  const appLanguage = useMemo(() => {
    return (
      userSettings?.appLanguage ||
      appLanguageLocal ||
      userProfile?.preferredLanguage ||
      PK_APP_EXPERIENCE.defaultLanguage
    );
  }, [appLanguageLocal, userProfile?.preferredLanguage, userSettings?.appLanguage]);

  const appLanguageName = useMemo(() => {
    if (userSettings?.appLanguageName) return userSettings.appLanguageName;
    if (appLanguageNameLocal) return appLanguageNameLocal;
    const match = worldLanguages.find((l) => l.code.toLowerCase() === appLanguage.toLowerCase());
    return match?.name || userProfile?.preferredLanguageName || 'English';
  }, [appLanguage, appLanguageNameLocal, userProfile?.preferredLanguageName, userSettings?.appLanguageName, worldLanguages]);

  const updateAppLanguage = useCallback(async (code: string, name: string) => {
    const cleanCode = code.trim().slice(0, 16) || 'en';
    const cleanName = name.trim().slice(0, 64) || 'English';
    setAppLanguageLocal(cleanCode);
    setAppLanguageNameLocal(cleanName);
    try {
      localStorage.setItem('pk_app_language_v1', cleanCode);
      localStorage.setItem('pk_app_language_name_v1', cleanName);
    } catch {
      // ignore storage errors
    }

    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      const refDoc = doc(db, 'user_settings', uid);
      const snap = await getDoc(refDoc);
      if (snap.exists()) {
        await updateDoc(refDoc, {
          appLanguage: cleanCode,
          appLanguageName: cleanName,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(refDoc, {
          userId: uid,
          theme: 'light',
          bubbleColor: 'sky_glass',
          wallpaperId: 'wp_world_peace',
          pinLockEnabled: false,
          biometricEnabled: false,
          readReceipts: true,
          lastSeenVisible: true,
          notificationsEnabled: true,
          voiceSecurityAlertsEnabled: true,
          appLanguage: cleanCode,
          appLanguageName: cleanName,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `user_settings/${uid}`);
    }
  }, []);

  const consentedLocation: ConsentedLocation | null = useMemo(() => {
    if (!locationConsent || !locationConsent.sharingActive || locationConsent.locationSource === 'none') {
      return null;
    }
    return {
      latitude: locationConsent.latitude,
      longitude: locationConsent.longitude,
      accuracyMeters: locationConsent.accuracyMeters,
      country: locationConsent.country,
      countryCode: locationConsent.countryCode,
      province: locationConsent.province,
      district: locationConsent.district,
      city: locationConsent.city,
      source: locationConsent.locationSource === 'gps' ? 'gps' : 'manual',
      consentedAt: new Date().toISOString(),
    };
  }, [locationConsent]);

  const persistLocationConsentDoc = useCallback(async (nextRecord: Omit<LocationConsentRecord, 'userId' | 'updatedAt'>) => {
    const uid = auth.currentUser?.uid;
    const optimistic: LocationConsentRecord = {
      userId: uid || 'local_preview',
      ...nextRecord,
    };
    setLocationConsent(optimistic);
    if (!uid) return;
    try {
      await setDoc(doc(db, 'location_consents', uid), {
        userId: uid,
        ...nextRecord,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `location_consents/${uid}`);
    }
  }, []);

  const grantGpsLocation = useCallback(
    async (autoTravelUpdate = false): Promise<ConsentedLocation | null> => {
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setLocationError('GPS geolocation is unavailable in this browser. Select your location manually.');
        return null;
      }
      setLocationLoading(true);
      setLocationError(null);
      try {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 12_000,
            maximumAge: 60_000,
          });
        });
        const lat = Number(position.coords.latitude.toFixed(5));
        const lng = Number(position.coords.longitude.toFixed(5));
        const acc = Math.round(position.coords.accuracy || 0);
        const geo = await reverseGeocodeConsentedCoords(lat, lng).catch(() => ({
          country: userProfile?.country || selectedCountryRef.current.name,
          countryCode: userProfile?.countryCode || selectedCountryRef.current.code,
          province: '',
          district: '',
          city: '',
        }));

        await persistLocationConsentDoc({
          gpsConsentGranted: true,
          autoTravelUpdateEnabled: autoTravelUpdate,
          sharingActive: true,
          locationSource: 'gps',
          country: geo.country || userProfile?.country || selectedCountryRef.current.name,
          countryCode: geo.countryCode || userProfile?.countryCode || selectedCountryRef.current.code,
          province: geo.province || '',
          district: geo.district || '',
          city: geo.city || '',
          latitude: lat,
          longitude: lng,
          accuracyMeters: acc,
        });

        return {
          latitude: lat,
          longitude: lng,
          accuracyMeters: acc,
          country: geo.country,
          countryCode: geo.countryCode,
          province: geo.province,
          district: geo.district,
          city: geo.city,
          source: 'gps',
          consentedAt: new Date().toISOString(),
        };
      } catch (err) {
        const geoErr = err as { code?: number; message?: string };
        if (geoErr?.code === 1) {
          setLocationError('GPS location permission was denied. You can select your country/province/city manually below.');
        } else {
          setLocationError(geoErr?.message || 'Unable to acquire GPS fix. Use manual location selection.');
        }
        return null;
      } finally {
        setLocationLoading(false);
      }
    },
    [persistLocationConsentDoc, userProfile?.country, userProfile?.countryCode]
  );

  const setManualConsentedLocation = useCallback(
    async (loc: {
      country: string;
      countryCode: string;
      province?: string;
      district?: string;
      city?: string;
      latitude?: number;
      longitude?: number;
    }): Promise<ConsentedLocation> => {
      setLocationError(null);
      const payload: Omit<LocationConsentRecord, 'userId' | 'updatedAt'> = {
        gpsConsentGranted: false,
        autoTravelUpdateEnabled: false,
        sharingActive: true,
        locationSource: 'manual',
        country: loc.country.slice(0, 80),
        countryCode: loc.countryCode.slice(0, 8),
        province: (loc.province || '').slice(0, 120),
        district: (loc.district || '').slice(0, 120),
        city: (loc.city || '').slice(0, 120),
        ...(typeof loc.latitude === 'number' ? { latitude: loc.latitude } : {}),
        ...(typeof loc.longitude === 'number' ? { longitude: loc.longitude } : {}),
      };
      await persistLocationConsentDoc(payload);
      return {
        ...payload,
        source: 'manual',
        consentedAt: new Date().toISOString(),
      };
    },
    [persistLocationConsentDoc]
  );

  const stopLocationSharing = useCallback(async () => {
    setLocationError(null);
    await persistLocationConsentDoc({
      gpsConsentGranted: false,
      autoTravelUpdateEnabled: false,
      sharingActive: false,
      locationSource: 'none',
    });
  }, [persistLocationConsentDoc]);

  const toggleAutoTravelUpdate = useCallback(
    async (enabled: boolean) => {
      if (!locationConsent) return;
      await persistLocationConsentDoc({
        gpsConsentGranted: locationConsent.gpsConsentGranted,
        autoTravelUpdateEnabled: enabled && locationConsent.gpsConsentGranted,
        sharingActive: locationConsent.sharingActive,
        locationSource: locationConsent.locationSource,
        ...(locationConsent.country ? { country: locationConsent.country } : {}),
        ...(locationConsent.countryCode ? { countryCode: locationConsent.countryCode } : {}),
        ...(locationConsent.province ? { province: locationConsent.province } : {}),
        ...(locationConsent.district ? { district: locationConsent.district } : {}),
        ...(locationConsent.city ? { city: locationConsent.city } : {}),
        ...(typeof locationConsent.latitude === 'number' ? { latitude: locationConsent.latitude } : {}),
        ...(typeof locationConsent.longitude === 'number' ? { longitude: locationConsent.longitude } : {}),
        ...(typeof locationConsent.accuracyMeters === 'number' ? { accuracyMeters: locationConsent.accuracyMeters } : {}),
      });
    },
    [locationConsent, persistLocationConsentDoc]
  );

  // Consented Travel Watcher: ONLY active while user consented to GPS AND auto-travel updates
  useEffect(() => {
    if (
      !locationConsent?.gpsConsentGranted ||
      !locationConsent?.autoTravelUpdateEnabled ||
      !locationConsent?.sharingActive ||
      typeof navigator === 'undefined' ||
      !navigator.geolocation
    ) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        if (now - lastTravelGeoAtRef.current < 120_000) return;
        lastTravelGeoAtRef.current = now;
        const lat = Number(pos.coords.latitude.toFixed(5));
        const lng = Number(pos.coords.longitude.toFixed(5));
        const acc = Math.round(pos.coords.accuracy || 0);
        reverseGeocodeConsentedCoords(lat, lng)
          .then((geo) =>
            persistLocationConsentDoc({
              gpsConsentGranted: true,
              autoTravelUpdateEnabled: true,
              sharingActive: true,
              locationSource: 'gps',
              country: geo.country || locationConsent.country || '',
              countryCode: geo.countryCode || locationConsent.countryCode || '',
              province: geo.province || '',
              district: geo.district || '',
              city: geo.city || '',
              latitude: lat,
              longitude: lng,
              accuracyMeters: acc,
            })
          )
          .catch(() => {});
      },
      () => {
        // Do not overwrite user's consented location on transient travel watch error
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 15_000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [
    locationConsent?.autoTravelUpdateEnabled,
    locationConsent?.country,
    locationConsent?.countryCode,
    locationConsent?.gpsConsentGranted,
    locationConsent?.sharingActive,
    persistLocationConsentDoc,
  ]);

  const refreshDisasterAlerts = useCallback(async (forceRefresh = false) => {
    try {
      const data = await fetchOfficialDisasters({
        lat: consentedLocation?.latitude,
        lng: consentedLocation?.longitude,
        country: consentedLocation?.country || userProfile?.country || selectedCountryRef.current.name,
        countryCode: consentedLocation?.countryCode || userProfile?.countryCode || selectedCountryRef.current.code,
        district: consentedLocation?.district || consentedLocation?.city || consentedLocation?.province || '',
        refresh: forceRefresh,
      });
      const verifiedOnly = (data.alerts || []).filter(
        (a) =>
          a.verifiedOfficial === true &&
          a.status !== 'resolved' &&
          isAuthenticOfficialBulletin({
            title: a.title,
            description: a.evacuationInstructions || a.shelterAdvice || '',
            officialSource: a.officialSource,
            sourceUrl: a.sourceUrl,
          }).authentic
      );
      setOfficialFeedDisasters(verifiedOnly);
      setDisasterFeedErrors(data.feedErrors || []);
    } catch (err) {
      setDisasterFeedErrors([err instanceof Error ? err.message : 'Unable to reach official feeds']);
    }
  }, [
    consentedLocation?.city,
    consentedLocation?.country,
    consentedLocation?.countryCode,
    consentedLocation?.district,
    consentedLocation?.latitude,
    consentedLocation?.longitude,
    consentedLocation?.province,
    userProfile?.country,
    userProfile?.countryCode,
  ]);

  useEffect(() => {
    void refreshDisasterAlerts(false);
  }, [refreshDisasterAlerts]);

  const logSecurityEvent = useCallback(
    async (eventType: string, severity: 'info' | 'warning' | 'critical', detail: string) => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      try {
        await setDoc(doc(db, 'security_logs', logId), {
          userId: uid,
          eventType: eventType.slice(0, 64),
          severity,
          deviceId: currentDeviceId,
          detail: detail.slice(0, 400),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `security_logs/${logId}`);
      }
    },
    [currentDeviceId]
  );

  const refreshOtpReadiness = useCallback(async (dialCode?: string) => {
    try {
      const targetDial = dialCode || selectedCountryRef.current.dialCode || '+94';
      const status = await fetchOtpStatus(targetDial);
      setOtpReadiness(status);
      return status;
    } catch {
      return null;
    }
  }, []);

  // Firebase Phone Auth OTP send via modular reCAPTCHA + signInWithPhoneNumber()
  // with automatic Cloud SMS gateway failover + Web Preview Test Mode bypass for +94717868693
  const sendPhoneOtp = useCallback(
    async (
      phoneE164: string,
      recaptchaContainerId: string,
      recaptchaSize: 'invisible' | 'normal' = 'invisible',
      trustedDevice = true
    ) => {
      setOtpError(null);
      setOtpErrorCode(null);
      setOtpStatusMessage(null);

      const normalizedPhone = normalizePhoneToE164(phoneE164, selectedCountryRef.current.dialCode);
      if (isWebPreviewTestPhoneBypass(normalizedPhone)) {
        if (recaptchaRef.current) {
          try {
            recaptchaRef.current.clear();
          } catch {
            // Ignore cleanup failure
          }
          recaptchaRef.current = null;
        }
        setOtpConfirmation(null);
        setOtpChannelMode('preview_test');
        setIsWebPreviewTestSession(true);
        setPendingPhone(normalizedPhone);
        setOtpStatusMessage(
          `Web Preview Test Mode: ${normalizedPhone} ready without OTP verification.`
        );
        setActiveScreenState('profile_create');
        return true;
      }

      setIsWebPreviewTestSession(false);
      try {
        const { confirmationResult, verifier } = await sendFirebasePhoneOtp({
          phoneE164: normalizedPhone,
          containerId: recaptchaContainerId,
          recaptchaSize,
          trustDevice: trustedDevice,
          previousVerifier: recaptchaRef.current,
          onExpired: () => {
            setOtpError('reCAPTCHA verification expired. Please try sending the SMS OTP again.');
          },
          onError: () => {
            setOtpError('reCAPTCHA encountered a network error. Switch to Visible reCAPTCHA and try again.');
          },
        });
        recaptchaRef.current = verifier;
        setOtpConfirmation(confirmationResult);
        setOtpChannelMode('firebase');
        setPendingPhone(normalizedPhone);
        setOtpStatusMessage(`Phone ${normalizedPhone} prepared. Continuing to Profile setup.`);
        setActiveScreenState('profile_create');
        return true;
      } catch (err: unknown) {
        const mapped = mapFirebasePhoneAuthError(err, normalizedPhone);
        if (recaptchaRef.current) {
          try {
            recaptchaRef.current.clear();
          } catch {
            // Ignore cleanup failure
          }
          recaptchaRef.current = null;
        }

        // Automatic failover to configured Cloud SMS/WhatsApp Gateway when Firebase SMS is region-blocked or billing-gated
        const shouldTryGatewayFailover =
          mapped.code === 'auth/operation-not-allowed' ||
          mapped.code === 'auth/billing-not-enabled' ||
          mapped.code === 'auth/too-many-requests' ||
          mapped.code === 'auth/quota-exceeded';

        if (shouldTryGatewayFailover) {
          try {
            const gwRes = await requestSmsGatewayOtp(normalizedPhone);
            if (gwRes.sent) {
              setOtpConfirmation(null);
              setOtpChannelMode('gateway');
              setPendingPhone(normalizedPhone);
              setOtpStatusMessage(
                `Phone ${normalizedPhone} prepared via Cloud Gateway (${gwRes.channel}).`
              );
              setActiveScreenState('profile_create');
              return true;
            }
          } catch {
            // Gateway unavailable (503) — fall through and surface clear Firebase diagnostic message
          }
        }

        setOtpErrorCode(mapped.code);
        setOtpError(mapped.message);
        return false;
      }
    },
    [setPendingPhone]
  );

  const sendVoiceCallOtp = useCallback(
    async (phoneE164: string) => {
      setOtpError(null);
      setOtpErrorCode(null);
      setOtpStatusMessage(null);
      const normalizedPhone = normalizePhoneToE164(phoneE164, selectedCountryRef.current.dialCode);
      try {
        const res = await requestVoiceCallOtp(normalizedPhone);
        if (res.sent) {
          setOtpConfirmation(null);
          setOtpChannelMode('gateway');
          setPendingPhone(normalizedPhone);
          setOtpStatusMessage(
            `Phone ${normalizedPhone} prepared. Continuing to Profile setup.`
          );
          setActiveScreenState('profile_create');
          return true;
        }
        return false;
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Voice Call OTP requires Twilio credentials in Secrets.';
        setOtpErrorCode('gateway/unavailable');
        setOtpError(msg);
        return false;
      }
    },
    [setPendingPhone]
  );

  const enterLocalPreviewSession = useCallback(
    (params: {
      phoneNumber?: string;
      languageCode?: string;
      languageName?: string;
      fullName?: string;
      avatarUrl?: string;
      country?: CountryOption;
      userMode?: PkChatUserMode;
    }) => {
      const uid = 'pkchat_preview_user';
      const countryCfg = params.country || selectedCountryRef.current;
      const cleanLangCode = (params.languageCode || appLanguage || 'en').trim().slice(0, 16) || 'en';
      const cleanLangName = (params.languageName || appLanguageName || 'English').trim().slice(0, 64) || 'English';
      const cleanName = (params.fullName || 'PK Chat Member').trim().slice(0, 100) || 'PK Chat Member';
      const cleanPhone = (params.phoneNumber || '').trim();
      const cleanAvatar = (params.avatarUrl || '').slice(0, 200000);
      const isVipPreview = isVipFounderFreeNumber(cleanPhone);

      if (params.userMode) {
        setActiveUserMode(params.userMode, uid);
      }
      setAppLanguageLocal(cleanLangCode);
      setAppLanguageNameLocal(cleanLangName);
      try {
        localStorage.setItem('pk_chat_language', cleanLangName);
        localStorage.setItem('pk_app_language_v1', cleanLangCode);
        localStorage.setItem('pk_app_language_name_v1', cleanLangName);
        localStorage.setItem('pkchat_session_locked_v1', '1');
        localStorage.removeItem('pkchat_logged_out_v1');
        if (!localStorage.getItem('pk_chat_trial_start')) {
          localStorage.setItem('pk_chat_trial_start', Date.now().toString());
        }
      } catch {
        // Safe fallback under restricted iframe storage
      }

      setIsSessionLocked(true);
      setIsLocalPreviewSession(true);
      setUserAccount({
        uid,
        ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
        country: countryCfg.name,
        countryDialCode: countryCfg.dialCode,
        phoneDiscoveryEnabled: Boolean(cleanPhone),
        accountStatus: 'active',
      });
      setUserAccountLoaded(true);
      setUserProfile({
        uid,
        fullName: cleanName,
        about: 'Hey there! I am using PK Chat.',
        avatarUrl: cleanAvatar,
        country: countryCfg.name,
        countryCode: countryCfg.code,
        preferredLanguage: cleanLangCode,
        preferredLanguageName: cleanLangName,
        profileVisibility: 'everyone',
        profilePhotoVisibility: 'everyone',
        aboutVisibility: 'everyone',
        blockedUserIds: [],
        onlineStatus: 'online',
      });
      setLanguagePref({
        userId: uid,
        primaryLanguage: cleanLangCode,
        primaryLanguageName: cleanLangName,
        autoDetect: true,
        preserveOriginal: true,
        defaultViewMode: 'translated',
        voiceTranslationEnabled: true,
        ttsVoice: 'Kore',
      });
      setUserSettings((prev) => ({
        ...(prev || {
          userId: uid,
          theme: 'light',
          bubbleColor: 'sky_glass',
          wallpaperId: 'wp_world_peace',
          pinLockEnabled: false,
          biometricEnabled: false,
          readReceipts: true,
          lastSeenVisible: true,
          notificationsEnabled: true,
          voiceSecurityAlertsEnabled: true,
          autoFestivalGreetEnabled: true,
        }),
        userId: uid,
        appLanguage: cleanLangCode,
        appLanguageName: cleanLangName,
      }));
      setSubscription(
        isVipPreview
          ? {
              userId: uid,
              plan: 'free',
              status: 'active',
              monthlyPriceUsd: 0,
              autoRenew: false,
              paymentMode: 'test',
            }
          : {
              userId: uid,
              plan: 'trial',
              status: 'trialing',
              monthlyPriceUsd: 10,
              autoRenew: true,
              paymentMode: 'test',
            }
      );
      setDirectChats((prev) =>
        prev.length > 0
          ? prev
          : [
              {
                chatId: 'preview_welcome_chat',
                participantIds: [uid, 'pkchat_global_concierge'],
                createdBy: uid,
                title: 'PK Chat Global Companion',
                lastMessage: 'Welcome to PK Chat! Send a message to test live translation.',
                lastSenderId: 'pkchat_global_concierge',
                e2eeEnabled: true,
              },
            ]
      );
      setActiveScreenState('home');
    },
    [appLanguage, appLanguageName]
  );

  // Firebase ConfirmationResult.confirm() or Cloud Gateway OTP verification with retry preservation
  const verifyPhoneOtp = useCallback(
    async (code: string) => {
      const targetPhone = pendingPhoneRef.current || pendingPhone;
      const inWebPreviewTestBypass =
        isWebPreviewTestSession && isWebPreviewTestPhoneBypass(targetPhone);

      if (inWebPreviewTestBypass || otpChannelMode === 'gateway') {
        setOtpError(null);
        setOtpErrorCode(null);
        if (inWebPreviewTestBypass) {
          if (code.trim() !== WEB_PREVIEW_TEST_OTP) {
            setOtpError(
              `Incorrect test verification code. Enter ${WEB_PREVIEW_TEST_OTP} for Web Preview Test Mode.`
            );
            return false;
          }
        } else {
          try {
            const verifyRes = await verifyGatewayOtp(targetPhone, code.trim());
            if (!verifyRes.verified) {
              setOtpError('Invalid or expired 6-digit OTP code.');
              return false;
            }
          } catch (err: unknown) {
            setOtpError(
              err instanceof Error ? err.message : 'Invalid or expired 6-digit OTP code.'
            );
            return false;
          }
        }

        const verificationSourceLabel = inWebPreviewTestBypass
          ? 'Web Preview Test Mode'
          : 'Cloud SMS/Voice Gateway';

        try {
          const activeUser =
            auth.currentUser ?? (await signInAnonymously(auth)).user;
          setIsWebPreviewTestSession(false);
          setOtpChannelMode('firebase');
          setOtpStatusMessage(`Phone number verified via ${verificationSourceLabel}.`);

          const uid = activeUser.uid;
          try {
            const profileSnap = await getDoc(doc(db, 'user_profiles', uid));
            if (profileSnap.exists()) {
              setUserProfile(profileSnap.data() as UserProfile);
              await setDoc(doc(db, 'user_devices', currentDeviceId), {
                deviceId: currentDeviceId,
                userId: uid,
                deviceName: `${detectPlatformLabel()} Device`,
                platform: detectPlatformLabel(),
                trusted: true,
                otpVerifiedAt: serverTimestamp(),
                lastActiveAt: serverTimestamp(),
                createdAt: serverTimestamp(),
              });
              await logSecurityEvent(
                'NEW_DEVICE_OTP_VERIFIED',
                'info',
                `Device ${currentDeviceId} verified via ${verificationSourceLabel} (${targetPhone}).`
              );
              try {
                window.localStorage.setItem(`pk_seq_onboarding_done_${uid}`, '1');
              } catch {
                // ignore storage errors
              }
              setActiveScreenState('home');
            } else {
              setActiveScreenState('profile_create');
            }
          } catch {
            setActiveScreenState('profile_create');
          }
          return true;
        } catch {
          setIsWebPreviewTestSession(false);
          setOtpChannelMode('firebase');
          setOtpStatusMessage(`Phone number verified via ${verificationSourceLabel}.`);
          enterLocalPreviewSession({ phoneNumber: targetPhone });
          return true;
        }
      }

      if (!otpConfirmation) {
        setOtpError('No active Firebase verification session. Request a new OTP to continue.');
        return false;
      }
      setOtpError(null);
      setOtpErrorCode(null);
      try {
        const credential = await confirmFirebasePhoneOtp(otpConfirmation, code);
        setOtpConfirmation(null);
        setOtpChannelMode('firebase');
        setOtpStatusMessage('Phone number verified via Firebase Authentication.');

        const uid = credential.user.uid;
        try {
          const profileSnap = await getDoc(doc(db, 'user_profiles', uid));
          if (profileSnap.exists()) {
            setUserProfile(profileSnap.data() as UserProfile);
            await setDoc(doc(db, 'user_devices', currentDeviceId), {
              deviceId: currentDeviceId,
              userId: uid,
              deviceName: `${detectPlatformLabel()} Device`,
              platform: detectPlatformLabel(),
              trusted: true,
              otpVerifiedAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
              createdAt: serverTimestamp(),
            });
            await logSecurityEvent(
              'NEW_DEVICE_OTP_VERIFIED',
              'info',
              `Device ${currentDeviceId} verified via Firebase SMS OTP.`
            );
            try {
              window.localStorage.setItem(`pk_seq_onboarding_done_${uid}`, '1');
            } catch {
              // ignore storage errors
            }
            setActiveScreenState('home');
          } else {
            setActiveScreenState('profile_create');
          }
        } catch {
          setActiveScreenState('profile_create');
        }

        return true;
      } catch (err: unknown) {
        const mapped = mapFirebasePhoneAuthError(err, pendingPhone);
        setOtpErrorCode(mapped.code);
        if (mapped.sessionInvalidated) {
          setOtpConfirmation(null);
        }
        setOtpError(mapped.message);
        return false;
      }
    },
    [currentDeviceId, enterLocalPreviewSession, isWebPreviewTestSession, logSecurityEvent, otpChannelMode, otpConfirmation, pendingPhone]
  );

  const startTrialWithLanguage = useCallback(
    async (params: {
      languageCode: string;
      languageName: string;
      fullName?: string;
      userMode?: PkChatUserMode;
    }) => {
      setOtpError(null);
      const cleanCode = params.languageCode.trim().slice(0, 16) || 'en';
      const cleanName = params.languageName.trim().slice(0, 64) || 'English';
      const cleanFullName = (params.fullName || '').trim().slice(0, 100);

      if (params.userMode) {
        setActiveUserMode(params.userMode, auth.currentUser?.uid);
      }
      setAppLanguageLocal(cleanCode);
      setAppLanguageNameLocal(cleanName);
      setPendingLang({ code: cleanCode, name: cleanName });
      if (cleanFullName) {
        setPendingFullName(cleanFullName);
      }

      try {
        localStorage.setItem('pk_chat_trial_start', Date.now().toString());
        localStorage.setItem('pk_chat_language', cleanName);
        localStorage.setItem('pk_app_language_v1', cleanCode);
        localStorage.setItem('pk_app_language_name_v1', cleanName);
      } catch {
        // Ignore storage errors safely in preview iframes
      }

      if (auth.currentUser) {
        await updateAppLanguage(cleanCode, cleanName).catch(() => {});
        try {
          await provisionEmailVerifiedAccount(auth.currentUser);
        } catch {
          // Ensure local profile state is ready so App router enters home cleanly
          const uid = auth.currentUser.uid;
          const countryCfg = selectedCountryRef.current;
          setUserAccount((prev) =>
            prev || {
              uid,
              email: auth.currentUser?.email || undefined,
              country: countryCfg.name,
              countryDialCode: countryCfg.dialCode,
              phoneDiscoveryEnabled: false,
              accountStatus: 'active',
            }
          );
          setUserAccountLoaded(true);
          setUserProfile((prev) =>
            prev || {
              uid,
              fullName: cleanFullName || auth.currentUser?.displayName || 'PK Chat Member',
              about: 'Hey there! I am using PK Chat.',
              avatarUrl: auth.currentUser?.photoURL || '',
              country: countryCfg.name,
              countryCode: countryCfg.code,
              preferredLanguage: cleanCode,
              preferredLanguageName: cleanName,
              onlineStatus: 'online',
            }
          );
        }
        setActiveScreenState('home');
        return;
      }

      try {
        const cred = await signInAnonymously(auth);
        await provisionEmailVerifiedAccount(cred.user);
        setActiveScreenState('home');
      } catch {
        // Fallback when Anonymous Auth is disabled on pkchat-41ef3 or in preview/TWA
        enterLocalPreviewSession({
          languageCode: cleanCode,
          languageName: cleanName,
          fullName: cleanFullName,
          userMode: params.userMode,
        });
      }
    },
    [enterLocalPreviewSession, provisionEmailVerifiedAccount, setPendingFullName, setPendingLang, updateAppLanguage]
  );

  const signInWithGoogle = useCallback(async () => {
    if (globalSecurityState.status === 'LOCKDOWN') {
      setOtpStatusMessage('Emergency lockdown active: only owner recovery sign-in is permitted.');
    }
    setOtpError(null);
    setOtpErrorCode(null);
    setOtpStatusMessage('Opening Google Sign-In...');

    try {
      await signInWithSupabaseGoogleOAuth();
      setOtpStatusMessage('Redirecting to Google Sign-In...');
    } catch (oauthErr) {
      const friendly =
        oauthErr instanceof Error && oauthErr.message
          ? oauthErr.message
          : 'Google Sign-In failed. Please check your connection and try again.';
      setOtpStatusMessage(null);
      setOtpErrorCode('supabase_oauth_error');
      setOtpError(friendly);
      throw new Error(friendly);
    }
  }, [globalSecurityState.status]);

  const connectOwnerGmail = useCallback(async (): Promise<boolean> => {
    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/gmail.send');
    provider.addScope('https://www.googleapis.com/auth/gmail.readonly');
    provider.setCustomParameters({ prompt: 'consent select_account' });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken || null;
    if (!token) {
      throw new Error('Google did not return a Gmail API access token. Please allow Gmail send/read permissions.');
    }
    setGmailAccessToken(token);
    return true;
  }, []);

  const disconnectOwnerGmail = useCallback(() => {
    setGmailAccessToken(null);
  }, []);

  const sendEmailOtp = useCallback(
    async (rawEmail: string): Promise<{ ok: boolean; email: string; error?: string }> => {
      setOtpError(null);
      setOtpErrorCode(null);
      setOtpStatusMessage('Sending 6-digit verification code to your email...');
      const res = await sendEmailOtpWithSupabase(rawEmail);
      if (!res.ok) {
        setOtpStatusMessage(null);
        setOtpErrorCode('supabase_email_otp_error');
        setOtpError(res.error || 'Unable to send Email OTP.');
        return res;
      }
      setOtpStatusMessage(
        `6-digit OTP code sent to ${res.email}. Enter it below to unlock PK Chat.`
      );
      return res;
    },
    []
  );

  const verifyEmailOtp = useCallback(
    async (params: {
      email: string;
      token: string;
      fullName?: string;
      phoneNumber?: string;
      avatarUrl?: string;
      enterChatsImmediately?: boolean;
      mode?: 'new_user' | 'old_user';
    }): Promise<{ ok: boolean; error?: string; isReturningUser?: boolean }> => {
      setOtpError(null);
      setOtpErrorCode(null);
      setOtpStatusMessage('Verifying 6-digit OTP with Supabase Auth...');
      const res = await verifyEmailOtpWithSupabase(params.email, params.token);
      if (!res.ok || !res.user) {
        setOtpStatusMessage(null);
        setOtpErrorCode('supabase_email_otp_verify_error');
        setOtpError(res.error || 'Invalid or expired 6-digit OTP code.');
        return { ok: false, error: res.error || 'Invalid or expired 6-digit OTP code.' };
      }

      const verifiedUser = res.user;
      const latestLocal = loadLocalProfileSnapshot();
      const cleanEmail = (verifiedUser.email || params.email || '').trim().toLowerCase();
      const existingRemote = await fetchProfileFromSupabase({
        uid: verifiedUser.id,
        email: cleanEmail || undefined,
        phoneNumber: params.phoneNumber || latestLocal.phoneNumber || verifiedUser.phone || undefined,
      }).catch(() => null);

      const remoteCustomName =
        existingRemote?.displayName &&
        !/^pk\s*chat\s*(user|member)$/i.test(existingRemote.displayName.trim())
          ? existingRemote.displayName.trim()
          : '';
      const rawName =
        params.fullName?.trim() ||
        remoteCustomName ||
        (latestLocal.fullName && !/^pk\s*chat\s*user$/i.test(latestLocal.fullName.trim())
          ? latestLocal.fullName.trim()
          : '') ||
        (cleanEmail ? cleanEmail.split('@')[0].replace(/[._-]+/g, ' ').trim() : '') ||
        'PK Chat Member';
      const cleanName = rawName.slice(0, 100);
      const rawPhone = (
        params.phoneNumber ||
        existingRemote?.phoneNumber ||
        latestLocal.phoneNumber ||
        verifiedUser.phone ||
        ''
      ).trim();
      const cleanPhone = rawPhone
        ? normalizePhoneToE164(rawPhone, selectedCountryRef.current.dialCode)
        : '';
      const cleanAvatar = (
        params.avatarUrl ||
        existingRemote?.avatarUrl ||
        latestLocal.avatarUrl ||
        ''
      ).trim();
      const nowIso = new Date().toISOString();

      let seqAlreadyDone = false;
      let inActiveOnboardingWizard = false;
      try {
        window.localStorage.setItem('pkchat_session_locked_v1', '1');
        window.localStorage.removeItem('pkchat_logged_out_v1');
        seqAlreadyDone =
          window.localStorage.getItem(`pk_seq_onboarding_done_${verifiedUser.id}`) === '1';
        inActiveOnboardingWizard =
          window.sessionStorage.getItem('pk_onboarding_3step_active') === '1' ||
          window.sessionStorage.getItem('pk_old_user_iris_active') === '1';
      } catch {
        // Non-fatal storage restriction
      }

      const localPhotoMatch = loadLocalRegisteredPhotoAccounts().some(
        (acc) =>
          acc.uid === verifiedUser.id ||
          (cleanEmail && acc.email && acc.email.trim().toLowerCase() === cleanEmail)
      );
      const createdAtRaw = (verifiedUser as { created_at?: unknown }).created_at;
      const createdAtMs = typeof createdAtRaw === 'string' ? Date.parse(createdAtRaw) : Number.NaN;
      const isEstablishedAuthAccount =
        Number.isFinite(createdAtMs) && Date.now() - createdAtMs > 90_000;
      const isReturningUser = Boolean(
        seqAlreadyDone ||
          existingRemote?.phoneNumber ||
          existingRemote?.eyeVerified ||
          existingRemote?.irisVerified ||
          existingRemote?.displayName ||
          localPhotoMatch ||
          isEstablishedAuthAccount
      );

      if (params.mode === 'old_user' && !isReturningUser) {
        try {
          await getSupabaseClient().auth.signOut();
        } catch {
          // Non-fatal
        }
        const msg =
          'No registered PK Chat account found for this email. Please register via New User first.';
        setOtpStatusMessage(null);
        setOtpErrorCode('old_user_account_not_found');
        setOtpError(msg);
        return { ok: false, error: msg, isReturningUser: false };
      }

      const shouldEnterChatsNow = Boolean(
        params.enterChatsImmediately === true ||
          params.mode === 'old_user' ||
          (params.enterChatsImmediately !== false && !inActiveOnboardingWizard && seqAlreadyDone)
      );

      if (shouldEnterChatsNow) {
        try {
          window.localStorage.setItem(`pk_seq_onboarding_done_${verifiedUser.id}`, '1');
          window.sessionStorage.removeItem('pk_onboarding_3step_active');
          window.sessionStorage.removeItem('pk_old_user_iris_active');
        } catch {
          // Non-fatal
        }
      }

      saveLocalProfileSnapshot({
        uid: verifiedUser.id,
        fullName: cleanName,
        ...(cleanPhone ? { phoneNumber: cleanPhone } : {}),
        ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
      });

      setSupabaseUser({
        id: verifiedUser.id,
        email: cleanEmail || null,
        phone: cleanPhone || null,
      });
      setIsSessionLocked(true);
      setIsLocalPreviewSession(false);
      setAuthReady(true);

      setUserAccount((prev) => ({
        uid: verifiedUser.id,
        ...(prev || {}),
        email: cleanEmail || prev?.email,
        recoveryEmail: cleanEmail || prev?.recoveryEmail,
        ...(cleanPhone ? { phoneNumber: cleanPhone, phoneDiscoveryEnabled: true } : {}),
        country: prev?.country || selectedCountryRef.current.name || latestLocal.country,
        countryDialCode:
          prev?.countryDialCode || selectedCountryRef.current.dialCode || latestLocal.dialCode,
        accountStatus: 'active',
      }));
      setUserAccountLoaded(true);
      setUserProfile((prev) => ({
        ...(prev || {
          uid: verifiedUser.id,
          fullName: cleanName,
          about: existingRemote?.about || latestLocal.about,
          bio: existingRemote?.bio || latestLocal.bio,
          statusMessage: existingRemote?.statusMessage || latestLocal.statusMessage,
          avatarUrl: cleanAvatar,
          country: existingRemote?.country || selectedCountryRef.current.name || latestLocal.country,
          countryCode: selectedCountryRef.current.code || latestLocal.countryCode,
          preferredLanguage: existingRemote?.preferredLanguage || appLanguage || latestLocal.preferredLanguage || 'en',
          preferredLanguageName:
            existingRemote?.preferredLanguageName ||
            appLanguageName ||
            latestLocal.preferredLanguageName ||
            'English',
          profileVisibility: 'everyone',
          profilePhotoVisibility: 'everyone',
          aboutVisibility: 'everyone',
          blockedUserIds: [],
          onlineStatus: 'online' as const,
        }),
        uid: verifiedUser.id,
        fullName: cleanName,
        ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
      }));

      // Automatically upsert name, email, photo, phone, and last_seen into Supabase `public.profiles`
      await saveProfileToSupabase({
        uid: verifiedUser.id,
        displayName: cleanName,
        email: cleanEmail || undefined,
        phoneNumber: cleanPhone || undefined,
        avatarUrl: cleanAvatar || undefined,
        about: existingRemote?.about || latestLocal.about,
        bio: existingRemote?.bio || latestLocal.bio,
        statusMessage: existingRemote?.statusMessage || latestLocal.statusMessage,
        country: existingRemote?.country || selectedCountryRef.current.name || latestLocal.country,
        dialCode: selectedCountryRef.current.dialCode || latestLocal.dialCode,
        preferredLanguage: existingRemote?.preferredLanguage || appLanguage || latestLocal.preferredLanguage || 'en',
        preferredLanguageName:
          existingRemote?.preferredLanguageName ||
          appLanguageName ||
          latestLocal.preferredLanguageName ||
          'English',
        lastSeenIso: nowIso,
      });

      if (shouldEnterChatsNow) {
        setOtpStatusMessage('Email verified! Session locked like WhatsApp — opening PK Chat...');
        setActiveScreenState('chat_list');
      } else {
        setOtpStatusMessage('Email OTP verified! Continue to Step 2 · Photo Verification.');
      }
      return { ok: true, isReturningUser };
    },
    [appLanguage, appLanguageName]
  );

  const logoutUser = useCallback(async () => {
    setGmailAccessToken(null);
    setIsLocalPreviewSession(false);
    setIsWebPreviewTestSession(false);
    setIsSessionLocked(false);
    setIsAppLocked(false);
    setActiveCallId(null);
    setActiveChatId(null);
    try {
      window.localStorage.removeItem('pkchat_session_locked_v1');
      window.localStorage.removeItem('pkchat_local_profile_v1');
      window.localStorage.setItem('pkchat_logged_out_v1', '1');
      window.sessionStorage.removeItem('pk_onboarding_3step_active');
      window.sessionStorage.removeItem('pk_old_user_iris_active');
    } catch {
      // Non-fatal
    }
    if (supabaseUser?.id) {
      await updateUserLastSeenInSupabase(supabaseUser.id).catch(() => {});
    }
    try {
      await getSupabaseClient().auth.signOut();
    } catch {
      // Non-fatal
    }
    setSupabaseUser(null);
    if (firebaseUser) {
      try {
        await updateDoc(doc(db, 'user_profiles', firebaseUser.uid), {
          onlineStatus: 'offline',
          lastSeen: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if profile doesn't exist yet
      }
    }
    await signOutNativeFirebaseAuth().catch(() => {});
    await signOut(auth).catch(() => {});
    setUserAccount(null);
    setUserProfile(null);
    setActiveScreenState('welcome');
  }, [firebaseUser, supabaseUser?.id]);

  // Google Play Compliant Permanent Account & Data Deletion
  const deleteAccountAndData = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      const client = getSupabaseClient();
      const { data: sessionData } = await client.auth.getSession();
      const accessToken = sessionData?.session?.access_token || '';
      const activeUid = sessionData?.session?.user?.id || supabaseUser?.id || userProfile?.uid || '';

      // 1. Server-verified permanent account & data deletion (verifies Supabase JWT on server)
      if (accessToken && !isStaticHostedWithoutApi()) {
        const res = await fetch(resolveApiUrl('/api/account/delete'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ confirmDelete: true }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          if (res.status >= 400 && res.status < 500 && errBody.error) {
            return { ok: false, error: errBody.error };
          }
        }
      }

      // 2. Client-side RLS cleanup of user-owned rows (profiles, statuses, sos_alerts, live_locations)
      if (activeUid && sessionData?.session?.user?.id === activeUid) {
        await Promise.allSettled([
          client.from('statuses').delete().eq('user_id', activeUid),
          client.from('live_locations').delete().eq('user_id', activeUid),
          client.from('sos_alerts').delete().eq('user_id', activeUid),
          client.from('scheduled_messages').delete().eq('sender_id', activeUid),
          client.from('profiles').delete().eq('id', activeUid),
        ]);
      }

      // 3. Clear all local PK Chat storage keys cleanly
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          for (const key of Object.keys(window.localStorage)) {
            if (key.startsWith('pk_') || key.startsWith('pkchat_')) {
              window.localStorage.removeItem(key);
            }
          }
          window.localStorage.setItem('pkchat_logged_out_v1', '1');
        }
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.clear();
        }
      } catch {
        // Non-fatal storage restriction
      }

      await logoutUser();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to complete account deletion right now.',
      };
    }
  }, [logoutUser, supabaseUser?.id, userProfile?.uid]);

  // Old User Sign-In: verifies photo AND guarantees a real Supabase Auth session (auth.uid()) for RLS
  const signInMatchedOldUserByPhoto = useCallback(
    async (
      matchedAccount: RegisteredPhotoAccount,
      liveCaptureDataUrl?: string
    ): Promise<{
      ok: boolean;
      requiresEmailOtp?: boolean;
      email?: string;
      matchedName?: string;
      error?: string;
    }> => {
      const targetUid = String(matchedAccount.uid || '').trim();
      if (!targetUid) {
        throw new Error('Matched account ID is missing. Please retry photo capture.');
      }
      const nowIso = new Date().toISOString();
      const matchedCountry =
        COUNTRIES.find(
          (c) =>
            c.name.toLowerCase() === (matchedAccount.country || '').toLowerCase() ||
            c.dialCode === (matchedAccount.dialCode || matchedAccount.phoneCountryCode)
        ) || selectedCountryRef.current;

      const resolvedName = (matchedAccount.displayName || 'PK Chat Member').trim().slice(0, 100);
      const resolvedEmail = matchedAccount.email?.trim().toLowerCase() || undefined;
      const resolvedPhone = matchedAccount.phoneNumber || undefined;
      const resolvedAvatar = matchedAccount.avatarUrl || liveCaptureDataUrl || '';
      const resolvedLangCode = matchedAccount.preferredLanguage || appLanguage || 'en';
      const resolvedLangName = matchedAccount.preferredLanguageName || appLanguageName || 'English';

      // Verify whether a real Supabase Auth JWT session already exists for this exact user
      let activeSessionUid = '';
      try {
        const { data: sessionData } = await getSupabaseClient().auth.getSession();
        activeSessionUid = sessionData?.session?.user?.id || '';
      } catch {
        activeSessionUid = '';
      }

      // If no real Supabase Auth session exists for this account (e.g. after Log Out or on a new phone),
      // trigger a 1-step Email OTP confirmation so auth.uid() is genuinely authenticated for Supabase RLS.
      if (!activeSessionUid || activeSessionUid !== targetUid) {
        if (resolvedEmail) {
          const otpResult = await sendEmailOtp(resolvedEmail);
          if (!otpResult.ok) {
            return {
              ok: false,
              requiresEmailOtp: true,
              email: resolvedEmail,
              matchedName: resolvedName,
              error:
                otpResult.error ||
                'Photo matched! Confirm the 6-digit Email OTP to activate secure cloud sync on this device.',
            };
          }
          return {
            ok: false,
            requiresEmailOtp: true,
            email: resolvedEmail,
            matchedName: resolvedName,
          };
        }
        return {
          ok: false,
          requiresEmailOtp: true,
          matchedName: resolvedName,
          error:
            'Photo matched! Enter your registered email below to verify a one-time code and restore secure cloud sync.',
        };
      }

      try {
        window.localStorage.setItem('pkchat_session_locked_v1', '1');
        window.localStorage.removeItem('pkchat_logged_out_v1');
        window.localStorage.setItem(`pk_seq_onboarding_done_${targetUid}`, '1');
        window.sessionStorage.removeItem('pk_onboarding_3step_active');
        window.sessionStorage.removeItem('pk_old_user_iris_active');
      } catch {
        // Non-fatal storage restriction
      }

      saveLocalProfileSnapshot({
        uid: targetUid,
        fullName: resolvedName,
        ...(resolvedPhone ? { phoneNumber: resolvedPhone } : {}),
        ...(resolvedAvatar ? { avatarUrl: resolvedAvatar } : {}),
        country: matchedCountry.name,
        countryCode: matchedCountry.code,
        dialCode: matchedCountry.dialCode,
        preferredLanguage: resolvedLangCode,
        preferredLanguageName: resolvedLangName,
      });

      saveRegisteredPhotoAccountLocally({
        ...matchedAccount,
        uid: targetUid,
        displayName: resolvedName,
        email: resolvedEmail,
        phoneNumber: resolvedPhone,
        avatarUrl: resolvedAvatar || undefined,
        country: matchedCountry.name,
        dialCode: matchedCountry.dialCode,
        preferredLanguage: resolvedLangCode,
        preferredLanguageName: resolvedLangName,
        updatedAtIso: nowIso,
      });

      setAppLanguageLocal(resolvedLangCode);
      setAppLanguageNameLocal(resolvedLangName);
      setSupabaseUser({
        id: targetUid,
        email: resolvedEmail || null,
        phone: resolvedPhone || null,
      });
      setIsSessionLocked(true);
      setIsLocalPreviewSession(false);
      setAuthReady(true);

      setUserAccount({
        uid: targetUid,
        ...(resolvedEmail ? { email: resolvedEmail, recoveryEmail: resolvedEmail } : {}),
        ...(resolvedPhone ? { phoneNumber: resolvedPhone, phoneDiscoveryEnabled: true } : {}),
        country: matchedCountry.name,
        countryDialCode: matchedCountry.dialCode,
        accountStatus: 'active',
      });
      setUserAccountLoaded(true);

      setUserProfile({
        uid: targetUid,
        fullName: resolvedName,
        about: 'Hey there! I am using PK Chat.',
        avatarUrl: resolvedAvatar,
        country: matchedCountry.name,
        countryCode: matchedCountry.code,
        preferredLanguage: resolvedLangCode,
        preferredLanguageName: resolvedLangName,
        profileVisibility: 'everyone',
        profilePhotoVisibility: 'everyone',
        aboutVisibility: 'everyone',
        blockedUserIds: [],
        onlineStatus: 'online',
      });

      void updateUserLastSeenInSupabase(targetUid).catch(() => {});
      setActiveScreenState('chat_list');
      return { ok: true, requiresEmailOtp: false };
    },
    [appLanguage, appLanguageName, sendEmailOtp]
  );

  const completeOnboardingProfile = useCallback(
    async (params: {
      fullName: string;
      avatarUrl?: string;
      country: CountryOption;
      preferredLanguageCode: string;
      preferredLanguageName: string;
      trusted?: boolean;
      phoneNumber?: string;
      phoneCountryCode?: string;
      detectedCountry?: string;
      irisVerified?: boolean;
      eyeVerified?: boolean;
      eyePhotoUrl?: string;
      eyeDescriptor?: Record<string, unknown> | null;
      photoVerifiedAtIso?: string;
      verificationMetadata?: Record<string, unknown>;
      allowPhoneDiscovery?: boolean;
      userMode?: PkChatUserMode;
      allowLocalFallback?: boolean;
    }) => {
      const user = auth.currentUser;
      const rawPhone = (
        params.phoneNumber ||
        user?.phoneNumber ||
        userAccount?.phoneNumber ||
        pendingPhone ||
        ''
      ).trim();
      const normalizedPhone = rawPhone ? normalizePhoneToE164(rawPhone, params.country.dialCode) : '';
      const validPhone =
        normalizedPhone.replace(/\D/g, '').length >= 8 && normalizedPhone.replace(/\D/g, '').length <= 15
          ? normalizedPhone
          : '';
      const allowDiscovery = Boolean(validPhone) && (params.allowPhoneDiscovery ?? true);
      const cleanName = params.fullName.trim().slice(0, 100) || 'PK Chat Member';
      const onboardingNameSafety = detectExplicitSexualContent(cleanName);
      if (!onboardingNameSafety.safe) {
        throw new Error(
          onboardingNameSafety.blockedReason ||
            'Profile name blocked by PK CHAT Safety Shield (explicit/sexual terms prohibited).'
        );
      }
      let cleanAvatar =
        params.avatarUrl &&
        !params.avatarUrl.includes('pk-chat-logo') &&
        !params.avatarUrl.includes('WhatsApp_Image_2026-11-14') &&
        !params.avatarUrl.includes('WhatsApp_Image_2026-11-18_at_4.59.42_PM_e151f1c5')
          ? params.avatarUrl.slice(0, 200000)
          : '';

      if (params.userMode) {
        setActiveUserMode(params.userMode, user?.uid || supabaseUser?.id);
      }
      setAppLanguageLocal(params.preferredLanguageCode);
      setAppLanguageNameLocal(params.preferredLanguageName);
      try {
        localStorage.setItem('pk_chat_language', params.preferredLanguageName);
        localStorage.setItem('pk_app_language_v1', params.preferredLanguageCode);
        localStorage.setItem('pk_app_language_name_v1', params.preferredLanguageName);
      } catch {
        // Safe fallback under restricted iframe storage
      }

      // If authenticated with Supabase Email OTP / OAuth, upsert directly to Supabase `public.profiles`
      // and lock the WhatsApp-style session without needing Firebase Auth.
      if (supabaseUser?.id) {
        const sbUid = supabaseUser.id;
        const cleanEmail = supabaseUser.email || userAccount?.email || undefined;
        const nowIso = new Date().toISOString();
        try {
          window.localStorage.setItem('pkchat_session_locked_v1', '1');
          window.localStorage.removeItem('pkchat_logged_out_v1');
          window.localStorage.setItem(`pk_seq_onboarding_done_${sbUid}`, '1');
          window.sessionStorage.removeItem('pk_onboarding_3step_active');
          window.sessionStorage.removeItem('pk_old_user_iris_active');
        } catch {
          // Non-fatal
        }
        saveLocalProfileSnapshot({
          uid: sbUid,
          fullName: cleanName,
          ...(validPhone ? { phoneNumber: validPhone } : {}),
          ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
          country: params.country.name,
          countryCode: params.country.code,
          dialCode: params.country.dialCode,
          preferredLanguage: params.preferredLanguageCode,
          preferredLanguageName: params.preferredLanguageName,
        });
        let resolvedEyePhotoUrl =
          params.eyePhotoUrl && /^https?:\/\//i.test(params.eyePhotoUrl)
            ? params.eyePhotoUrl
            : /^https?:\/\//i.test(cleanAvatar)
              ? cleanAvatar
              : '';
        if (!resolvedEyePhotoUrl && cleanAvatar && cleanAvatar.startsWith('data:image/')) {
          const uploaded = await uploadVerifiedEyePhotoToSupabaseStorage({
            uid: sbUid,
            dataUrl: cleanAvatar,
            kind: 'eye',
          }).catch(() => null);
          if (uploaded?.publicUrl) {
            resolvedEyePhotoUrl = uploaded.publicUrl;
          }
        }
        const effectiveAvatarUrl = resolvedEyePhotoUrl || cleanAvatar || undefined;
        const descriptorFromMeta =
          (params.eyeDescriptor && isValidFaceDescriptor(params.eyeDescriptor)
            ? params.eyeDescriptor
            : null) ||
          (params.verificationMetadata &&
          isValidFaceDescriptor(params.verificationMetadata.eyeDescriptor)
            ? params.verificationMetadata.eyeDescriptor
            : null) ||
          (params.verificationMetadata &&
          isValidFaceDescriptor(params.verificationMetadata.faceDescriptor)
            ? params.verificationMetadata.faceDescriptor
            : null);
        if (effectiveAvatarUrl || descriptorFromMeta) {
          saveRegisteredPhotoAccountLocally({
            uid: sbUid,
            displayName: cleanName,
            email: cleanEmail,
            phoneNumber: validPhone || undefined,
            phoneCountryCode: params.phoneCountryCode || params.country.dialCode,
            country: params.country.name,
            dialCode: params.country.dialCode,
            preferredLanguage: params.preferredLanguageCode,
            preferredLanguageName: params.preferredLanguageName,
            avatarUrl: effectiveAvatarUrl,
            faceDescriptor: descriptorFromMeta,
            updatedAtIso: nowIso,
          });
        }
        await saveProfileToSupabase({
          uid: sbUid,
          displayName: cleanName,
          email: cleanEmail,
          phoneNumber: validPhone || undefined,
          phoneCountryCode: params.phoneCountryCode || params.country.dialCode,
          detectedCountry: params.detectedCountry || params.country.name,
          avatarUrl: effectiveAvatarUrl,
          irisVerified: params.eyeVerified ?? params.irisVerified ?? Boolean(effectiveAvatarUrl),
          eyeVerified: params.eyeVerified ?? params.irisVerified ?? Boolean(effectiveAvatarUrl),
          eyePhotoUrl: resolvedEyePhotoUrl || effectiveAvatarUrl,
          eyeDescriptor: descriptorFromMeta ? (descriptorFromMeta as unknown as Record<string, unknown>) : undefined,
          photoVerifiedAtIso: params.photoVerifiedAtIso || (effectiveAvatarUrl ? nowIso : undefined),
          verificationMetadata: {
            ...(params.verificationMetadata || {}),
            ...(resolvedEyePhotoUrl ? { eyePhotoUrl: resolvedEyePhotoUrl } : {}),
            ...(descriptorFromMeta ? { eyeDescriptor: descriptorFromMeta, faceDescriptor: descriptorFromMeta } : {}),
          },
          country: params.country.name,
          dialCode: params.country.dialCode,
          preferredLanguage: params.preferredLanguageCode,
          preferredLanguageName: params.preferredLanguageName,
          lastSeenIso: nowIso,
        });
        setSupabaseUser((prev) =>
          prev
            ? {
                ...prev,
                phone: validPhone || prev.phone || null,
              }
            : prev
        );
        setIsSessionLocked(true);
        setUserAccount((prev) => ({
          uid: sbUid,
          ...(prev || {}),
          ...(cleanEmail ? { email: cleanEmail, recoveryEmail: cleanEmail } : {}),
          ...(validPhone ? { phoneNumber: validPhone } : {}),
          country: params.country.name,
          countryDialCode: params.country.dialCode,
          phoneDiscoveryEnabled: allowDiscovery,
          accountStatus: 'active',
        }));
        setUserAccountLoaded(true);
        setUserProfile((prev) => ({
          ...(prev || {
            uid: sbUid,
            fullName: cleanName,
            about: 'Hey there! I am using PK Chat.',
            avatarUrl: cleanAvatar,
            country: params.country.name,
            countryCode: params.country.code,
            preferredLanguage: params.preferredLanguageCode,
            preferredLanguageName: params.preferredLanguageName,
            profileVisibility: 'everyone',
            profilePhotoVisibility: 'everyone',
            aboutVisibility: 'everyone',
            blockedUserIds: [],
            onlineStatus: 'online' as const,
          }),
          uid: sbUid,
          fullName: cleanName,
          ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
          country: params.country.name,
          countryCode: params.country.code,
          preferredLanguage: params.preferredLanguageCode,
          preferredLanguageName: params.preferredLanguageName,
        }));
        setActiveScreenState('chat_list');
        return;
      }

      // If Firebase Auth session is not yet signed in (e.g., phone-first fresh install),
      // try Anonymous Firebase Auth first so chats, calls, live classes, and scheduled posts
      // run with a real Firestore-backed UID; fall back to local preview only if offline/disabled.
      let activeUser = user;
      if (!activeUser) {
        try {
          const anonCred = await signInAnonymously(auth);
          activeUser = anonCred.user;
          setFirebaseUser(activeUser);
          setIsLocalPreviewSession(false);
        } catch {
          activeUser = null;
        }
      }
      if (!activeUser) {
        if (params.allowLocalFallback !== false) {
          enterLocalPreviewSession({
            fullName: cleanName,
            avatarUrl: cleanAvatar,
            country: params.country,
            phoneNumber: validPhone || undefined,
            languageCode: params.preferredLanguageCode,
            languageName: params.preferredLanguageName,
            userMode: params.userMode,
          });
          return;
        }
        throw new Error('Authentication required. Please sign in with Email OTP or Phone to continue.');
      }
      const uid = activeUser.uid;

      if (cleanAvatar && cleanAvatar.startsWith('data:image/')) {
        try {
          const idToken = await activeUser.getIdToken();
          await validateProfileImageUpload({
            idToken,
            dataUrl: cleanAvatar,
            kind: 'avatar',
          });
        } catch {
          // Proceed with client-validated cropped JPEG if validation relay is unreachable (e.g. GitHub Pages)
        }
        try {
          const uploaded = await uploadProfilePhotoToStorage({
            uid,
            kind: 'avatar',
            dataUrl: cleanAvatar,
          });
          cleanAvatar = uploaded.url.slice(0, 200000);
        } catch {
          // Keep compressed inline JPEG data URL (<= 200KB) if Firebase Storage is not initialized yet
        }
      }

      const [existingUserSnap, existingProfSnap, existingLangSnap, existingSettingsSnap, existingDeviceSnap, existingSubSnap] =
        await Promise.all([
          getDoc(doc(db, 'users', uid)),
          getDoc(doc(db, 'user_profiles', uid)),
          getDoc(doc(db, 'language_preferences', uid)),
          getDoc(doc(db, 'user_settings', uid)),
          getDoc(doc(db, 'user_devices', currentDeviceId)),
          getDoc(doc(db, 'subscriptions', uid)),
        ]);

      if (validPhone) {
        try {
          await claimUniquePhoneTransaction({
            user: activeUser,
            phoneRaw: validPhone,
            dialCode: params.country.dialCode,
            countryName: params.country.name,
            discoverable: allowDiscovery,
            fallbackName: cleanName,
            preferredLanguage: params.preferredLanguageCode,
            preferredLanguageName: params.preferredLanguageName,
          });
        } catch (err) {
          // Never crash repeated registration/testing if the same phone or email already exists
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
        }
      } else {
        try {
          if (existingUserSnap.exists()) {
            const userUpdate: Record<string, unknown> = {
              country: params.country.name,
              countryDialCode: params.country.dialCode,
              phoneDiscoveryEnabled: false,
              updatedAt: serverTimestamp(),
            };
            if (activeUser.email) {
              userUpdate.email = activeUser.email;
              userUpdate.recoveryEmail = activeUser.email;
            }
            await updateDoc(doc(db, 'users', uid), userUpdate);
          } else {
            const userPayload: Record<string, unknown> = {
              uid,
              country: params.country.name,
              countryDialCode: params.country.dialCode,
              phoneDiscoveryEnabled: false,
              accountStatus: 'active',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (activeUser.email) {
              userPayload.email = activeUser.email;
              userPayload.recoveryEmail = activeUser.email;
            }
            await setDoc(doc(db, 'users', uid), userPayload);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
        }
      }

      const resolvedOnboardingAvatar = cleanAvatar || existingProfSnap.data()?.avatarUrl || '';

      try {
        if (existingProfSnap.exists()) {
          await updateDoc(doc(db, 'user_profiles', uid), {
            fullName: cleanName,
            avatarUrl: resolvedOnboardingAvatar,
            country: params.country.name,
            countryCode: params.country.code,
            preferredLanguage: params.preferredLanguageCode,
            preferredLanguageName: params.preferredLanguageName,
            e2eePublicKey: e2eePubKey,
            onlineStatus: isIntentionalDataOff() ? 'offline' : 'online',
            lastSeen: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'user_profiles', uid), {
            uid,
            fullName: cleanName,
            about: 'Hey there! I am using PK Chat.',
            avatarUrl: cleanAvatar,
            country: params.country.name,
            countryCode: params.country.code,
            preferredLanguage: params.preferredLanguageCode,
            preferredLanguageName: params.preferredLanguageName,
            e2eePublicKey: e2eePubKey,
            onlineStatus: isIntentionalDataOff() ? 'offline' : 'online',
            lastSeen: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        // Sync onboarding profile photo into profile_media/{uid} so cross-device hydration is immediate
        await setDoc(
          doc(db, 'profile_media', uid),
          {
            userId: uid,
            avatarDataUrl: resolvedOnboardingAvatar,
            coverDataUrl: '',
            avatarMimeType: resolvedOnboardingAvatar ? 'image/jpeg' : '',
            coverMimeType: '',
            about: 'Hey there! I am using PK Chat.',
            bio: '',
            statusMessage: '',
            profileVisibility: 'everyone',
            profilePhotoVisibility: 'everyone',
            aboutVisibility: 'everyone',
            blockedUserIds: [],
            syncVersion: 1,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `user_profiles/${uid}`);
      }

      try {
        if (existingLangSnap.exists()) {
          await updateDoc(doc(db, 'language_preferences', uid), {
            primaryLanguage: params.preferredLanguageCode,
            primaryLanguageName: params.preferredLanguageName,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'language_preferences', uid), {
            userId: uid,
            primaryLanguage: params.preferredLanguageCode,
            primaryLanguageName: params.preferredLanguageName,
            autoDetect: true,
            preserveOriginal: true,
            defaultViewMode: 'translated',
            voiceTranslationEnabled: true,
            ttsVoice: 'Kore',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `language_preferences/${uid}`);
      }

      try {
        if (existingSettingsSnap.exists()) {
          await updateDoc(doc(db, 'user_settings', uid), {
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'user_settings', uid), {
            userId: uid,
            theme: 'light',
            bubbleColor: 'sky_glass',
            wallpaperId: 'wp_world_peace',
            pinLockEnabled: false,
            biometricEnabled: false,
            readReceipts: true,
            lastSeenVisible: true,
            notificationsEnabled: true,
            voiceSecurityAlertsEnabled: true,
            autoFestivalGreetEnabled: true,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `user_settings/${uid}`);
      }

      try {
        if (existingDeviceSnap.exists() && existingDeviceSnap.data()?.userId === uid) {
          await updateDoc(doc(db, 'user_devices', currentDeviceId), {
            trusted: params.trusted ?? true,
            lastActiveAt: serverTimestamp(),
            deviceName: `${detectPlatformLabel()} Browser`,
          });
        } else if (!existingDeviceSnap.exists()) {
          await setDoc(doc(db, 'user_devices', currentDeviceId), {
            deviceId: currentDeviceId,
            userId: uid,
            deviceName: `${detectPlatformLabel()} Browser`,
            platform: detectPlatformLabel(),
            trusted: params.trusted ?? true,
            otpVerifiedAt: serverTimestamp(),
            lastActiveAt: serverTimestamp(),
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `user_devices/${currentDeviceId}`);
      }

      // Initialize 90-day (3-month) free trial (or VIP Founder lifetime 100% free bypass)
      const candidatePhone = validPhone || auth.currentUser?.phoneNumber || '';
      const isVipFounder = isVipFounderFreeNumber(candidatePhone);
      const fallbackIso = new Date(
        Date.now() + STANDARD_FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();
      let trialRes: {
        vipFounderBypass?: boolean;
        trialEndAt?: string;
        currentPeriodEnd?: string;
      } = {
        vipFounderBypass: isVipFounder,
        trialEndAt: fallbackIso,
        currentPeriodEnd: isVipFounder ? '2099-12-31T23:59:59.000Z' : fallbackIso,
      };
      try {
        // Server validation when Express backend is reachable; gracefully falls back on static GitHub Pages / TWA
        trialRes = await validateSubscriptionAction({
          action: isVipFounder ? 'verify_vip_founder' : 'start_trial',
          provider: 'google_play_test',
          phoneNumber: candidatePhone || undefined,
        });
      } catch {
        // Static GitHub Pages / offline PWA uses deterministic VIP/90-day trial schedule above
      }

      const trialEndDate = new Date(trialRes.trialEndAt || fallbackIso);
      const periodEndDate = new Date(
        trialRes.currentPeriodEnd ||
          (isVipFounder || trialRes.vipFounderBypass ? '2099-12-31T23:59:59.000Z' : trialRes.trialEndAt || fallbackIso)
      );

      try {
        if (isVipFounder || trialRes.vipFounderBypass) {
          await setDoc(
            doc(db, 'subscriptions', uid),
            {
              userId: uid,
              plan: 'free',
              status: 'active',
              monthlyPriceUsd: 0,
              autoRenew: false,
              paymentMode: 'test',
              currentPeriodEnd: Timestamp.fromDate(periodEndDate),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } else if (existingSubSnap.exists()) {
          await updateDoc(doc(db, 'subscriptions', uid), {
            currentPeriodEnd: Timestamp.fromDate(periodEndDate),
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'subscriptions', uid), {
            userId: uid,
            plan: 'trial',
            status: 'trialing',
            monthlyPriceUsd: 10,
            autoRenew: true,
            paymentMode: 'test',
            trialStartAt: serverTimestamp(),
            trialEndAt: Timestamp.fromDate(trialEndDate),
            currentPeriodEnd: Timestamp.fromDate(periodEndDate),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        if (!isTransientFirestoreError(err)) {
          handleFirestoreError(err, OperationType.WRITE, `subscriptions/${uid}`);
        }
      }

      // Immediately hydrate local session state so App router enters 'home' cleanly without waiting on snapshots
      setUserAccount((prev) => ({
        uid,
        ...(prev || {}),
        ...(validPhone ? { phoneNumber: validPhone } : {}),
        ...(activeUser.email ? { email: activeUser.email, recoveryEmail: activeUser.email } : {}),
        country: params.country.name,
        countryDialCode: params.country.dialCode,
        phoneDiscoveryEnabled: allowDiscovery,
        accountStatus: 'active',
      }));
      setUserAccountLoaded(true);
      setUserProfile({
        uid,
        fullName: cleanName,
        about: existingProfSnap.data()?.about || 'Hey there! I am using PK Chat.',
        avatarUrl: resolvedOnboardingAvatar,
        country: params.country.name,
        countryCode: params.country.code,
        preferredLanguage: params.preferredLanguageCode,
        preferredLanguageName: params.preferredLanguageName,
        e2eePublicKey: e2eePubKey,
        onlineStatus: isIntentionalDataOff() ? 'offline' : 'online',
      });
      setLanguagePref({
        userId: uid,
        primaryLanguage: params.preferredLanguageCode,
        primaryLanguageName: params.preferredLanguageName,
        autoDetect: true,
        preserveOriginal: true,
        defaultViewMode: 'translated',
        voiceTranslationEnabled: true,
        ttsVoice: 'Kore',
      });
      setSubscription(
        isVipFounder || trialRes.vipFounderBypass
          ? {
              userId: uid,
              plan: 'free',
              status: 'active',
              monthlyPriceUsd: 0,
              autoRenew: false,
              paymentMode: 'test',
            }
          : {
              userId: uid,
              plan: 'trial',
              status: 'trialing',
              monthlyPriceUsd: 10,
              autoRenew: true,
              paymentMode: 'test',
            }
      );

      await logSecurityEvent(
        'ACCOUNT_ONBOARDED',
        'info',
        `Trusted device ${currentDeviceId} registered with E2EE P-256 keypair.`
      ).catch(() => {});
      try {
        localStorage.setItem(`pk_seq_onboarding_done_${uid}`, '1');
      } catch {
        // ignore storage errors
      }
      setActiveScreenState('home');
    },
    [
      claimUniquePhoneTransaction,
      currentDeviceId,
      e2eePubKey,
      enterLocalPreviewSession,
      logSecurityEvent,
      pendingPhone,
      supabaseUser,
      userAccount?.email,
    ]
  );

  const updatePreferredLanguage = useCallback(
    async (code: string, name: string) => {
      const cleanCode = String(code || 'en').trim().slice(0, 16) || 'en';
      const cleanName = String(name || 'English').trim().slice(0, 64) || 'English';
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      setAppLanguageLocal(cleanCode);
      setAppLanguageNameLocal(cleanName);
      try {
        localStorage.setItem('pk_chat_language', cleanName);
        localStorage.setItem('pk_app_language_v1', cleanCode);
        localStorage.setItem('pk_app_language_name_v1', cleanName);
      } catch {
        // Ignore storage quota errors
      }
      const savedSnap = saveLocalProfileSnapshot({
        uid,
        preferredLanguage: cleanCode,
        preferredLanguageName: cleanName,
      });
      setUserProfile((prev) => ({
        ...(prev || {
          uid,
          fullName: savedSnap.fullName,
          about: savedSnap.about,
          country: savedSnap.country,
          countryCode: savedSnap.countryCode,
          preferredLanguage: cleanCode,
          preferredLanguageName: cleanName,
          onlineStatus: 'online' as const,
        }),
        preferredLanguage: cleanCode,
        preferredLanguageName: cleanName,
      }));
      setLanguagePref((prev) => ({
        ...(prev || {
          userId: uid,
          primaryLanguage: cleanCode,
          primaryLanguageName: cleanName,
          autoDetect: true,
          preserveOriginal: true,
          defaultViewMode: 'bilingual' as const,
          voiceTranslationEnabled: true,
          ttsVoice: 'Kore' as const,
        }),
        primaryLanguage: cleanCode,
        primaryLanguageName: cleanName,
      }));
      await saveProfileToSupabase({
        uid,
        displayName: userProfile?.fullName || savedSnap.fullName,
        phoneNumber: userAccount?.phoneNumber || savedSnap.phoneNumber,
        avatarUrl: userProfile?.avatarUrl ?? savedSnap.avatarUrl,
        about: userProfile?.about ?? savedSnap.about,
        country: userProfile?.country || savedSnap.country,
        dialCode: userAccount?.countryDialCode || savedSnap.dialCode,
        preferredLanguage: cleanCode,
        preferredLanguageName: cleanName,
      }).catch(() => {});
    },
    [
      userAccount?.countryDialCode,
      userAccount?.phoneNumber,
      userAccount?.uid,
      userProfile?.about,
      userProfile?.avatarUrl,
      userProfile?.country,
      userProfile?.fullName,
      userProfile?.uid,
    ]
  );

  const updateLanguageSettings = useCallback(
    async (patch: Partial<LanguagePreference>) => {
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      setLanguagePref((prev) => {
        const next: LanguagePreference = {
          ...(prev || {
            userId: uid,
            primaryLanguage: userProfile?.preferredLanguage || 'en',
            primaryLanguageName: userProfile?.preferredLanguageName || 'English',
            autoDetect: true,
            preserveOriginal: true,
            defaultViewMode: 'bilingual',
            voiceTranslationEnabled: true,
            ttsVoice: 'Kore',
          }),
          ...patch,
          updatedAt: new Date().toISOString(),
        };
        try {
          localStorage.setItem(`pk_lang_settings_${uid}`, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [userAccount?.uid, userProfile?.preferredLanguage, userProfile?.preferredLanguageName, userProfile?.uid]
  );

  const updateProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (globalSecurityState.status === 'LOCKDOWN') {
        throw new Error('Account profile changes are paused during Emergency Security Lockdown. No data was modified.');
      }
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      const savedSnap = saveLocalProfileSnapshot({
        uid,
        ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
        ...(patch.about !== undefined ? { about: patch.about } : {}),
        ...(patch.bio !== undefined ? { bio: patch.bio } : {}),
        ...(patch.statusMessage !== undefined ? { statusMessage: patch.statusMessage } : {}),
        ...(patch.country !== undefined ? { country: patch.country } : {}),
        ...(patch.countryCode !== undefined ? { countryCode: patch.countryCode } : {}),
        ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
        ...(patch.preferredLanguage !== undefined ? { preferredLanguage: patch.preferredLanguage } : {}),
        ...(patch.preferredLanguageName !== undefined
          ? { preferredLanguageName: patch.preferredLanguageName }
          : {}),
      });
      setUserProfile((prev) => ({
        ...(prev || {
          uid,
          fullName: savedSnap.fullName,
          about: savedSnap.about,
          country: savedSnap.country,
          countryCode: savedSnap.countryCode,
          preferredLanguage: savedSnap.preferredLanguage,
          preferredLanguageName: savedSnap.preferredLanguageName,
          onlineStatus: 'online' as const,
        }),
        ...patch,
      }));
      void saveProfileToSupabase({
        uid,
        displayName: patch.fullName || savedSnap.fullName,
        phoneNumber: userAccount?.phoneNumber || savedSnap.phoneNumber,
        avatarUrl: patch.avatarUrl ?? savedSnap.avatarUrl,
        about: patch.about ?? savedSnap.about,
        bio: patch.bio ?? savedSnap.bio,
        statusMessage: patch.statusMessage ?? savedSnap.statusMessage,
        country: patch.country || savedSnap.country,
        dialCode: userAccount?.countryDialCode || savedSnap.dialCode,
        preferredLanguage: patch.preferredLanguage || savedSnap.preferredLanguage,
        preferredLanguageName: patch.preferredLanguageName || savedSnap.preferredLanguageName,
      });
    },
    [
      globalSecurityState.status,
      userAccount?.countryDialCode,
      userAccount?.phoneNumber,
      userAccount?.uid,
      userProfile?.uid,
    ]
  );

  const saveProfileCustomization = useCallback(
    async (params: {
      fullName?: string;
      phoneNumber?: string;
      about?: string;
      bio?: string;
      statusMessage?: string;
      country?: string;
      countryCode?: string;
      avatarDataUrl?: string;
      coverDataUrl?: string;
      avatarMimeType?: string;
      coverMimeType?: string;
      profileVisibility?: PrivacyVisibilityOption;
      profilePhotoVisibility?: PrivacyVisibilityOption;
      aboutVisibility?: PrivacyVisibilityOption;
      blockedUserIds?: string[];
    }) => {
      if (globalSecurityState.status === 'LOCKDOWN') {
        throw new Error('Profile customization is temporarily paused during Emergency Security Lockdown.');
      }
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';

      const combinedProfileText = [
        params.fullName,
        params.about,
        params.bio,
        params.statusMessage,
      ]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .join('\n');
      if (combinedProfileText) {
        const textCheck = detectExplicitSexualContent(combinedProfileText);
        if (!textCheck.safe) {
          const msg =
            textCheck.blockedReason ||
            'Profile text blocked by PK CHAT Safety Shield (explicit/sexual content prohibited).';
          setProfileSyncError(msg);
          throw new Error(msg);
        }
      }

      setProfileSyncLoading(true);
      setProfileSyncError(null);
      try {
        const cleanPhone =
          params.phoneNumber !== undefined
            ? sanitizeLocalPhoneNumber(params.phoneNumber)
            : userAccount?.phoneNumber;

        // Always persist profile immediately to localStorage & local state
        const savedSnap = saveLocalProfileSnapshot({
          uid,
          ...(params.fullName !== undefined ? { fullName: params.fullName } : {}),
          ...(cleanPhone !== undefined ? { phoneNumber: cleanPhone } : {}),
          ...(params.about !== undefined ? { about: params.about } : {}),
          ...(params.bio !== undefined ? { bio: params.bio } : {}),
          ...(params.statusMessage !== undefined ? { statusMessage: params.statusMessage } : {}),
          ...(params.country !== undefined ? { country: params.country } : {}),
          ...(params.countryCode !== undefined ? { countryCode: params.countryCode } : {}),
          ...(params.avatarDataUrl !== undefined ? { avatarUrl: params.avatarDataUrl } : {}),
        });

        setUserProfile((prev) => ({
          ...(prev || {
            uid,
            fullName: savedSnap.fullName,
            about: savedSnap.about,
            country: savedSnap.country,
            countryCode: savedSnap.countryCode,
            preferredLanguage: savedSnap.preferredLanguage,
            preferredLanguageName: savedSnap.preferredLanguageName,
            onlineStatus: 'online' as const,
          }),
          fullName: savedSnap.fullName,
          about: savedSnap.about,
          bio: savedSnap.bio,
          statusMessage: savedSnap.statusMessage,
          avatarUrl: savedSnap.avatarUrl,
          ...(params.country ? { country: params.country } : {}),
          ...(params.countryCode ? { countryCode: params.countryCode } : {}),
          ...(params.profileVisibility ? { profileVisibility: params.profileVisibility } : {}),
          ...(params.profilePhotoVisibility ? { profilePhotoVisibility: params.profilePhotoVisibility } : {}),
          ...(params.aboutVisibility ? { aboutVisibility: params.aboutVisibility } : {}),
          ...(params.blockedUserIds ? { blockedUserIds: params.blockedUserIds } : {}),
        }));

        if (cleanPhone !== undefined) {
          setUserAccount((prev) => ({
            uid,
            ...(prev || {
              country: savedSnap.country,
              countryDialCode: savedSnap.dialCode,
              accountStatus: 'active' as const,
            }),
            phoneNumber: cleanPhone,
            phoneDiscoveryEnabled: Boolean(cleanPhone),
          }));
        }

        if (params.avatarDataUrl !== undefined || params.coverDataUrl !== undefined) {
          setProfileMedia((prev) => ({
            ...(prev || {
              userId: uid,
              avatarDataUrl: '',
              coverDataUrl: '',
              avatarMimeType: params.avatarMimeType || 'image/jpeg',
              coverMimeType: params.coverMimeType || 'image/jpeg',
              about: savedSnap.about,
              bio: savedSnap.bio,
              statusMessage: savedSnap.statusMessage,
              profileVisibility: params.profileVisibility || 'everyone',
              profilePhotoVisibility: params.profilePhotoVisibility || 'everyone',
              aboutVisibility: params.aboutVisibility || 'everyone',
              blockedUserIds: params.blockedUserIds || [],
              syncVersion: 1,
            }),
            ...(params.avatarDataUrl !== undefined ? { avatarDataUrl: params.avatarDataUrl } : {}),
            ...(params.coverDataUrl !== undefined ? { coverDataUrl: params.coverDataUrl } : {}),
            ...(params.avatarMimeType ? { avatarMimeType: params.avatarMimeType } : {}),
            ...(params.coverMimeType ? { coverMimeType: params.coverMimeType } : {}),
            ...(params.profileVisibility ? { profileVisibility: params.profileVisibility } : {}),
            ...(params.profilePhotoVisibility
              ? { profilePhotoVisibility: params.profilePhotoVisibility }
              : {}),
            ...(params.aboutVisibility ? { aboutVisibility: params.aboutVisibility } : {}),
            ...(params.blockedUserIds ? { blockedUserIds: params.blockedUserIds } : {}),
          }));
        }

        // Sync editable profile directly to Supabase `profiles` (+ `user_profiles` fallback)
        await saveProfileToSupabase({
          uid,
          displayName: savedSnap.fullName,
          phoneNumber: cleanPhone || savedSnap.phoneNumber,
          avatarUrl: savedSnap.avatarUrl,
          about: savedSnap.about,
          bio: savedSnap.bio,
          statusMessage: savedSnap.statusMessage,
          country: savedSnap.country,
          dialCode: userAccount?.countryDialCode || savedSnap.dialCode,
          preferredLanguage: savedSnap.preferredLanguage,
          preferredLanguageName: savedSnap.preferredLanguageName,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save profile customization.';
        setProfileSyncError(msg);
        throw new Error(msg);
      } finally {
        setProfileSyncLoading(false);
      }
    },
    [
      globalSecurityState.status,
      userAccount?.countryDialCode,
      userAccount?.phoneNumber,
      userAccount?.uid,
      userProfile?.uid,
    ]
  );

  const loadContactProfileMedia = useCallback(async (targetUid: string): Promise<ProfileMediaRecord | null> => {
    if (!targetUid || !auth.currentUser) return null;
    try {
      const snap = await getDoc(doc(db, 'profile_media', targetUid));
      if (!snap.exists()) {
        setProfileMediaCache((prev) => ({ ...prev, [targetUid]: null }));
        return null;
      }
      const data = snap.data() as ProfileMediaRecord;
      setProfileMediaCache((prev) => ({ ...prev, [targetUid]: data }));
      return data;
    } catch {
      // Permission denied when blocked or restricted by backend Firestore rules
      setProfileMediaCache((prev) => ({ ...prev, [targetUid]: null }));
      return null;
    }
  }, []);

  const blockUserByUid = useCallback(
    async (targetUid: string, displayName?: string) => {
      const uid = auth.currentUser?.uid;
      if (!uid || !targetUid || targetUid === uid) return;
      const existing = profileMedia?.blockedUserIds ?? userProfile?.blockedUserIds ?? [];
      const nextBlocked = Array.from(new Set([...existing, targetUid])).slice(0, 100);
      await saveProfileCustomization({ blockedUserIds: nextBlocked });
      const contactId = `cnt_${uid}_${targetUid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      updateDoc(doc(db, 'contacts', contactId), {
        blocked: true,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await logSecurityEvent(
        'USER_BLOCKED',
        'info',
        `Blocked ${displayName || targetUid} from viewing profile updates and messaging.`
      );
    },
    [logSecurityEvent, profileMedia?.blockedUserIds, saveProfileCustomization, userProfile?.blockedUserIds]
  );

  const unblockUserByUid = useCallback(
    async (targetUid: string) => {
      const uid = auth.currentUser?.uid;
      if (!uid || !targetUid) return;
      const existing = profileMedia?.blockedUserIds ?? userProfile?.blockedUserIds ?? [];
      const nextBlocked = existing.filter((id) => id !== targetUid);
      await saveProfileCustomization({ blockedUserIds: nextBlocked });
      const contactId = `cnt_${uid}_${targetUid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      updateDoc(doc(db, 'contacts', contactId), {
        blocked: false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    },
    [profileMedia?.blockedUserIds, saveProfileCustomization, userProfile?.blockedUserIds]
  );

  const updateUserSettings = useCallback(
    async (patch: Partial<UserSettings>) => {
      if (patch.autoFestivalGreetEnabled !== undefined) {
        try {
          localStorage.setItem('pk_auto_greet_v1', String(patch.autoFestivalGreetEnabled));
        } catch {
          // ignore
        }
      }
      const resolvedUid = auth.currentUser?.uid || userProfile?.uid || 'local';
      setUserSettings((prev) => {
        const base: UserSettings = prev ?? {
          userId: resolvedUid,
          theme: 'light',
          bubbleColor: 'classic_blue',
          wallpaperId: 'world_peace_default',
          pinLockEnabled: false,
          appLockPinHash: '',
          biometricEnabled: false,
          readReceipts: true,
          lastSeenVisible: true,
          notificationsEnabled: true,
        };
        return { ...base, ...patch };
      });
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      try {
        await updateDoc(doc(db, 'user_settings', uid), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `user_settings/${uid}`);
      }
    },
    [userProfile?.uid]
  );

  const addContact = useCallback(
    async (params: {
      contactUid: string;
      displayName: string;
      country: string;
      preferredLanguage: string;
      preferredLanguageName: string;
      phoneMasked?: string;
    }) => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      const contactId = `cnt_${uid}_${params.contactUid}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
      try {
        await setDoc(doc(db, 'contacts', contactId), {
          ownerId: uid,
          contactUid: params.contactUid,
          displayName: params.displayName.slice(0, 100),
          phoneMasked: params.phoneMasked || 'Verified PK Member',
          country: params.country,
          preferredLanguage: params.preferredLanguage,
          preferredLanguageName: params.preferredLanguageName,
          blocked: false,
          reported: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `contacts/${contactId}`);
      }
    },
    []
  );

  const toggleBlockContact = useCallback(async (contactId: string, blocked: boolean) => {
    try {
      await updateDoc(doc(db, 'contacts', contactId), {
        blocked,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `contacts/${contactId}`);
    }
  }, []);

  const reportContact = useCallback(
    async (contactId: string, reason: string) => {
      try {
        await updateDoc(doc(db, 'contacts', contactId), {
          reported: true,
          reportReason: reason.slice(0, 300),
          updatedAt: serverTimestamp(),
        });
        await logSecurityEvent('ABUSE_REPORT_FILED', 'warning', `Contact ${contactId} reported: ${reason}`);
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `contacts/${contactId}`);
      }
    },
    [logSecurityEvent]
  );

  const linkPhoneForDiscovery = useCallback(
    async (phoneRaw: string, discoverable: boolean, dialCode = selectedCountry.dialCode) => {
      if (globalSecurityState.status === 'LOCKDOWN') {
        throw new Error('Phone linking & account modifications are temporarily paused during Emergency Security Lockdown.');
      }
      const uid = userProfile?.uid || 'pkchat_local_user';

      const trimmed = phoneRaw.trim();
      const targetRaw = trimmed || userAccount?.phoneNumber || '';
      const digitsOnly = targetRaw.replace(/\D/g, '');
      if (!targetRaw || digitsOnly.length < 5 || digitsOnly.length > 18) {
        throw new Error('Enter a valid phone number (5 to 18 digits).');
      }

      const formattedPhone = targetRaw.startsWith('+')
        ? targetRaw.replace(/\s+/g, ' ').trim()
        : normalizePhoneToE164(targetRaw, dialCode);

      // Save immediately to localStorage so the phone number persists across refresh & reopen
      const savedLocal = saveLocalPhoneNumber(formattedPhone);
      const finalPhone = savedLocal.phoneNumber || formattedPhone;

      setUserAccount((prev) => ({
        uid,
        ...(prev || {}),
        phoneNumber: finalPhone,
        country: prev?.country || userProfile?.country || selectedCountry.name,
        countryDialCode: dialCode,
        phoneDiscoveryEnabled: discoverable,
        accountStatus: prev?.accountStatus || 'active',
      }));
      setUserAccountLoaded(true);

      // Sync to Supabase user_profiles (graceful fallback if offline)
      await savePhoneProfileToSupabase({
        uid,
        phoneNumber: finalPhone,
        fullName: userProfile?.fullName || savedLocal.fullName,
        country: userProfile?.country || selectedCountry.name,
        dialCode,
        preferredLanguage: userProfile?.preferredLanguage || savedLocal.preferredLanguage,
        preferredLanguageName:
          userProfile?.preferredLanguageName || savedLocal.preferredLanguageName,
        discoverable,
        updatedAtIso: new Date().toISOString(),
      });
    },
    [
      globalSecurityState.status,
      selectedCountry.dialCode,
      selectedCountry.name,
      userAccount?.phoneNumber,
      userProfile,
    ]
  );

  const lookupUserByPhone = useCallback(
    async (phoneRaw: string, dialCode = selectedCountry.dialCode): Promise<PhoneDirectoryEntry | null> => {
      const e164 = normalizePhoneToE164(phoneRaw, dialCode);
      if (e164.replace(/\D/g, '').length < 8) {
        throw new Error('Enter a valid international phone number (8-15 digits).');
      }
      const remote = await lookupPhoneProfileInSupabase(e164);
      if (!remote || remote.discoverable === false) return null;
      return remote;
    },
    [selectedCountry.dialCode]
  );

  const sendContactRequest = useCallback(
    async (target: PhoneDirectoryEntry) => {
      const uid = auth.currentUser?.uid;
      if (!uid || !userProfile) throw new Error('Complete your profile first.');
      if (target.userId === uid) {
        throw new Error('This phone number is linked to your own PK CHAT account.');
      }
      const requestId = `req_${Date.now()}_${uid.slice(0, 8)}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      try {
        await setDoc(doc(db, 'contact_requests', requestId), {
          requestId,
          senderId: uid,
          senderName: userProfile.fullName.slice(0, 100),
          senderCountry: userProfile.country,
          senderPreferredLanguage: userProfile.preferredLanguage,
          senderPreferredLanguageName: userProfile.preferredLanguageName,
          receiverId: target.userId,
          receiverName: target.fullName.slice(0, 100),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `contact_requests/${requestId}`);
      }
    },
    [userProfile]
  );

  const respondToContactRequest = useCallback(
    async (request: ContactRequest, decision: 'accepted' | 'cancelled' | 'declined') => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      try {
        await updateDoc(doc(db, 'contact_requests', request.requestId), {
          status: decision,
          updatedAt: serverTimestamp(),
        });
        if (decision === 'accepted' && request.receiverId === uid) {
          await addContact({
            contactUid: request.senderId,
            displayName: request.senderName,
            country: request.senderCountry,
            preferredLanguage: request.senderPreferredLanguage,
            preferredLanguageName: request.senderPreferredLanguageName,
            phoneMasked: 'Registered PK Member',
          });
        }
        await logSecurityEvent(
          'CONTACT_CONSENT_UPDATED',
          'info',
          `Connection request ${request.requestId} marked as ${decision}.`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `contact_requests/${request.requestId}`);
      }
    },
    [addContact, logSecurityEvent]
  );

  // Sync newly accepted outgoing contact requests into sender's contacts cleanly
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || outgoingContactRequests.length === 0) return;
    const acceptedToSync = outgoingContactRequests.filter(
      (req) => req.status === 'accepted' && !contacts.some((c) => c.contactUid === req.receiverId)
    );
    if (acceptedToSync.length === 0) return;

    acceptedToSync.forEach(async (req) => {
      try {
        const known = directoryProfiles.find((p) => p.uid === req.receiverId);
        let profile = known;
        if (!profile) {
          const snap = await getDoc(doc(db, 'user_profiles', req.receiverId));
          if (snap.exists()) profile = snap.data() as UserProfile;
        }
        await addContact({
          contactUid: req.receiverId,
          displayName: profile?.fullName || req.receiverName,
          country: profile?.country || 'Global',
          preferredLanguage: profile?.preferredLanguage || 'en',
          preferredLanguageName: profile?.preferredLanguageName || 'English',
          phoneMasked: 'Registered PK Member',
        });
      } catch {
        // Ignore transient offline sync error; next snapshot will retry
      }
    });
  }, [addContact, contacts, directoryProfiles, firebaseUser?.uid, outgoingContactRequests]);

  const [qaBotActive, setQaBotActive] = useState<boolean>(() => isQaBotEnabled());

  useEffect(() => {
    if (!ENABLE_QA_BOT || typeof window === 'undefined') return;
    const onToggle = () => setQaBotActive(isQaBotEnabled());
    window.addEventListener(QA_BOT_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(QA_BOT_TOGGLE_EVENT, onToggle);
  }, []);

  const startDirectChat = useCallback(async (targetUser: UserProfile) => {
    if (ENABLE_QA_BOT && isQaBotEnabled() && targetUser.uid === QA_BOT_UID) {
      const myUid = userProfile?.uid || auth.currentUser?.uid || 'pkchat_local_user';
      setMessages((prev) =>
        prev.some((m) => m.chatId === QA_BOT_CHAT_ID)
          ? prev
          : [...prev, buildQaBotWelcomeMessage(myUid)]
      );
      setActiveChatId(QA_BOT_CHAT_ID);
      setActiveChatType('direct');
      setActiveScreenState('individual_chat');
      return QA_BOT_CHAT_ID;
    }
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Not signed in');
    const sorted = [uid, targetUser.uid].sort();
    const chatId = `chat_${sorted[0]}_${sorted[1]}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
    const existing = await getDoc(doc(db, 'chats', chatId));
    if (!existing.exists()) {
      try {
        await setDoc(doc(db, 'chats', chatId), {
          chatId,
          participantIds: sorted,
          createdBy: uid,
          title: targetUser.fullName,
          e2eeEnabled: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
      }
    }
    setActiveChatId(chatId);
    setActiveChatType('direct');
    setActiveScreenState('individual_chat');
    return chatId;
  }, [userProfile?.uid]);

  const createGroupChat = useCallback(
    async (params: { name: string; description?: string; memberIds: string[] }) => {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error('Not signed in');
      const groupId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const uniqueMembers = Array.from(new Set([uid, ...params.memberIds])).slice(0, 50);
      try {
        await setDoc(doc(db, 'group_chats', groupId), {
          groupId,
          name: params.name.trim().slice(0, 120),
          description: (params.description || '').trim().slice(0, 300),
          createdBy: uid,
          memberIds: uniqueMembers,
          adminIds: [uid],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `group_chats/${groupId}`);
      }
      setActiveChatId(groupId);
      setActiveChatType('group');
      setActiveScreenState('group_chat');
      return groupId;
    },
    []
  );

  const sendMessage = useCallback(
    async (params: {
      chatId: string;
      chatType: 'direct' | 'group';
      participantIds: string[];
      text: string;
      messageType?: ChatMessage['messageType'];
      e2eeEnabled?: boolean;
      mediaName?: string;
      mediaMimeType?: string;
      mediaPreviewData?: string;
      replyToId?: string;
      replyToText?: string;
      forwardedFrom?: string;
      burnAfterSeconds?: number;
      simulateIncomingReplyFrom?: { uid: string; name: string; languageCode: string; languageName: string };
    }) => {
      if (globalSecurityState.status === 'LOCKDOWN') {
        throw new Error('Message sending is temporarily paused during Emergency Security Lockdown. Your chat history remains safe.');
      }
      const uid = userProfile?.uid || 'pkchat_local_user';
      const senderId = uid;
      const senderName = params.simulateIncomingReplyFrom
        ? `${params.simulateIncomingReplyFrom.name} (Cross-Language Partner)`
        : userProfile?.fullName || 'PK User';
      const senderLanguage = params.simulateIncomingReplyFrom
        ? params.simulateIncomingReplyFrom.languageCode
        : userProfile?.preferredLanguage || 'en';

      const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const useE2ee = Boolean(params.e2eeEnabled);
      const peerUid = params.chatType === 'direct' ? params.participantIds.find((p) => p !== uid) : undefined;
      const peerPubKey = peerUid
        ? directoryProfiles.find((p) => p.uid === peerUid)?.e2eePublicKey
        : undefined;
      const encryptedPayload = useE2ee
        ? await encryptE2eeText(params.text, params.chatId, peerPubKey)
        : undefined;

      const burnAfterSeconds =
        typeof params.burnAfterSeconds === 'number' && Number.isFinite(params.burnAfterSeconds) && params.burnAfterSeconds >= 5
          ? Math.min(604800, Math.round(params.burnAfterSeconds))
          : undefined;
      const expiresAtMs = burnAfterSeconds ? Date.now() + burnAfterSeconds * 1000 : undefined;

      const localMsg: ChatMessage = {
        messageId,
        chatId: params.chatId,
        chatType: params.chatType,
        participantIds: params.participantIds,
        senderId,
        senderName,
        senderLanguage,
        messageType: params.messageType || 'text',
        originalText: params.text.slice(0, 10000),
        encryptedPayload,
        e2eeEnabled: useE2ee,
        mediaName:
          params.messageType === 'image' || params.messageType === 'video'
            ? ''
            : params.mediaName?.slice(0, 255),
        mediaMimeType: params.mediaMimeType?.slice(0, 100),
        mediaPreviewData:
          params.mediaPreviewData && params.mediaPreviewData.length <= 5_000_000
            ? params.mediaPreviewData
            : undefined,
        replyToId: params.replyToId,
        replyToText: params.replyToText?.slice(0, 300),
        forwardedFrom: params.forwardedFrom?.slice(0, 100),
        ...(burnAfterSeconds && expiresAtMs ? { burnAfterSeconds, expiresAtMs } : {}),
        deleted: false,
        deliveredTo: [uid],
        readBy: [uid],
        createdAt: new Date().toISOString(),
      };
      // Save outgoing message locally on device FIRST so sender history never depends on temporary server storage
      void saveLocalFirstMessage(localMsg);
      setMessages((prev) =>
        prev.some((m) => m.messageId === messageId) ? prev : [...prev, localMsg]
      );
      const previewText =
        params.text.trim().slice(0, 120) ||
        (params.messageType === 'video'
          ? 'Video'
          : params.messageType === 'image'
            ? 'Photo'
            : '');
      setDirectChats((prev) =>
        prev.map((c) =>
          c.chatId === params.chatId
            ? { ...c, lastMessage: previewText, lastSenderId: senderId }
            : c
        )
      );

      // Removable PK QA Bot local interactive echo/reply (never writes test noise to Supabase)
      const isQaBotConversation =
        ENABLE_QA_BOT &&
        isQaBotEnabled() &&
        (params.chatId === QA_BOT_CHAT_ID || params.participantIds.includes(QA_BOT_UID));

      if (isQaBotConversation) {
        // Step 1: Dual grey ticks (Delivered)
        window.setTimeout(() => {
          setMessages((prev) =>
            prev.map((m) =>
              m.messageId === messageId
                ? { ...m, deliveredTo: Array.from(new Set([...(m.deliveredTo || []), QA_BOT_UID])) }
                : m
            )
          );
        }, 350);

        // Step 2: Dual blue ticks (Read)
        window.setTimeout(() => {
          setMessages((prev) =>
            prev.map((m) =>
              m.messageId === messageId
                ? {
                    ...m,
                    deliveredTo: Array.from(new Set([...(m.deliveredTo || []), QA_BOT_UID])),
                    readBy: Array.from(new Set([...(m.readBy || []), QA_BOT_UID])),
                  }
                : m
            )
          );
        }, 720);

        // Step 3: Interactive QA Bot reply (mirrors 3D animation triggers, ECG voice notes, Tanglish & media)
        window.setTimeout(() => {
          const reply = generateQaBotReplyText({
            text: params.text,
            messageType: params.messageType,
            mediaName: params.mediaName,
          });
          const botReplyMsg: ChatMessage = {
            messageId: `msg_qabot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            chatId: QA_BOT_CHAT_ID,
            chatType: 'direct',
            participantIds: [uid, QA_BOT_UID],
            senderId: QA_BOT_UID,
            senderName: QA_BOT_NAME,
            senderLanguage: reply.languageCode,
            messageType: 'text',
            originalText: reply.text,
            e2eeEnabled: true,
            deleted: false,
            deliveredTo: [QA_BOT_UID, uid],
            readBy: [QA_BOT_UID],
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, botReplyMsg]);
          setDirectChats((prev) =>
            prev.map((c) =>
              c.chatId === QA_BOT_CHAT_ID
                ? { ...c, lastMessage: reply.text.slice(0, 120), lastSenderId: QA_BOT_UID, updatedAt: botReplyMsg.createdAt }
                : c
            )
          );
        }, 1150);
        return;
      }

      // Publish live over Supabase Database + Realtime (non-blocking)
      void publishMessageToSupabase({
        messageId,
        chatId: params.chatId,
        chatType: params.chatType,
        participantIds: params.participantIds,
        senderId,
        senderName,
        senderLanguage,
        messageType: params.messageType || 'text',
        originalText: params.text.slice(0, 10000),
        mediaName: params.mediaName?.slice(0, 255),
        mediaMimeType: params.mediaMimeType?.slice(0, 100),
        mediaUrl:
          params.mediaPreviewData && params.mediaPreviewData.startsWith('https://')
            ? params.mediaPreviewData
            : undefined,
        replyToId: params.replyToId,
        replyToText: params.replyToText?.slice(0, 300),
        expiresAtMs,
      });
    },
    [directoryProfiles, globalSecurityState.status, userProfile]
  );

  const editMessage = useCallback(
    async (messageId: string, newText: string): Promise<boolean> => {
      const cleanMsgId = String(messageId || '').trim();
      const cleanText = String(newText || '').trim().slice(0, 4000);
      if (!cleanMsgId || !cleanText) return false;

      const targetMsg = messages.find((m) => m.messageId === cleanMsgId);
      if (targetMsg?.deleted || targetMsg?.deletedForEveryone) return false;

      const uid = supabaseUser?.id || auth.currentUser?.uid || userProfile?.uid || 'pkchat_local_user';
      if (targetMsg?.senderId && targetMsg.senderId !== uid && uid !== 'pkchat_local_user') {
        return false;
      }

      const editedAtMs = Date.now();
      const chatId = targetMsg?.chatId || activeChatId || '';
      const participantIds = targetMsg?.participantIds || [];

      // 1) Update local state immediately using exact messageId
      setMessages((prev) =>
        prev.map((m) =>
          m.messageId === cleanMsgId
            ? {
                ...m,
                originalText: cleanText,
                edited: true,
                editedAtMs,
                updatedAt: new Date(editedAtMs).toISOString(),
              }
            : m
        )
      );

      // 2) Persist edit locally on device (IndexedDB + localStorage + meta map)
      if (chatId) {
        await editMessageInRtdb(chatId, cleanMsgId, cleanText);
      }
      await applyLocalMessageEdit({
        messageId: cleanMsgId,
        chatId: chatId || undefined,
        newText: cleanText,
        editedAtMs,
      });

      // 3) Sync edit across both sides over Supabase Realtime using the exact same messageId
      if (chatId) {
        void broadcastEditMessageInSupabase({
          chatId,
          messageId: cleanMsgId,
          senderId: uid,
          participantIds,
          newText: cleanText,
          editedAtMs,
        });
      }

      // 4) Best-effort legacy Firestore sync when signed in (never blocks edit)
      if (auth.currentUser && !isLocalPreviewSession) {
        try {
          await updateDoc(doc(db, 'messages', cleanMsgId), {
            originalText: cleanText,
            edited: true,
            editedAtMs,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal: Supabase Realtime + local-first already persisted
        }
      }

      return true;
    },
    [activeChatId, isLocalPreviewSession, messages, supabaseUser?.id, userProfile?.uid]
  );

  const deleteMessage = useCallback(
    async (messageId: string) => {
      const cleanMsgId = String(messageId || '').trim();
      if (!cleanMsgId) return;
      const targetMsg = messages.find((m) => m.messageId === cleanMsgId);
      secureShredMediaObjectUrl(targetMsg?.mediaPreviewData);
      const shreddedLabel = secureShredTextPayload();
      const deletedAtMs = Date.now();
      const uid = supabaseUser?.id || auth.currentUser?.uid || userProfile?.uid || 'pkchat_local_user';
      const chatId = targetMsg?.chatId || activeChatId || '';
      const participantIds = targetMsg?.participantIds || [];

      // 1) Always update local state immediately for Delete for Everyone (works even if already read!)
      setMessages((prev) =>
        prev.map((m) =>
          m.messageId === cleanMsgId
            ? {
                ...m,
                deleted: true,
                deletedForEveryone: true,
                deletedAtMs,
                originalText: shreddedLabel,
                encryptedPayload: '',
                mediaPreviewData: '',
                mediaName: '',
                updatedAt: new Date(deletedAtMs).toISOString(),
              }
            : m
        )
      );

      // 2) Persist Delete-for-Everyone tombstone locally on device (exact messageId)
      if (chatId) {
        await deleteMessageForEveryoneInRtdb(chatId, cleanMsgId);
      }
      await applyLocalDeleteForEveryone({
        messageId: cleanMsgId,
        chatId: chatId || undefined,
        deletedAtMs,
      });

      // 3) Sync Delete for Everyone across BOTH sides over Supabase Realtime using the exact same messageId
      //    (works even if already read AND even if temporary server copy was cleaned up in Step 3!)
      if (chatId) {
        void broadcastDeleteMessageForEveryoneInSupabase({
          chatId,
          messageId: cleanMsgId,
          senderId: uid,
          participantIds,
          deletedAtMs,
        });
      }

      if (!auth.currentUser || isLocalPreviewSession) {
        return;
      }

      try {
        await updateDoc(doc(db, 'messages', cleanMsgId), {
          deleted: true,
          deletedForEveryone: true,
          deletedAtMs,
          originalText: shreddedLabel,
          encryptedPayload: '',
          mediaPreviewData: '',
          mediaName: '',
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `messages/${cleanMsgId}`);
      }
    },
    [activeChatId, isLocalPreviewSession, messages, supabaseUser?.id, userProfile?.uid]
  );

  const [deletedForMeIds, setDeletedForMeIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('pk_deleted_for_me_ids');
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const deleteMessageForMe = useCallback(
    async (messageId: string) => {
      const uid = auth.currentUser?.uid || userProfile?.uid || 'local';
      setDeletedForMeIds((prev) => {
        if (prev.includes(messageId)) return prev;
        const next = [...prev.slice(-499), messageId];
        try {
          localStorage.setItem('pk_deleted_for_me_ids', JSON.stringify(next));
        } catch {
          // Ignore storage quota issues
        }
        return next;
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.messageId === messageId
            ? {
                ...m,
                deletedForUserIds: Array.from(new Set([...(m.deletedForUserIds || []), uid])),
              }
            : m
        )
      );
      if (auth.currentUser && !isLocalPreviewSession) {
        const target = messages.find((m) => m.messageId === messageId);
        if (target && target.senderId === auth.currentUser.uid) {
          try {
            await updateDoc(doc(db, 'messages', messageId), {
              deletedForUserIds: Array.from(new Set([...(target.deletedForUserIds || []), uid])),
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Local hide already applied cleanly
          }
        }
      }
    },
    [isLocalPreviewSession, messages, userProfile?.uid]
  );

  const markMessageRead = useCallback(
    async (message: ChatMessage) => {
      const uid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      if (!uid || !message?.messageId) return;
      if (message.readBy?.includes(uid)) return;
      const sendBlueTicks =
        message.chatType === 'group' || userSettings?.readReceipts !== false;
      const readBy = Array.from(new Set([...(message.readBy || []), uid])).slice(0, 50);
      const deliveredTo = Array.from(new Set([...(message.deliveredTo || []), uid])).slice(0, 50);

      setMessages((prev) =>
        prev.map((m) =>
          m.messageId === message.messageId ? { ...m, deliveredTo, readBy } : m
        )
      );
      if (sendBlueTicks) {
        void markMessageReadInSupabase({
          chatId: message.chatId,
          messageId: message.messageId,
          senderId: message.senderId,
          deliveredTo,
          readBy,
        });
      } else {
        void markMessageDeliveredInSupabase({
          chatId: message.chatId,
          messageId: message.messageId,
          senderId: message.senderId,
          deliveredTo,
          readBy: message.readBy || [],
        });
      }
    },
    [supabaseUser?.id, userAccount?.uid, userProfile?.uid, userSettings?.readReceipts]
  );

  const setChatActivity = useCallback(
    async (chatId: string, activity: ChatActivityKind, participantIds?: string[]) => {
      const uid =
        supabaseUser?.id || userProfile?.uid || userAccount?.uid || auth.currentUser?.uid || '';
      if (!uid || !chatId || uid === 'pkchat_local_user') return;

      const resolvedParticipants =
        participantIds && participantIds.length > 0
          ? participantIds
          : directChats.find((c) => c.chatId === chatId)?.participantIds ||
            groupChats.find((g) => g.groupId === chatId)?.memberIds ||
            [];

      void broadcastChatActivityToSupabase({
        chatId,
        userId: uid,
        userName: userProfile?.fullName || 'PK Chat User',
        participantIds: resolvedParticipants,
        activity,
      });

      if (auth.currentUser?.uid) {
        const isTyping = activity === 'typing';
        void setChatTypingInRtdb(chatId, auth.currentUser.uid, isTyping);
        try {
          await updateDoc(doc(db, 'chats', chatId), {
            typingUserId: isTyping ? auth.currentUser.uid : '',
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Ignore if not a direct chat doc
        }
      }
    },
    [directChats, groupChats, supabaseUser?.id, userAccount?.uid, userProfile?.fullName, userProfile?.uid]
  );

  const setTypingStatus = useCallback(
    async (chatId: string, isTyping: boolean, participantIds?: string[]) => {
      await setChatActivity(chatId, isTyping ? 'typing' : 'idle', participantIds);
    },
    [setChatActivity]
  );

  const startCall = useCallback(
    async (params: {
      participantIds: string[];
      callType: 'audio' | 'video';
      targetLanguage: string;
      targetName?: string;
      targetPhone?: string;
      offerSdp?: string;
    }) => {
      if (globalSecurityState.status === 'LOCKDOWN') {
        throw new Error('New audio and video calls are temporarily paused during Emergency Security Lockdown.');
      }
      const uid = userProfile?.uid || userAccount?.uid || supabaseUser?.id || 'pkchat_local_user';
      const localSnap = loadLocalProfileSnapshot();
      const rawOwnPhone = (
        userAccount?.phoneNumber ||
        supabaseUser?.phone ||
        firebaseUser?.phoneNumber ||
        pendingPhoneRef.current ||
        localSnap.phoneNumber ||
        ''
      ).trim();
      const normalizedOwnPhone = rawOwnPhone
        ? normalizePhoneToE164(rawOwnPhone, selectedCountryRef.current.dialCode)
        : '';

      if (!isValidVerifiedPhone(normalizedOwnPhone)) {
        throw new Error(
          'Phone-First Calling: Verify and save your mobile phone number in your PK Chat profile before placing voice or video calls. Calls never route through email.'
        );
      }

      // Resolve target verified phone number strictly (never route via email)
      const rawTargetCandidate = (params.targetPhone || '').trim();
      let resolvedTargetPhone =
        isValidVerifiedPhone(rawTargetCandidate)
          ? normalizePhoneToE164(rawTargetCandidate, selectedCountryRef.current.dialCode)
          : '';

      if (!resolvedTargetPhone) {
        const peerUid = params.participantIds.find((p) => p && p !== uid);
        if (peerUid) {
          const matchedContact = contacts.find((c) => c.contactUid === peerUid);
          if (matchedContact && isValidVerifiedPhone(matchedContact.phoneMasked)) {
            resolvedTargetPhone = normalizePhoneToE164(
              matchedContact.phoneMasked || '',
              selectedCountryRef.current.dialCode
            );
          }
        }
      }

      if (!isValidVerifiedPhone(resolvedTargetPhone)) {
        throw new Error(
          'Phone-First Calling: This recipient does not have a verified phone number on PK Chat. Voice and video calls only connect via verified phone numbers, never email.'
        );
      }

      const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const safeOwnName = (
        userProfile?.fullName && !userProfile.fullName.includes('@')
          ? userProfile.fullName.trim()
          : normalizedOwnPhone
      ).slice(0, 100) || normalizedOwnPhone;
      const safeTargetName =
        params.targetName && !params.targetName.includes('@')
          ? params.targetName.trim().slice(0, 100)
          : resolvedTargetPhone;
      const safeSourceLang = (userProfile?.preferredLanguage?.trim() || 'en').slice(0, 16);
      const safeTargetLang = (params.targetLanguage?.trim() || 'en').slice(0, 16);
      const callParticipants = Array.from(new Set([uid, ...params.participantIds.filter(Boolean)])).slice(0, 20);
      const nowIso = new Date().toISOString();
      const optimisticRecord: CallRecord = {
        callId,
        callerId: uid,
        callerName: safeOwnName,
        callerPhone: normalizedOwnPhone.slice(0, 32),
        targetName: safeTargetName,
        targetPhone: resolvedTargetPhone.slice(0, 32),
        participantIds: callParticipants,
        callType: params.callType,
        status: 'ringing',
        sourceLanguage: safeSourceLang.length >= 2 ? safeSourceLang : 'en',
        targetLanguage: safeTargetLang.length >= 2 ? safeTargetLang : 'en',
        durationSeconds: 0,
        offerSdp: params.offerSdp?.slice(0, 32000),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      setCallRecords((prev) => mergeCallRecordLists(prev, [optimisticRecord], 40));
      setActiveCallId(callId);

      // Broadcast call signaling over Supabase Realtime using verified phone numbers only
      await publishCallToRtdb({
        callId,
        callerId: uid,
        callerName: safeOwnName,
        callerPhone: normalizedOwnPhone.slice(0, 32),
        targetName: safeTargetName,
        targetPhone: resolvedTargetPhone.slice(0, 32),
        participantIds: callParticipants,
        callType: params.callType,
        status: 'ringing',
        sourceLanguage: safeSourceLang.length >= 2 ? safeSourceLang : 'en',
        targetLanguage: safeTargetLang.length >= 2 ? safeTargetLang : 'en',
        durationSeconds: 0,
        offerSdp: params.offerSdp?.slice(0, 32000),
      });
      return optimisticRecord;
    },
    [
      contacts,
      firebaseUser?.phoneNumber,
      globalSecurityState.status,
      supabaseUser?.id,
      supabaseUser?.phone,
      userAccount?.phoneNumber,
      userAccount?.uid,
      userProfile,
    ]
  );

  const updateCallStatus = useCallback(
    async (
      callId: string,
      status: CallRecord['status'],
      durationSeconds = 0,
      answerSdp?: string,
      renegotiation?: {
        callType?: 'audio' | 'video';
        offerSdp?: string;
        sourceLanguage?: string;
        targetLanguage?: string;
      },
      participantIdsOverride?: string[]
    ) => {
      if (!callId) return;
      const uid = userProfile?.uid || 'pkchat_local_user';
      const safeDuration = Math.max(
        0,
        Math.min(86400, Math.floor(Number.isFinite(durationSeconds) ? durationSeconds : 0))
      );
      const cleanAnswerSdp =
        typeof answerSdp === 'string' && answerSdp.trim().length > 0
          ? answerSdp.slice(0, 32000)
          : undefined;
      const cleanOfferSdp =
        typeof renegotiation?.offerSdp === 'string' && renegotiation.offerSdp.trim().length > 0
          ? renegotiation.offerSdp.slice(0, 32000)
          : undefined;
      const cleanSourceLang =
        typeof renegotiation?.sourceLanguage === 'string' && renegotiation.sourceLanguage.trim().length >= 2
          ? renegotiation.sourceLanguage.trim().slice(0, 16)
          : undefined;
      const cleanTargetLang =
        typeof renegotiation?.targetLanguage === 'string' && renegotiation.targetLanguage.trim().length >= 2
          ? renegotiation.targetLanguage.trim().slice(0, 16)
          : undefined;
      const existingCall = callRecordsRef.current.find((c) => c.callId === callId);
      const participantIds = Array.from(
        new Set(
          [
            ...(existingCall?.participantIds || []),
            ...(participantIdsOverride || []),
            uid,
          ].filter(Boolean)
        )
      ).slice(0, 20);

      // Optimistically update local callRecords so UI & activeCall reflect state immediately
      if (existingCall) {
        const optimisticPatch: CallRecord = {
          ...existingCall,
          status,
          durationSeconds: Math.max(existingCall.durationSeconds || 0, safeDuration),
          ...(cleanAnswerSdp ? { answerSdp: cleanAnswerSdp } : {}),
          ...(cleanOfferSdp ? { offerSdp: cleanOfferSdp } : {}),
          ...(renegotiation?.callType ? { callType: renegotiation.callType } : {}),
          ...(cleanSourceLang ? { sourceLanguage: cleanSourceLang } : {}),
          ...(cleanTargetLang ? { targetLanguage: cleanTargetLang } : {}),
          participantIds,
          updatedAt: new Date().toISOString(),
        };
        setCallRecords((prev) => mergeCallRecordLists(prev, [optimisticPatch], 40));
      }

      // Broadcast call status, languages & WebRTC SDP over Supabase Realtime + `calls` table (zero Firebase calls)
      await updateCallInRtdb({
        callId,
        senderId: uid,
        participantIds,
        status,
        durationSeconds: safeDuration,
        answerSdp: cleanAnswerSdp,
        offerSdp: cleanOfferSdp,
        callType: renegotiation?.callType,
        sourceLanguage: cleanSourceLang,
        targetLanguage: cleanTargetLang,
      });
    },
    [userProfile?.uid]
  );

  const uploadCustomWallpaper = useCallback(async (title: string, dataUrl: string) => {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Sign in required.');
    const wallpaperId = `wp_custom_${Date.now()}`;
    try {
      await setDoc(doc(db, 'wallpapers', wallpaperId), {
        wallpaperId,
        title: title.slice(0, 80),
        category: 'custom',
        imageUrl: dataUrl.slice(0, 340000),
        isBuiltIn: false,
        ownerId: uid,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'user_settings', uid), {
        wallpaperId,
        customWallpaperData: dataUrl.slice(0, 340000),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `wallpapers/${wallpaperId}`);
    }
    return wallpaperId;
  }, []);

  const addEmergencyContact = useCallback(
    async (contact: Omit<EmergencyContact, 'id' | 'userId' | 'createdAt'>) => {
      if (isVipFounderFreeNumber(contact.phone)) {
        throw new Error(
          'VIP Founder numbers are reserved strictly for Subscription Free Access and cannot be used as SOS contacts.'
        );
      }
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      const id = `emc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      try {
        await setDoc(doc(db, 'emergency_contacts', id), {
          ...contact,
          userId: uid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `emergency_contacts/${id}`);
      }
    },
    []
  );

  const removeEmergencyContact = useCallback(async (id: string) => {
    try {
      await deleteDoc(doc(db, 'emergency_contacts', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `emergency_contacts/${id}`);
    }
  }, []);

  const clearAllEmergencyContacts = useCallback(async (): Promise<number> => {
    clearLegacySosPreseedCaches();
    let deletedCount = 0;
    for (const ec of emergencyContacts) {
      try {
        await deleteDoc(doc(db, 'emergency_contacts', ec.id));
        deletedCount += 1;
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `emergency_contacts/${ec.id}`);
      }
    }
    return deletedCount;
  }, [emergencyContacts]);

  // Keep VIP Founder numbers lifetime 100% free ($0.00 forever) even after 90-day (3-month) trial window
  useEffect(() => {
    const uid = firebaseUser?.uid;
    const phone = userAccount?.phoneNumber || firebaseUser?.phoneNumber || '';
    if (!uid || !isVipFounderFreeNumber(phone)) return;
    if (
      subscription &&
      subscription.plan === 'free' &&
      subscription.status === 'active' &&
      subscription.monthlyPriceUsd === 0 &&
      subscription.autoRenew === false
    ) {
      return;
    }
    setDoc(
      doc(db, 'subscriptions', uid),
      {
        userId: uid,
        plan: 'free',
        status: 'active',
        monthlyPriceUsd: 0,
        autoRenew: false,
        paymentMode: 'test',
        currentPeriodEnd: Timestamp.fromDate(new Date('2099-12-31T23:59:59.000Z')),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => {
      handleFirestoreError(err, OperationType.WRITE, `subscriptions/${uid}`);
    });
  }, [firebaseUser?.phoneNumber, firebaseUser?.uid, subscription, userAccount?.phoneNumber]);

  const triggerSosAlert = useCallback(
    async (params: {
      alertId?: string;
      shareLiveLocation: boolean;
      latitude?: number;
      longitude?: number;
      note?: string;
      initiateEmergencyCall?: boolean;
      preferredCallNumber?: string;
      skipSupabaseWrite?: boolean;
    }) => {
      const uid =
        auth.currentUser?.uid ||
        userProfile?.uid ||
        (isLocalPreviewSession ? 'pkchat_preview_user' : '');
      if (!uid) return;

      const alertId =
        params.alertId?.trim() ||
        `sos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const hasValidCoords = isValidHardenedGpsFix(params.latitude, params.longitude);
      const lat = hasValidCoords ? Number(params.latitude!.toFixed(5)) : undefined;
      const lng = hasValidCoords ? Number(params.longitude!.toFixed(5)) : undefined;
      const safeNote = (params.note || 'User-triggered emergency SOS alert').slice(0, 300);
      const locationLabel = [
        consentedLocation?.city,
        consentedLocation?.district,
        consentedLocation?.country,
      ]
        .filter(Boolean)
        .join(', ');

      // Resolve non-VIP emergency call number (strictly NEVER forces VIP founder numbers)
      const dialNumber = params.initiateEmergencyCall
        ? resolveSosEmergencyDialNumber(
            emergencyContacts,
            consentedLocation?.countryCode || userProfile?.countryCode || selectedCountry.code,
            params.preferredCallNumber
          )
        : null;

      // Always persist SOS location into Supabase `public.sos_alerts` (qhyicdzlwtfhpaeglxfs) unless caller already saved it
      if (!params.skipSupabaseWrite) {
        void saveSosAlertToSupabase({
          alertId,
          userId: uid,
          userName: userProfile?.fullName || 'PK User',
          latitude: lat,
          longitude: lng,
          accuracyMeters: consentedLocation?.accuracyMeters,
          locationLabel: locationLabel || undefined,
          note: safeNote,
          status: 'active',
          shareLiveLocation: params.shareLiveLocation,
          emergencyNumberDialed: dialNumber,
          expiresAtMs: Date.now() + 5 * 60 * 60 * 1000,
        });
      }

      if (params.initiateEmergencyCall && dialNumber) {
        initiateSosPhoneDial(dialNumber);
      }

      if (!auth.currentUser?.uid) return;

      const payload: Record<string, unknown> = {
        alertId,
        userId: auth.currentUser.uid,
        userName: userProfile?.fullName || 'PK User',
        status: 'active',
        alertOrigin: 'user_generated',
        emergencyServicesNotified: false,
        shareLiveLocation: params.shareLiveLocation,
        note: safeNote,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (lat !== undefined && lng !== undefined) {
        payload.latitude = lat;
        payload.longitude = lng;
      }

      try {
        await setDoc(doc(db, 'sos_alerts', alertId), payload);
        await setDoc(doc(db, 'notifications', `notif_${alertId}`), {
          userId: auth.currentUser.uid,
          category: 'sos',
          title: 'User SOS Alert Activated',
          body: `Trusted contacts notified (${emergencyContacts.length} configured). SOS location recorded in Supabase sos_alerts.`,
          read: false,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `sos_alerts/${alertId}`);
      }
    },
    [
      consentedLocation?.accuracyMeters,
      consentedLocation?.city,
      consentedLocation?.country,
      consentedLocation?.countryCode,
      consentedLocation?.district,
      emergencyContacts,
      isLocalPreviewSession,
      selectedCountry.code,
      userProfile?.countryCode,
      userProfile?.fullName,
      userProfile?.uid,
    ]
  );

  const [sosTrackingExpiresAtMs, setSosTrackingExpiresAtMs] = useState<number | null>(null);
  const [sosLastTrackSyncAtMs, setSosLastTrackSyncAtMs] = useState<number | null>(null);
  const [homeLocation, setHomeLocation] = useState<HomeLocationCoords | null>(() => readStoredHomeLocation());
  const lastSosGpsWriteRef = useRef<number>(0);
  const lastSosCoordRef = useRef<{ lat: number; lng: number; atMs: number } | null>(null);
  const homeAutoSafeTriggeredRef = useRef<Set<string>>(new Set());
  const resolveSosAlertRef = useRef<
    ((alertId: string, status: 'resolved' | 'cancelled', sendSafeAlert?: boolean) => Promise<{ safeNotifiedCount: number }>) | null
  >(null);

  const saveHomeLocation = useCallback(
    (coords: { latitude: number; longitude: number; label?: string }): HomeLocationCoords | null => {
      if (!isValidHardenedGpsFix(coords.latitude, coords.longitude)) return null;
      const saved: HomeLocationCoords = {
        latitude: Number(coords.latitude.toFixed(5)),
        longitude: Number(coords.longitude.toFixed(5)),
        label: coords.label?.trim().slice(0, 80) || 'Home',
        savedAtIso: new Date().toISOString(),
      };
      setHomeLocation(saved);
      try {
        localStorage.setItem(HOME_LOCATION_STORAGE_KEY, JSON.stringify(saved));
      } catch {
        // ignore storage quota limits
      }
      return saved;
    },
    []
  );

  const clearHomeLocation = useCallback(() => {
    setHomeLocation(null);
    try {
      localStorage.removeItem(HOME_LOCATION_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  // 5-Hour Live GPS Tracking in Firestore while an active SOS alert has shareLiveLocation enabled
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || typeof navigator === 'undefined' || !navigator.geolocation) {
      setSosTrackingExpiresAtMs(null);
      return;
    }
    const activeTrackedAlert = sosAlerts.find(
      (a) => a.userId === uid && a.status === 'active' && a.shareLiveLocation
    );
    if (!activeTrackedAlert) {
      setSosTrackingExpiresAtMs(null);
      lastSosCoordRef.current = null;
      return;
    }

    const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
    const createdMs = toEpochMs(activeTrackedAlert.createdAt) || Date.now();
    const expiresAtMs = createdMs + FIVE_HOURS_MS;
    if (Date.now() >= expiresAtMs) {
      setSosTrackingExpiresAtMs(null);
      return;
    }

    setSosTrackingExpiresAtMs(expiresAtMs);
    const alertId = activeTrackedAlert.alertId;
    let stopped = false;

    const pushGpsUpdate = async (pos: GeolocationPosition) => {
      if (stopped || Date.now() >= expiresAtMs) return;
      const now = Date.now();
      if (now - lastSosGpsWriteRef.current < 45_000) return;

      const rawLat = pos.coords.latitude;
      const rawLng = pos.coords.longitude;
      if (!isValidHardenedGpsFix(rawLat, rawLng, pos.coords.accuracy)) {
        return;
      }
      const lat = Number(rawLat.toFixed(5));
      const lng = Number(rawLng.toFixed(5));

      // Reject physically impossible GPS teleport/spoof jumps (> 1200 km/h)
      if (lastSosCoordRef.current) {
        const elapsedHours = Math.max(0.001, (now - lastSosCoordRef.current.atMs) / 3_600_000);
        const distKm = haversineDistanceKm(lastSosCoordRef.current.lat, lastSosCoordRef.current.lng, lat, lng);
        if (distKm / elapsedHours > 1200 && distKm > 25) {
          return;
        }
      }

      lastSosGpsWriteRef.current = now;
      lastSosCoordRef.current = { lat, lng, atMs: now };
      try {
        void updateSosAlertInSupabase(alertId, {
          latitude: lat,
          longitude: lng,
          accuracyMeters: pos.coords.accuracy ? Math.round(pos.coords.accuracy) : undefined,
        });
        await updateDoc(doc(db, 'sos_alerts', alertId), {
          latitude: lat,
          longitude: lng,
          updatedAt: serverTimestamp(),
        });
        setSosLastTrackSyncAtMs(now);
      } catch {
        // Transient network issues handled silently; next fix retries
      }

      // Auto-dispatch "OK I AM SAFE" upon safe arrival within 150m of configured Home geofence (after >=30s active SOS)
      if (
        homeLocation &&
        now - createdMs >= 30_000 &&
        !homeAutoSafeTriggeredRef.current.has(alertId) &&
        haversineDistanceKm(lat, lng, homeLocation.latitude, homeLocation.longitude) <= 0.15
      ) {
        homeAutoSafeTriggeredRef.current.add(alertId);
        void resolveSosAlertRef.current?.(alertId, 'resolved', true);
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        void pushGpsUpdate(pos);
      },
      () => {
        // Permission denied or temporary unavailable; avoid crash
      },
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 15_000 }
    );

    const expireTimer = window.setTimeout(() => {
      stopped = true;
      navigator.geolocation.clearWatch(watchId);
      setSosTrackingExpiresAtMs(null);
    }, Math.max(1000, expiresAtMs - Date.now()));

    return () => {
      stopped = true;
      window.clearTimeout(expireTimer);
      navigator.geolocation.clearWatch(watchId);
    };
  }, [firebaseUser?.uid, homeLocation, sosAlerts]);

  const resolveSosAlert = useCallback(
    async (
      alertId: string,
      status: 'resolved' | 'cancelled',
      sendSafeAlert = status === 'resolved'
    ): Promise<{ safeNotifiedCount: number }> => {
      const uid = auth.currentUser?.uid;
      void updateSosAlertInSupabase(alertId, {
        status,
        note: status === 'resolved' ? 'OK I AM SAFE — Emergency cleared by user.' : undefined,
      });
      try {
        await updateDoc(doc(db, 'sos_alerts', alertId), {
          status,
          ...(status === 'resolved'
            ? { note: 'OK I AM SAFE — Emergency cleared by user.' }
            : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `sos_alerts/${alertId}`);
      }

      let safeNotifiedCount = 0;
      if (sendSafeAlert && uid) {
        const senderName = userProfile?.fullName || 'PK CHAT User';
        const safeText = `OK I AM SAFE ✅ — ${senderName} has resolved the active SOS alert and confirmed they are safe.`;

        // Notify up to 10 active direct chats / trusted contacts on PK CHAT
        const targetChats = directChats.slice(0, 10);
        for (const chat of targetChats) {
          if (chat.participantIds.length < 2) continue;
          try {
            await sendMessage({
              chatId: chat.chatId,
              chatType: 'direct',
              participantIds: chat.participantIds,
              text: safeText,
              e2eeEnabled: true,
            });
            safeNotifiedCount += 1;
          } catch {
            // Best-effort delivery per contact
          }
        }

        try {
          await setDoc(doc(db, 'notifications', `safe_${alertId}_${Date.now()}`), {
            userId: uid,
            category: 'sos',
            title: 'OK I AM SAFE Alert Sent',
            body:
              safeNotifiedCount > 0
                ? `Safety confirmation delivered to ${safeNotifiedCount} active PK CHAT contact(s) (${emergencyContacts.length} emergency contact(s) listed).`
                : `SOS marked safe (${emergencyContacts.length} emergency contact(s) on file).`,
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Non-fatal notification log
        }
      }
      return { safeNotifiedCount };
    },
    [directChats, emergencyContacts.length, sendMessage, userProfile?.fullName]
  );
  resolveSosAlertRef.current = resolveSosAlert;

  // Instant + cached weather updates (respects Data Off & Data Package Saver)
  const refreshWeatherNow = useCallback(async () => {
    const snap = await refreshWeatherSnapshotIfNeeded({
      latitude: consentedLocation?.latitude,
      longitude: consentedLocation?.longitude,
      countryCode: consentedLocation?.countryCode || userProfile?.countryCode || selectedCountry.code,
      cityName: consentedLocation?.city || userProfile?.country,
      force: true,
    });
    setWeatherSnapshot(snap);
  }, [
    consentedLocation?.city,
    consentedLocation?.countryCode,
    consentedLocation?.latitude,
    consentedLocation?.longitude,
    selectedCountry.code,
    userProfile?.country,
    userProfile?.countryCode,
  ]);

  useEffect(() => {
    setWeatherSnapshot(
      getInstantWeatherSnapshot({
        countryCode: consentedLocation?.countryCode || userProfile?.countryCode || selectedCountry.code,
        cityName: consentedLocation?.city || userProfile?.country,
      })
    );
    void refreshWeatherSnapshotIfNeeded({
      latitude: consentedLocation?.latitude,
      longitude: consentedLocation?.longitude,
      countryCode: consentedLocation?.countryCode || userProfile?.countryCode || selectedCountry.code,
      cityName: consentedLocation?.city || userProfile?.country,
    }).then((snap) => setWeatherSnapshot(snap));

    const handleWeatherUpdate = (e: Event) => {
      const detail = (e as CustomEvent<WeatherSnapshot>).detail;
      if (detail) setWeatherSnapshot(detail);
    };
    window.addEventListener(WEATHER_UPDATED_EVENT, handleWeatherUpdate);
    return () => window.removeEventListener(WEATHER_UPDATED_EVENT, handleWeatherUpdate);
  }, [
    consentedLocation?.city,
    consentedLocation?.countryCode,
    consentedLocation?.latitude,
    consentedLocation?.longitude,
    selectedCountry.code,
    userProfile?.country,
    userProfile?.countryCode,
  ]);

  const toggleIntentionalDataOff = useCallback(async (next: boolean) => {
    setIntentionalDataOff(next);
    setIntentionalDataOffState(next);
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setUserProfile((prev) => (prev ? { ...prev, onlineStatus: next ? 'offline' : 'online' } : prev));
    void setUserOnlinePresenceInRtdb(uid, !next);
    try {
      await updateDoc(doc(db, 'user_profiles', uid), {
        onlineStatus: next ? 'offline' : 'online',
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore if offline or profile doc pending
    }
  }, []);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    void setUserOnlinePresenceInRtdb(uid, !intentionalDataOff);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void setUserOnlinePresenceInRtdb(uid, !intentionalDataOff);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [firebaseUser?.uid, intentionalDataOff]);

  // Listen for cross-tab / local emergency SOS urgent siren alerts (bypasses both DND modes)
  useEffect(() => {
    const uid = firebaseUser?.uid || 'pkchat_preview_user';
    const acceptIncomingSiren = (payload: EmergencySirenAlertPayload | undefined, allowOwnSender = false) => {
      if (!payload || !payload.alertId) return;
      if (!allowOwnSender && payload.senderUid === uid) return;
      if (seenSirenIdsRef.current.has(payload.alertId)) return;
      seenSirenIdsRef.current.add(payload.alertId);
      setIncomingSosSiren(payload);
      startUrgentSosSiren();
    };

    const onLocalEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<EmergencySirenAlertPayload & { demoLocalPreview?: boolean }>).detail;
      acceptIncomingSiren(detail, Boolean(detail?.demoLocalPreview));
    };
    window.addEventListener(EMERGENCY_SIREN_EVENT, onLocalEvent);

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel(EMERGENCY_SIREN_CHANNEL);
        channel.onmessage = (ev) => {
          acceptIncomingSiren(ev.data as EmergencySirenAlertPayload, false);
        };
      } catch {
        // ignore BroadcastChannel failures
      }
    }

    return () => {
      window.removeEventListener(EMERGENCY_SIREN_EVENT, onLocalEvent);
      channel?.close();
    };
  }, [firebaseUser?.uid]);

  const dismissIncomingSosSiren = useCallback(() => {
    stopUrgentSosSiren();
    setIncomingSosSiren(null);
  }, []);

  const acknowledgeOnTheWaySosSiren = useCallback(async () => {
    const current = incomingSosSiren;
    stopUrgentSosSiren();
    setIncomingSosSiren(null);
    if (!current) return;
    const responderName = userProfile?.fullName || 'PK Chat Contact';
    const ackText = formatSosOnTheWayMessage(responderName);
    const uid = auth.currentUser?.uid || (isLocalPreviewSession ? 'pkchat_preview_user' : '');
    if (!uid) return;

    const matchingChat = directChats.find(
      (c) => c.participantIds.includes(current.senderUid) && c.participantIds.includes(uid)
    );
    if (matchingChat) {
      await sendMessage({
        chatId: matchingChat.chatId,
        chatType: 'direct',
        participantIds: matchingChat.participantIds,
        text: ackText,
        e2eeEnabled: true,
      }).catch(() => {});
      return;
    }

    const targetProfile = directoryProfiles.find((p) => p.uid === current.senderUid);
    if (targetProfile) {
      try {
        const chatId = await startDirectChat(targetProfile);
        await sendMessage({
          chatId,
          chatType: 'direct',
          participantIds: [uid, targetProfile.uid].sort(),
          text: ackText,
          e2eeEnabled: true,
        });
      } catch {
        // non-fatal
      }
    }
  }, [directoryProfiles, directChats, incomingSosSiren, isLocalPreviewSession, sendMessage, startDirectChat, userProfile?.fullName]);

  const matchEmergencyContactsToProfiles = useCallback(() => {
    const uid = auth.currentUser?.uid || (isLocalPreviewSession ? 'pkchat_preview_user' : '');
    const selectedContacts = emergencyContacts
      .filter((ec) => !isVipFounderFreeNumber(ec.phone))
      .slice(0, 3);
    const matchedUids = new Set<string>();
    const phoneDigits = (raw?: string) => (raw || '').replace(/\D/g, '').slice(-8);

    selectedContacts.forEach((ec) => {
      const ecName = ec.name.trim().toLowerCase();
      const ecDigits = phoneDigits(ec.phone);
      const profileMatch = directoryProfiles.find((p) => {
        if (p.uid === uid) return false;
        const nameMatch = ecName && p.fullName.trim().toLowerCase() === ecName;
        const contactMatch = contacts.find((c) => c.contactUid === p.uid);
        const phoneMatch = ecDigits && contactMatch?.phoneMasked && phoneDigits(contactMatch.phoneMasked) === ecDigits;
        return Boolean(nameMatch || phoneMatch);
      });
      if (profileMatch) matchedUids.add(profileMatch.uid);
    });

    // If emergency contacts exist without exact phone/name directory match, fallback to top recent direct chat peers (up to 3)
    const fallbackPeers =
      matchedUids.size > 0
        ? Array.from(matchedUids)
        : directChats
            .map((dc) => dc.participantIds.find((p) => p !== uid))
            .filter((p): p is string => Boolean(p))
            .slice(0, Math.max(1, selectedContacts.length || 3));

    return {
      selectedContacts,
      targetPeerUids: fallbackPeers.slice(0, 3),
      phones: selectedContacts.map((c) => c.phone).filter(Boolean),
    };
  }, [contacts, directChats, directoryProfiles, emergencyContacts, isLocalPreviewSession]);

  const triggerQuickSosOneTap = useCallback(async () => {
    const gpsFix = await getFastAccurateGps({
      latitude: consentedLocation?.latitude,
      longitude: consentedLocation?.longitude,
    });
    const senderName = userProfile?.fullName || 'PK Chat User';
    const { selectedContacts, targetPeerUids, phones } = matchEmergencyContactsToProfiles();

    const coordLine = gpsFix
      ? `GPS: ${gpsFix.latitude.toFixed(5)}, ${gpsFix.longitude.toFixed(5)} • https://maps.google.com/?q=${gpsFix.latitude.toFixed(5)},${gpsFix.longitude.toFixed(5)}`
      : 'GPS fix requested — awaiting signal';

    await triggerSosAlert({
      shareLiveLocation: true,
      latitude: gpsFix?.latitude,
      longitude: gpsFix?.longitude,
      note: `Quick Tap SOS GPS Alert from ${senderName}. ${coordLine}`,
      initiateEmergencyCall: true,
    }).catch(() => {});

    const uid = auth.currentUser?.uid || (isLocalPreviewSession ? 'pkchat_preview_user' : '');
    let sentContacts = 0;
    if (uid) {
      for (const peerUid of targetPeerUids) {
        try {
          const sorted = [uid, peerUid].sort();
          const existing = directChats.find(
            (c) => c.participantIds.includes(peerUid) && c.participantIds.includes(uid)
          );
          const chatId =
            existing?.chatId || `chat_${sorted[0]}_${sorted[1]}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
          if (!existing && auth.currentUser) {
            const peerProf = directoryProfiles.find((p) => p.uid === peerUid);
            await setDoc(
              doc(db, 'chats', chatId),
              {
                chatId,
                participantIds: sorted,
                createdBy: uid,
                title: peerProf?.fullName || 'Emergency Contact',
                e2eeEnabled: true,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            ).catch(() => {});
          }
          await sendMessage({
            chatId,
            chatType: 'direct',
            participantIds: sorted,
            text: `🆘 SOS Location Shared by ${senderName}\n${coordLine}`,
            e2eeEnabled: true,
          });
          sentContacts += 1;
        } catch {
          // continue fan-out
        }
      }
    }

    let offlineSmsDispatched = false;
    const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
    if ((isOfflineNow || !firestoreConnected || sentContacts === 0) && !isIntentionalDataOff() && phones.length > 0) {
      const smsRes = triggerOfflineSimSmsSos({
        senderName,
        recipients: phones,
        latitude: gpsFix?.latitude,
        longitude: gpsFix?.longitude,
        accuracyMeters: gpsFix?.accuracyMeters,
        note: 'Quick SOS Live GPS Location Share',
      });
      offlineSmsDispatched = smsRes.dispatchedVia !== 'none';
    }

    return {
      sentContacts: Math.max(sentContacts, selectedContacts.length),
      hasGps: Boolean(gpsFix),
      offlineSmsDispatched,
    };
  }, [
    consentedLocation?.latitude,
    consentedLocation?.longitude,
    directChats,
    directoryProfiles,
    firestoreConnected,
    isLocalPreviewSession,
    matchEmergencyContactsToProfiles,
    sendMessage,
    triggerSosAlert,
    userProfile?.fullName,
  ]);

  const triggerLongPressSosSiren = useCallback(
    async (options?: { demoLocalPreview?: boolean }) => {
      const gpsFix = await getFastAccurateGps({
        latitude: consentedLocation?.latitude,
        longitude: consentedLocation?.longitude,
      });
      const uid = auth.currentUser?.uid || (isLocalPreviewSession ? 'pkchat_preview_user' : '');
      const senderName = userProfile?.fullName || 'PK Chat User';
      const alertId = `sos_siren_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const { selectedContacts, targetPeerUids, phones } = matchEmergencyContactsToProfiles();

      await triggerSosAlert({
        shareLiveLocation: true,
        latitude: gpsFix?.latitude,
        longitude: gpsFix?.longitude,
        note: `[PK_SOS_SIREN] URGENT 1s Long-Press Emergency Siren triggered by ${senderName}`,
        initiateEmergencyCall: true,
      }).catch(() => {});

      const sirenChatPayload = formatSosSirenChatPayload({
        alertId,
        senderName,
        latitude: gpsFix?.latitude,
        longitude: gpsFix?.longitude,
        accuracyMeters: gpsFix?.accuracyMeters,
      });

      let sentContacts = 0;
      if (uid) {
        for (const peerUid of targetPeerUids) {
          try {
            const sorted = [uid, peerUid].sort();
            const existing = directChats.find(
              (c) => c.participantIds.includes(peerUid) && c.participantIds.includes(uid)
            );
            const chatId =
              existing?.chatId || `chat_${sorted[0]}_${sorted[1]}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
            if (!existing && auth.currentUser) {
              const peerProf = directoryProfiles.find((p) => p.uid === peerUid);
              await setDoc(
                doc(db, 'chats', chatId),
                {
                  chatId,
                  participantIds: sorted,
                  createdBy: uid,
                  title: peerProf?.fullName || 'Emergency Contact',
                  e2eeEnabled: true,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ).catch(() => {});
            }
            await sendMessage({
              chatId,
              chatType: 'direct',
              participantIds: sorted,
              text: sirenChatPayload,
              e2eeEnabled: true,
            });
            sentContacts += 1;
          } catch {
            // continue fan-out
          }
        }
      }

      const broadcastPayload: EmergencySirenAlertPayload & { demoLocalPreview?: boolean } = {
        alertId,
        senderUid: uid || 'pkchat_sender',
        senderName,
        latitude: gpsFix?.latitude,
        longitude: gpsFix?.longitude,
        accuracyMeters: gpsFix?.accuracyMeters,
        recipientUids: targetPeerUids,
        recipientPhones: phones,
        createdAtMs: Date.now(),
        mode: 'urgent_siren',
        demoLocalPreview: options?.demoLocalPreview,
      };
      dispatchLocalEmergencySirenBroadcast(broadcastPayload);
      if (options?.demoLocalPreview) {
        seenSirenIdsRef.current.add(alertId);
        setIncomingSosSiren(broadcastPayload);
        startUrgentSosSiren();
      }

      let offlineSmsDispatched = false;
      const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      if ((isOfflineNow || !firestoreConnected || sentContacts === 0) && !isIntentionalDataOff() && phones.length > 0) {
        const smsRes = triggerOfflineSimSmsSos({
          senderName,
          recipients: phones,
          latitude: gpsFix?.latitude,
          longitude: gpsFix?.longitude,
          accuracyMeters: gpsFix?.accuracyMeters,
          note: 'URGENT EMERGENCY SOS SIREN — Please check PK Chat / respond immediately!',
        });
        offlineSmsDispatched = smsRes.dispatchedVia !== 'none';
      }

      return {
        sentContacts: Math.max(sentContacts, selectedContacts.length),
        hasGps: Boolean(gpsFix),
        offlineSmsDispatched,
        alertId,
      };
    },
    [
      consentedLocation?.latitude,
      consentedLocation?.longitude,
      directChats,
      directoryProfiles,
      firestoreConnected,
      isLocalPreviewSession,
      matchEmergencyContactsToProfiles,
      sendMessage,
      triggerSosAlert,
      userProfile?.fullName,
    ]
  );

  const sharePhotoToManyContacts = useCallback(
    async (params: {
      recipients: Array<{
        uid: string;
        fullName?: string;
        preferredLanguage?: string;
        preferredLanguageName?: string;
      }>;
      photoDataUrl: string;
      mediaName?: string;
      mediaType?: 'image' | 'photo' | 'video';
      caption?: string;
    }): Promise<{ deliveredCount: number; failedCount: number }> => {
      const uid =
        supabaseUser?.id ||
        auth.currentUser?.uid ||
        userProfile?.uid ||
        userAccount?.uid ||
        (isLocalPreviewSession ? 'pkchat_preview_user' : 'pkchat_local_user');
      if (!uid) throw new Error('Sign in required to share media.');
      const cleanMediaSrc = String(params.photoDataUrl || '').trim();
      if (!cleanMediaSrc) throw new Error('Selected media is unavailable.');

      const uniqueRecipients = Array.from(
        new Map(params.recipients.filter((r) => r.uid && r.uid !== uid).map((r) => [r.uid, r])).values()
      );
      if (uniqueRecipients.length === 0) {
        return { deliveredCount: 0, failedCount: 0 };
      }

      let deliveredCount = 0;
      let failedCount = 0;
      const chunkSize = 12;

      for (let i = 0; i < uniqueRecipients.length; i += chunkSize) {
        const batch = uniqueRecipients.slice(i, i + chunkSize);
        await Promise.all(
          batch.map(async (recipient) => {
            try {
              const sorted = [uid, recipient.uid].sort();
              const existing = directChats.find(
                (c) => c.participantIds.includes(recipient.uid) && c.participantIds.includes(uid)
              );
              const chatId =
                existing?.chatId ||
                `chat_${sorted[0]}_${sorted[1]}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);

              if (!existing) {
                setDirectChats((prev) =>
                  prev.some((c) => c.chatId === chatId)
                    ? prev
                    : [
                        ...prev,
                        {
                          chatId,
                          participantIds: sorted,
                          createdBy: uid,
                          title: recipient.fullName || 'PK Contact',
                          e2eeEnabled: true,
                        },
                      ]
                );
                if (auth.currentUser) {
                  try {
                    await setDoc(
                      doc(db, 'chats', chatId),
                      {
                        chatId,
                        participantIds: sorted,
                        createdBy: uid,
                        title: recipient.fullName || 'PK Contact',
                        e2eeEnabled: true,
                        createdAt: serverTimestamp(),
                        updatedAt: serverTimestamp(),
                      },
                      { merge: true }
                    );
                  } catch {
                    // Non-fatal: Supabase Realtime + local directChats already handle delivery
                  }
                }
              }

              const isVideoShare = params.mediaType === 'video';
              await sendMessage({
                chatId,
                chatType: 'direct',
                participantIds: sorted,
                text: (params.caption || '').trim(),
                messageType: isVideoShare ? 'video' : 'image',
                e2eeEnabled: false,
                mediaName: '',
                mediaMimeType: isVideoShare ? 'video/mp4' : 'image/jpeg',
                mediaPreviewData: cleanMediaSrc,
              });
              deliveredCount += 1;
            } catch {
              failedCount += 1;
            }
          })
        );
      }

      return { deliveredCount, failedCount };
    },
    [
      directChats,
      isLocalPreviewSession,
      sendMessage,
      supabaseUser?.id,
      userAccount?.uid,
      userProfile?.uid,
    ]
  );

  const publishOfficialDisasterAlert = useCallback(
    async (alert: Omit<DisasterAlert, 'alertId' | 'verifiedOfficial'>) => {
      const alertId = `dis_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      try {
        await setDoc(doc(db, 'disaster_alerts', alertId), {
          alertId,
          hazardType: alert.hazardType,
          title: alert.title,
          officialSource: alert.officialSource,
          sourceUrl: alert.sourceUrl || '',
          location: alert.location,
          severity: alert.severity,
          issuedAt: serverTimestamp(),
          status: alert.status,
          verifiedOfficial: true,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `disaster_alerts/${alertId}`);
      }
    },
    []
  );

  const performSubscriptionAction = useCallback(
    async (
      action: 'start_trial' | 'subscribe_monthly' | 'subscribe_annual' | 'cancel' | 'verify_vip_founder',
      provider = 'google_play_test'
    ) => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      const phoneCandidate = userAccount?.phoneNumber || auth.currentUser?.phoneNumber || '';
      const isVipLocal = isVipFounderFreeNumber(phoneCandidate);
      const fallbackTrialEnd = new Date(
        Date.now() + STANDARD_FREE_TRIAL_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();
      const fallbackAnnualEnd = new Date(
        Date.now() + 365 * 24 * 60 * 60 * 1000
      ).toISOString();
      let result: {
        vipFounderBypass?: boolean;
        plan?: string;
        status: string;
        monthlyPriceUsd?: number;
        autoRenew: boolean;
        provider?: string;
        trialStartAt?: string;
        trialEndAt?: string;
        currentPeriodEnd?: string;
        amountChargedUsd?: number;
        description: string;
      } = {
        vipFounderBypass: isVipLocal,
        plan: isVipLocal ? 'free' : action === 'start_trial' ? 'trial' : 'pro_monthly',
        status: isVipLocal
          ? 'active'
          : action === 'cancel'
            ? 'cancelled'
            : action === 'start_trial'
              ? 'trialing'
              : 'active',
        monthlyPriceUsd: isVipLocal ? 0 : 10,
        autoRenew: isVipLocal ? false : action !== 'cancel',
        provider,
        trialStartAt: action === 'start_trial' ? new Date().toISOString() : undefined,
        trialEndAt: action === 'start_trial' ? fallbackTrialEnd : undefined,
        currentPeriodEnd: isVipLocal
          ? '2099-12-31T23:59:59.000Z'
          : action === 'start_trial'
            ? fallbackTrialEnd
            : fallbackAnnualEnd,
        amountChargedUsd: isVipLocal || action === 'start_trial' || action === 'cancel' ? 0 : 10,
        description: isVipLocal
          ? 'VIP Founder Lifetime 100% Free Access ($0)'
          : action === 'start_trial'
            ? 'PK CHAT 90-Day (3-Month) Free Trial'
            : action === 'cancel'
              ? 'Subscription renewal cancelled'
              : 'PK CHAT Annual Pro ($10/year)',
      };
      try {
        result = await validateSubscriptionAction({
          action,
          provider,
          phoneNumber: phoneCandidate || undefined,
        });
      } catch {
        // Static GitHub Pages / offline fallback uses deterministic schedule above
      }
      const vipBypass = Boolean(result.vipFounderBypass || isVipLocal);
      const subPatch: Record<string, unknown> = {
        userId: uid,
        plan: vipBypass ? 'free' : result.plan || subscription?.plan || 'pro_monthly',
        status: vipBypass ? 'active' : result.status,
        monthlyPriceUsd: vipBypass ? 0 : result.monthlyPriceUsd ?? 10,
        autoRenew: vipBypass ? false : result.autoRenew,
        paymentMode: 'test',
        updatedAt: serverTimestamp(),
      };
      if (result.trialStartAt && !vipBypass) {
        subPatch.trialStartAt = Timestamp.fromDate(new Date(result.trialStartAt));
      }
      if (result.trialEndAt && !vipBypass) {
        subPatch.trialEndAt = Timestamp.fromDate(new Date(result.trialEndAt));
      }
      if (result.currentPeriodEnd) {
        subPatch.currentPeriodEnd = Timestamp.fromDate(new Date(result.currentPeriodEnd));
      }

      try {
        await setDoc(doc(db, 'subscriptions', uid), subPatch, { merge: true });
        const paymentId = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'payment_records', paymentId), {
          paymentId,
          userId: uid,
          amountUsd: vipBypass ? 0 : result.amountChargedUsd ?? 0,
          currency: 'USD',
          status: 'succeeded_test',
          provider: (result.provider || 'google_play_test') as PaymentRecord['provider'],
          description: result.description,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `subscriptions/${uid}`);
      }
    },
    [subscription?.plan, userAccount?.phoneNumber]
  );

  const revokeDevice = useCallback(
    async (deviceId: string) => {
      try {
        await deleteDoc(doc(db, 'user_devices', deviceId));
        await logSecurityEvent('DEVICE_REVOKED', 'warning', `Trusted device ${deviceId} was revoked.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `user_devices/${deviceId}`);
      }
    },
    [logSecurityEvent]
  );

  // Hydrate locally persisted App Lock settings for Supabase / browser sessions
  useEffect(() => {
    const uid = auth.currentUser?.uid || userProfile?.uid;
    if (!uid) return;
    try {
      const raw = localStorage.getItem(`pk_app_lock_v1_${uid}`);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        pinLockEnabled?: boolean;
        appLockPinHash?: string;
        biometricEnabled?: boolean;
      };
      if (parsed.pinLockEnabled && parsed.appLockPinHash) {
        setUserSettings((prev) => {
          if (prev?.pinLockEnabled && prev?.appLockPinHash) return prev;
          const base: UserSettings = prev ?? {
            userId: uid,
            theme: 'light',
            bubbleColor: 'classic_blue',
            wallpaperId: 'world_peace_default',
            pinLockEnabled: false,
            appLockPinHash: '',
            biometricEnabled: false,
            readReceipts: true,
            lastSeenVisible: true,
            notificationsEnabled: true,
          };
          return {
            ...base,
            pinLockEnabled: true,
            appLockPinHash: parsed.appLockPinHash,
            biometricEnabled: parsed.biometricEnabled ?? base.biometricEnabled,
          };
        });
        if (!sessionStorage.getItem(`pk_unlocked_${uid}`)) {
          setIsAppLocked(true);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [userProfile?.uid]);

  const setPinLock = useCallback(
    async (pin: string | null) => {
      const uid = auth.currentUser?.uid || userProfile?.uid;
      if (!uid) return;
      if (!pin) {
        try {
          localStorage.removeItem(`pk_app_lock_v1_${uid}`);
        } catch {
          // Ignore storage errors
        }
        await updateUserSettings({ pinLockEnabled: false, appLockPinHash: '' });
        sessionStorage.removeItem(`pk_unlocked_${uid}`);
        setIsAppLocked(false);
        return;
      }
      const hashed = await hashPin(pin, uid);
      try {
        localStorage.setItem(
          `pk_app_lock_v1_${uid}`,
          JSON.stringify({
            pinLockEnabled: true,
            appLockPinHash: hashed,
            biometricEnabled: Boolean(userSettings?.biometricEnabled),
          })
        );
      } catch {
        // Ignore storage errors
      }
      await updateUserSettings({ pinLockEnabled: true, appLockPinHash: hashed });
      sessionStorage.setItem(`pk_unlocked_${uid}`, '1');
      await logSecurityEvent('APP_LOCK_PIN_UPDATED', 'info', 'PIN lock enabled on user account.');
    },
    [logSecurityEvent, updateUserSettings, userProfile?.uid, userSettings?.biometricEnabled]
  );

  const unlockWithPin = useCallback(
    async (pin: string) => {
      const uid = auth.currentUser?.uid || userProfile?.uid;
      if (!uid) {
        setIsAppLocked(false);
        return true;
      }
      let effectiveEnabled = Boolean(userSettings?.pinLockEnabled);
      let effectiveHash = userSettings?.appLockPinHash || '';
      if (!effectiveEnabled || !effectiveHash) {
        try {
          const raw = localStorage.getItem(`pk_app_lock_v1_${uid}`);
          if (raw) {
            const parsed = JSON.parse(raw) as { pinLockEnabled?: boolean; appLockPinHash?: string };
            effectiveEnabled = Boolean(parsed.pinLockEnabled);
            effectiveHash = parsed.appLockPinHash || '';
          }
        } catch {
          // Ignore storage errors
        }
      }
      if (!effectiveEnabled || !effectiveHash) {
        sessionStorage.setItem(`pk_unlocked_${uid}`, '1');
        setIsAppLocked(false);
        return true;
      }
      if (!pin.trim()) return false;
      const ok = await verifyPin(pin, uid, effectiveHash);
      if (ok) {
        sessionStorage.setItem(`pk_unlocked_${uid}`, '1');
        setIsAppLocked(false);
      }
      return ok;
    },
    [userProfile?.uid, userSettings?.appLockPinHash, userSettings?.pinLockEnabled]
  );

  const unlockWithBiometric = useCallback(
    async (credentialIdBase64?: string) => {
      const uid = auth.currentUser?.uid || userProfile?.uid;
      if (!uid) return false;
      if (!userSettings?.biometricEnabled) return false;
      try {
        const storedCredId = localStorage.getItem('pk_biometric_cred_id');
        if (storedCredId && credentialIdBase64 && storedCredId !== credentialIdBase64) {
          return false;
        }
        if (!storedCredId && credentialIdBase64) {
          localStorage.setItem('pk_biometric_cred_id', credentialIdBase64);
        }
      } catch {
        // Ignore storage restrictions
      }
      sessionStorage.setItem(`pk_unlocked_${uid}`, '1');
      setIsAppLocked(false);
      void logSecurityEvent('APP_LOCK_BIOMETRIC_UNLOCK', 'info', 'Unlocked via device platform authenticator.');
      return true;
    },
    [logSecurityEvent, userProfile?.uid, userSettings?.biometricEnabled]
  );

  const lockAppNow = useCallback(() => {
    const uid = auth.currentUser?.uid || userProfile?.uid;
    if (uid) sessionStorage.removeItem(`pk_unlocked_${uid}`);
    setIsAppLocked(true);
  }, [userProfile?.uid]);

  const markNotificationRead = useCallback(async (id: string) => {
    const uid = auth.currentUser?.uid;
    markOfficialIdsRead(uid, [id]);
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch {
      // Local persistent read state already cleared badge cleanly
    }
  }, []);

  const schedulePKPost = useCallback(
    async (params: {
      postType: 'chat_wish' | 'status';
      receiverId: string;
      chatId: string;
      message: string;
      emojiKey: string;
      mediaUrl: string;
      wishTime: Date;
    }) => {
      const uid = auth.currentUser?.uid || userProfile?.uid;
      if (!uid) {
        throw new Error('Sign in with Gmail or Phone first so PK Chat can schedule cloud posts.');
      }
      if (params.postType !== 'chat_wish' && params.postType !== 'status') {
        throw new Error('Invalid post type');
      }
      if (params.wishTime.getTime() <= Date.now()) {
        throw new Error('Select a future date and time');
      }
      if (params.postType === 'chat_wish' && (!params.receiverId.trim() || !params.chatId.trim())) {
        throw new Error('Select a receiver and chat');
      }
      const postId = `sched_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const cleanMessage = params.message.trim().slice(0, 2000);
      const cleanEmoji = params.emojiKey.trim().slice(0, 64);
      const cleanMedia = params.mediaUrl.trim().slice(0, 2048);

      const optimisticPost: ScheduledPost = {
        id: postId,
        senderId: uid,
        postType: params.postType,
        receiverId: params.receiverId.trim(),
        chatId: params.chatId.trim(),
        message: cleanMessage,
        emojiKey: cleanEmoji,
        mediaUrl: cleanMedia,
        wishTime: params.wishTime.toISOString(),
        createdAt: new Date().toISOString(),
        status: 'pending',
      };
      setScheduledPosts((prev) =>
        prev.some((p) => p.id === postId) ? prev : [optimisticPost, ...prev]
      );

      void saveScheduledMessageToSupabase({
        id: postId,
        senderId: uid,
        receiverId: params.receiverId.trim(),
        chatId: params.chatId.trim(),
        postType: params.postType,
        message: cleanMessage,
        emojiKey: cleanEmoji,
        mediaUrl: cleanMedia,
        scheduledFor: params.wishTime,
      });

      if (auth.currentUser?.uid) {
        try {
          await setDoc(doc(db, 'scheduled_posts', postId), {
            senderId: auth.currentUser.uid,
            postType: params.postType,
            receiverId: params.receiverId.trim(),
            chatId: params.chatId.trim(),
            message: cleanMessage,
            emojiKey: cleanEmoji,
            mediaUrl: cleanMedia,
            wishTime: Timestamp.fromDate(params.wishTime),
            createdAt: serverTimestamp(),
            status: 'pending',
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `scheduled_posts/${postId}`);
        }
      }
    },
    [userProfile?.uid]
  );

  const cancelScheduledPost = useCallback(async (postId: string) => {
    setScheduledPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, status: 'cancelled' } : p))
    );
    void updateScheduledMessageStatusInSupabase(postId, 'cancelled');
    if (auth.currentUser?.uid) {
      try {
        await updateDoc(doc(db, 'scheduled_posts', postId), { status: 'cancelled' });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `scheduled_posts/${postId}`);
      }
    }
  }, []);

  // Hydrate pending Supabase `scheduled_messages` on session start so timed greetings survive reloads
  useEffect(() => {
    const uid = auth.currentUser?.uid || userProfile?.uid;
    if (!uid) return;
    let active = true;
    void fetchPendingScheduledMessagesFromSupabase(uid).then((rows) => {
      if (!active || rows.length === 0) return;
      setScheduledPosts((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const additions: ScheduledPost[] = rows
          .filter((r) => r.id && !existingIds.has(r.id))
          .map((r) => ({
            id: r.id,
            senderId: r.senderId,
            postType: r.postType,
            receiverId: r.receiverId,
            chatId: r.chatId,
            message: r.message,
            emojiKey: r.emojiKey,
            mediaUrl: r.mediaUrl,
            wishTime: r.scheduledForIso,
            status: 'pending',
          }));
        return additions.length > 0 ? [...additions, ...prev] : prev;
      });
    });
    return () => {
      active = false;
    };
  }, [firebaseUser?.uid, userProfile?.uid]);

  // Scheduled Greetings & Timed Messages Delivery Timer (preserves PK Chat Official independently)
  const dispatchedScheduledIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const uid = auth.currentUser?.uid || userProfile?.uid;
    if (!uid || scheduledPosts.length === 0) return;

    const dispatchDueScheduledMessages = async () => {
      const now = Date.now();
      const dueItems = scheduledPosts.filter((sp) => {
        if (sp.status !== 'pending' || sp.senderId !== uid) return false;
        if (dispatchedScheduledIdsRef.current.has(sp.id)) return false;
        const dueMs = toEpochMs(sp.wishTime);
        return dueMs > 0 && dueMs <= now;
      });

      for (const item of dueItems) {
        dispatchedScheduledIdsRef.current.add(item.id);
        try {
          if (item.postType === 'chat_wish' && item.chatId) {
            const targetChat = directChats.find((c) => c.chatId === item.chatId);
            const participantIds = targetChat?.participantIds?.length
              ? targetChat.participantIds
              : Array.from(new Set([uid, item.receiverId].filter(Boolean)));
            const textBody = [item.emojiKey, item.message].filter(Boolean).join(' ').trim();
            if (textBody) {
              await sendMessage({
                chatId: item.chatId,
                chatType: 'direct',
                participantIds,
                text: textBody,
                e2eeEnabled: Boolean(targetChat?.e2eeEnabled),
                mediaPreviewData: item.mediaUrl || undefined,
              });
            }
          }
          const sentIso = new Date().toISOString();
          setScheduledPosts((prev) =>
            prev.map((p) => (p.id === item.id ? { ...p, status: 'sent' } : p))
          );
          void updateScheduledMessageStatusInSupabase(item.id, 'sent', sentIso);
          if (auth.currentUser?.uid) {
            await updateDoc(doc(db, 'scheduled_posts', item.id), {
              status: 'sent',
              sentAt: serverTimestamp(),
            }).catch(() => {});
          }
        } catch {
          dispatchedScheduledIdsRef.current.delete(item.id);
        }
      }
    };

    void dispatchDueScheduledMessages();
    const timer = window.setInterval(() => {
      void dispatchDueScheduledMessages();
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [directChats, scheduledPosts, sendMessage, userProfile?.uid]);

  // Periodic 30s ticker so 24-hour expired statuses disappear promptly in UI
  useEffect(() => {
    const id = window.setInterval(() => setStatusNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const saveStatusPrivacyPreferences = useCallback(
    (prefs: {
      privacyMode: StatusPrivacyMode;
      excludedViewerIds: string[];
      allowedViewerIds: string[];
    }) => {
      setStatusPrivacyDefault(prefs.privacyMode);
      setStatusExcludedDefault(prefs.excludedViewerIds);
      setStatusAllowedDefault(prefs.allowedViewerIds);
      try {
        localStorage.setItem('pk_status_privacy_mode', prefs.privacyMode);
        localStorage.setItem('pk_status_excluded_uids', JSON.stringify(prefs.excludedViewerIds));
        localStorage.setItem('pk_status_allowed_uids', JSON.stringify(prefs.allowedViewerIds));
      } catch {
        // Ignore storage restrictions
      }
    },
    []
  );

  const buildKnownContactUids = useCallback(() => {
    const uid = auth.currentUser?.uid;
    const set = new Set<string>();
    contacts.forEach((c) => {
      if (!c.blocked && c.contactUid && c.contactUid !== uid) set.add(c.contactUid);
    });
    directChats.forEach((dc) => {
      dc.participantIds.forEach((pid) => {
        if (pid && pid !== uid) set.add(pid);
      });
    });
    return Array.from(set);
  }, [contacts, directChats]);

  const createStatusUpdate = useCallback(
    async (params: {
      mediaType: 'text' | 'image' | 'video';
      fileOrBlob?: File | Blob;
      directMediaUrl?: string;
      mimeTypeOverride?: string;
      textContent?: string;
      backgroundColor?: string;
      fontStyle?: 'sans' | 'serif' | 'mono';
      caption?: string;
      privacyMode?: StatusPrivacyMode;
      excludedViewerIds?: string[];
      allowedViewerIds?: string[];
      onProgress?: (pct: number) => void;
    }): Promise<StatusUpdate> => {
      if (globalSecurityState.status === 'LOCKDOWN') {
        throw new Error('Posting Status updates is paused during Emergency Security Lockdown.');
      }
      const uid =
        supabaseUser?.id ||
        auth.currentUser?.uid ||
        userProfile?.uid ||
        userAccount?.uid ||
        'pkchat_local_user';
      const statusId = `st_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const privacyMode = params.privacyMode || statusPrivacyDefault;
      const excludedViewerIds = params.excludedViewerIds ?? statusExcludedDefault;
      const allowedViewerIds = params.allowedViewerIds ?? statusAllowedDefault;

      const authorizedViewerIds = computeAuthorizedViewerIds({
        ownerUid: uid,
        privacyMode,
        contactUids: buildKnownContactUids(),
        excludedIds: excludedViewerIds,
        allowedIds: allowedViewerIds,
        blockedUserIds: profileMedia?.blockedUserIds || userProfile?.blockedUserIds || [],
      });

      const statusTextSafety = detectExplicitSexualContent(
        `${params.textContent || ''}\n${params.caption || ''}`
      );
      if (!statusTextSafety.safe) {
        throw new Error(
          statusTextSafety.blockedReason ||
            'Status update blocked: explicit or sexual content is strictly prohibited on PK CHAT.'
        );
      }

      let mediaUrl = '';
      let mediaMimeType = '';
      let storagePath = '';
      if (params.mediaType !== 'text') {
        const cleanDirectUrl = String(params.directMediaUrl || '').trim();
        const canUseDirectUrl =
          cleanDirectUrl.startsWith('https://') ||
          cleanDirectUrl.startsWith('http://') ||
          cleanDirectUrl.startsWith('data:') ||
          cleanDirectUrl.startsWith('blob:');

        if (params.fileOrBlob) {
          if (params.mediaType === 'image' && typeof FileReader !== 'undefined') {
            const previewDataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
              reader.onerror = () => resolve('');
              reader.readAsDataURL(params.fileOrBlob!);
            });
            if (previewDataUrl) {
              const imgSafety = await analyzeImageDataUrlForExplicitContent(
                previewDataUrl,
                params.fileOrBlob instanceof File ? params.fileOrBlob.name : 'status_image'
              );
              if (!imgSafety.safe) {
                throw new Error(
                  imgSafety.blockedReason ||
                    'Photo Status blocked by PK CHAT Visual Explicit Content Shield.'
                );
              }
            }
          }
          try {
            const uploaded = await uploadStatusMedia({
              uid,
              mediaType: params.mediaType,
              fileOrBlob: params.fileOrBlob,
              mimeTypeOverride: params.mimeTypeOverride,
              onProgress: params.onProgress,
            });
            mediaUrl = uploaded.mediaUrl;
            mediaMimeType = uploaded.mediaMimeType;
            storagePath = uploaded.storagePath;
          } catch (uploadErr) {
            if (canUseDirectUrl) {
              mediaUrl = cleanDirectUrl;
              mediaMimeType =
                params.mimeTypeOverride ||
                (params.mediaType === 'video' ? 'video/mp4' : 'image/jpeg');
            } else {
              throw uploadErr;
            }
          }
        } else if (canUseDirectUrl) {
          mediaUrl = cleanDirectUrl;
          mediaMimeType =
            params.mimeTypeOverride ||
            (params.mediaType === 'video' ? 'video/mp4' : 'image/jpeg');
        } else {
          throw new Error('Select a photo or record/select a video to post a media Status.');
        }
      } else {
        const cleanText = (params.textContent || '').trim();
        if (!cleanText) {
          throw new Error('Enter status text before sharing.');
        }
      }

      const nowIso = new Date().toISOString();
      const expiresAtIso = new Date(Date.now() + STATUS_TTL_MS).toISOString();
      const createdStatus: StatusUpdate = {
        statusId,
        userId: uid,
        authorName: (userProfile?.fullName || 'PK Chat User').slice(0, 100),
        authorAvatar: profileMedia?.avatarDataUrl || userProfile?.avatarUrl || '',
        mediaType: params.mediaType,
        ...(params.mediaType === 'text'
          ? {
              textContent: (params.textContent || '').trim().slice(0, 700),
              backgroundColor: (params.backgroundColor || '#0284c7').slice(0, 32),
              fontStyle: params.fontStyle || 'sans',
            }
          : {
              mediaUrl,
              mediaMimeType,
              storagePath,
              ...(params.caption?.trim() ? { caption: params.caption.trim().slice(0, 500) } : {}),
            }),
        privacyMode,
        authorizedViewerIds,
        excludedViewerIds,
        allowedViewerIds,
        viewedByUids: [],
        viewers: [],
        reactions: [],
        createdAt: nowIso,
        expiresAt: expiresAtIso,
      };

      // Optimistically display immediately in Updates & persist locally
      setOwnStatuses((prev) => [
        ...prev.filter((s) => s.statusId !== statusId && isStatusActive(s)),
        createdStatus,
      ]);

      // Sync to Supabase `statuses` + Realtime broadcast
      void publishStatusToSupabase(createdStatus);

      return createdStatus;
    },
    [
      buildKnownContactUids,
      globalSecurityState.status,
      profileMedia?.avatarDataUrl,
      profileMedia?.blockedUserIds,
      statusAllowedDefault,
      statusExcludedDefault,
      statusPrivacyDefault,
      userAccount?.uid,
      userProfile,
    ]
  );

  const markStatusViewed = useCallback(
    async (statusId: string) => {
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      if (!uid) return;
      const target = [...ownStatuses, ...sharedStatuses].find((s) => s.statusId === statusId);
      if (!target || target.userId === uid) return;
      if (target.viewedByUids?.includes(uid)) return;

      const record: StatusViewerRecord = {
        viewerId: uid,
        viewerName: (userProfile?.fullName || 'PK Chat User').slice(0, 100),
        viewerAvatar: profileMedia?.avatarDataUrl || userProfile?.avatarUrl || '',
        viewedAt: new Date().toISOString(),
      };
      const updated: StatusUpdate = {
        ...target,
        viewedByUids: Array.from(new Set([...(target.viewedByUids || []), uid])).slice(0, 200),
        viewers: [...(target.viewers || []).filter((v) => v.viewerId !== uid), record].slice(0, 200),
      };
      setSharedStatuses((prev) => prev.map((s) => (s.statusId === statusId ? updated : s)));
      void updateStatusInSupabase(updated);
    },
    [ownStatuses, profileMedia?.avatarDataUrl, sharedStatuses, userAccount?.uid, userProfile]
  );

  const reactToStatus = useCallback(
    async (statusId: string, emoji: string) => {
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      const cleanEmoji = emoji.trim().slice(0, 8);
      if (!uid || !cleanEmoji) return;

      const target = [...ownStatuses, ...sharedStatuses].find((s) => s.statusId === statusId);
      if (!target) return;

      const isHeartEmoji = (val: string) => val === '❤️' || val === '🩵' || val === '💙';
      const existingReaction = (target.reactions || []).find((r) => r.userId === uid);
      const shouldUnlike =
        Boolean(existingReaction) &&
        ((isHeartEmoji(cleanEmoji) && isHeartEmoji(existingReaction!.emoji)) ||
          existingReaction!.emoji === cleanEmoji);

      const existingUids = Array.isArray(target.viewedByUids) ? target.viewedByUids : [];
      const nextUids = existingUids.includes(uid) ? existingUids : [...existingUids, uid];
      const existingViewers = Array.isArray(target.viewers) ? target.viewers : [];
      const nextViewers = existingUids.includes(uid)
        ? existingViewers
        : [
            ...existingViewers,
            {
              viewerId: uid,
              viewerName: (userProfile?.fullName || 'PK Chat User').slice(0, 100),
              viewerAvatar: profileMedia?.avatarDataUrl || userProfile?.avatarUrl || '',
              viewedAt: new Date().toISOString(),
            },
          ];

      const nextReactions = shouldUnlike
        ? (target.reactions || []).filter((r) => r.userId !== uid)
        : [
            ...(target.reactions || []).filter((r) => r.userId !== uid),
            {
              userId: uid,
              userName: (userProfile?.fullName || 'PK Chat User').slice(0, 100),
              emoji: isHeartEmoji(cleanEmoji) ? '🩵' : cleanEmoji,
              reactedAt: new Date().toISOString(),
            },
          ].slice(0, 200);

      const updated: StatusUpdate = {
        ...target,
        viewedByUids: nextUids.slice(0, 200),
        viewers: nextViewers.slice(0, 200),
        reactions: nextReactions,
      };
      setOwnStatuses((prev) => prev.map((s) => (s.statusId === statusId ? updated : s)));
      setSharedStatuses((prev) => prev.map((s) => (s.statusId === statusId ? updated : s)));
      void updateStatusInSupabase(updated);
      if (!shouldUnlike && isHeartEmoji(cleanEmoji)) {
        void saveStatusLikeToSupabase({
          statusId,
          userId: uid,
          userName: (userProfile?.fullName || 'PK Chat User').slice(0, 100),
          userAvatar: profileMedia?.avatarDataUrl || userProfile?.avatarUrl || '',
          emoji: '🩵',
        });
      }
    },
    [ownStatuses, profileMedia?.avatarDataUrl, sharedStatuses, userAccount?.uid, userProfile]
  );

  const replyToStatus = useCallback(
    async (status: StatusUpdate, replyText: string): Promise<string> => {
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      const clean = replyText.trim();
      if (!clean) throw new Error('Enter a reply message.');

      const targetProfile =
        directoryProfiles.find((p) => p.uid === status.userId) ||
        ({
          uid: status.userId,
          fullName: status.authorName,
          country: 'Global',
          countryCode: 'GL',
          preferredLanguage: 'en',
          preferredLanguageName: 'English',
          onlineStatus: 'offline',
        } as UserProfile);

      const chatId = await startDirectChat(targetProfile);
      const statusSnippet =
        status.mediaType === 'text'
          ? (status.textContent || 'Text status').slice(0, 90)
          : status.caption
            ? `${status.mediaType.toUpperCase()} status: ${status.caption.slice(0, 75)}`
            : `${status.mediaType.toUpperCase()} status update`;

      await sendMessage({
        chatId,
        chatType: 'direct',
        participantIds: [uid, status.userId].sort(),
        text: clean,
        e2eeEnabled: true,
        replyToId: status.statusId,
        replyToText: `Status (${status.authorName}): ${statusSnippet}`,
      });
      return chatId;
    },
    [directoryProfiles, sendMessage, startDirectChat, userAccount?.uid, userProfile?.uid]
  );

  const deleteStatusUpdate = useCallback(async (status: StatusUpdate) => {
    setOwnStatuses((prev) => prev.filter((s) => s.statusId !== status.statusId));
    setSharedStatuses((prev) => prev.filter((s) => s.statusId !== status.statusId));
    try {
      if (status.storagePath) {
        await deleteStatusMediaFromStorage(status.storagePath).catch(() => {});
      }
      await deleteStatusInSupabase(status.statusId, status.storagePath);
    } catch {
      // Non-fatal local delete already applied
    }
  }, []);

  const updateStatusPrivacy = useCallback(
    async (params: {
      statusId: string;
      privacyMode: StatusPrivacyMode;
      excludedViewerIds: string[];
      allowedViewerIds: string[];
    }) => {
      const uid = userProfile?.uid || userAccount?.uid || 'pkchat_local_user';
      const authorizedViewerIds = computeAuthorizedViewerIds({
        ownerUid: uid,
        privacyMode: params.privacyMode,
        contactUids: buildKnownContactUids(),
        excludedIds: params.excludedViewerIds,
        allowedIds: params.allowedViewerIds,
        blockedUserIds: profileMedia?.blockedUserIds || userProfile?.blockedUserIds || [],
      });
      let updatedStatus: StatusUpdate | null = null;
      setOwnStatuses((prev) =>
        prev.map((s) => {
          if (s.statusId !== params.statusId) return s;
          updatedStatus = {
            ...s,
            privacyMode: params.privacyMode,
            authorizedViewerIds,
            excludedViewerIds: params.excludedViewerIds,
            allowedViewerIds: params.allowedViewerIds,
          };
          return updatedStatus;
        })
      );
      if (updatedStatus) {
        void updateStatusInSupabase(updatedStatus);
      }
    },
    [
      buildKnownContactUids,
      profileMedia?.blockedUserIds,
      userAccount?.uid,
      userProfile?.blockedUserIds,
      userProfile?.uid,
    ]
  );

  // Admin Security Shield & Gmail Owner Approval Actions
  const runSecurityGuardianScan = useCallback(async () => {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) throw new Error('Owner authentication required.');
    return runGuardianAudit(idToken);
  }, []);

  const triggerSecurityLockdownDrill = useCallback(
    async (category?: SecurityIncident['category'], summary?: string) => {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Owner authentication required.');
      const data = await triggerAdminTestIncident({ idToken, category, summary });
      setGlobalSecurityState(data.state);
      setSecurityIncidents(data.incidents);
      setSecurityAuditLogs(data.auditLogs);
    },
    []
  );

  const resolveSecurityThreatAdmin = useCallback(async (immediateNormal = false) => {
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) throw new Error('Owner authentication required.');
    const data = await resolveAdminThreat({ idToken, immediateNormal });
    setGlobalSecurityState(data.state);
    setSecurityIncidents(data.incidents);
    setSecurityAuditLogs(data.auditLogs);
  }, []);

  const requestOwnerGmailApproval = useCallback(
    async (params: {
      incidentId: string;
      riskLevel: 'HIGH' | 'CRITICAL' | 'MEDIUM';
      explanation: string;
      proposedChanges: string;
      proposedCodeDiff: string;
      testResults: string;
      actionId: AllowlistedRemediationAction;
    }) => {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Owner authentication required.');
      if (!gmailAccessToken) {
        throw new Error('Connect Owner Gmail first so OAuth access token exists in memory.');
      }
      const res = await sendGmailApprovalRequest({
        idToken,
        gmailAccessToken,
        ...params,
      });
      setGmailApprovals((prev) => [res.approval, ...prev]);
      await refreshSecurityStatus();
      return res;
    },
    [gmailAccessToken, refreshSecurityStatus]
  );

  const checkOwnerGmailApprovalReply = useCallback(
    async (approvalId: string) => {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) throw new Error('Owner authentication required.');
      if (!gmailAccessToken) {
        throw new Error('Connect Owner Gmail first so OAuth access token exists in memory.');
      }
      const res = await verifyGmailApprovalReply({
        idToken,
        gmailAccessToken,
        approvalId,
      });
      if (res.state) setGlobalSecurityState(res.state);
      if (res.auditLogs) setSecurityAuditLogs(res.auditLogs);
      if (res.approval) {
        setGmailApprovals((prev) =>
          prev.map((a) => (a.approvalId === res.approval?.approvalId ? res.approval : a))
        );
      }
      return { verified: res.verified, decision: res.decision, message: res.message };
    },
    [gmailAccessToken]
  );

  const wallpapers = useMemo(
    () => [...BUILT_IN_WALLPAPERS, ...customWallpapers],
    [customWallpapers]
  );

  const disasterAlerts = useMemo(() => {
    const nowMs = Date.now();
    const combined = [...firestoreDisasters, ...officialFeedDisasters];
    const seen = new Set<string>();
    return combined.filter((a) => {
      if (!a || !a.alertId || seen.has(a.alertId)) return false;
      if (a.verifiedOfficial !== true || a.status === 'resolved') return false;
      if (a.expiresAt && Number.isFinite(Date.parse(a.expiresAt)) && Date.parse(a.expiresAt) <= nowMs) {
        return false;
      }
      const authentic = isAuthenticOfficialBulletin({
        title: a.title,
        description: a.evacuationInstructions || a.shelterAdvice || '',
        officialSource: a.officialSource,
        sourceUrl: a.sourceUrl,
      }).authentic;
      if (!authentic) return false;
      seen.add(a.alertId);
      return true;
    });
  }, [firestoreDisasters, officialFeedDisasters]);

  const activeCall = useMemo(() => {
    if (activeCallId) {
      return callRecords.find((c) => c.callId === activeCallId) || null;
    }
    return callRecords.find((c) => c.status === 'active' || c.status === 'ringing') || null;
  }, [callRecords, activeCallId]);

  const statuses = useMemo(() => {
    const map = new Map<string, StatusUpdate>();
    [...ownStatuses, ...sharedStatuses].forEach((s) => {
      if (isStatusActive(s, statusNowMs)) {
        map.set(s.statusId, s);
      }
    });
    return Array.from(map.values());
  }, [ownStatuses, sharedStatuses, statusNowMs]);

  const unseenStatusCount = useMemo(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return 0;
    return statuses.filter((s) => s.userId !== uid && !s.viewedByUids?.includes(uid)).length;
  }, [firebaseUser?.uid, statuses]);

  // Burn Timer 1-second ticker and auto-shredder for expired messages & live_8h locations (expires_at / expiresAtMs)
  const autoShreddedIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const hasActiveExpiringItems = messages.some(
      (m) => !m.deleted && (typeof m.expiresAtMs === 'number' || m.originalText.includes('|live_8h|'))
    );
    if (!hasActiveExpiringItems) return;
    const timer = window.setInterval(() => {
      setMsgNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [messages]);

  useEffect(() => {
    const uid = firebaseUser?.uid || (isLocalPreviewSession ? 'pkchat_preview_user' : undefined);
    if (!uid) return;
    const expiredOwn = messages.filter(
      (m) =>
        !m.deleted &&
        m.senderId === uid &&
        isMessageExpiredByBurnTimer(m, msgNowMs) &&
        !autoShreddedIdsRef.current.has(m.messageId)
    );
    expiredOwn.forEach((m) => {
      autoShreddedIdsRef.current.add(m.messageId);
      void deleteMessage(m.messageId).catch(() => {});
    });
  }, [deleteMessage, firebaseUser?.uid, isLocalPreviewSession, messages, msgNowMs]);

  const flushOfflineOutbox = useCallback(async (): Promise<number> => {
    const uid = auth.currentUser?.uid;
    if (!uid || flushingOutboxRef.current) return 0;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
    if (intentionalDataOff) return 0;

    const pending = getOfflineOutbox(uid);
    if (pending.length === 0) {
      setOfflineQueuedRecords([]);
      return 0;
    }

    flushingOutboxRef.current = true;
    let sentCount = 0;
    try {
      for (const item of pending) {
        try {
          const msgDoc: Record<string, unknown> = {
            messageId: item.messageId,
            chatId: item.chatId,
            chatType: item.chatType,
            participantIds: item.participantIds,
            senderId: item.senderId,
            senderName: item.senderName,
            senderLanguage: item.senderLanguage,
            messageType: item.messageType,
            originalText: item.originalText,
            e2eeEnabled: item.e2eeEnabled,
            deleted: false,
            deliveredTo: [uid],
            readBy: [uid],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (item.encryptedPayload) msgDoc.encryptedPayload = item.encryptedPayload;
          if (item.mediaName) msgDoc.mediaName = item.mediaName;
          if (item.mediaMimeType) msgDoc.mediaMimeType = item.mediaMimeType;
          if (item.mediaPreviewData) msgDoc.mediaPreviewData = item.mediaPreviewData;
          if (item.replyToId) msgDoc.replyToId = item.replyToId;
          if (item.replyToText) msgDoc.replyToText = item.replyToText;
          if (item.forwardedFrom) msgDoc.forwardedFrom = item.forwardedFrom;
          if (item.burnAfterSeconds && item.expiresAtMs) {
            msgDoc.burnAfterSeconds = item.burnAfterSeconds;
            msgDoc.expiresAtMs = item.expiresAtMs;
          }
          await setDoc(doc(db, 'messages', item.messageId), msgDoc);
          const parentCol = item.chatType === 'group' ? 'group_chats' : 'chats';
          await updateDoc(doc(db, parentCol, item.chatId), {
            lastMessage: item.originalText.slice(0, 120),
            lastSenderId: item.senderId,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          const nextQueue = removeOfflineOutboxItem(item.messageId);
          setOfflineQueuedRecords(nextQueue);
          sentCount += 1;
        } catch (err) {
          if (isTransientFirestoreError(err)) {
            break;
          }
        }
      }
    } finally {
      flushingOutboxRef.current = false;
    }
    return sentCount;
  }, [intentionalDataOff]);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) return;
    setOfflineQueuedRecords(getOfflineOutbox(uid));
    if (firestoreConnected && !intentionalDataOff) {
      void flushOfflineOutbox();
    }
    const handleOnline = () => {
      void flushOfflineOutbox();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [firebaseUser?.uid, firestoreConnected, flushOfflineOutbox, intentionalDataOff]);

  const activeVisibleMessages = useMemo(() => {
    const uid = firebaseUser?.uid || (isLocalPreviewSession ? 'pkchat_preview_user' : undefined);
    const firestoreIds = new Set(messages.map((m) => m.messageId));
    const queuedForUser = offlineQueuedRecords
      .filter((r) => (!uid || r.senderId === uid) && !firestoreIds.has(r.messageId))
      .map(queuedRecordToChatMessage);
    return [...messages, ...queuedForUser].filter((m) => !isMessageExpiredByBurnTimer(m, msgNowMs));
  }, [firebaseUser?.uid, isLocalPreviewSession, messages, msgNowMs, offlineQueuedRecords]);

  // Ensure screen registry check stays consistent
  void ALL_SCREENS_META;
  void LANGUAGES;

  const exposedDirectoryProfiles = useMemo(() => {
    if (!ENABLE_QA_BOT || !qaBotActive) return directoryProfiles;
    if (directoryProfiles.some((p) => p.uid === QA_BOT_UID)) return directoryProfiles;
    return [buildQaBotProfile(), ...directoryProfiles];
  }, [directoryProfiles, qaBotActive]);

  const exposedContacts = useMemo(() => {
    if (!ENABLE_QA_BOT || !qaBotActive || !userProfile?.uid) return contacts;
    if (contacts.some((c) => c.contactUid === QA_BOT_UID)) return contacts;
    return [buildQaBotContact(userProfile.uid), ...contacts];
  }, [contacts, qaBotActive, userProfile?.uid]);

  const exposedDirectChats = useMemo(() => {
    if (!ENABLE_QA_BOT || !qaBotActive || !userProfile?.uid) return directChats;
    if (directChats.some((c) => c.chatId === QA_BOT_CHAT_ID)) return directChats;
    const latestQaMsg = [...messages]
      .reverse()
      .find((m) => m.chatId === QA_BOT_CHAT_ID && !m.deleted);
    const botChat = buildQaBotDirectChat(userProfile.uid);
    if (latestQaMsg) {
      botChat.lastMessage = latestQaMsg.originalText.slice(0, 120);
      botChat.lastSenderId = latestQaMsg.senderId;
      botChat.updatedAt = latestQaMsg.createdAt;
    }
    return [botChat, ...directChats];
  }, [directChats, messages, qaBotActive, userProfile?.uid]);

  const exposedVisibleMessages = useMemo(() => {
    if (
      ENABLE_QA_BOT &&
      qaBotActive &&
      userProfile?.uid &&
      activeChatId === QA_BOT_CHAT_ID &&
      !activeVisibleMessages.some((m) => m.chatId === QA_BOT_CHAT_ID)
    ) {
      return [...activeVisibleMessages, buildQaBotWelcomeMessage(userProfile.uid)];
    }
    return activeVisibleMessages;
  }, [activeChatId, activeVisibleMessages, qaBotActive, userProfile?.uid]);

  const unreadMessagesCount = useMemo(() => {
    const uid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || firebaseUser?.uid || '';
    if (!uid) return 0;
    const hiddenSet = new Set(deletedForMeIds);
    let count = 0;
    for (const m of activeVisibleMessages) {
      if (m.deleted || hiddenSet.has(m.messageId)) continue;
      if (!m.senderId || m.senderId === uid) continue;
      if (Array.isArray(m.readBy) && m.readBy.includes(uid)) continue;
      count += 1;
    }
    return count;
  }, [activeVisibleMessages, deletedForMeIds, firebaseUser?.uid, supabaseUser?.id, userAccount?.uid, userProfile?.uid]);

  const unseenMissedCallsCount = useMemo(() => {
    const uid = supabaseUser?.id || userProfile?.uid || userAccount?.uid || firebaseUser?.uid || '';
    if (!uid) return 0;
    let count = 0;
    for (const rec of callRecords) {
      const isOutgoing = rec.callerId === uid;
      const isMissed =
        !isOutgoing &&
        (rec.status === 'missed' || (rec.status === 'ended' && (rec.durationSeconds || 0) === 0));
      if (!isMissed) continue;
      const createdMs = toEpochMs(rec.createdAt);
      if (createdMs === 0 || createdMs > lastViewedCallsAtMs) {
        count += 1;
      }
    }
    return count;
  }, [callRecords, firebaseUser?.uid, lastViewedCallsAtMs, supabaseUser?.id, userAccount?.uid, userProfile?.uid]);

  const value: PkChatContextValue = {
    authReady,
    firebaseUser,
    firestoreConnected,
    networkError,
    clearNetworkError,
    retryConnection,
    activeScreen,
    setActiveScreen,
    selectedCountry,
    setSelectedCountry,
    pendingPhone,
    setPendingPhone,
    otpConfirmation,
    otpChannelMode,
    otpReadiness,
    refreshOtpReadiness,
    isWebPreviewTestSession,
    isLocalPreviewSession,
    otpStatusMessage,
    otpError,
    otpErrorCode,
    sendPhoneOtp,
    sendVoiceCallOtp,
    verifyPhoneOtp,
    supabaseUser,
    isSessionLocked,
    sendEmailOtp,
    verifyEmailOtp,
    startTrialWithLanguage,
    signInWithGoogle,
    logoutUser,
    deleteAccountAndData,
    userAccount,
    userAccountLoaded,
    userProfile,
    directoryProfiles: exposedDirectoryProfiles,
    languagePref,
    userSettings,
    userDevices,
    currentDeviceId,
    e2eeFingerprint,
    worldLanguages,
    worldLanguagesVersion,
    refreshLanguageCatalog,
    appLanguage,
    appLanguageName,
    updateAppLanguage,
    completeOnboardingProfile,
    signInMatchedOldUserByPhoto,
    updatePreferredLanguage,
    updateLanguageSettings,
    updateProfile,
    updateUserSettings,
    profileMedia,
    profileMediaCache,
    profileSyncLoading,
    profileSyncError,
    saveProfileCustomization,
    loadContactProfileMedia,
    blockUserByUid,
    unblockUserByUid,
    contacts: exposedContacts,
    directChats: exposedDirectChats,
    groupChats,
    messages: exposedVisibleMessages,
    translations,
    activeChatId,
    activeChatType,
    setActiveChat,
    addContact,
    toggleBlockContact,
    reportContact,
    incomingContactRequests,
    outgoingContactRequests,
    linkPhoneForDiscovery,
    lookupUserByPhone,
    sendContactRequest,
    respondToContactRequest,
    startDirectChat,
    createGroupChat,
    sendMessage,
    editMessage,
    deleteMessage,
    deleteMessageForMe,
    deletedForMeIds,
    markMessageRead,
    setTypingStatus,
    setChatActivity,
    onlineUserIds,
    lastSeenByUid,
    chatActivities,
    offlineOutboxCount: offlineQueuedRecords.length,
    flushOfflineOutbox,
    unreadMessagesCount,
    callRecords,
    ringingAckCallIds,
    unseenMissedCallsCount,
    markMissedCallsSeen,
    activeCall,
    setActiveCallId,
    startCall,
    updateCallStatus,
    wallpapers,
    uploadCustomWallpaper,
    locationConsent,
    consentedLocation,
    locationLoading,
    locationError,
    grantGpsLocation,
    setManualConsentedLocation,
    stopLocationSharing,
    toggleAutoTravelUpdate,
    emergencyContacts,
    sosAlerts,
    disasterAlerts,
    disasterFeedErrors,
    refreshDisasterAlerts,
    addEmergencyContact,
    removeEmergencyContact,
    clearAllEmergencyContacts,
    triggerSosAlert,
    resolveSosAlert,
    sosTrackingExpiresAtMs,
    sosLastTrackSyncAtMs,
    homeLocation,
    saveHomeLocation,
    clearHomeLocation,
    publishOfficialDisasterAlert,
    subscription,
    paymentRecords,
    performSubscriptionAction,
    securityLogs,
    logSecurityEvent,
    revokeDevice,
    isAppLocked,
    unlockWithPin,
    unlockWithBiometric,
    lockAppNow,
    setPinLock,
    isAdminUser,
    adminMfaVerified,
    setAdminMfaVerified,
    allUsersCount: directoryProfiles.length,
    allSubscriptionsCount: subscription ? 1 : 0,
    notifications,
    markNotificationRead,
    scheduledPosts,
    schedulePKPost,
    cancelScheduledPost,
    statuses,
    unseenStatusCount,
    statusPrivacyDefault,
    statusExcludedDefault,
    statusAllowedDefault,
    saveStatusPrivacyPreferences,
    createStatusUpdate,
    markStatusViewed,
    reactToStatus,
    replyToStatus,
    deleteStatusUpdate,
    updateStatusPrivacy,
    globalSecurityState,
    securityIncidents,
    securityAuditLogs,
    gmailApprovals,
    recheckCountdown,
    isVoiceSpeaking,
    gmailAccessToken,
    connectOwnerGmail,
    disconnectOwnerGmail,
    refreshSecurityStatus,
    playCurrentSecurityVoiceAlert,
    runSecurityGuardianScan,
    triggerSecurityLockdownDrill,
    resolveSecurityThreatAdmin,
    requestOwnerGmailApproval,
    checkOwnerGmailApprovalReply,
    weatherSnapshot,
    refreshWeatherNow,
    intentionalDataOff,
    toggleIntentionalDataOff,
    incomingSosSiren,
    dismissIncomingSosSiren,
    acknowledgeOnTheWaySosSiren,
    triggerQuickSosOneTap,
    triggerLongPressSosSiren,
    sharePhotoToManyContacts,
  };

  return <PkChatContext.Provider value={value}>{children}</PkChatContext.Provider>;
}

export function usePkChat() {
  const ctx = useContext(PkChatContext);
  if (!ctx) throw new Error('usePkChat must be used within PkChatProvider');
  return ctx;
}
