import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import BountyAmountModal from '@/components/bounty-amount-modal';
import { BuySheet } from '@/components/map/buy-sheet';
import { ClockCard } from '@/components/map/clock-card';
import { LayersMenu } from '@/components/map/layers-menu';
import { LiveCard } from '@/components/map/live-card';
import { toLiveMessage } from '@/components/map/live-script';
import { RoundButton } from '@/components/map/map-controls';
import type { MapPageHandle } from '@/components/map/map-page-view';
import { MapSheet } from '@/components/map/map-sheet';
import { PickingSheet } from '@/components/map/picking-sheet';
import { isMine, landKey, toTilesMessage, type Viewer } from '@/components/map/tile-data';
import { TileMap } from '@/components/map/tile-map';
import { TileSheet } from '@/components/map/tile-sheet';
import { parseMapSpot, type MapJumpParams, type MapSpot } from '@/components/profile/map-spot';
import { ThemedText } from '@/components/themed-text';
import { tourTarget } from '@/components/tour/tour-targets';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';
import { useLands } from '@/hooks/use-lands';
import { useLiveRuns } from '@/hooks/use-live-runs';
import { useMapTiles } from '@/hooks/use-map-tiles';
import { useTileOffer } from '@/hooks/use-tile-offer';
import { getCurrentUser } from '@/services/authService';
import { getCurrentLocation, subscribeToCurrentLocation } from '@/services/currentLocation';
import { getMyActiveGroup } from '@/services/groupsService';
import * as Haptics from '@/services/haptics';
import { keepSame } from '@/services/keepSame';
import { getCachedLocation } from '@/services/locationTask';
import { askForPremium } from '@/services/premiumRequest';
import { getCachedIsPremium, getCurrentProfile } from '@/services/profileService';
import { getCachedCoins, getCurrentUserStats } from '@/services/statsService';
import type { HexHeatCell } from '@/services/supabase';
import {
  cancelMyBounty,
  fortifyHex,
  getHexHeatInBounds,
  hexCellKey,
  MAX_BOUNTY_HEXES,
  placeBounty,
  toggleBountyHex,
  type HexCellId,
  type MapBounds,
} from '@/services/territoryService';
import { getTileClocks, TILE_DAYS, type TileClock } from '@/services/tileClocks';
import { buyTiles, describeProblem } from '@/services/tileShop';
import { showError, showSuccess } from '@/services/toast';

const FORTIFY_PROBLEMS: Record<string, string> = {
  not_owner: 'This tile isn’t yours any more.',
  not_claimed: 'This tile isn’t yours any more.',
  max_level: 'This tile is already as strong as it gets.',
  insufficient_coins: 'You don’t have enough coins.',
};
const BOUNTY_PROBLEMS: Record<string, string> = {
  invalid_target: 'Only a rival’s tile can have a bounty.',
  insufficient_coins: 'You don’t have enough coins.',
  amount_too_small: 'Every tile needs at least one coin.',
  invalid_hex_count: `Pick between 1 and ${MAX_BOUNTY_HEXES} tiles.`,
};
const TRY_AGAIN = 'Check your internet and try again.';

type ShownLand = 'you' | 'groups';

/** The runner's place: from the Run tab's GPS, or where the phone last was. */
function useMyLocation(): MapSpot | null {
  const live = useSyncExternalStore(subscribeToCurrentLocation, getCurrentLocation);
  const [last, setLast] = useState<MapSpot | null>(null);
  useEffect(() => {
    getCachedLocation().then(setLast);
  }, []);
  return live ?? last;
}

