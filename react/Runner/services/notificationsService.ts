/**
 * Notifications: this phone's registration for pushes (attacks, messages,
 * followers and reactions, each with its own switch in Settings), and the
 * "under attack" alerts themselves.
 *
 * The database sends every push itself when something happens
 * (supabase/migrations/052_push_notifications.sql and 054_attack_alerts.sql).
 *
 * Attacks are layered on top of the attack_alerts table (054), which is the
 * source of truth: a row is written the moment a competitive run takes or
 * weakens someone's tiles, independent of anything in this file. Three
 * delivery paths read that same row:
 *  - Realtime (subscribeToAttacks) — instant, but only while
 *    the victim's app is open and connected.
 *  - Push (registerForPushes here, sent by
 *    supabase/functions/_shared/attackPush.ts) — reaches a closed app, but
 *    needs APNs (iOS) / FCM (Android) credentials in EAS.
 *  - Unread rows (getUnreadAttacks), read whenever the app comes
 *    to the front — so an attack still shows up if both others missed it.
 */
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, AttackAlert } from './supabase';
import { formatTiles } from './tiles';
import { getAppSettings, loadAppSettings } from './appSettings';
import { isOpenChat } from './openChat';

/** Pushes the app has no banner of its own for, so the phone shows them even while the app is open. */
const SHOWN_WHILE_OPEN = ['message', 'group_message', 'follow', 'reaction', 'comment'];
/** Attacks older than this are old news when the app is opened again. */
const MISSED_ATTACK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Attack notifications are muted visually while foregrounded (the app
 * shows its own banner instead, via the realtime subscription below) but
 * still play a sound — the OS banner/list only matters when the app isn't
 * frontmost, which this handler doesn't affect.
 *
 * The live-run notification (services/liveRunNotificationService.ts) is
 * the opposite case: it IS the UI (the lock-screen interface while a run
 * is being tracked), so it must always actually post, foregrounded or not
 * — it's tagged with `data.type` so this handler can tell them apart.
 *
 * Messages, followers and reactions show like they do outside the app, except
 * for messages in the chat that's on the screen.
 */
export function configureNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const { data } = notification.request.content;
      const type = typeof data?.type === 'string' ? data.type : '';
      if (type === 'live-run') {
        return {
          shouldShowBanner: false,
          shouldShowList: true,
          shouldPlaySound: false,
          shouldSetBadge: false,
        };
      }
      if (SHOWN_WHILE_OPEN.includes(type)) {
        const isNews = !isOpenChat(data);
        return {
          shouldShowBanner: isNews,
          shouldShowList: isNews,
          shouldPlaySound: isNews,
          shouldSetBadge: false,
        };
      }
      return {
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: true,
        shouldSetBadge: false,
      };
    },
  });
}

/** Android's own list of notification kinds. The ids are the `channelId` of each push. */
async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Promise.all([
    Notifications.setNotificationChannelAsync('attacks', {
      name: 'Attacks on your tiles',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF5252',
      // Bundled by the expo-notifications plugin in app.json; iOS gets the name in the push.
      sound: 'tiles_attacked.wav',
    }),
    Notifications.setNotificationChannelAsync('messages', {
      name: 'Messages',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
    }),
    Notifications.setNotificationChannelAsync('social', {
      name: 'Followers and reactions',
      importance: Notifications.AndroidImportance.DEFAULT,
      sound: 'default',
    }),
  ]);
}

async function getPushToken(): Promise<string> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const response = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  return response.data;
}

/** Flipping switches quickly must not leave the server with an older choice, so changes go out one by one. */
let lastChange: Promise<unknown> = Promise.resolve();
function inOrder<T>(change: () => Promise<T>): Promise<T> {
  const result = lastChange.then(change);
  lastChange = result.catch(() => {});
  return result;
}

const wantsPushes = (): boolean => {
  const { attackAlerts, messageAlerts, socialAlerts } = getAppSettings();
  return attackAlerts || messageAlerts || socialAlerts;
};

/**
 * Ask for permission, get an Expo push token, and save it for the signed-in
 * runner together with which pushes are switched on. Safe to call repeatedly,
 * and gives up (returns null) if permission is denied or the device/emulator
 * can't produce a token, rather than throwing. Pass `ask: false` to never
 * show the permission dialog.
 */
export const registerForPushes = ({ ask = true } = {}): Promise<string | null> =>
  inOrder(async () => {
    if (Platform.OS === 'web') return null;

    try {
      await loadAppSettings();
      if (!wantsPushes()) return null;

      await ensureAndroidChannels();

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let status = existingStatus;
      if (status !== 'granted' && ask) {
        const requested = await Notifications.requestPermissionsAsync();
        status = requested.status;
      }
      if (status !== 'granted') return null;

      const token = await getPushToken();
      // The switches may have changed while the token was being fetched.
      if (!wantsPushes()) return null;
      const { attackAlerts, messageAlerts, socialAlerts } = getAppSettings();

      // Not a plain upsert: the phone may still be registered to the account that used it before.
      const { error } = await supabase.rpc('register_push_token', {
        p_token: token,
        p_platform: Platform.OS,
        p_attacks: attackAlerts,
        p_messages: messageAlerts,
        p_social: socialAlerts,
      });
      if (error) {
        console.warn('Could not save push token:', error.message);
        return null;
      }
      return token;
    } catch (e) {
      console.warn('registerForPushes exception:', e);
      return null;
    }
  });

