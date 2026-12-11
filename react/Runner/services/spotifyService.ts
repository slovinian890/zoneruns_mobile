import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

// ============================================
// SPOTIFY "NOW PLAYING" INTEGRATION
// ============================================
//
// Authorization Code + PKCE — the flow Spotify recommends for native apps,
// since it needs no client secret (a secret baked into the app bundle isn't
// actually secret). Tokens live in SecureStore, not AsyncStorage: a refresh
// token is a long-lived credential, closer to a password than app state.

const CLIENT_ID = process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID ?? '';
const SCOPES = ['user-read-currently-playing', 'user-read-playback-state'];
const REDIRECT_URI = AuthSession.makeRedirectUri({ scheme: 'runner', path: 'spotify-auth-callback' });

const DISCOVERY = {
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint: 'https://accounts.spotify.com/api/token',
};

const ACCESS_TOKEN_KEY = 'spotify_access_token';
const REFRESH_TOKEN_KEY = 'spotify_refresh_token';
const EXPIRES_AT_KEY = 'spotify_expires_at';

export interface SpotifyTrack {
  name: string;
  artist: string;
  albumArt: string | null;
}

/** The exact URI to register in the Spotify app dashboard's Redirect URIs. */
export const getSpotifyRedirectUri = (): string => REDIRECT_URI;

export const isSpotifyConfigured = (): boolean => !!CLIENT_ID;

export const isSpotifyConnected = async (): Promise<boolean> => {
  const refreshToken = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  return !!refreshToken;
};

const storeTokens = async (accessToken: string, refreshToken: string | undefined, expiresInSeconds: number) => {
  await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken);
  await SecureStore.setItemAsync(EXPIRES_AT_KEY, String(Date.now() + expiresInSeconds * 1000));
};

/**
 * Runs the native "Log in with Spotify" flow and stores the resulting
 * tokens. Call from a button press (e.g. in Profile) — it opens a browser
 * sheet, so it can't run silently in the background.
 */
export const connectSpotify = async (): Promise<{ success: boolean; error?: string }> => {
  if (!CLIENT_ID) {
    return { success: false, error: 'Spotify isn’t configured for this app yet' };
  }

  try {
    const request = new AuthSession.AuthRequest({
      clientId: CLIENT_ID,
      scopes: SCOPES,
      redirectUri: REDIRECT_URI,
      usePKCE: true,
      responseType: AuthSession.ResponseType.Code,
    });

    const result = await request.promptAsync(DISCOVERY);
    if (result.type !== 'success' || !result.params.code) {
      // 'cancel' is iOS backing out; Android backing out of the Custom Tab
      // (the X button, or the system back gesture) reports as 'dismiss' —
      // both are the user quietly changing their mind, not a real failure.
      const userBackedOut = result.type === 'cancel' || result.type === 'dismiss';
      return { success: false, error: userBackedOut ? 'canceled' : 'Spotify sign-in was not completed' };
    }

    const tokenResult = await AuthSession.exchangeCodeAsync(
      {
        clientId: CLIENT_ID,
        code: result.params.code,
        redirectUri: REDIRECT_URI,
        extraParams: { code_verifier: request.codeVerifier! },
      },
      DISCOVERY,
    );

    await storeTokens(tokenResult.accessToken, tokenResult.refreshToken, tokenResult.expiresIn ?? 3600);
    return { success: true };
  } catch (error) {
    console.error('Spotify connect error:', error);
    return { success: false, error: 'Could not connect to Spotify' };
  }
};

export const disconnectSpotify = async (): Promise<void> => {
  await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
  await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  await SecureStore.deleteItemAsync(EXPIRES_AT_KEY);
};

/**
 * A valid (refreshing if needed) access token, or null if Spotify isn't
 * connected. PKCE refresh needs only the client id, no secret — same as
 * the initial code exchange.
 */
const getValidAccessToken = async (): Promise<string | null> => {
  const [accessToken, refreshToken, expiresAtRaw] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_TOKEN_KEY),
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.getItemAsync(EXPIRES_AT_KEY),
  ]);
  if (!refreshToken) return null;

  const expiresAt = Number(expiresAtRaw) || 0;
  // Refresh a minute early so a request doesn't race the actual expiry.
  if (accessToken && Date.now() < expiresAt - 60_000) return accessToken;

  try {
    const refreshed = await AuthSession.refreshAsync(
      { clientId: CLIENT_ID, refreshToken },
      DISCOVERY,
    );
    await storeTokens(refreshed.accessToken, refreshed.refreshToken ?? refreshToken, refreshed.expiresIn ?? 3600);
    return refreshed.accessToken;
  } catch (error) {
    console.warn('Spotify token refresh failed:', error);
    return null;
  }
};

/**
 * What the connected user is listening to right now, or null if Spotify
 * isn't connected, nothing's playing, or the request fails — all treated
 * the same by callers (just don't show a track).
 */
export const getCurrentlyPlayingTrack = async (): Promise<SpotifyTrack | null> => {
  const accessToken = await getValidAccessToken();
  if (!accessToken) return null;

  try {
    const response = await fetch('https://api.spotify.com/v1/me/player/currently-playing', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 204 || !response.ok) return null;

    const data = await response.json();
    if (!data?.item) return null;

    return {
      name: data.item.name,
      artist: (data.item.artists ?? []).map((a: { name: string }) => a.name).join(', '),
      albumArt: data.item.album?.images?.[0]?.url ?? null,
    };
  } catch (error) {
    console.warn('Spotify currently-playing fetch failed:', error);
    return null;
  }
};