export default function MapScreen() {
  useAmbientVariant('default');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const isOnScreen = useIsFocused();

  const location = useMyLocation();
  const { tiles, area, view, showArea, reload } = useMapTiles();
  const lands = useLands(tiles);

  const [viewer, setViewer] = useState<Viewer>({ userId: null, groupId: null });
  const [coins, setCoins] = useState(0);
  const [isPremium, setIsPremium] = useState(false);

  const [shownLand, setShownLand] = useState<ShownLand>('you');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isHeatOn, setIsHeatOn] = useState(false);
  const [heatTiles, setHeatTiles] = useState<HexHeatCell[]>([]);

  const map = useRef<MapPageHandle>(null);
  const [isLiveWanted, setIsLiveWanted] = useState(false);
  const isLiveOn = isLiveWanted && isPremium;
  const { runs: liveRuns, hasFailed: hasLiveFailed } = useLiveRuns(isLiveOn && isOnScreen, view);
  const liveMessage = useMemo(() => toLiveMessage(isLiveOn ? liveRuns : null), [isLiveOn, liveRuns]);

  const [isClockOn, setIsClockOn] = useState(false);
  const [myClocks, setMyClocks] = useState<TileClock[] | null>(null);
  const [nearbyClocks, setNearbyClocks] = useState<TileClock[]>([]);

  const [openId, setOpenId] = useState<HexCellId | null>(null);
  /** Free tiles the runner may want to buy. */
  const [wanted, setWanted] = useState<HexCellId[]>([]);
  const offer = useTileOffer(wanted, isPremium);
  const [isPicking, setIsPicking] = useState(false);
  const [picked, setPicked] = useState<HexCellId[]>([]);
  const [pickingProblem, setPickingProblem] = useState<string | null>(null);
  const [bountyTiles, setBountyTiles] = useState<HexCellId[]>([]);
  const [isBusy, setIsBusy] = useState(false);

  const [controlsHeight, setControlsHeight] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(0);

  // ── "Show on the map" from a profile, and the arrow button ──
  const { mapLat, mapLng, mapJump } = useLocalSearchParams<MapJumpParams>();
  const [focus, setFocus] = useState<MapSpot | null>(() => (mapJump ? parseMapSpot(mapLat, mapLng) : null));
  // The params stay on this tab after they're used, so only a new jump may move the map.
  const lastJump = useRef(mapJump);
  useEffect(() => {
    if (!mapJump || mapJump === lastJump.current) return;
    lastJump.current = mapJump;
    const spot = parseMapSpot(mapLat, mapLng);
    if (!spot) return;
    setFocus(spot);
    setShownLand('you');
    setOpenId(null);
    setWanted([]);
  }, [mapLat, mapLng, mapJump]);

  const refreshCoins = useCallback(async () => {
    const { stats } = await getCurrentUserStats();
    if (stats) setCoins(stats.coins ?? 0);
  }, []);

  const loadMyClocks = useCallback(async () => {
    const answer = await getTileClocks();
    if (answer) setMyClocks((shown) => keepSame(shown, answer));
    return !!answer;
  }, []);

  // Everybody's, for the tiles that were just loaded.
  useEffect(() => {
    if (!area) return;
    let isLatest = true;
    getTileClocks(area).then((answer) => isLatest && answer && setNearbyClocks((shown) => keepSame(shown, answer)));
    return () => {
      isLatest = false;
    };
  }, [area]);

  /** For after something changed the tiles. */
  const reloadAll = useCallback(() => Promise.all([reload(), loadMyClocks()]), [reload, loadMyClocks]);

  useFocusEffect(
    useCallback(() => {
      getCachedCoins().then((cached) => cached !== null && setCoins(cached));
      getCachedIsPremium().then((cached) => cached !== null && setIsPremium(cached));
      void refreshCoins();
      getCurrentProfile().then(({ profile }) => setIsPremium(!!profile?.is_premium));
      Promise.all([getCurrentUser(), getMyActiveGroup()]).then(([user, group]) =>
        setViewer((shown) => keepSame(shown, { userId: user?.id ?? null, groupId: group?.group_id ?? null })),
      );
      // A run, a new skin or a rival may have changed the tiles meanwhile.
      void reloadAll();
    }, [refreshCoins, reloadAll]),
  );

  // ── Who is running now ──
  const showLive = () => {
    setIsClockOn(false);
    setIsHeatOn(false);
    setIsLiveWanted(true);
  };

  const toggleLive = () => {
    setIsMenuOpen(false);
    if (isLiveOn) setIsLiveWanted(false);
    else if (isPremium) showLive();
    else {
      askForPremium(router, 'live', {
        onUnlocked: () => {
          setIsPremium(true);
          showLive();
        },
      });
    }
  };

  // ── Hot zones ──
  const loadHeat = async (bounds: MapBounds) => {
    const cells = await getHexHeatInBounds(bounds);
    if (view.current === bounds) setHeatTiles(cells);
  };

  const onMove = (bounds: MapBounds) => {
    showArea(bounds);
    if (isHeatOn) void loadHeat(bounds);
  };

  const toggleHeat = () => {
    setIsMenuOpen(false);
    if (!isPremium) {
      askForPremium(router, 'heat', {
        onUnlocked: () => {
          setIsPremium(true);
          if (view.current) void loadHeat(view.current);
          setIsClockOn(false);
          setIsLiveWanted(false);
          setIsHeatOn(true);
        },
      });
      return;
    }
    if (!isHeatOn && view.current) void loadHeat(view.current);
    setIsClockOn(false);
    setIsLiveWanted(false);
    setIsHeatOn(!isHeatOn);
  };

  // ── How long the tiles have left ──
  const toggleClock = async () => {
    setIsMenuOpen(false);
    setIsHeatOn(false);
    setIsLiveWanted(false);
    setIsClockOn(!isClockOn);
    if (isClockOn || myClocks || (await loadMyClocks())) return;
    setIsClockOn(false);
    showError('The days didn’t load', TRY_AGAIN);
  };

  const getMoreDays = () =>
    askForPremium(router, 'clock', {
      onUnlocked: () => {
        setIsPremium(true);
        void reloadAll();
      },
    });

  // The nearby ones come last because they are the newest: the map and the sheet use the last one of a tile.
  const clocks = useMemo(() => [...(myClocks ?? []), ...nearbyClocks], [myClocks, nearbyClocks]);
  const hoursById = useMemo(
    () => new Map(clocks.map(([col, row, hours]) => [hexCellKey({ col, row }), hours])),
    [clocks],
  );

  const heat = useMemo(
    () => (isHeatOn ? heatTiles.map((tile): [number, number, number] => [tile.hexCol, tile.hexRow, tile.flipCount]) : null),
    [isHeatOn, heatTiles],
  );

  // ── Tiles ──
  const labels = useMemo(() => {
    const texts = new Map<string, string>();
    for (const tile of tiles) {
      const key = landKey(tile);
      const land = lands.get(key);
      if (!land || texts.has(key)) continue;
      const name = !tile.ownerGroupId && tile.userId === viewer.userId ? 'You' : land.name;
      texts.set(key, land.tiles ? `${name} · ${land.tiles.toLocaleString('en-US')}` : name);
    }
    return texts;
  }, [tiles, lands, viewer.userId]);
  const tilesMessage = useMemo(() => toTilesMessage(tiles, viewer, labels), [tiles, viewer, labels]);

  const tilesById = useMemo(
    () => new Map(tiles.map((tile) => [hexCellKey({ col: tile.hexCol, row: tile.hexRow }), tile])),
    [tiles],
  );
  const openTile = openId ? (tilesById.get(hexCellKey(openId)) ?? null) : null;

  const pick = (id: HexCellId) => {
    const tile = tilesById.get(hexCellKey(id));
    const isRival = !!tile && !isMine(tile, viewer);
    const isFull = picked.length >= MAX_BOUNTY_HEXES && !picked.some((other) => hexCellKey(other) === hexCellKey(id));
    if (!isRival || isFull) {
      setPickingProblem(isFull ? `${MAX_BOUNTY_HEXES} tiles is the most at once.` : 'Only a rival’s tile can have a bounty.');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return;
    }
    setPickingProblem(null);
    setPicked(toggleBountyHex(picked, id));
    Haptics.selectionAsync();
  };

  /** Taps on free tiles. With Premium they add up, so several can be bought at once. */
  const want = (id: HexCellId) => {
    const others = wanted.filter((other) => hexCellKey(other) !== hexCellKey(id));
    const isNew = others.length === wanted.length;
    setOpenId(null);
    setWanted(isNew ? [...(isPremium ? others : []), id] : others);
    Haptics.selectionAsync();
  };

  const onTap = (id: HexCellId, isCloseUp: boolean) => {
    setIsMenuOpen(false);
    if (isBusy) return;
    if (isPicking) {
      pick(id);
      return;
    }
    const tile = tilesById.get(hexCellKey(id));
    const isShown = !!tile && (shownLand === 'you' || !!tile.ownerGroupId);
    if (!tile && isCloseUp && shownLand === 'you') {
      want(id);
      return;
    }
    if (isShown) Haptics.selectionAsync();
    setWanted([]);
    setOpenId(isShown ? id : null);
  };

  const startPicking = (first: HexCellId[]) => {
    setIsMenuOpen(false);
    setIsClockOn(false);
    setOpenId(null);
    setWanted([]);
    setPicked(first);
    setPickingProblem(null);
    setIsPicking(true);
  };
  const stopPicking = () => {
    setIsPicking(false);
    setPicked([]);
  };

  const openOwner = () => {
    if (!openTile) return;
    if (openTile.ownerGroupId) router.push({ pathname: '/group-detail', params: { groupId: openTile.ownerGroupId } });
    else router.push({ pathname: '/user-profile', params: { userId: openTile.userId } });
  };

  const fortify = async () => {
    if (!openId) return;
    setIsBusy(true);
    const result = await fortifyHex(openId.col, openId.row);
    if (result.success) {
      showSuccess(`Your tile is now level ${result.new_level}`, `−${result.cost} coins`);
      await Promise.all([reloadAll(), refreshCoins()]);
    } else {
      showError('The tile wasn’t raised', FORTIFY_PROBLEMS[result.reason ?? ''] ?? TRY_AGAIN);
    }
    setIsBusy(false);
  };

  const buy = async (total: number) => {
    setIsBusy(true);
    const result = await buyTiles(wanted, total);
    if (result.success) {
      showSuccess(result.bought === 1 ? 'The tile is yours' : `${result.bought} tiles are yours`, `−${result.total} coins`);
      await Promise.all([reloadAll(), refreshCoins()]);
      setWanted([]);
    } else {
      showError(wanted.length === 1 ? 'The tile wasn’t bought' : 'The tiles weren’t bought', describeProblem(result, wanted.length));
      // The same tiles again, for a new price or the reason why not.
      setWanted([...wanted]);
      await reloadAll();
    }
    setIsBusy(false);
  };

  const takeBountyBack = async () => {
    if (!openId) return;
    setIsBusy(true);
    const result = await cancelMyBounty(openId.col, openId.row);
    if (result.success) {
      showSuccess('Bounty taken back', `+${result.refunded} coins`);
      await Promise.all([reload(), refreshCoins()]);
    } else {
      showError('Your bounty is still there', TRY_AGAIN);
    }
    setIsBusy(false);
  };

  const setBounty = async (amount: number) => {
    setIsBusy(true);
    const result = await placeBounty(bountyTiles, amount);
    setIsBusy(false);
    if (!result.success) {
      showError('The bounty wasn’t set', BOUNTY_PROBLEMS[result.reason ?? ''] ?? TRY_AGAIN);
      return;
    }
    setBountyTiles([]);
    stopPicking();
    showSuccess(
      'Bounty set',
      result.hex_count === 1
        ? `${result.total_charged} coins for whoever frees this tile.`
        : `${result.per_hex_amount} coins on each of ${result.hex_count} tiles, ${result.total_charged} in all.`,
    );
    await Promise.all([reload(), refreshCoins()]);
  };

  const isBuying = !isPicking && wanted.length > 0;
  const isSheetOpen = isPicking || isBuying || !!openTile;
  const barHeight = TAB_BAR_HEIGHT + insets.bottom + Spacing.sm;

  if (!location && !focus) {
    return (
      <View style={styles.waiting}>
        <ThemedText type="body" variant="secondary" style={styles.waitingText}>
          Finding out where you are. If this takes long, open Run and allow your location.
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <TileMap
        ref={map}
        location={location}
        focus={focus}
        tiles={tilesMessage}
        onlyGroups={shownLand === 'groups'}
        picked={isPicking ? picked : wanted}
        openTile={isBuying ? wanted[wanted.length - 1] : openTile && openId}
        heat={heat}
        clocks={isClockOn ? clocks : null}
        live={liveMessage}
        isOnScreen={isOnScreen}
        coveredTop={insets.top + Spacing.sm + controlsHeight}
        coveredBottom={isSheetOpen ? Math.max(sheetHeight, barHeight) : barHeight}
        onMove={onMove}
        onTap={onTap}
        onRunner={(userId) => router.push({ pathname: '/user-profile', params: { userId } })}
      />

      <View style={[styles.top, { top: insets.top + Spacing.sm }]} pointerEvents="box-none">
        <View style={styles.controls} onLayout={({ nativeEvent }) => setControlsHeight(nativeEvent.layout.height)}>
          <View ref={tourTarget('map-switch')} collapsable={false} style={[styles.switch, Shadows.card]}>
            <SegmentedControl
              segments={[
                { key: 'you', label: 'You' },
                { key: 'groups', label: 'Groups' },
              ]}
              value={shownLand}
              onChange={(key) => {
                setShownLand(key as ShownLand);
                setOpenId(null);
                setWanted([]);
              }}
            />
          </View>
          <RoundButton
            ref={tourTarget('map-clock')}
            icon="clock.fill"
            label="Show how long the tiles have left"
            active={isClockOn}
            onPress={toggleClock}
          />
          <RoundButton
            ref={tourTarget('map-layers')}
            icon="square.3.layers.3d"
            label="More on the map"
            active={isMenuOpen || isHeatOn || isLiveOn}
            onPress={() => setIsMenuOpen(!isMenuOpen)}
          />
          <RoundButton
            ref={tourTarget('map-locate')}
            icon="location.north.fill"
            label="Show where I am"
            onPress={() => location && setFocus({ latitude: location.latitude, longitude: location.longitude })}
          />
        </View>
        {isClockOn && myClocks && !isMenuOpen && (
          <ClockCard myClocks={myClocks} isPremium={isPremium} onGetMoreDays={getMoreDays} />
        )}
        {isLiveOn && !isMenuOpen && (
          <LiveCard runs={liveRuns} hasFailed={hasLiveFailed} onFind={(id) => map.current?.send({ type: 'findRunner', id })} />
        )}
        {isMenuOpen && (
          <LayersMenu
            isLiveOn={isLiveOn}
            isHeatOn={isHeatOn}
            isPremium={isPremium}
            onLive={toggleLive}
            onHeat={toggleHeat}
            onPickTiles={() => startPicking([])}
          />
        )}
      </View>

      {isSheetOpen && (
        <MapSheet
          // A new sheet slides in when picking starts, instead of the same one changing its contents.
          key={isPicking ? 'picking' : isBuying ? 'buying' : 'tile'}
          onClose={isPicking ? stopPicking : isBuying ? () => setWanted([]) : () => setOpenId(null)}
          onHeight={setSheetHeight}>
          {isPicking ? (
            <PickingSheet
              count={picked.length}
              problem={pickingProblem}
              onCancel={stopPicking}
              onDone={() => setBountyTiles(picked)}
            />
          ) : isBuying ? (
            <BuySheet
              count={wanted.length}
              isPremium={isPremium}
              offer={offer}
              coins={coins}
              isBusy={isBusy}
              onBuy={buy}
              onGetPremium={() => askForPremium(router, 'tiles', { onUnlocked: () => setIsPremium(true) })}
              onGetCoins={() => router.push({ pathname: '/store', params: { tab: 'coins' } })}
            />
          ) : (
            openTile && (
              <TileSheet
                tile={openTile}
                viewer={viewer}
                land={lands.get(landKey(openTile))}
                hoursLeft={openId ? hoursById.get(hexCellKey(openId)) : undefined}
                fullDays={isPremium ? TILE_DAYS.premium : TILE_DAYS.free}
                coins={coins}
                isBusy={isBusy}
                onOpenOwner={openOwner}
                onFortify={fortify}
                onAddBounty={() => openId && setBountyTiles([openId])}
                onSelectMore={() => openId && startPicking([openId])}
                onTakeBountyBack={takeBountyBack}
              />
            )
          )}
        </MapSheet>
      )}

      <BountyAmountModal
        visible={bountyTiles.length > 0}
        hexes={bountyTiles}
        myCoins={coins}
        busy={isBusy}
        onClose={() => setBountyTiles([])}
        onConfirm={setBounty}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AuroraColors.mapGround },
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  waitingText: { textAlign: 'center' },
  top: { position: 'absolute', left: Spacing.sm + 2, right: Spacing.sm + 2, gap: Spacing.sm },
  controls: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm - 2 },
  switch: { flex: 1, borderRadius: BorderRadius.full, backgroundColor: AuroraColors.chrome },
});
