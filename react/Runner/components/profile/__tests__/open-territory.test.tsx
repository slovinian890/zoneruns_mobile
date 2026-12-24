import { Text } from 'react-native';
import { ExpoRoot, Stack, Tabs, router, useLocalSearchParams } from 'expo-router';
import { store } from 'expo-router/build/global-state/router-store';
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs';

import { parseMapSpot, territorySpot, useOpenTerritoryOnMap, type MapJumpParams } from '../map-spot';
import type { ProfileTile } from '@/services/profileCardService';

const { act, create } = jest.requireActual('react-test-renderer');

const tiles: ProfileTile[] = [[10, 5, 1], [11, 5, 1], [12, 5, 1]];

let mapTabParams: MapJumpParams;
let openTerritory: (tiles: ProfileTile[]) => void;

function MapTab() {
  mapTabParams = useLocalSearchParams<MapJumpParams>();
  return <Text>Map</Text>;
}

const RunTab = () => <Text>Run</Text>;

function Opener() {
  openTerritory = useOpenTerritoryOnMap();
  return <Text>Profile</Text>;
}

const routes = inMemoryContext({
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(tabs)/_layout': () => <Tabs />,
  '(tabs)/index': RunTab,
  '(tabs)/map': MapTab,
  '(tabs)/profile': Opener,
  'user-profile': Opener,
});

/** The screens of the root stack, bottom first. */
const openScreens = () => store.state?.routes[0].state?.routes.map((route) => route.name);

let app: ReturnType<typeof create>;

beforeEach(async () => {
  jest.useFakeTimers();
  mapTabParams = {};
  await act(async () => {
    app = create(<ExpoRoot context={routes} location="/" />);
  });
});

afterEach(async () => {
  await act(async () => app.unmount());
  jest.useRealTimers();
});

const go = (action: () => void) =>
  act(async () => {
    action();
    jest.runOnlyPendingTimers();
  });

describe('useOpenTerritoryOnMap', () => {
  it('goes back from a profile to the Map tab, under the same tabs', async () => {
    await go(() => router.push('/user-profile'));
    expect(openScreens()).toEqual(['(tabs)', 'user-profile']);

    await go(() => openTerritory(tiles));

    expect(openScreens()).toEqual(['(tabs)']);
    expect(store.getRouteInfo().pathname).toBe('/map');
    expect(parseMapSpot(mapTabParams.mapLat, mapTabParams.mapLng)).toEqual(territorySpot(tiles));
  });

  it('switches to the Map tab from another tab', async () => {
    await go(() => router.navigate('/(tabs)/profile'));
    expect(store.getRouteInfo().pathname).toBe('/profile');

    await go(() => openTerritory(tiles));

    expect(openScreens()).toEqual(['(tabs)']);
    expect(store.getRouteInfo().pathname).toBe('/map');
    expect(parseMapSpot(mapTabParams.mapLat, mapTabParams.mapLng)).toEqual(territorySpot(tiles));
  });

  it('gives every jump its own id, also to the same place', async () => {
    await go(() => router.push('/user-profile'));
    await go(() => openTerritory(tiles));
    const firstJump = mapTabParams.mapJump;
    jest.advanceTimersByTime(5000);
    await go(() => router.push('/user-profile'));
    await go(() => openTerritory(tiles));

    expect(firstJump).toBeTruthy();
    expect(mapTabParams.mapJump).not.toBe(firstJump);
  });

  it('stays where it is without tiles', async () => {
    await go(() => router.push('/user-profile'));
    await go(() => openTerritory([]));
    expect(openScreens()).toEqual(['(tabs)', 'user-profile']);
  });
});
