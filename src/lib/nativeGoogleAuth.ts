import { Capacitor } from '@capacitor/core';
import type { LocalAuthUser } from './firebase';
import { getSupabaseClient } from './supabaseClient';

export interface NativeGoogleSignInResult {
  usedNativePlugin: boolean;
  user: LocalAuthUser | null;
  idToken?: string | null;
}

export interface SupabaseGoogleOAuthResult {
  started: boolean;
  redirectUrl?: string;
}

/**
 * Returns true when running inside a native Android/iOS Capacitor shell.
 */
export function isNativeCapacitorApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * Builds a safe OAuth redirect URL restricted to http/https origins
 * (Capacitor Android runs with androidScheme: 'https' at https://localhost).
 */
export function resolveSafeOAuthRedirectUrl(): string | undefined {
  if (typeof window === 'undefined' || !window.location) return undefined;
  try {
    const parsed = new URL(window.location.href);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return `${parsed.origin}${parsed.pathname}`;
    }
  } catch {
    // Fallback to Supabase project default Site URL
  }
  return undefined;
}

/**
 * Initiates Google (Gmail) sign-in using Supabase Auth OAuth (PKCE),
 * replacing the unimplemented Android FirebaseAuthentication plugin.
 */
export async function signInWithSupabaseGoogleOAuth(): Promise<SupabaseGoogleOAuthResult> {
  const client = getSupabaseClient();
  const redirectTo = resolveSafeOAuthRedirectUrl();

  const { data, error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      ...(redirectTo ? { redirectTo } : {}),
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    const rawMsg = (error.message || '').trim();
    const lower = rawMsg.toLowerCase();
    if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
      throw new Error(
        'Google Sign-In is not enabled yet in your Supabase project. Enable the Google provider in Supabase Auth settings, or continue with your phone number.'
      );
    }
    if (lower.includes('network') || lower.includes('fetch')) {
      throw new Error(
        'Unable to reach Google Sign-In right now. Please check your internet connection and try again.'
      );
    }
    throw new Error(rawMsg || 'Unable to start Google Sign-In. Please try again.');
  }

  return {
    started: true,
    redirectUrl: data?.url || undefined,
  };
}

/**
 * Legacy compatibility export — native FirebaseAuthentication plugin is no longer used.
 */
export async function signInWithNativeGoogleAuth(_auth: unknown): Promise<NativeGoogleSignInResult> {
  return { usedNativePlugin: false, user: null };
}

export async function signOutNativeFirebaseAuth(): Promise<void> {
  try {
    await getSupabaseClient().auth.signOut();
  } catch {
    // Ignore sign-out errors when offline
  }
}
