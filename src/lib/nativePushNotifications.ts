import { Capacitor } from '@capacitor/core';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type Token,
} from '@capacitor/push-notifications';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from './firebase';
import { ensureFeaturePermissions } from './androidPermissions';

export const PKCHAT_INCOMING_CALL_CHANNEL_ID = 'pkchat_incoming_calls';
const FCM_TOKEN_STORAGE_KEY = 'pkchat_native_fcm_token_v1';

export interface NativeIncomingCallPushPayload {
  callId: string;
  callerId?: string;
  callerName?: string;
  callerPhone?: string;
  callType: 'audio' | 'video';
}

export interface NativePushInitOptions {
  uid: string;
  deviceId: string;
  onIncomingCallPush?: (payload: NativeIncomingCallPushPayload) => void;
}

export function getCachedNativeFcmToken(): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(FCM_TOKEN_STORAGE_KEY)
      : null;
  } catch {
    return null;
  }
}

async function persistDeviceFcmToken(uid: string, deviceId: string, token: string): Promise<void> {
  const cleanToken = token.trim().slice(0, 512);
  if (!uid || !deviceId || !cleanToken) return;

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FCM_TOKEN_STORAGE_KEY, cleanToken);
    }
  } catch {
    // ignore storage errors
  }

  const deviceRef = doc(db, 'user_devices', deviceId);
  const platform = Capacitor.getPlatform() || 'android';
  try {
    const snap = await getDoc(deviceRef);
    if (snap.exists() && snap.data()?.userId === uid) {
      await updateDoc(deviceRef, {
        fcmToken: cleanToken,
        lastActiveAt: serverTimestamp(),
      });
    } else {
      await setDoc(deviceRef, {
        deviceId,
        userId: uid,
        deviceName: platform === 'ios' ? 'PK Chat iOS Device' : 'PK Chat Android Device',
        platform,
        trusted: true,
        fcmToken: cleanToken,
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if offline or permissions temporarily unavailable; will retry next launch
  }
}

function parseIncomingCallPush(
  data?: Record<string, unknown>
): NativeIncomingCallPushPayload | null {
  if (!data || data.type !== 'incoming_call') return null;
  const callId = typeof data.callId === 'string' ? data.callId.trim() : '';
  if (!callId) return null;
  return {
    callId,
    callerId: typeof data.callerId === 'string' ? data.callerId.trim() : undefined,
    callerName: typeof data.callerName === 'string' ? data.callerName.trim() : undefined,
    callerPhone: typeof data.callerPhone === 'string' ? data.callerPhone.trim() : undefined,
    callType: data.callType === 'video' ? 'video' : 'audio',
  };
}

/**
 * Initializes native Capacitor PushNotifications (FCM/APNs) for Android & iOS builds.
 * Creates the high-importance incoming call channel, requests permissions, saves the
 * device FCM token to Firestore `user_devices/{deviceId}`, and routes incoming-call pushes.
 * Safely no-ops on standard web browsers.
 */
export async function initNativePushNotifications(
  options: NativePushInitOptions
): Promise<() => Promise<void>> {
  const noopCleanup = async () => {};
  if (!options.uid || !options.deviceId) return noopCleanup;
  if (!Capacitor.isNativePlatform()) return noopCleanup;

  const listenerHandles: Array<{ remove: () => Promise<void> }> = [];

  try {
    if (Capacitor.getPlatform() === 'android') {
      await PushNotifications.createChannel({
        id: PKCHAT_INCOMING_CALL_CHANNEL_ID,
        name: 'PK Chat Incoming Calls',
        description: 'High-priority full-screen alerts for incoming PK Chat voice and video calls',
        importance: 5,
        visibility: 1,
        vibration: true,
        lights: true,
        lightColor: '#0284c7',
        sound: 'default',
      }).catch(() => {});
    }

    const androidNotifPerm = await ensureFeaturePermissions('notifications');
    if (androidNotifPerm.nativeAndroid && !androidNotifPerm.granted) {
      return noopCleanup;
    }

    let permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive === 'prompt') {
      permStatus = await PushNotifications.requestPermissions();
    }
    if (permStatus.receive !== 'granted') {
      return noopCleanup;
    }

    const regHandle = await PushNotifications.addListener('registration', (token: Token) => {
      void persistDeviceFcmToken(options.uid, options.deviceId, token.value);
    });
    listenerHandles.push(regHandle);

    const errHandle = await PushNotifications.addListener('registrationError', (err) => {
      console.warn('Capacitor PushNotifications registration error:', err);
    });
    listenerHandles.push(errHandle);

    const recvHandle = await PushNotifications.addListener(
      'pushNotificationReceived',
      (notification: PushNotificationSchema) => {
        const callPayload = parseIncomingCallPush(
          notification.data as Record<string, unknown> | undefined
        );
        if (callPayload) {
          options.onIncomingCallPush?.(callPayload);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('pkchat-native-incoming-call', { detail: callPayload })
            );
          }
        }
      }
    );
    listenerHandles.push(recvHandle);

    const actionHandle = await PushNotifications.addListener(
      'pushNotificationActionPerformed',
      (action: ActionPerformed) => {
        const callPayload = parseIncomingCallPush(
          action.notification?.data as Record<string, unknown> | undefined
        );
        if (callPayload) {
          options.onIncomingCallPush?.(callPayload);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('pkchat-native-incoming-call', { detail: callPayload })
            );
          }
        }
      }
    );
    listenerHandles.push(actionHandle);

    await PushNotifications.register();
  } catch (err) {
    console.warn('Native push notification initialization skipped:', err);
  }

  return async () => {
    await Promise.all(listenerHandles.map((h) => h.remove().catch(() => {})));
  };
}