/**
 * Stop pushes to this phone (signing out, or every switch turned off in
 * Settings). Other phones signed in to the same account keep theirs. Safe to
 * call repeatedly: it runs on every app start while all are off, which also
 * covers having been offline when the last switch was flipped.
 */
export const unregisterFromPushes = (userId: string): Promise<void> =>
  inOrder(async () => {
    if (Platform.OS === 'web') return;

    try {
      // Never allowed on this phone, so there is no token to remove.
      const { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') return;

      const token = await getPushToken();
      const { error } = await supabase.from('push_tokens').delete().eq('user_id', userId).eq('token', token);
      if (error) console.warn('Could not remove push token:', error.message);
    } catch (e) {
      console.warn('unregisterFromPushes exception:', e);
    }
  });

/** The number on the app icon. Pushes raise it while the app is closed; the app keeps it right while open. */
export async function setAppIconBadge(count: number): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.setBadgeCountAsync(count);
  } catch (e) {
    console.warn('setAppIconBadge exception:', e);
  }
}

/** Subscribe to new attacks against the current user, while the app is open. */
export function subscribeToAttacks(
  userId: string,
  onAttack: (row: AttackAlert) => void,
): RealtimeChannel {
  return supabase
    .channel(`attack_alerts:${userId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'attack_alerts', filter: `victim_id=eq.${userId}` },
      (payload) => onAttack(payload.new as AttackAlert),
    )
    .subscribe();
}

export function unsubscribeFromAttacks(channel: RealtimeChannel): void {
  supabase.removeChannel(channel);
}

/** Attacks this runner hasn't been shown yet, newest first. */
export async function getUnreadAttacks(userId: string): Promise<AttackAlert[]> {
  try {
    const { data, error } = await supabase
      .from('attack_alerts')
      .select('*')
      .eq('victim_id', userId)
      .is('read_at', null)
      .gte('created_at', new Date(Date.now() - MISSED_ATTACK_WINDOW_MS).toISOString())
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('getUnreadAttacks error:', error.message);
      return [];
    }
    return data ?? [];
  } catch (e) {
    console.warn('getUnreadAttacks exception:', e);
    return [];
  }
}

export async function markAttacksRead(ids: string[]): Promise<void> {
  try {
    const { error } = await supabase
      .from('attack_alerts')
      .update({ read_at: new Date().toISOString() })
      .in('id', ids);
    if (error) console.warn('markAttacksRead error:', error.message);
  } catch (e) {
    console.warn('markAttacksRead exception:', e);
  }
}

/**
 * Best-effort reverse geocode of where a loop closed, saved with the claim
 * and its alerts. Uses the device's native geocoder (no API key, already
 * covered by the location permission this app already asks for) — so it
 * can fail quietly (no network, no Play services on some emulators) and
 * the claim is just saved without a place.
 */
export async function getPlaceLabel(coord?: { latitude: number; longitude: number } | null): Promise<string | null> {
  if (!coord) return null;
  try {
    const results = await Location.reverseGeocodeAsync(coord);
    const r = results[0];
    if (!r) return null;
    // A leading digit usually means `name` is just a street number, not a
    // landmark — fall back to the street/district/city in that case.
    const candidate = r.name && !/^\d/.test(r.name) ? r.name : null;
    return candidate ?? r.street ?? r.district ?? r.city ?? null;
  } catch (e) {
    console.warn('getPlaceLabel exception:', e);
    return null;
  }
}

/** Same wording as the push (supabase/functions/_shared/attackPush.ts). */
export function formatAttackMessage(attack: AttackAlert): string {
  const { attacker_name: name, tiles_taken: taken, tiles_weakened: weakened } = attack;
  if (taken === 0) return `${name} weakened ${weakened} of your tiles`;
  return `${name} took ${taken} of your tiles${weakened > 0 ? ` and weakened ${weakened}` : ''}`;
}

/** One line for everything that happened while the app was closed. `rows` is newest first, never empty. */
export function formatMissedAttacks(rows: AttackAlert[]): string {
  if (rows.length === 1) return formatAttackMessage(rows[0]);
  const taken = rows.reduce((total, row) => total + row.tiles_taken, 0);
  const weakened = rows.reduce((total, row) => total + row.tiles_weakened, 0);
  const damage = [taken > 0 && `took ${formatTiles(taken)}`, weakened > 0 && `weakened ${formatTiles(weakened)}`]
    .filter(Boolean)
    .join(' and ');
  return `${rows.length} attacks ${damage} of yours while you were away. The latest was by ${rows[0].attacker_name}.`;
}
