import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { HeroSprite } from '@/components/hero-sprite';
import { TileBanner } from '@/components/profile/tile-banner';
import { LockCard } from '@/components/run/lock-card';
import { Avatar } from '@/components/ui/avatar';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { HEAT_COLORS } from '@/constants/heat-colors';
import { HEX_SKIN_STOPS, tileLookOf } from '@/constants/hex-skins';
import { AuroraColors, BorderRadius } from '@/constants/theme';
import { useCardMap, useSampleRun } from '@/hooks/use-sample-run';
import type { PremiumLead } from '@/services/premiumRequest';
import { getCachedMyCard, type ProfileCard, type ProfileTile } from '@/services/profileCardService';
import type { PremiumHexSkin } from '@/services/supabase';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

type Skin = Exclude<PremiumHexSkin, 'solid'>;
const isSkin = (pick?: string): pick is Skin => !!pick && pick in HEX_SKIN_STOPS;

/** With fewer tiles than this the picture would be one or two giant hexagons. */
const MIN_OWN_TILES = 12;

/** For someone with hardly any tiles yet: a patch of land as it may look after a few runs. */
const SAMPLE_TILES: ProfileTile[] = [-3, -2, -1, 0, 1, 2, 3].flatMap((col) =>
  [-2, -1, 0, 1, 2]
    .map((row): ProfileTile => [col, row - Math.floor(col / 2), 2 + (Math.abs(col * 3 + row) % 4)])
    .filter((_, i) => Math.abs(col) + Math.abs(i - 2) <= 4),
);

const breathe = { from: { transform: [{ scale: 1 }] }, to: { transform: [{ scale: 1.07 }] } };
const glow = { from: { opacity: 0.7 }, to: { opacity: 1 } };
/** Three pictures on top of each other take turns. */
const takeTurns = { '0%': { opacity: 1 }, '28%': { opacity: 1 }, '36%': { opacity: 0 }, '92%': { opacity: 0 }, '100%': { opacity: 1 } };
const TURN_MS = 9000;

interface SceneProps {
  width: number;
  height: number;
  pick?: string;
  card: ProfileCard | null;
}

