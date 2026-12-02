import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { GoogleAuthProvider, signInWithCredential, type Auth, type User } from 'firebase/auth';

export interface NativeGoogleSignInResult {
  usedNativePlugin: boolean;
  user: User | null;
  idToken?: string | null;
}

/**
 * Returns true when running inside a native Android/iOS Capacitor shell
 * where WebView popups/redirects are blocked and native Google Sign-In is required.
 */
export function isNativeCapacitorApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function isUserCancellationError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const code = (err as { code?: string | number })?.code;
  return (
    code === 12501 ||
    code === '12501' ||
    /cancel|aborted|dismissed|closed by user/i.test(msg)
  );
}

function buildActionableNativeAuthError(err: unknown): Error & { code?: string } {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Google Sign-In failed.');
  const rawCode = (err as { code?: string | number })?.code;
  const normalized = `${rawCode ?? ''} ${rawMsg}`;

  if (/\b10\b|DEVELOPER_ERROR|SHA-?1|client_id|oauth/i.test(normalized)) {
    const out = new Error(
      'Google Sign-In configuration mismatch (Android SHA-1 / DEVELOPER_ERROR). Verify your release keystore & Play App Signing SHA-1 fingerprints are registered for com.pkset.app in Firebase Console and google-services.json is up to date — or continue via Phone Number below.'
    ) as Error & { code?: string };
    out.code = 'auth/android-sha1-mismatch';
    return out;
  }

  if (isUserCancellationError(err)) {
    const out = new Error(
      'Google Sign-In was cancelled. Tap "Continue with Gmail Account" again or sign in with your Phone Number.'
    ) as Error & { code?: string };
    out.code = 'auth/popup-closed-by-user';
    return out;
  }

  const out = new Error(
    `Android Google Sign-In error: ${rawMsg}. You can retry or continue with your Phone Number below.`
  ) as Error & { code?: string };
  out.code = typeof rawCode === 'string' ? rawCode : 'auth/native-google-signin-failed';
  return out;
}

/**
 * Performs native Google Sign-In via @capacitor-firebase/authentication on Android/iOS APK
 * and synchronizes the authenticated credential into the Firebase JS Auth instance so
 * Firestore rules and real-time listeners run with a valid auth.currentUser.
 * Automatically falls back from legacy Google Sign-In to Android Credential Manager
 * on Android 14–16+ devices where Play Services prefers Credential Manager.
 */
export async function signInWithNativeGoogleAuth(auth: Auth): Promise<NativeGoogleSignInResult> {
  if (!isNativeCapacitorApp()) {
    return { usedNativePlugin: false, user: null };
  }

  let nativeResult: Awaited<ReturnType<typeof FirebaseAuthentication.signInWithGoogle>> | null = null;
  let primaryError: unknown = null;

  try {
    nativeResult = await FirebaseAuthentication.signInWithGoogle({
      useCredentialManager: false,
    });
  } catch (err) {
    if (isUserCancellationError(err)) {
      throw buildActionableNativeAuthError(err);
    }
    primaryError = err;
    try {
      nativeResult = await FirebaseAuthentication.signInWithGoogle({
        useCredentialManager: true,
      });
    } catch (fallbackErr) {
      throw buildActionableNativeAuthError(fallbackErr || primaryError);
    }
  }

  const idToken = nativeResult?.credential?.idToken || null;
  const accessToken = nativeResult?.credential?.accessToken || undefined;

  if (!idToken) {
    const err = new Error(
      'Native Google Sign-In did not return an ID token. Verify google-services.json and both Upload Key + Play App Signing SHA-1 fingerprints for com.pkset.app in Firebase Console.'
    ) as Error & { code?: string };
    err.code = 'auth/missing-id-token';
    throw err;
  }

  const credential = GoogleAuthProvider.credential(idToken, accessToken);
  const webUserCredential = await signInWithCredential(auth, credential);

  return {
    usedNativePlugin: true,
    user: webUserCredential.user,
    idToken,
  };
}

/**
 * Signs out of the native @capacitor-firebase/authentication session on Android/iOS.
 */
export async function signOutNativeFirebaseAuth(): Promise<void> {
  if (!isNativeCapacitorApp()) return;
  try {
    await FirebaseAuthentication.signOut();
  } catch {
    // Non-fatal if native session was already cleared
  }
}
