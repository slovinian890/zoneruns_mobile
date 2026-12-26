import type * as AppSettingsModule from '../appSettings';

const KEY = '@runner:app_settings';

/** A fresh copy of the module, as if the app had just been opened. */
function openApp() {
  jest.resetModules();
  const storage = require('@react-native-async-storage/async-storage').default ?? require('@react-native-async-storage/async-storage');
  const settings: typeof AppSettingsModule = require('../appSettings');
  return { storage, ...settings };
}

describe('parseAppSettings', () => {
  const { parseAppSettings, DEFAULT_APP_SETTINGS } = openApp();

  it('uses the defaults when nothing (or nonsense) is stored', () => {
    expect(parseAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS);
    expect(parseAppSettings('{oops')).toEqual(DEFAULT_APP_SETTINGS);
    expect(parseAppSettings('null')).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('keeps stored values and fills in settings added later', () => {
    expect(parseAppSettings('{"haptics":false,"countdownSeconds":5}')).toEqual({
      ...DEFAULT_APP_SETTINGS,
      haptics: false,
      countdownSeconds: 5,
    });
  });

  it('ignores values it does not understand', () => {
    expect(parseAppSettings('{"haptics":"no","countdownSeconds":999,"lockScreenLook":"video","liveTiles":"all","old":1}')).toEqual(DEFAULT_APP_SETTINGS);
    expect(parseAppSettings('{"lockScreenLook":"map"}').lockScreenLook).toBe('map');
    expect(parseAppSettings('{"liveTiles":"friends"}').liveTiles).toBe('friends');
  });
});

describe('updateAppSettings', () => {
  it('applies right away, tells subscribers, and is stored', async () => {
    const app = openApp();
    await app.storage.clear();
    const listener = jest.fn();
    app.subscribeToAppSettings(listener);

    await app.updateAppSettings({ shareLiveRun: false });

    expect(app.getAppSettings().shareLiveRun).toBe(false);
    expect(listener).toHaveBeenCalled();
    expect(JSON.parse(await app.storage.getItem(KEY)).shareLiveRun).toBe(false);
  });

  it('does not lose stored settings when changed before they finished loading', async () => {
    const app = openApp();
    await app.storage.setItem(KEY, JSON.stringify({ attackAlerts: false }));

    await app.updateAppSettings({ haptics: false });

    expect(app.getAppSettings()).toMatchObject({ attackAlerts: false, haptics: false });
  });

  it('stops telling a listener that unsubscribed', async () => {
    const app = openApp();
    const listener = jest.fn();
    app.subscribeToAppSettings(listener)();

    await app.updateAppSettings({ keepScreenOn: false });

    expect(listener).not.toHaveBeenCalled();
  });
});
