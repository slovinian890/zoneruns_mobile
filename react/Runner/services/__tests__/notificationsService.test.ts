import * as Notifications from 'expo-notifications';

import { updateAppSettings } from '../appSettings';
import { formatMissedAttacks, registerForAttackPushNotifications } from '../notificationsService';
import { supabase, type AttackNotification } from '../supabase';

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}));
jest.mock('expo-location', () => ({}));
jest.mock('expo-constants', () => ({ expoConfig: null }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
jest.mock('../territoryService', () => ({ formatArea: (m2: number) => `${m2} m²` }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

const permission = (status: string) => ({ status }) as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>;
const attack = (over: Partial<AttackNotification>) =>
  ({ id: 'a', attacker_username: 'marko', attacker_display_name: 'Marko', area_m2: 100, place_label: null, ...over }) as AttackNotification;

describe('registerForAttackPushNotifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('granted'));
    jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue(permission('denied'));
    jest.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ type: 'expo', data: 'token-1' });
    jest.mocked(supabase.rpc).mockResolvedValue({ error: null } as never);
  });

  it('gives this phone to whoever is signed in now', async () => {
    await expect(registerForAttackPushNotifications()).resolves.toBe('token-1');
    expect(supabase.rpc).toHaveBeenCalledWith('register_push_token', { p_token: 'token-1', p_platform: 'ios' });
  });

  it('reports a failed save, so it is tried again', async () => {
    jest.mocked(supabase.rpc).mockResolvedValue({ error: { message: 'offline' } } as never);
    await expect(registerForAttackPushNotifications()).resolves.toBeNull();
  });

  it('asks for permission only when it may', async () => {
    jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission('undetermined'));
    await registerForAttackPushNotifications({ ask: false });
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
    await registerForAttackPushNotifications();
    expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it('does nothing while attack alerts are off', async () => {
    await updateAppSettings({ attackAlerts: false });
    await expect(registerForAttackPushNotifications()).resolves.toBeNull();
    expect(supabase.rpc).not.toHaveBeenCalled();
    await updateAppSettings({ attackAlerts: true });
  });
});

describe('formatMissedAttacks', () => {
  it('words a single attack like the live alert', () => {
    expect(formatMissedAttacks([attack({ place_label: 'Tivoli Park' })])).toBe(
      "Marko just took 100 m² near Tivoli Park from you — and they're not stopping!",
    );
  });

  it('adds several up and names the latest attacker', () => {
    expect(formatMissedAttacks([attack({ attacker_display_name: 'Ana' }), attack({ area_m2: 250 })])).toBe(
      'You lost 350 m² in 2 attacks while you were away. The latest was by Ana.',
    );
  });
});
