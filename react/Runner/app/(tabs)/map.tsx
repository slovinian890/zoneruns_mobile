import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import BountyAmountModal from '@/components/bounty-amount-modal';
import { LayersMenu } from '@/components/map/layers-menu';
import { RoundButton } from '@/components/map/map-controls';
import { MapSheet } from '@/components/map/map-sheet';
import { PickingSheet } from '@/components/map/picking-sheet';
import { isMine, landKey, toTilesMessage, type Viewer } from '@/components/map/tile-data';
import { TileMap } from '@/components/map/tile-map';
import { TileSheet } from '@/components/map/tile-sheet';
import { parseMapSpot, type MapJumpParams, type MapSpot } from '@/components/profile/map-spot';
import { ThemedText } from '@/components/themed-text';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';
import { useLands } from '@/hooks/use-lands';
import { useMapTiles } from '@/hooks/use-map-tiles';
import { getCurrentUser } from '@/services/authService';
import { getCurrentLocation, subscribeToCurrentLocation } from '@/services/currentLocation';
import { getMyActiveGroup } from '@/services/groupsService';
import * as Haptics from '@/services/haptics';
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
  const { tiles, view, showArea, reload } = useMapTiles();
  const lands = useLands(tiles);

  const [viewer, setViewer] = useState<Viewer>({ userId: null, groupId: null });
  const [coins, setCoins] = useState(0);
  const [isPremium, setIsPremium] = useState(false);

  const [shownLand, setShownLand] = useState<ShownLand>('you');
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isHeatOn, setIsHeatOn] = useState(false);
  const [heatTiles, setHeatTiles] = useState<HexHeatCell[]>([]);

  const [openId, setOpenId] = useState<HexCellId | null>(null);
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
  }, [mapLat, mapLng, mapJump]);

  const refreshCoins = useCallback(async () => {
    const { stats } = await getCurrentUserStats();
    if (stats) setCoins(stats.coins ?? 0);
  }, []);

  useFocusEffect(
    useCallback(() => {
      getCachedCoins().then((cached) => cached !== null && setCoins(cached));
      getCachedIsPremium().then((cached) => cached !== null && setIsPremium(cached));
      void refreshCoins();
      getCurrentProfile().then(({ profile }) => setIsPremium(!!profile?.is_premium));
      Promise.all([getCurrentUser(), getMyActiveGroup()]).then(([user, group]) =>
        setViewer({ userId: user?.id ?? null, groupId: group?.group_id ?? null }),
      );
      // A run, a new skin or a rival may have changed the tiles meanwhile.
      void reload();
    }, [refreshCoins, reload]),
  );

  // ── Hot zones ──
  const loadHeat = useCallback(async (bounds: MapBounds) => {
    const cells = await getHexHeatInBounds(bounds);
    if (view.current === bounds) setHeatTiles(cells);
  }, [view]);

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
          setIsHeatOn(true);
        },
      });
      return;
    }
    if (!isHeatOn && view.current) void loadHeat(view.current);
    setIsHeatOn(!isHeatOn);
  };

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

  const onTap = (id: HexCellId) => {
    setIsMenuOpen(false);
    if (isPicking) {
      pick(id);
      return;
    }
    const tile = tilesById.get(hexCellKey(id));
    const isShown = !!tile && (shownLand === 'you' || !!tile.ownerGroupId);
    if (isShown) Haptics.selectionAsync();
    setOpenId(isShown ? id : null);
  };

  const startPicking = (first: HexCellId[]) => {
    setIsMenuOpen(false);
    setOpenId(null);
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
      await Promise.all([reload(), refreshCoins()]);
    } else {
      showError('The tile wasn’t raised', FORTIFY_PROBLEMS[result.reason ?? ''] ?? TRY_AGAIN);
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

  const isSheetOpen = isPicking || !!openTile;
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
        location={location}
        focus={focus}
        tiles={tilesMessage}
        onlyGroups={shownLand === 'groups'}
        picked={picked}
        openTile={openTile && openId}
        heat={heat}
        isOnScreen={isOnScreen}
        coveredTop={insets.top + Spacing.sm + controlsHeight}
        coveredBottom={isSheetOpen ? Math.max(sheetHeight, barHeight) : barHeight}
        onMove={onMove}
        onTap={onTap}
      />

      <View style={[styles.top, { top: insets.top + Spacing.sm }]} pointerEvents="box-none">
        <View style={styles.controls} onLayout={({ nativeEvent }) => setControlsHeight(nativeEvent.layout.height)}>
          <View style={[styles.switch, Shadows.card]}>
            <SegmentedControl
              segments={[
                { key: 'you', label: 'You' },
                { key: 'groups', label: 'Groups' },
              ]}
              value={shownLand}
              onChange={(key) => {
                setShownLand(key as ShownLand);
                setOpenId(null);
              }}
            />
          </View>
          <RoundButton
            icon="square.3.layers.3d"
            label="More on the map"
            active={isMenuOpen || isHeatOn}
            onPress={() => setIsMenuOpen(!isMenuOpen)}
          />
          <RoundButton
            icon="location.north.fill"
            label="Show where I am"
            onPress={() => location && setFocus({ latitude: location.latitude, longitude: location.longitude })}
          />
        </View>
        {isMenuOpen && (
          <LayersMenu
            isHeatOn={isHeatOn}
            isHeatLocked={!isPremium}
            onHeat={toggleHeat}
            onPickTiles={() => startPicking([])}
          />
        )}
      </View>

      {isSheetOpen && (
        <MapSheet
          // A new sheet slides in when picking starts, instead of the same one changing its contents.
          key={isPicking ? 'picking' : 'tile'}
          onClose={isPicking ? stopPicking : () => setOpenId(null)}
          onHeight={setSheetHeight}>
          {isPicking ? (
            <PickingSheet
              count={picked.length}
              problem={pickingProblem}
              onCancel={stopPicking}
              onDone={() => setBountyTiles(picked)}
            />
          ) : (
            openTile && (
              <TileSheet
                tile={openTile}
                viewer={viewer}
                land={lands.get(landKey(openTile))}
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
