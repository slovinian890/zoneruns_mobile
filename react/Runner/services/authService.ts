import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { dropAllPendingRuns } from './pendingRuns';
import { supabase, Session, User, AuthChangeEvent } from './supabase';

// ============================================
// AUTH TYPES
// ============================================

export interface SignUpParams {
  email: string;
  password: string;
  username: string;
  displayName?: string;
}

export interface SignInParams {
  email: string;
  password: string;
}

export interface AuthResult {
  success: boolean;
  error?: string;
  user?: User;
  session?: Session;
}

export type AuthStateListener = (event: AuthChangeEvent, session: Session | null) => void;

// ============================================
// AUTHENTICATION FUNCTIONS
// ============================================

/**
 * Sign up a new user with email and password
 * The database trigger will automatically create profile, user_stats, and profile_settings
 */
export const signUp = async ({ email, password, username, displayName }: SignUpParams): Promise<AuthResult> => {
  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          username,
          display_name: displayName || username,
        },
      },
    });

    if (error) {
      return { success: false, error: error.message };
    }

    if (!data.user) {
      return { success: false, error: 'Sign up failed - no user returned' };
    }

    return {
      success: true,
      user: data.user,
      session: data.session ?? undefined,
    };
  } catch (error) {
    console.error('Sign up error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Sign in with email and password
 */
export const signIn = async ({ email, password }: SignInParams): Promise<AuthResult> => {
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      user: data.user,
      session: data.session,
    };
  } catch (error) {
    console.error('Sign in error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

export interface AppleSignInResult extends AuthResult {
  /** Apple only ever returns the user's name on their first authorization with this app. */
  fullName?: { givenName: string | null; familyName: string | null } | null;
}

/**
 * Sign in with Apple (iOS only — gate the button with
 * `AppleAuthentication.isAvailableAsync()`).
 *
 * Uses the native Sign in with Apple sheet + Supabase's `signInWithIdToken`,
 * so the Apple provider only needs your app's bundle id configured in
 * Supabase (no Services ID/private key needed, unlike the web OAuth flow).
 * A random nonce is hashed and sent to Apple, then the raw nonce is handed
 * to Supabase so it can verify it against the identity token's claims —
 * the standard replay-protection dance Apple's docs describe.
 */
export const signInWithApple = async (): Promise<AppleSignInResult> => {
  try {
    const rawNonce = Crypto.randomUUID();
    const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);

    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
      nonce: hashedNonce,
    });

    if (!credential.identityToken) {
      return { success: false, error: 'Apple did not return an identity token' };
    }

    const { data, error } = await supabase.auth.signInWithIdToken({
      provider: 'apple',
      token: credential.identityToken,
      nonce: rawNonce,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return {
      success: true,
      user: data.user,
      session: data.session,
      fullName: credential.fullName,
    };
  } catch (error: any) {
    if (error?.code === 'ERR_REQUEST_CANCELED') {
      return { success: false, error: 'canceled' };
    }
    console.error('Apple sign in error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

const GOOGLE_REDIRECT_URI = AuthSession.makeRedirectUri({ scheme: 'runner', path: 'auth-callback' });

/** Reads `key=value` pairs from both the query string and the #fragment of a redirect URL. */
const readRedirectParams = (url: string): Record<string, string> => {
  const params: Record<string, string> = {};
  const [beforeHash, fragment = ''] = url.split('#');
  const query = beforeHash.split('?')[1] ?? '';
  for (const part of [query, fragment]) {
    new URLSearchParams(part).forEach((value, key) => {
      params[key] = value;
    });
  }
  return params;
};

/**
 * Sign in (or sign up) with Google through Supabase's OAuth flow in a secure
 * in-app browser sheet. Only needs a Google "Web application" client in the
 * Supabase Google provider; no native Google SDK or iOS client ID. The
 * redirect URL (runner://auth-callback) must be listed under Supabase →
 * Authentication → URL Configuration → Redirect URLs.
 */
export const signInWithGoogle = async (): Promise<AuthResult> => {
  try {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: GOOGLE_REDIRECT_URI, skipBrowserRedirect: true },
    });
    if (error || !data.url) {
      return { success: false, error: error?.message ?? 'Could not start Google sign in' };
    }

    const result = await WebBrowser.openAuthSessionAsync(data.url, GOOGLE_REDIRECT_URI);
    if (result.type !== 'success') {
      return { success: false, error: 'canceled' };
    }

    const params = readRedirectParams(result.url);
    if (params.error_description || params.error) {
      return { success: false, error: params.error_description || params.error };
    }

    const sessionResult = params.code
      ? await supabase.auth.exchangeCodeForSession(params.code)
      : params.access_token && params.refresh_token
        ? await supabase.auth.setSession({ access_token: params.access_token, refresh_token: params.refresh_token })
        : null;

    if (!sessionResult) {
      return { success: false, error: 'Google did not return a session' };
    }
    if (sessionResult.error) {
      return { success: false, error: sessionResult.error.message };
    }

    return {
      success: true,
      user: sessionResult.data.user ?? undefined,
      session: sessionResult.data.session ?? undefined,
    };
  } catch (error) {
    console.error('Google sign in error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Sign out the current user
 */
export const signOut = async (): Promise<{ success: boolean; error?: string }> => {
  try {
    const { error } = await supabase.auth.signOut();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Sign out error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/** Removes every file in the user's own folder of a storage bucket. */
const removeOwnStorageFolder = async (bucket: string, userId: string): Promise<void> => {
  const { data: files } = await supabase.storage.from(bucket).list(userId, { limit: 1000 });
  if (!files?.length) return;
  await supabase.storage.from(bucket).remove(files.map((file) => `${userId}/${file.name}`));
};

/**
 * Permanently delete the signed-in user's account and all of their data
 * (App Store Review Guideline 5.1.1(v)). Uploaded images are removed first,
 * then the `delete_my_account` database function deletes the auth user,
 * which cascades to every table that belongs to them.
 */
export const deleteAccount = async (): Promise<{ success: boolean; error?: string }> => {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Not signed in' };

    // Best-effort: a leftover image must not block deleting the account.
    await Promise.all([
      removeOwnStorageFolder('avatars', user.id),
      removeOwnStorageFolder('post-images', user.id),
    ]).catch((error) => console.warn('Could not remove uploaded images:', error));

    const { error } = await supabase.rpc('delete_my_account');
    if (error) return { success: false, error: error.message };

    await dropAllPendingRuns(user.id).catch((error) => console.warn('Could not remove waiting runs:', error));
    await supabase.auth.signOut({ scope: 'local' });
    return { success: true };
  } catch (error) {
    console.error('Delete account error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Get the current session
 */
export const getSession = async (): Promise<Session | null> => {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();
    
    if (error) {
      console.error('Get session error:', error);
      return null;
    }

    return session;
  } catch (error) {
    console.error('Get session error:', error);
    return null;
  }
};

/**
 * Get the current user.
 *
 * Reads from the local session (AsyncStorage-backed, no network call)
 * instead of `supabase.auth.getUser()`, which always re-validates the JWT
 * against Supabase's Auth server. This is called on nearly every tab focus
 * throughout the app (feed, runs, profile, territory stats, …), so that
 * extra round trip was adding a network hit to every single one of them —
 * RLS already protects every query this id is used for, so per-call server
 * revalidation here wasn't buying any real security.
 */
export const getCurrentUser = async (): Promise<User | null> => {
  try {
    const { data: { session }, error } = await supabase.auth.getSession();

    if (error) {
      console.error('Get user error:', error);
      return null;
    }

    return session?.user ?? null;
  } catch (error) {
    console.error('Get user error:', error);
    return null;
  }
};

/**
 * Check if user is logged in
 */
export const isLoggedIn = async (): Promise<boolean> => {
  const session = await getSession();
  return session !== null;
};

/**
 * Listen to auth state changes
 * Returns an unsubscribe function
 */
export const onAuthStateChange = (callback: AuthStateListener): (() => void) => {
  const { data: { subscription } } = supabase.auth.onAuthStateChange(callback);
  return () => subscription.unsubscribe();
};

/**
 * Send password reset email
 */
export const sendPasswordReset = async (email: string): Promise<{ success: boolean; error?: string }> => {
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: 'runtracker://reset-password', // Deep link for mobile
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Password reset error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Update password (when user is logged in or has reset token)
 */
export const updatePassword = async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
  try {
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Update password error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Refresh the current session
 */
export const refreshSession = async (): Promise<Session | null> => {
  try {
    const { data: { session }, error } = await supabase.auth.refreshSession();
    
    if (error) {
      console.error('Refresh session error:', error);
      return null;
    }

    return session;
  } catch (error) {
    console.error('Refresh session error:', error);
    return null;
  }
};

/**
 * Update user email
 */
export const updateEmail = async (newEmail: string): Promise<{ success: boolean; error?: string }> => {
  try {
    const { error } = await supabase.auth.updateUser({
      email: newEmail,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Update email error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Resend confirmation email
 */
export const resendConfirmationEmail = async (email: string): Promise<{ success: boolean; error?: string }> => {
  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
    });

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Resend confirmation error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};
