import * as Notifications from 'expo-notifications';

import { updateAppSettings } from '../appSettings';
import {
  configureNotificationHandler,
  formatMissedAttacks,
  registerForPushes,
  unregisterFromPushes,
} from '../notificationsService';
import { enterChat } from '../openChat';
import { supabase, type AttackAlert } from '../supabase';

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
}));
jest.mock('expo-location', () => ({}));
jest.mock('expo-constants', () => ({ expoConfig: null }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

const permission = (status: string) => ({ status }) as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>;
const attack = (over: Partial<AttackAlert>) =>
  ({ id: 'a', attacker_name: 'Marko', tiles_taken: 0, tiles_weakened: 0, place_label: null, ...over }) as AttackAlert;

describe('registerForPushes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('granted'));
    jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue(permission('denied'));
    jest.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ type: 'expo', data: 'token-1' });
    jest.mocked(supabase.rpc).mockResolvedValue({ error: null } as never);
  });

  it('gives this phone to whoever is signed in now, with everything on', async () => {
    await expect(registerForPushes()).resolves.toBe('token-1');
    expect(supabase.rpc).toHaveBeenCalledWith('register_push_token', {
      p_token: 'token-1',
      p_platform: 'ios',
      p_attacks: true,
      p_messages: true,
      p_social: true,
    });
  });

  it('reports a failed save, so it is tried again', async () => {
    jest.mocked(supabase.rpc).mockResolvedValue({ error: { message: 'offline' } } as never);
    await expect(registerForPushes()).resolves.toBeNull();
  });

  it('asks for permission only when it may', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('undetermined'));
    await registerForPushes({ ask: false });
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    await registerForPushes();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('tells the server which kinds are switched off', async () => {
    await updateAppSettings({ messageAlerts: false });
    await registerForPushes();
    expect(supabase.rpc).toHaveBeenCalledWith(
      'register_push_token',
      expect.objectContaining({ p_attacks: true, p_messages: false, p_social: true }),
    );
    await updateAppSettings({ messageAlerts: true });
  });

  it('does nothing while every kind is off', async () => {
    await updateAppSettings({ attackAlerts: false, messageAlerts: false, socialAlerts: false });
    await expect(registerForPushes()).resolves.toBeNull();
    expect(supabase.rpc).not.toHaveBeenCalled();
    await updateAppSettings({ attackAlerts: true, messageAlerts: true, socialAlerts: true });
  });

  it('sends changes one by one, so the last one wins', async () => {
    const order: string[] = [];
    jest.mocked(supabase.rpc).mockImplementation((async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      order.push('registered');
      return { error: null };
    }) as never);
    const remove = { eq: () => remove, then: (done: (value: unknown) => void) => done((order.push('removed'), { error: null })) };
    jest.mocked(supabase.from).mockReturnValue({ delete: () => remove } as never);

    await Promise.all([registerForPushes(), unregisterFromPushes('me')]);
    expect(order).toEqual(['registered', 'removed']);
  });
});

describe('a push that arrives while the app is open', () => {
  const arrive = async (data: Record<string, unknown>) => {
    configureNotificationHandler();
    const handler = jest.mocked(Notifications.setNotificationHandler).mock.lastCall?.[0];
    return handler?.handleNotification({ request: { content: { data } } } as never);
  };

  it('shows messages and followers', async () => {
    const seen = { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true };
    await expect(arrive({ type: 'message', userId: 'u1' })).resolves.toMatchObject(seen);
    await expect(arrive({ type: 'follow', userId: 'u1' })).resolves.toMatchObject(seen);
  });

  it('stays quiet for the chat that is on the screen', async () => {
    const leave = enterChat({ type: 'message', id: 'u1' });
    await expect(arrive({ type: 'message', userId: 'u1' })).resolves.toMatchObject({ shouldShowBanner: false, shouldPlaySound: false });
    await expect(arrive({ type: 'message', userId: 'u2' })).resolves.toMatchObject({ shouldShowBanner: true });
    leave();
  });

  it('leaves attacks to the banner inside the app', async () => {
    await expect(arrive({ type: 'attack' })).resolves.toMatchObject({ shouldShowBanner: false, shouldPlaySound: true });
  });
});

describe('formatMissedAttacks', () => {
  // The same wording as the push: supabase/functions/_shared/attackPush.test.ts.
  it('words a single attack like the push', () => {
    expect(formatMissedAttacks([attack({ tiles_taken: 3, place_label: 'Tivoli Park' })])).toBe(
      'Marko took 3 of your tiles near Tivoli Park',
    );
    expect(formatMissedAttacks([attack({ tiles_weakened: 1 })])).toBe('Marko weakened 1 of your tiles');
    expect(formatMissedAttacks([attack({ tiles_taken: 1, tiles_weakened: 5, place_label: 'Tivoli Park' })])).toBe(
      'Marko took 1 of your tiles and weakened 5 near Tivoli Park',
    );
  });

  it('adds several up and names the latest attacker', () => {
    expect(
      formatMissedAttacks([attack({ attacker_name: 'Ana', tiles_taken: 1 }), attack({ tiles_taken: 2, tiles_weakened: 1 })]),
    ).toBe('2 attacks took 3 tiles and weakened 1 tile of yours while you were away. The latest was by Ana.');
    expect(formatMissedAttacks([attack({ tiles_weakened: 1 }), attack({ tiles_weakened: 1 })])).toBe(
      '2 attacks weakened 2 tiles of yours while you were away. The latest was by Marko.',
    );
  });
});