/** Slowly comes closer and goes back, so the picture is never quite still. */
function Breathing({ children }: { children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  return (
    <Animated.View
      style={
        !reducedMotion && {
          animationName: breathe,
          animationDuration: '6s',
          animationTimingFunction: 'ease-in-out',
          animationIterationCount: 'infinite',
          animationDirection: 'alternate',
        }
      }>
      {children}
    </Animated.View>
  );
}

const tilesOf = (card: ProfileCard | null) => (card && card.cells?.length >= MIN_OWN_TILES ? card.cells : SAMPLE_TILES);

function SkinsScene({ width, height, pick, card }: SceneProps) {
  const reducedMotion = useReducedMotion();
  const tiles = tilesOf(card);
  const skins: Skin[] = isSkin(pick) ? [pick] : reducedMotion ? ['gold'] : ['gold', 'rainbow', 'sparkle'];
  return (
    <Breathing>
      <View style={{ width, height }}>
        {skins.map((skin, i) => (
          <Animated.View
            key={skin}
            style={[
              StyleSheet.absoluteFill,
              skins.length > 1 && {
                animationName: takeTurns,
                animationDuration: TURN_MS,
                // Negative, so each one starts partway through its turn.
                animationDelay: -((skins.length - i) % skins.length) * (TURN_MS / skins.length),
                animationIterationCount: 'infinite',
              },
            ]}>
            <TileBanner tiles={tiles} color={DEFAULT_TRAIL_COLOR} skin={skin} width={width} height={height} fadeFrom={1} />
          </Animated.View>
        ))}
      </View>
    </Breathing>
  );
}

function BannerScene({ width, height, pick, card }: SceneProps) {
  return (
    <>
      <TileBanner tiles={tilesOf(card)} color={card?.trail_color ?? DEFAULT_TRAIL_COLOR} theme={pick} width={width} height={height} fadeFrom={1} />
      {card?.hero && (
        <View style={styles.middle}>
          <HeroSprite slug={card.hero.slug} tier={card.hero.tier} size={112} animated />
        </View>
      )}
    </>
  );
}

/** A big symbol in front of the runner's tiles. */
function SymbolScene({ width, height, card, icon, color }: SceneProps & { icon: IconSymbolName; color: string }) {
  return (
    <>
      <TileBanner tiles={tilesOf(card)} color={color} width={width} height={height} fadeFrom={1} />
      <View style={styles.middle}>
        <Breathing>
          <View style={styles.symbol}>
            <IconSymbol name={icon} size={44} color={AuroraColors.text} />
          </View>
        </Breathing>
      </View>
    </>
  );
}

const GhostScene = (props: SceneProps) => <SymbolScene {...props} icon="ghost.fill" color={AuroraColors.zoneRival} />;
const ClockScene = (props: SceneProps) => (
  <SymbolScene {...props} icon="clock.fill" color={props.card?.trail_color ?? DEFAULT_TRAIL_COLOR} />
);
const TilesScene = (props: SceneProps) => (
  <SymbolScene {...props} icon="coins.fill" color={props.card?.trail_color ?? DEFAULT_TRAIL_COLOR} />
);

const HEAT_RADIUS = 17;
const HEAT_PULSES = ['2.2s', '3s', '3.9s'];

/** An example, not the real map: hottest in the middle, with some chance in it. */
function heatPaths(width: number, height: number) {
  const paths = new Map<string, { color: number; pulse: number; d: string }>();
  const rise = HEAT_RADIUS * Math.sqrt(3);
  const r = HEAT_RADIUS * 0.94;
  for (let col = 0; col * HEAT_RADIUS * 1.5 < width + HEAT_RADIUS; col++) {
    for (let row = 0; row * rise < height + rise; row++) {
      const x = col * HEAT_RADIUS * 1.5;
      const y = row * rise + (col % 2 ? rise / 2 : 0);
      const chance = Math.abs(Math.sin((row * 12.9 + col * 78.2 + 8) * 43.7)) % 1;
      const heat = 1.15 - Math.hypot((x - width * 0.5) / (width * 0.52), (y - height * 0.48) / (height * 0.85)) - chance * 0.45;
      if (heat < 0.2) continue;
      const color = Math.min(HEAT_COLORS.length - 2, Math.floor(heat * 5));
      const pulse = (col + row) % HEAT_PULSES.length;
      const corners = Array.from({ length: 6 }, (_, i) => `${(x + r * Math.cos((i * Math.PI) / 3)).toFixed(1)} ${(y + r * Math.sin((i * Math.PI) / 3)).toFixed(1)}`);
      const key = `${pulse}-${color}`;
      paths.set(key, { color, pulse, d: `${paths.get(key)?.d ?? ''}M${corners.join('L')}Z` });
    }
  }
  return [...paths.values()];
}

function HeatScene({ width, height }: SceneProps) {
  const reducedMotion = useReducedMotion();
  const paths = useMemo(() => heatPaths(width, height), [width, height]);
  return HEAT_PULSES.map((animationDuration, pulse) => (
    <Animated.View
      key={animationDuration}
      style={[
        StyleSheet.absoluteFill,
        !reducedMotion && {
          animationName: glow,
          animationDuration,
          animationTimingFunction: 'ease-in-out',
          animationIterationCount: 'infinite',
          animationDirection: 'alternate',
        },
      ]}>
      <Svg width={width} height={height}>
        {paths
          .filter((path) => path.pulse === pulse)
          .map(({ color, d }) => (
            <Path key={color} d={d} fill={`rgb(${HEAT_COLORS[color].join(',')})`} fillOpacity={0.85} />
          ))}
      </Svg>
    </Animated.View>
  ));
}

function FramesScene({ height, pick, card }: SceneProps) {
  const photo = card?.avatar_url;
  const big = height * 0.5;
  return (
    <View style={[styles.middle, styles.row, { gap: height * 0.24 }]}>
      <Avatar uri={photo} size={height * 0.28} frame={pick === 'victory' ? 'aurora' : 'victory'} />
      <Avatar uri={photo} size={big} frame={pick ?? 'aurora'} animatedFrame />
      <Avatar uri={photo} size={height * 0.28} frame={pick === 'heartbeat' ? 'conquest' : 'heartbeat'} />
    </View>
  );
}

function CompetitiveScene() {
  return (
    <View style={[styles.middle, styles.row, styles.runs]}>
      {[0, 1, 2, 3, 4].map((run) => {
        const isUsed = run < 2;
        return (
          <View key={run} style={[styles.run, isUsed ? styles.runUsed : { opacity: 1 - (run - 2) * 0.3 }]}>
            <IconSymbol
              name={isUsed ? 'checkmark' : 'trophy.fill'}
              size={20}
              color={isUsed ? AuroraColors.textMuted : AuroraColors.onPrimary}
            />
          </View>
        );
      })}
    </View>
  );
}

function GroupsScene() {
  return (
    <View style={styles.middle}>
      <View style={styles.places}>
        {Array.from({ length: 40 }, (_, place) => (
          <View key={place} style={[styles.placeDot, place >= 20 && styles.newPlace]} />
        ))}
      </View>
    </View>
  );
}

function LockScreenScene({ card }: SceneProps) {
  const color = card?.trail_color ?? DEFAULT_TRAIL_COLOR;
  const sample = useSampleRun(true);
  const map = useCardMap(sample, color);
  return <View style={styles.lockScreen}>{sample && <LockCard look="map" sample={sample} map={map} tileLook={tileLookOf('solid', color)} />}</View>;
}

const LIVE_RADIUS = 21;
/** An example run, as [column, row], from the bottom left around to the right. */
const LIVE_TILES = [[0, 3], [1, 2], [1, 1], [2, 1], [3, 0], [4, 1], [5, 0], [6, 1], [7, 1], [8, 2], [9, 1]];
const LIVE_ROUND_MS = 6000;
const LIVE_STEP_MS = 320;
const fillIn = {
  '0%': { opacity: 0, transform: [{ scale: 0.3 }] },
  '7%': { opacity: 1, transform: [{ scale: 1 }] },
  '88%': { opacity: 1, transform: [{ scale: 1 }] },
  '95%': { opacity: 0, transform: [{ scale: 1 }] },
  '100%': { opacity: 0, transform: [{ scale: 1 }] },
};

/** Tiles filling in one after another, like on the map. */
function LiveScene({ width, height, card }: SceneProps) {
  const reducedMotion = useReducedMotion();
  const color = card?.trail_color ?? DEFAULT_TRAIL_COLOR;
  const size = LIVE_RADIUS * 2;
  const rise = LIVE_RADIUS * Math.sqrt(3);
  const left = (width - 9 * LIVE_RADIUS * 1.5 - size) / 2;
  // They fill the rows from 0.5 to 4, each in the middle of a picture a little taller than itself.
  const top = (height - 4.5 * rise - (size - rise)) / 2;
  const corners = Array.from({ length: 6 }, (_, i) => `${LIVE_RADIUS + (LIVE_RADIUS - 1.5) * Math.cos((i * Math.PI) / 3)} ${LIVE_RADIUS + (LIVE_RADIUS - 1.5) * Math.sin((i * Math.PI) / 3)}`);
  return LIVE_TILES.map(([col, row], i) => (
    <Animated.View
      key={`${col},${row}`}
      style={[
        { position: 'absolute', left: left + col * LIVE_RADIUS * 1.5, top: top + row * rise + (col % 2 ? rise / 2 : 0) },
        !reducedMotion && {
          animationName: fillIn,
          animationDuration: LIVE_ROUND_MS,
          animationDelay: i * LIVE_STEP_MS,
          animationFillMode: 'backwards',
          animationIterationCount: 'infinite',
        },
      ]}>
      <Svg width={size} height={size}>
        <Path d={`M${corners.join('L')}Z`} fill={color} fillOpacity={0.45 + 0.045 * i} stroke={color} strokeWidth={1.5} />
      </Svg>
    </Animated.View>
  ));
}

const SCENES: Record<PremiumLead, (props: SceneProps) => ReactNode> = {
  heat: HeatScene,
  skins: SkinsScene,
  frames: FramesScene,
  banner: BannerScene,
  ghost: GhostScene,
  competitive: CompetitiveScene,
  groups: GroupsScene,
  clock: ClockScene,
  tiles: TilesScene,
  lockscreen: LockScreenScene,
  live: LiveScene,
};

interface LeadPictureProps {
  lead?: PremiumLead;
  pick?: string;
  width: number;
  height: number;
}

/** Shows the locked thing itself, on the runner's own tiles and photo where it can. */
export function LeadPicture({ lead = 'skins', pick, width, height }: LeadPictureProps) {
  const [card, setCard] = useState<ProfileCard | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  useEffect(() => {
    getCachedMyCard()
      .then(setCard)
      .catch(() => {})
      .finally(() => setIsLoaded(true));
  }, []);

  // The lead comes from a link, so it can be anything.
  const Scene = SCENES[lead] ?? SkinsScene;
  return (
    <View
      style={[styles.picture, { width, height }]}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {/* Not before the card is there, or the sample tiles would flash first. */}
      {isLoaded && width > 0 && <Scene width={width} height={height} pick={pick} card={card} />}
      <LinearGradient
        colors={['rgba(30, 30, 34, 0)', AuroraColors.surfaceSolid]}
        style={styles.fade}
        pointerEvents="none"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  picture: { overflow: 'hidden', backgroundColor: AuroraColors.mapGround },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 40 },
  middle: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row' },
  lockScreen: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#3A4256' },
  symbol: {
    width: 88,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(15, 15, 15, 0.72)',
  },
  runs: { gap: 8 },
  run: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: AuroraColors.accentAmber },
  runUsed: { backgroundColor: AuroraColors.surfaceStrong },
  places: { flexDirection: 'row', flexWrap: 'wrap', width: 10 * 14 + 9 * 7, gap: 7 },
  placeDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: AuroraColors.textMuted },
  newPlace: { backgroundColor: AuroraColors.zoneMine },
});
