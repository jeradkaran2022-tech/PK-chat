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

/**
 * Performs native Google Sign-In via @capacitor-firebase/authentication on Android/iOS APK
 * and synchronizes the authenticated credential into the Firebase JS Auth instance so
 * Firestore rules and real-time listeners run with a valid auth.currentUser.
 */
export async function signInWithNativeGoogleAuth(auth: Auth): Promise<NativeGoogleSignInResult> {
  if (!isNativeCapacitorApp()) {
    return { usedNativePlugin: false, user: null };
  }

  const nativeResult = await FirebaseAuthentication.signInWithGoogle({
    useCredentialManager: false,
  });

  const idToken = nativeResult?.credential?.idToken || null;
  const accessToken = nativeResult?.credential?.accessToken || undefined;

  if (!idToken) {
    const err = new Error(
      'Native Google Sign-In did not return an ID token. Verify google-services.json and SHA-1 fingerprint for com.pkset.app in Firebase Console.'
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
