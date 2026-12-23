import {
  StyleSheet,
  View,
  ActivityIndicator,
  TouchableOpacity,
  Alert,
  Linking,
  Image,
  Platform,
} from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useEffect, useState, useRef, useCallback } from 'react';
import * as Location from 'expo-location';
import * as Haptics from '@/services/haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderTopPadding } from '@/hooks/use-header-top-padding';
import { BlurView } from 'expo-blur';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { Spacing, AuroraColors, Shadows, Colors } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { GradientButton } from '@/components/ui/gradient-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { StatBlock } from '@/components/ui/stat-block';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import RunningMap from '@/components/running-map';
import RunCountdown from '@/components/run-countdown';
import HexBattleMap from '@/components/hex-battle-map';
import { MapSpot, parseMapSpot, type MapJumpParams } from '@/components/profile/map-spot';
import HexActionModal from '@/components/hex-action-modal';
import BountyAmountModal from '@/components/bounty-amount-modal';
import BountySelectionBar from '@/components/bounty-selection-bar';
import { createRun, secondsToInterval, calculatePace, localDateYmd } from '@/services/runsService';
import { updateUserStatsAfterRun, checkAndAwardAchievements, getCurrentUserStats, getCachedCoins } from '@/services/statsService';
import { getCurrentUser } from '@/services/authService';
import { Run, RouteData, HexCell, HexHeatCell, ClaimTerritoryResult, MyActiveGroup } from '@/services/supabase';
import { getMyActiveGroup } from '@/services/groupsService';
import { getCurrentProfile, getCachedIsPremium } from '@/services/profileService';
import PostRunModal from '@/components/post-run-modal';
import { getTrailColor, DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';
import { startTrackingRunning, stopTrackingRunning, updateRunningTrack } from '@/services/presenceService';
import { isSpotifyConnected, getCurrentlyPlayingTrack, SpotifyTrack } from '@/services/spotifyService';
import {
  getHexesInBounds,
  getHexHeatInBounds,
  getMyTerritoryStats,
  isLoopReady,
  fortifyHex,
  placeBounty,
  cancelMyBounty,
  hexCellKey,
  toggleBountyHex,
  latLngToHexCell,
  isHexAlly,
  distanceMeters,
  MAX_HEX_LEVEL,
  MAX_BOUNTY_HEXES,
  HexCellId,
} from '@/services/territoryService';
import { coinsForDistance } from '@/services/coinsService';
import { getAppSettings } from '@/services/appSettings';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import {
  startBackgroundLocationTracking,
  stopBackgroundLocationTracking,
  setBackgroundLocationListener,
  getCachedLocation,
  cacheLocation,
} from '@/services/locationTask';
import { watchLiveLocation } from '@/services/liveLocation';
import { watchConnection } from '@/services/connectionWatch';
import { startTrack, resumeTrack, trackFix, shouldDisplayFix, TrackState } from '@/services/gpsTracking';
import {
  showLiveRunNotification,
  dismissLiveRunNotification,
  addStopRunActionListener,
  addPauseRunActionListener,
  addResumeRunActionListener,
  setLiveRunPlaybackState,
} from '@/services/liveRunNotificationService';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

// Ignore position changes smaller than this (meters) on the map, so a phone
// lying still doesn't re-render the whole screen every second.
const MIN_PREMIK_PRIKAZA_M = 1;

// The first fix of a session can be one the OS remembered from a while ago.
// Older than this it still paints the map, but can't unlock Start run.
const NAJVECJA_STAROST_PRVE_LOKACIJE_MS = 15_000;

// Last-known hex grid for the Compete screen — painted immediately on entry
// (stale by however long since the last visit) while the real fetch below
// corrects it a moment later. Without this, every entry into Compete sits
// on a neutral-looking map until get_hexes_in_bounds round-trips, which
// reads as "my/others' tiles take forever to show up" even though the data
// itself was already loaded a minute ago.
const HEX_CELLS_CACHE_KEY = 'compete_hex_cells';

function sporociloZaNapakoPolja(reason?: string): string {
  switch (reason) {
    case 'not_owner':
      return "This hex isn't yours.";
    case 'max_level':
      return 'This hex is already fully fortified.';
    case 'insufficient_coins':
      return "You don't have enough coins.";
    default:
      return 'Something went wrong.';
  }
}

function sporociloZaNapakoNagrade(reason?: string): string {
  switch (reason) {
    case 'invalid_target':
      return 'You can only place a bounty on hexes claimed by opponents.';
    case 'insufficient_coins':
      return "You don't have enough coins.";
    case 'amount_too_small':
      return 'The amount is too small for the number of hexes selected.';
    case 'invalid_hex_count':
      return `You can pick between 1 and ${MAX_BOUNTY_HEXES} hexes.`;
    default:
      return 'Something went wrong. Check your internet connection and try again.';
  }
}

// ── View modes ──
type Nacin = 'idle' | 'running' | 'compete';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const headerTopPadding = useHeaderTopPadding();
  const usmerjevalnik = useRouter();

  // ── GPS & permissions ──
  const [lokacija, setLokacija] = useState<Location.LocationObject | null>(null);
  const [sporocilNapake, setSporocilNapake] = useState<string | null>(null);
  const [nalaganje, setNalaganje] = useState(true);
  // True only once a real GPS fix (not the cached last-known position used
  // just to paint the map instantly) has come in — gates the Start run
  // button so a run never seeds its route from a stale cached fix.
  const [lokacijaSveza, setLokacijaSveza] = useState(false);

  // ── Mode ──
  const [nacin, setNacin] = useState<Nacin>('idle');
  useAmbientVariant(nalaganje ? 'loading' : nacin === 'running' ? 'active' : 'default');

  // ── Run state ──
  const [razdalja, setRazdalja] = useState(0);
  const [trajanje, setTrajanje] = useState(0);
  const [zacetniCas, setZacetniCas] = useState<number | null>(null);
  const [pot, setPot] = useState<{ latitude: number; longitude: number }[]>([]);
  const [shranjevanje, setShranjevanje] = useState(false);
  const [pavzirano, setPavzirano] = useState(false);
  // Seconds to count down before recording starts (Settings); 0 = no countdown showing.
  const [odstevanje, setOdstevanje] = useState(0);
  // Count of unique hex cells the GPS trail has already crossed this run —
  // just a live "feel" during the run, not the actual capture (that happens
  // only in ustaviTek via claim_territory_from_run on a closed loop).
  const [steviloPrecrtanihPolj, setSteviloPrecrtanihPolj] = useState(0);
  // Ghost run: chosen before starting, applies to the whole run that follows —
  // doesn't send an "under attack" notification to victims of stolen territory
  // (see claim_territory_from_run); the run itself and the capture still work the same.
  const [duhTek, setDuhTek] = useState(false);
  // Whether Ghost Run has already been used today (see migrations/
  // 019_ghost_run_daily_limit.sql) — refreshed on focus. Starts false
  // (optimistic) so the toggle isn't wrongly disabled before the fetch resolves.
  const [duhTekZeUporabljenDanes, setDuhTekZeUporabljenDanes] = useState(false);

  // ── Refs ──
  // Newest GPS fix, updated on every fix (unlike `lokacija`, which skips tiny
  // changes), so a run always starts from where the runner is right now.
  const zadnjiFixRef = useRef<Location.LocationObject | null>(null);
  const zadnjiPrikazRef = useRef<number | null>(null);
  // Set while a run is recording; gets every fix that sprejmiFix lets through.
  const obdelajFixTekaRef = useRef<((lok: Location.LocationObject) => void) | null>(null);
  const casovnikRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const sledRef = useRef<TrackState>(startTrack(null));
  const narocninaTekZaPrijatelje = useRef<ReturnType<typeof startTrackingRunning> | null>(null);
  const spotifyIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const zadnjaSkladbaRef = useRef<SpotifyTrack | null>(null);
  // Mirrors `razdalja` for the live-run notification's 1s interval tick,
  // which otherwise would only ever see the state as of effect setup.
  const razdaljaRef = useRef(0);
  // Set of "col,row" hex keys crossed so far this run (see hexCellKey) —
  // a ref because it's mutated on every GPS tick and read inside the
  // notification's 1s interval without needing either to re-render on its
  // own. steviloPrecrtanihPoljRef mirrors its size for that same interval,
  // same pattern as razdaljaRef/trajanjeRef below.
  const precrtanaPoljaRef = useRef<Set<string>>(new Set());
  const steviloPrecrtanihPoljRef = useRef(0);
  // Same idea for `trajanje`, so pavza/nadaljevanje can report the latest
  // elapsed time to the lock-screen notification without depending on it.
  const trajanjeRef = useRef(0);
  // Mutable start time used for the elapsed-time math. Shifted forward on
  // resume by however long the pause lasted, so trajanje stays continuous
  // without touching the `zacetniCas` state (which would retrigger the
  // whole background-tracking effect below).
  const zacetniCasRef = useRef<number | null>(null);
  const pavziranoRef = useRef(false);
  const pavzaZacetekRef = useRef<number | null>(null);
  // Why the run is paused: by the runner, by a lost connection, or both. It
  // only continues once neither applies (see posodobiPavzo).
  const rocnaPavzaRef = useRef(false);
  const brezPovezaveRef = useRef(false);
  const [brezPovezave, setBrezPovezave] = useState(false);
  // Always-current ustaviTek/prekiniTek/nadaljujTek, so the notification's
  // actions (wired up once per run start) call the latest version without
  // retriggering the whole background-tracking effect every time
  // razdalja/trajanje change.
  const ustaviTekRef = useRef<() => void>(() => {});
  const prekiniTekRef = useRef<() => void>(() => {});
  const nadaljujTekRef = useRef<() => void>(() => {});
  const spremembaPovezaveRef = useRef<(povezan: boolean) => void>(() => {});

  // ── Post-run modal ──
  const [prikaziModalObjave, setPrikaziModalObjave] = useState(false);
  const [shranjenTek, setShranjenTek] = useState<Run | null>(null);
  const [zadnjiRezultatOzemlja, setZadnjiRezultatOzemlja] = useState<ClaimTerritoryResult | null>(null);
  const [zasluzeniKovanci, setZasluzeniKovanci] = useState(0);

  // ── Trail color ──
  const [barvaSled, setBarvaSled] = useState<string>(DEFAULT_TRAIL_COLOR);

  // ── Competition state ──
  // Same hex grid backs both the Solo and Groups views on the Compete screen
  // — get_hexes_in_bounds already carries each cell's clan ownership (see
  // migrations/017_clan_hex_warfare.sql), so there's no separate
  // group-territory fetch anymore; HexBattleMap's viewMode just changes how
  // it's colored (see hex-battle-map.tsx).
  const [hexCelice, setHexCelice] = useState<HexCell[]>([]);
  const [mojihPolj, setMojihPolj] = useState(0);
  const [uporabnikId, setUporabnikId] = useState<string>('');
  const [pogledOzemlja, setPogledOzemlja] = useState<'posamezniki' | 'skupine'>('posamezniki');
  // The clan (if any) your runs currently claim/heal hexes for — see
  // set_active_group / migrations/017_clan_hex_warfare.sql. Null = solo.
  const [mojKlan, setMojKlan] = useState<MyActiveGroup | null>(null);
  // Someone's territory to open the map on ("Show on the map" on a profile).
  // Null = the map opens around the runner, as usual.
  const [zarisceKarte, setZarisceKarte] = useState<MapSpot | null>(null);
  const zadnjiOkvirRef = useRef<{ minLat: number; maxLat: number; minLng: number; maxLng: number } | null>(null);
  // ── Premium ──
  // Gates: unlimited Ghost Run, the hot-zones heat overlay below, and (server-side
  // only, see groupsService.ts) a bigger clan cap. See migrations/023_premium_subscription.sql.
  const [jePremium, setJePremium] = useState(false);
  const [pokaziVroceObmocje, setPokaziVroceObmocje] = useState(false);
  const [hexVroceObmocje, setHexVroceObmocje] = useState<HexHeatCell[]>([]);

  // ── Fortify & bounty on the competition map ──
  const [mojiKovanci, setMojiKovanci] = useState(0);
  const [nacinIzbire, setNacinIzbire] = useState(false);
  const [izbranaPoljaNagrade, setIzbranaPoljaNagrade] = useState<HexCellId[]>([]);
  const [tezavaIzbire, setTezavaIzbire] = useState<string | null>(null);
  // What the amount popup is for: the hexes picked on the map, or the single one tapped.
  const [poljaZaNagrado, setPoljaZaNagrado] = useState<HexCellId[]>([]);
  const nagradaPoZaprtjuRef = useRef(false);
  const [aktivnoPolje, setAktivnoPolje] = useState<HexCell | null>(null);
  const [prikaziModalPolja, setPrikaziModalPolja] = useState(false);
  const [prikaziModalNagrade, setPrikaziModalNagrade] = useState(false);
  const [obdelavaPolja, setObdelavaPolja] = useState(false);

  // ── Load user data & trail color on focus ──
  useFocusEffect(
    useCallback(() => {
      getTrailColor().then(setBarvaSled);

      // Paint last-known coins/premium immediately (no network wait) so the
      // tab doesn't flash its defaults every time it regains focus — both
      // get corrected a moment later by the real fetches below anyway.
      getCachedCoins().then((v) => { if (v !== null) setMojiKovanci(v); });
      getCachedIsPremium().then((v) => { if (v !== null) setJePremium(v); });

      getCurrentUser().then((u) => {
        if (u) setUporabnikId(u.id);
      });
      getMyActiveGroup().then(setMojKlan);
      getCurrentUserStats().then((rezultat) => {
        const danes = new Date().toISOString().split('T')[0];
        setDuhTekZeUporabljenDanes(!!rezultat.success && rezultat.stats?.last_ghost_run_date === danes);
        if (rezultat.success && rezultat.stats) setMojiKovanci(rezultat.stats.coins ?? 0);
      });
      getCurrentProfile().then((rezultat) => setJePremium(!!rezultat.profile?.is_premium));
    }, []),
  );

  // ── Breathing animation for the active timer ──
  const dihalniPulz = useSharedValue(1);

  useEffect(() => {
    if (nacin === 'running' && !pavzirano) {
      dihalniPulz.value = withRepeat(
        withTiming(1.05, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
    } else {
      dihalniPulz.value = withTiming(1, { duration: 200 });
    }
  }, [nacin, pavzirano, dihalniPulz]);

  const statsBarAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: dihalniPulz.value }],
  }));

  // ── Every GPS fix enters here ──
  // The foreground watch and the background task both report during a run, so
  // the same fix usually arrives twice — only ever move forward in time.
  const sprejmiFix = useCallback((lok: Location.LocationObject) => {
    if (zadnjiFixRef.current && lok.timestamp <= zadnjiFixRef.current.timestamp) return;
    zadnjiFixRef.current = lok;

    if (shouldDisplayFix(lok, zadnjiPrikazRef.current)) {
      zadnjiPrikazRef.current = lok.timestamp;
      setLokacija((prej) =>
        prej && distanceMeters(prej.coords, lok.coords) < MIN_PREMIK_PRIKAZA_M ? prej : lok,
      );
      cacheLocation(lok.coords.latitude, lok.coords.longitude);
    }

    obdelajFixTekaRef.current?.(lok);
  }, []);

  // ── Live location while the app is open ──
  // Requests permissions, checks services, and keeps one GPS watch running for
  // as long as this screen exists — also during a run, so the dot stays live
  // without a gap when a run starts or stops.
  useEffect(() => {
    let preklicano = false;
    let spremljanje: ReturnType<typeof watchLiveLocation> | null = null;

    // Paint the map with wherever we were last time, instantly — a real
    // BestForNavigation fix can take 10+ seconds outdoors on a cold start,
    // and there's no reason to block the whole tab on it just to look at
    // the map / coin count / buttons. lokacijaSveza stays false until a
    // real fix below lands, so Start run can't seed a run off this.
    getCachedLocation().then((cached) => {
      if (preklicano || !cached) return;
      setLokacija((trenutna) => trenutna ?? {
        coords: {
          latitude: cached.latitude,
          longitude: cached.longitude,
          altitude: null,
          accuracy: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      });
      setNalaganje(false);
    });

    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          setSporocilNapake('Location access permission was denied');
          setNalaganje(false);
          return;
        }

        const omogoceno = await Location.hasServicesEnabledAsync();
        if (!omogoceno) {
          setSporocilNapake('Please enable location services in your device settings');
          setNalaganje(false);
          return;
        }

        if (preklicano) return;

        // Straight to the watch: waiting for getCurrentPositionAsync first left
        // the map frozen until it returned, and for good if it failed.
        let prvi = true;
        spremljanje = watchLiveLocation((lok) => {
          const zastarel = prvi && Date.now() - lok.timestamp > NAJVECJA_STAROST_PRVE_LOKACIJE_MS;
          prvi = false;
          sprejmiFix(lok);
          setNalaganje(false);
          if (!zastarel) setLokacijaSveza(true);
        });
      } catch {
        if (!preklicano) {
          setSporocilNapake('Error getting your location — check that GPS is turned on');
          setNalaganje(false);
        }
      }
    })();

    return () => {
      preklicano = true;
      spremljanje?.remove();
      // Safety net — normally stopped in ustaviTek, but this covers the
      // screen unmounting while a run is still active.
      if (narocninaTekZaPrijatelje.current) {
        stopTrackingRunning(narocninaTekZaPrijatelje.current);
        narocninaTekZaPrijatelje.current = null;
      }
      if (spotifyIntervalRef.current) {
        clearInterval(spotifyIntervalRef.current);
        spotifyIntervalRef.current = null;
      }
    };
  }, [sprejmiFix]);

  // ── Timer + GPS recording during a run ──
  // While the app is open, fixes come from the live watch above. The background
  // task (services/locationTask) is added on top so points keep coming with the
  // screen locked — the phone usually isn't unlocked in hand the whole run. If
  // it fails to start (e.g. permission denied), the live watch still records.
  useEffect(() => {
    if (!(nacin === 'running' && zacetniCas)) return;

    let aktiven = true;
    zacetniCasRef.current = zacetniCas;
    pavziranoRef.current = false;
    pavzaZacetekRef.current = null;
    setPavzirano(false);
    rocnaPavzaRef.current = false;
    brezPovezaveRef.current = false;
    setBrezPovezave(false);

    casovnikRef.current = setInterval(() => {
      if (pavziranoRef.current) return;
      const trajanjeSek = Math.floor((Date.now() - (zacetniCasRef.current ?? zacetniCas)) / 1000);
      setTrajanje(trajanjeSek);
      trajanjeRef.current = trajanjeSek;
      showLiveRunNotification({
        distanceLabel: razdaljaRef.current.toFixed(2),
        durationLabel: oblikujTrajanje(trajanjeSek),
        paceLabel: oblikujTempo(razdaljaRef.current, trajanjeSek),
        hexCount: steviloPrecrtanihPoljRef.current,
      });
    }, 1000);

    // Show the notification immediately (don't wait for the timer's first
    // tick) so the lock-screen UI appears as soon as the run starts.
    showLiveRunNotification({ distanceLabel: '0.00', durationLabel: '0:00', paceLabel: '0:00', hexCount: 0 });
    const stopActionNarocnina = addStopRunActionListener(() => ustaviTekRef.current());
    const pauseActionNarocnina = addPauseRunActionListener(() => prekiniTekRef.current());
    const resumeActionNarocnina = addResumeRunActionListener(() => nadaljujTekRef.current());

    // A new hex cell was just crossed for the first time this run — update
    // the count and immediately (don't wait for the next 1s tick) flash the
    // lock screen + a light haptic, so the sense of progress comes through
    // even without looking at the phone. The next regular tick within ~1s
    // overwrites it back to the normal display anyway, so no separate
    // revert timer is needed.
    const oznaciPoljeKotPrecrtano = (lat: number, lng: number) => {
      const kljucPolja = hexCellKey(latLngToHexCell(lat, lng));
      if (precrtanaPoljaRef.current.has(kljucPolja)) return;
      precrtanaPoljaRef.current.add(kljucPolja);
      const novoStevilo = precrtanaPoljaRef.current.size;
      steviloPrecrtanihPoljRef.current = novoStevilo;
      setSteviloPrecrtanihPolj(novoStevilo);

      const jeMejnik = novoStevilo > 0 && novoStevilo % 10 === 0;
      if (jeMejnik) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      showLiveRunNotification(
        {
          distanceLabel: razdaljaRef.current.toFixed(2),
          durationLabel: oblikujTrajanje(trajanjeRef.current),
          paceLabel: oblikujTempo(razdaljaRef.current, trajanjeRef.current),
          hexCount: novoStevilo,
        },
        { justCaptured: true },
      );
    };

    // What counts as movement is decided in services/gpsTracking.
    obdelajFixTekaRef.current = (novaLok) => {
      if (!aktiven || pavziranoRef.current) return;
      const { state, point, addedMeters } = trackFix(sledRef.current, novaLok);
      sledRef.current = state;

      if (addedMeters > 0) {
        razdaljaRef.current += addedMeters / 1000;
        setRazdalja(razdaljaRef.current);
      }
      if (point) {
        setPot((prej) => [...prej, point]);
        oznaciPoljeKotPrecrtano(point.latitude, point.longitude);
      }
    };

    setBackgroundLocationListener((lokacije) => lokacije.forEach(sprejmiFix));
    startBackgroundLocationTracking();
    const spremljanjePovezave = watchConnection((povezan) => spremembaPovezaveRef.current(povezan));

    const ohraniZaslon = getAppSettings().keepScreenOn;
    if (ohraniZaslon) activateKeepAwakeAsync('zoneruns-tek');

    return () => {
      aktiven = false;
      casovnikRef.current && clearInterval(casovnikRef.current);
      casovnikRef.current = null;

      obdelajFixTekaRef.current = null;
      setBackgroundLocationListener(null);
      stopBackgroundLocationTracking();
      spremljanjePovezave.remove();
      if (ohraniZaslon) deactivateKeepAwake('zoneruns-tek');
      stopActionNarocnina.remove();
      pauseActionNarocnina.remove();
      resumeActionNarocnina.remove();
      dismissLiveRunNotification();
    };
  }, [nacin, zacetniCas, sprejmiFix]);

  // ── Start run ──
  const zacniTek = useCallback(() => {
    setZacetniCas(Date.now());
    setRazdalja(0);
    razdaljaRef.current = 0;
    setTrajanje(0);
    trajanjeRef.current = 0;
    setPot([]);
    precrtanaPoljaRef.current = new Set();
    steviloPrecrtanihPoljRef.current = 0;
    setSteviloPrecrtanihPolj(0);
    sledRef.current = startTrack(zadnjiFixRef.current);
    if (sledRef.current.anchor) {
      const { latitude, longitude } = sledRef.current.anchor;
      setPot([{ latitude, longitude }]);
    }
    setNacin('running');
    if (uporabnikId && getAppSettings().shareLiveRun) {
      const kanal = startTrackingRunning(uporabnikId);
      narocninaTekZaPrijatelje.current = kanal;

      // Share what you're listening to with friends watching you run —
      // only if Spotify's actually connected, so non-connected users never
      // pay for the polling.
      isSpotifyConnected().then((povezan) => {
        if (!povezan || !narocninaTekZaPrijatelje.current) return;
        const preveriSkladbo = async () => {
          const skladba = await getCurrentlyPlayingTrack();
          const prejsnja = zadnjaSkladbaRef.current;
          const seSpremenila = skladba?.name !== prejsnja?.name || skladba?.artist !== prejsnja?.artist;
          if (seSpremenila) {
            zadnjaSkladbaRef.current = skladba;
            updateRunningTrack(kanal, uporabnikId, skladba);
          }
        };
        preveriSkladbo();
        spotifyIntervalRef.current = setInterval(preveriSkladbo, 20_000);
      });
    }
  }, [uporabnikId]);

  const pritisniStart = () => {
    const { countdownSeconds } = getAppSettings();
    if (countdownSeconds > 0) setOdstevanje(countdownSeconds);
    else zacniTek();
  };

  // ── Stop run & save ──
  // Checks minimum duration, calculates pace and calories,
  // prepares route data, and saves the run to the database
  const ustaviTek = useCallback(async () => {
    setNacin('idle');
    if (narocninaTekZaPrijatelje.current) {
      stopTrackingRunning(narocninaTekZaPrijatelje.current);
      narocninaTekZaPrijatelje.current = null;
    }
    if (spotifyIntervalRef.current) {
      clearInterval(spotifyIntervalRef.current);
      spotifyIntervalRef.current = null;
    }
    zadnjaSkladbaRef.current = null;

    if (trajanje < 5) {
      Alert.alert('Run too short', 'Run for at least a few seconds to save it.');
      setRazdalja(0); setTrajanje(0); setPot([]); setZacetniCas(null);
      sledRef.current = startTrack(null);
      pavziranoRef.current = false;
      pavzaZacetekRef.current = null;
      setPavzirano(false);
      setDuhTek(false);
      precrtanaPoljaRef.current = new Set();
      steviloPrecrtanihPoljRef.current = 0;
      setSteviloPrecrtanihPolj(0);
      return;
    }

    setShranjevanje(true);

    try {
      const uporabnik = await getCurrentUser();
      if (!uporabnik) {
        Alert.alert('Error', 'Please sign in to save your run');
        setShranjevanje(false);
        return;
      }

      const tempo = calculatePace(razdalja, trajanje);
      const trajanjeInterval = secondsToInterval(trajanje);

      const podatkiPoti: RouteData = {
        coordinates: pot.map((t) => ({ latitude: t.latitude, longitude: t.longitude })),
        startLocation: pot[0] ? { latitude: pot[0].latitude, longitude: pot[0].longitude } : undefined,
        endLocation: pot.length > 0
          ? { latitude: pot[pot.length - 1].latitude, longitude: pot[pot.length - 1].longitude }
          : undefined,
        trailColor: barvaSled,
      };

      const zdaj = new Date();
      const casTekaOblikovan = `${zdaj.getHours().toString().padStart(2, '0')}:${zdaj.getMinutes().toString().padStart(2, '0')}:${zdaj.getSeconds().toString().padStart(2, '0')}`;
      // zacetniCas is the run's true start instant (set once in setZacetniCas(Date.now()),
      // never shifted — zacetniCasRef is the one that moves to absorb pauses). Falls back to
      // back-computing from duration only in case this is ever reached with it unset, which
      // shouldn't happen once trajanje >= 5 above. Feeds claim_territory_for_user's 7-day
      // check and find_overlapping_run's overlap guard for imported watch/Garmin runs —
      // doesn't change anything about how phone runs themselves are saved or claimed.
      const zacetekTekaUtc = new Date(zacetniCas ?? zdaj.getTime() - trajanje * 1000).toISOString();

      const rezultat = await createRun({
        title: `Run – ${zdaj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`,
        run_date: localDateYmd(zdaj),
        run_time: casTekaOblikovan,
        distance_km: Math.round(razdalja * 100) / 100,
        duration: trajanjeInterval,
        pace: tempo,
        calories: Math.round(razdalja * 60),
        route_data: podatkiPoti,
        started_at: zacetekTekaUtc,
        is_ghost: duhTek,
      });

      if (rezultat.success) {
        if (rezultat.run) {
          const koncniTek = rezultat.run;
          // Territory is captured from the popup, by its Competitive switch.
          const odpriModalObjave = () => {
            // The previous popup may have been closed before its result arrived.
            setZadnjiRezultatOzemlja(null);
            setZasluzeniKovanci(coinsForDistance(koncniTek.distance_km));
            setShranjenTek(koncniTek);
            setPrikaziModalObjave(true);
          };

          const rezultatStatistike = await updateUserStatsAfterRun(koncniTek);
          const noveDosezki =
            rezultatStatistike.success && rezultatStatistike.stats
              ? await checkAndAwardAchievements(koncniTek, rezultatStatistike.stats)
              : [];
          if (noveDosezki.length > 0) {
            // iOS can't open the popup while an alert is on screen, so it waits for OK.
            Alert.alert('Achievement unlocked! 🏆', noveDosezki.map((d) => d.title).join(', '), [
              { text: 'OK', onPress: odpriModalObjave },
            ]);
          } else {
            odpriModalObjave();
          }
        }

        if (rezultat.queued) {
          Alert.alert(
            'Saved offline',
            "Your run will sync once you're back online. You can then make it competitive in the Runs tab, up to 24 hours after the run.",
          );
        }

        setRazdalja(0); setTrajanje(0); setPot([]); setZacetniCas(null);
        sledRef.current = startTrack(null);
        pavziranoRef.current = false;
        pavzaZacetekRef.current = null;
        setPavzirano(false);
        setDuhTek(false);
        precrtanaPoljaRef.current = new Set();
        steviloPrecrtanihPoljRef.current = 0;
        setSteviloPrecrtanihPolj(0);
      } else {
        Alert.alert('Error', rezultat.error || 'Failed to save run');
      }
    } catch (napaka) {
      console.error('Error stopping run:', napaka);
      Alert.alert('Error', 'Something went wrong while saving your run.');
    } finally {
      setShranjevanje(false);
    }
  }, [trajanje, razdalja, pot, barvaSled, duhTek]);

  // ── Pause & resume run ──
  // Pausing only stops the timer/GPS processing (via pavziranoRef) — background
  // location tracking keeps running, so the background task doesn't get
  // started/stopped twice. On resume, we shift zacetniCasRef forward by the
  // pause duration so the duration doesn't "jump", and reset the last location
  // so the first GPS fix after resuming doesn't count as covered distance. The
  // route itself continues from the last point, so the gap is a straight line.
  const zacniPavzo = useCallback(() => {
    if (pavziranoRef.current) return;
    pavziranoRef.current = true;
    pavzaZacetekRef.current = Date.now();
    setPavzirano(true);
    showLiveRunNotification(
      {
        distanceLabel: razdaljaRef.current.toFixed(2),
        durationLabel: oblikujTrajanje(trajanjeRef.current),
        paceLabel: oblikujTempo(razdaljaRef.current, trajanjeRef.current),
        hexCount: steviloPrecrtanihPoljRef.current,
      },
      { paused: true },
    );
  }, []);

  const koncajPavzo = useCallback(() => {
    if (!pavziranoRef.current) return;
    if (pavzaZacetekRef.current != null) {
      const odmikPavze = Date.now() - pavzaZacetekRef.current;
      if (zacetniCasRef.current != null) zacetniCasRef.current += odmikPavze;
      pavzaZacetekRef.current = null;
    }
    sledRef.current = resumeTrack(sledRef.current);
    pavziranoRef.current = false;
    setPavzirano(false);
    setLiveRunPlaybackState(false);
    showLiveRunNotification({
      distanceLabel: razdaljaRef.current.toFixed(2),
      durationLabel: oblikujTrajanje(trajanjeRef.current),
      paceLabel: oblikujTempo(razdaljaRef.current, trajanjeRef.current),
      hexCount: steviloPrecrtanihPoljRef.current,
    });
  }, []);

  const posodobiPavzo = useCallback(() => {
    if (rocnaPavzaRef.current || brezPovezaveRef.current) {
      zacniPavzo();
      // The lock screen may already show "playing" after a Resume tap that has
      // to wait for the connection.
      setLiveRunPlaybackState(true);
    } else {
      koncajPavzo();
    }
  }, [zacniPavzo, koncajPavzo]);

  const prekiniTek = useCallback(() => {
    rocnaPavzaRef.current = true;
    posodobiPavzo();
  }, [posodobiPavzo]);

  const nadaljujTek = useCallback(() => {
    rocnaPavzaRef.current = false;
    posodobiPavzo();
  }, [posodobiPavzo]);

  const obSpremembiPovezave = useCallback((povezan: boolean) => {
    brezPovezaveRef.current = !povezan;
    setBrezPovezave(!povezan);
    posodobiPavzo();
  }, [posodobiPavzo]);

  useEffect(() => {
    spremembaPovezaveRef.current = obSpremembiPovezave;
    ustaviTekRef.current = ustaviTek;
    prekiniTekRef.current = prekiniTek;
    nadaljujTekRef.current = nadaljujTek;
  }, [ustaviTek, prekiniTek, nadaljujTek, obSpremembiPovezave]);

  // ── Load hexes for the current map view ──
  // Remembers the last bounds so other actions (fortify/bounty, switching
  // Solo/Groups) can reload the same viewport without waiting for the user
  // to pan the map again.
  const naloziOzemljaVOkviru = useCallback(
    async (minLat: number, maxLat: number, minLng: number, maxLng: number) => {
      const okvir = { minLat, maxLat, minLng, maxLng };
      zadnjiOkvirRef.current = okvir;
      const podatki = await getHexesInBounds(minLat, minLng, maxLat, maxLng);
      if (zadnjiOkvirRef.current !== okvir) return; // the map moved on while this was loading
      setHexCelice(podatki);
      setCachedJSON(HEX_CELLS_CACHE_KEY, podatki);
      if (pokaziVroceObmocje) {
        getHexHeatInBounds(minLat, minLng, maxLat, maxLng).then(setHexVroceObmocje);
      }
    },
    [pokaziVroceObmocje],
  );

  // ── Premium "hot zones" heat overlay — see hex-battle-map.tsx ──
  // Gated: non-premium taps get an upsell instead of ever fetching (the RPC
  // would just hand back an empty array anyway, but no reason to ask).
  const preklopiVroceObmocje = useCallback(() => {
    if (!jePremium) {
      usmerjevalnik.push({ pathname: '/premium-paywall', params: { feature: 'Hot zones heat map' } });
      return;
    }
    setPokaziVroceObmocje((prejsnje) => {
      const naslednje = !prejsnje;
      const okvir = zadnjiOkvirRef.current;
      if (naslednje && okvir) {
        getHexHeatInBounds(okvir.minLat, okvir.minLng, okvir.maxLat, okvir.maxLng).then(setHexVroceObmocje);
      }
      return naslednje;
    });
  }, [jePremium]);

  // Reload hexes for the current bounds — called after fortify/bounty, since
  // the level/bounty on the map change without the map being panned.
  const osveziHexCelice = useCallback(async () => {
    const okvir = zadnjiOkvirRef.current;
    if (!okvir) return;
    const podatki = await getHexesInBounds(okvir.minLat, okvir.minLng, okvir.maxLat, okvir.maxLng);
    if (zadnjiOkvirRef.current !== okvir) return;
    setHexCelice(podatki);
  }, []);

  // get_hexes_in_bounds joins each hex's owner trail_color/premium_hex_skin
  // live from profiles, so the data is never stale server-side — but
  // hexCelice itself is only fetched on bounds-change/mode-entry, so picking
  // a new premium hex skin on the Profile tab and switching straight back
  // here (same tab instance, nacin still 'compete') showed the old skin
  // until the map was panned. Refetch on refocus so it's immediate.
  useFocusEffect(
    useCallback(() => {
      if (nacin === 'compete') {
        osveziHexCelice();
      }
    }, [nacin, osveziHexCelice]),
  );

  const osveziMojeKovance = useCallback(async () => {
    const rezultat = await getCurrentUserStats();
    if (rezultat.success && rezultat.stats) setMojiKovanci(rezultat.stats.coins ?? 0);
  }, []);

  // ── Toggle between "solo" and "groups" view on the hex battle map ──
  // Both views share the same already-loaded hexCelice — only how
  // HexBattleMap colors them changes (see its viewMode prop) — so this is
  // just a state flip, no refetch needed.
  const preklopiPogledOzemlja = useCallback((novPogled: 'posamezniki' | 'skupine') => {
    setPogledOzemlja(novPogled);
  }, []);

  // ── Enter competition mode ──
  const odpriTekmovanje = useCallback(async (zarisce: MapSpot | null) => {
    setNacin('compete');
    setZarisceKarte(zarisce);
    setPogledOzemlja('posamezniki');
    setNacinIzbire(false);
    setIzbranaPoljaNagrade([]);
    setTezavaIzbire(null);

    // Paint whatever we last saw instantly. The map reports its bounds as soon
    // as it opens, which loads the real hexes (see onBoundsChanged). Don't
    // fetch a wider area here: the API returns at most 1000 rows, so it would
    // come back cut off and hide every hex on the right.
    getCachedJSON<HexCell[]>(HEX_CELLS_CACHE_KEY).then((cached) => {
      if (cached) setHexCelice(cached);
    });

    const { hexCount } = await getMyTerritoryStats();
    setMojihPolj(hexCount);
    void osveziMojeKovance();
  }, [osveziMojeKovance]);

  const obdelajTekmovanje = useCallback(() => odpriTekmovanje(null), [odpriTekmovanje]);

  // ── "Show on the map" from a profile ──
  // The params stay on this tab after they're used, so each jump has its own
  // id and only a new one moves the map.
  const { mapLat, mapLng, mapJump } = useLocalSearchParams<MapJumpParams>();
  const zadnjiSkokRef = useRef<string | undefined>(undefined);
  // Also while a run is being saved: its popup lives in the run view, and Compete would close it.
  const tekPoteka = nacin === 'running' || odstevanje > 0 || shranjevanje || prikaziModalObjave;

  useEffect(() => {
    if (!mapJump || mapJump === zadnjiSkokRef.current) return;
    zadnjiSkokRef.current = mapJump;
    const zarisce = parseMapSpot(mapLat, mapLng);
    if (!zarisce) return;
    if (tekPoteka) {
      Alert.alert('Finish your run first.');
      return;
    }
    void odpriTekmovanje(zarisce);
  }, [mapLat, mapLng, mapJump, tekPoteka, odpriTekmovanje]);

  // ── Hex tap on the battle map ──
  // While picking hexes for a bounty, a tap only ever picks (or says why it
  // can't). Otherwise it opens the hex's popup, except on a neutral hex, which
  // can't be fortified or have a bounty.
  const obdelajDotikPolja = useCallback(
    (celica: HexCell) => {
      if (nacinIzbire) {
        const polje = { col: celica.hexCol, row: celica.hexRow };
        const jeSovraznik =
          !!celica.userId && !isHexAlly(celica.userId, celica.ownerGroupId, uporabnikId, mojKlan?.group_id ?? null);
        const zeIzbrano = izbranaPoljaNagrade.some((h) => hexCellKey(h) === hexCellKey(polje));
        const jePolno = !zeIzbrano && izbranaPoljaNagrade.length >= MAX_BOUNTY_HEXES;
        if (!jeSovraznik || jePolno) {
          setTezavaIzbire(
            jePolno ? `You can pick up to ${MAX_BOUNTY_HEXES} hexes at once.` : "Only opponents' hexes can have a bounty.",
          );
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          return;
        }
        setTezavaIzbire(null);
        setIzbranaPoljaNagrade((prej) => toggleBountyHex(prej, polje));
        Haptics.selectionAsync();
        return;
      }
      if (!celica.userId) return;
      setAktivnoPolje(celica);
      setPrikaziModalPolja(true);
    },
    [nacinIzbire, izbranaPoljaNagrade, uporabnikId, mojKlan],
  );

  const preklopiNacinIzbire = useCallback(() => {
    setNacinIzbire(!nacinIzbire);
    setIzbranaPoljaNagrade([]);
    setTezavaIzbire(null);
  }, [nacinIzbire]);

  const obdelajUtrditev = useCallback(async () => {
    if (!aktivnoPolje) return;
    setObdelavaPolja(true);
    const rezultat = await fortifyHex(aktivnoPolje.hexCol, aktivnoPolje.hexRow);
    setObdelavaPolja(false);
    if (rezultat.success) {
      setPrikaziModalPolja(false);
      setAktivnoPolje(null);
      Alert.alert('Hex fortified! 🛡️', `Defense level now ${rezultat.new_level}/${MAX_HEX_LEVEL} (−${rezultat.cost} coins).`);
      await Promise.all([osveziHexCelice(), osveziMojeKovance()]);
    } else {
      Alert.alert('Fortify failed', sporociloZaNapakoPolja(rezultat.reason));
    }
  }, [aktivnoPolje, osveziHexCelice, osveziMojeKovance]);

  const obdelajPreklicNagrade = useCallback(async () => {
    if (!aktivnoPolje) return;
    setObdelavaPolja(true);
    const rezultat = await cancelMyBounty(aktivnoPolje.hexCol, aktivnoPolje.hexRow);
    setObdelavaPolja(false);
    if (rezultat.success) {
      setPrikaziModalPolja(false);
      setAktivnoPolje(null);
      Alert.alert('Bounty canceled', `Refunded ${rezultat.refunded} coins.`);
      await Promise.all([osveziHexCelice(), osveziMojeKovance()]);
    } else {
      Alert.alert('Error', 'Failed to cancel bounty.');
    }
  }, [aktivnoPolje, osveziHexCelice, osveziMojeKovance]);

  const obdelajZacetekNagrade = useCallback(() => {
    if (!aktivnoPolje) return;
    setPoljaZaNagrado([{ col: aktivnoPolje.hexCol, row: aktivnoPolje.hexRow }]);
    setPrikaziModalPolja(false);
    // iOS refuses to open a popup while another is still sliding away, so there
    // it waits for obdelajZaprtModalPolja. Android never reports that moment.
    if (Platform.OS === 'ios') nagradaPoZaprtjuRef.current = true;
    else setPrikaziModalNagrade(true);
  }, [aktivnoPolje]);

  const obdelajZaprtModalPolja = useCallback(() => {
    if (!nagradaPoZaprtjuRef.current) return;
    nagradaPoZaprtjuRef.current = false;
    setPrikaziModalNagrade(true);
  }, []);

  const obdelajIzbiroVecPolj = useCallback(() => {
    if (!aktivnoPolje) return;
    setIzbranaPoljaNagrade([{ col: aktivnoPolje.hexCol, row: aktivnoPolje.hexRow }]);
    setTezavaIzbire(null);
    setNacinIzbire(true);
    setPrikaziModalPolja(false);
  }, [aktivnoPolje]);

  const obdelajNagradoZaIzbrana = useCallback(() => {
    setPoljaZaNagrado(izbranaPoljaNagrade);
    setPrikaziModalNagrade(true);
  }, [izbranaPoljaNagrade]);

  const obdelajPotrditevNagrade = useCallback(
    async (znesek: number) => {
      setObdelavaPolja(true);
      const rezultat = await placeBounty(poljaZaNagrado, znesek);
      setObdelavaPolja(false);
      if (rezultat.success) {
        setPrikaziModalNagrade(false);
        setIzbranaPoljaNagrade([]);
        setNacinIzbire(false);
        Alert.alert(
          'Bounty placed! 🎯',
          rezultat.hex_count === 1
            ? `${rezultat.total_charged} coins on 1 hex.`
            : `${rezultat.per_hex_amount} coins on each of ${rezultat.hex_count} hexes (${rezultat.total_charged} total).`,
        );
        await Promise.all([osveziHexCelice(), osveziMojeKovance()]);
      } else {
        Alert.alert('Bounty failed', sporociloZaNapakoNagrade(rezultat.reason));
      }
    },
    [poljaZaNagrado, osveziHexCelice, osveziMojeKovance],
  );

  // ── Formatters ──
  const oblikujTrajanje = (sekunde: number): string => {
    const ure = Math.floor(sekunde / 3600);
    const minute = Math.floor((sekunde % 3600) / 60);
    const sek = sekunde % 60;
    if (ure > 0) return `${ure}:${minute.toString().padStart(2, '0')}:${sek.toString().padStart(2, '0')}`;
    return `${minute}:${sek.toString().padStart(2, '0')}`;
  };

  const oblikujTempo = (razdKm: number, trajSek: number): string => {
    if (razdKm === 0 || trajSek === 0) return '0:00';
    const sekNaKm = trajSek / razdKm;
    return `${Math.floor(sekNaKm / 60)}:${Math.floor(sekNaKm % 60).toString().padStart(2, '0')}`;
  };

  const tempo = oblikujTempo(razdalja, trajanje);
  const zankaPripravljena = nacin === 'running' && isLoopReady(pot);

  // Someone's territory can be shown before (or without) a location of our own.
  const kartaNaZariscu = nacin === 'compete' && !!zarisceKarte;

  // ── Loading / error states ──
  if (nalaganje && !kartaNaZariscu) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.centeredContainer}>
          <ActivityIndicator size="large" color={AuroraColors.primary} />
          <ThemedText type="body" variant="secondary" style={{ marginTop: Spacing.md }}>
            Getting your location...
          </ThemedText>
        </View>
      </ThemedView>
    );
  }

  if (sporocilNapake && !kartaNaZariscu) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.centeredContainer}>
          <IconSymbol name="exclamationmark.triangle.fill" size={48} color={AuroraColors.primary} />
          <ThemedText type="body" variant="secondary" style={{ textAlign: 'center', marginTop: Spacing.md }}>
            {sporocilNapake}
          </ThemedText>
          <TouchableOpacity
            onPress={() => Linking.openSettings()}
            style={styles.openSettingsBtn}
            accessibilityRole="button"
            accessibilityLabel="Open Settings">
            <ThemedText type="bodyBold" lightColor={AuroraColors.primary} darkColor={AuroraColors.primary}>
              Open Settings
            </ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    );
  }

  if (!lokacija && !kartaNaZariscu) return null;

  // ══════════════════════════════════════════════════════════
  // ── COMPETITION VIEW ──
  // ══════════════════════════════════════════════════════════
  if (nacin === 'compete') {
    return (
      <ThemedView style={styles.container}>
        <View style={[styles.header, Shadows.card, styles.competeHeaderCompact, { paddingTop: headerTopPadding }]}>
          <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFillObject} />
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.headerTint]} />
          <View style={styles.headerContent}>
            <View style={[styles.headerTitleRow, styles.spaceBetween]}>
              <View style={styles.headerTitleLeft}>
                <TouchableOpacity
                  onPress={() => setNacin('idle')}
                  style={styles.backBtn}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Go back">
                  <IconSymbol name="chevron.left" size={22} color={AuroraColors.primary} />
                </TouchableOpacity>
                <IconSymbol name="hexagon.fill" size={22} color={AuroraColors.primary} />
                <ThemedText type="h3">Territory</ThemedText>
              </View>
              <View style={styles.competeStatsPill}>
                <View style={[styles.colorDotSmall, { backgroundColor: barvaSled }]} />
                <ThemedText type="bodySmall" variant="muted">{mojihPolj.toLocaleString()}</ThemedText>
                <IconSymbol name="coins.fill" size={13} color={AuroraColors.accentAmber} />
                <ThemedText type="bodySmall">{mojiKovanci}</ThemedText>
              </View>
            </View>
            {!!mojKlan && (
              <TouchableOpacity onPress={() => usmerjevalnik.push('/groups')} style={styles.clanRowCompact} activeOpacity={0.7}>
                <View style={[styles.clanDot, { backgroundColor: mojKlan.color }]} />
                <ThemedText type="caption" variant="muted">running for {mojKlan.name}</ThemedText>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.segmentedWrap}>
            <SegmentedControl
              segments={[
                { key: 'posamezniki', label: 'Solo' },
                { key: 'skupine', label: 'Groups' },
              ]}
              value={pogledOzemlja}
              onChange={(key) => preklopiPogledOzemlja(key as 'posamezniki' | 'skupine')}
            />
          </View>

          <View style={styles.togglesRow}>
            <TouchableOpacity
              onPress={preklopiVroceObmocje}
              style={[
                styles.ghostToggle,
                styles.ghostToggleCompact,
                pokaziVroceObmocje ? styles.ghostToggleActive : styles.ghostToggleInactive,
              ]}>
              <IconSymbol
                name={jePremium ? 'flame.fill' : 'lock.fill'}
                size={14}
                color={pokaziVroceObmocje ? AuroraColors.onPrimary : AuroraColors.textMuted}
              />
              <ThemedText
                type="caption"
                lightColor={pokaziVroceObmocje ? AuroraColors.onPrimary : undefined}
                darkColor={pokaziVroceObmocje ? AuroraColors.onPrimary : undefined}
                variant={pokaziVroceObmocje ? undefined : 'muted'}
                numberOfLines={1}>
                Hot zones
              </ThemedText>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={preklopiNacinIzbire}
              style={[
                styles.ghostToggle,
                styles.ghostToggleCompact,
                nacinIzbire ? styles.ghostToggleActive : styles.ghostToggleInactive,
              ]}>
              <IconSymbol name="bounty.fill" size={14} color={nacinIzbire ? AuroraColors.onPrimary : AuroraColors.textMuted} />
              <ThemedText
                type="caption"
                lightColor={nacinIzbire ? AuroraColors.onPrimary : undefined}
                darkColor={nacinIzbire ? AuroraColors.onPrimary : undefined}
                variant={nacinIzbire ? undefined : 'muted'}
                numberOfLines={1}>
                {nacinIzbire ? 'Cancel selection' : 'Select for bounty'}
              </ThemedText>
            </TouchableOpacity>
          </View>
        </View>

        <HexBattleMap
          location={lokacija?.coords ?? null}
          focus={zarisceKarte}
          colors={Colors.dark}
          myUserId={uporabnikId}
          myGroupId={mojKlan?.group_id ?? null}
          viewMode={pogledOzemlja === 'skupine' ? 'group' : 'individual'}
          cells={hexCelice}
          selected={izbranaPoljaNagrade}
          heatMode={pokaziVroceObmocje}
          heatCells={hexVroceObmocje}
          onBoundsChanged={naloziOzemljaVOkviru}
          onHexTap={obdelajDotikPolja}
        />

        {nacinIzbire && (
          <BountySelectionBar
            count={izbranaPoljaNagrade.length}
            problem={tezavaIzbire}
            onSetBounty={obdelajNagradoZaIzbrana}
          />
        )}

        <HexActionModal
          visible={prikaziModalPolja}
          cell={aktivnoPolje}
          myUserId={uporabnikId}
          myGroupId={mojKlan?.group_id ?? null}
          myCoins={mojiKovanci}
          busy={obdelavaPolja}
          onClose={() => { setPrikaziModalPolja(false); setAktivnoPolje(null); }}
          onDismiss={obdelajZaprtModalPolja}
          onFortify={obdelajUtrditev}
          onStartBounty={obdelajZacetekNagrade}
          onSelectMore={obdelajIzbiroVecPolj}
          onCancelBounty={obdelajPreklicNagrade}
        />

        <BountyAmountModal
          visible={prikaziModalNagrade}
          hexes={poljaZaNagrado}
          myCoins={mojiKovanci}
          busy={obdelavaPolja}
          onClose={() => setPrikaziModalNagrade(false)}
          onConfirm={obdelajPotrditevNagrade}
        />
      </ThemedView>
    );
  }

  // ══════════════════════════════════════════════════════════
  // ── IDLE + RUN VIEW ──
  // ══════════════════════════════════════════════════════════
  if (!lokacija) return null;
  const { latitude, longitude } = lokacija.coords;

  return (
    <ThemedView style={styles.container}>
      <View style={[styles.header, Shadows.card, { paddingTop: headerTopPadding }]}>
        <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFillObject} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.headerTint]} />
        <View style={styles.headerContent}>
          <View style={[styles.headerTitleRow, styles.spaceBetween]}>
            <View style={styles.headerTitleLeft}>
              <Image
                source={require('@/assets/images/icon.png')}
                style={styles.headerLogo}
                resizeMode="contain"
              />
              <ThemedText type="h3">ZoneRuns</ThemedText>
            </View>
            <TouchableOpacity
              onPress={() => usmerjevalnik.push('/store')}
              style={styles.coinPill}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${mojiKovanci} coins — open store`}>
              <IconSymbol name="coins.fill" size={14} color={AuroraColors.accentAmber} />
              <ThemedText type="bodySmall">{mojiKovanci}</ThemedText>
            </TouchableOpacity>
          </View>
        </View>

        {nacin === 'running' && (
          <Animated.View style={[styles.statsBar, Shadows.glowPrimary, statsBarAnimatedStyle]}>
            <StatBlock
              stats={[
                { value: razdalja.toFixed(2), label: 'km' },
                { value: oblikujTrajanje(trajanje), label: 'time' },
                { value: tempo, label: 'pace/km' },
                { value: String(steviloPrecrtanihPolj), label: 'hexes' },
              ]}
            />
          </Animated.View>
        )}

        {nacin === 'running' && brezPovezave && (
          <View style={[styles.loopHint, styles.loopHintWaiting]}>
            <IconSymbol name="exclamationmark.triangle.fill" size={14} color={AuroraColors.accentAmber} />
            <ThemedText type="caption">No internet. Your run is paused until it&apos;s back.</ThemedText>
          </View>
        )}

        {nacin === 'running' && !brezPovezave && (
          <View
            style={[
              styles.loopHint,
              zankaPripravljena ? styles.loopHintReady : styles.loopHintWaiting,
            ]}>
            <IconSymbol
              name={zankaPripravljena ? 'checkmark.circle.fill' : 'link'}
              size={14}
              color={zankaPripravljena ? AuroraColors.onPrimary : AuroraColors.textMuted}
            />
            <ThemedText
              type="caption"
              lightColor={zankaPripravljena ? AuroraColors.onPrimary : undefined}
              darkColor={zankaPripravljena ? AuroraColors.onPrimary : undefined}
              variant={zankaPripravljena ? undefined : 'muted'}>
              {zankaPripravljena
                ? 'Loop closed! Go competitive to capture it'
                : 'Run back toward your start to close the loop'}
            </ThemedText>
          </View>
        )}
      </View>

      <RunningMap
        latitude={latitude}
        longitude={longitude}
        colors={Colors.dark}
        route={pot}
        isRunning={nacin === 'running'}
        trailColor={barvaSled}
      />

      <View
        style={[
          styles.controlPanel,
          {
            // Floating tab bar sits on top of content rather than reserving its
            // own layout space — clear it so Start/Stop never sit underneath it.
            paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.lg,
          },
        ]}>
        <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFillObject} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.headerTint]} />
        {nacin === 'idle' ? (
          <>
            {!!mojKlan && (
              <TouchableOpacity onPress={() => usmerjevalnik.push('/groups')} style={styles.clanRunningForRow} activeOpacity={0.7}>
                <View style={[styles.clanDot, { backgroundColor: mojKlan.color }]} />
                <ThemedText type="caption" variant="muted">Running for {mojKlan.name} — tap to switch</ThemedText>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                if (duhTekZeUporabljenDanes && !jePremium) {
                  usmerjevalnik.push({ pathname: '/premium-paywall', params: { feature: 'Unlimited Ghost Runs' } });
                  return;
                }
                setDuhTek((v) => !v);
              }}
              style={[
                styles.ghostToggle,
                duhTek ? styles.ghostToggleActive : styles.ghostToggleInactive,
                duhTekZeUporabljenDanes && !jePremium && styles.ghostToggleDisabled,
              ]}>
              <IconSymbol
                name={duhTekZeUporabljenDanes && !jePremium ? 'lock.fill' : 'ghost.fill'}
                size={16}
                color={duhTek ? AuroraColors.onPrimary : AuroraColors.textMuted}
              />
              <ThemedText
                type="caption"
                lightColor={duhTek ? AuroraColors.onPrimary : undefined}
                darkColor={duhTek ? AuroraColors.onPrimary : undefined}
                variant={duhTek ? undefined : 'muted'}>
                {duhTekZeUporabljenDanes && !jePremium
                  ? 'Ghost run already used today'
                  : duhTek
                    ? jePremium
                      ? 'Ghost run — unlimited with premium'
                      : "Ghost run — victims won't be notified"
                    : 'Ghost run'}
              </ThemedText>
            </TouchableOpacity>
            <View style={styles.buttonRow}>
              <GradientButton
                label={lokacijaSveza ? 'Start run' : 'Locating…'}
                icon="play.fill"
                onPress={pritisniStart}
                variant="primary"
                disabled={!lokacijaSveza}
                style={{ flex: 1 }}
              />
              <GradientButton
                label="Compete"
                icon="hexagon.fill"
                onPress={obdelajTekmovanje}
                variant="outline"
              />
            </View>
          </>
        ) : (
          <View style={styles.buttonRow}>
            <GradientButton
              label={brezPovezave ? 'No internet' : pavzirano ? 'Resume' : 'Pause'}
              icon={pavzirano ? 'play.fill' : 'pause.fill'}
              onPress={pavzirano ? nadaljujTek : prekiniTek}
              variant="primary"
              disabled={shranjevanje || brezPovezave}
              style={{ flex: 1 }}
            />
            <GradientButton
              label={shranjevanje ? 'Saving...' : 'Stop & save'}
              icon="stop.fill"
              onPress={ustaviTek}
              variant="danger"
              disabled={shranjevanje}
              style={{ flex: 1 }}
            />
          </View>
        )}
      </View>

      {odstevanje > 0 && (
        <RunCountdown
          seconds={odstevanje}
          onDone={() => {
            setOdstevanje(0);
            zacniTek();
          }}
          onCancel={() => setOdstevanje(0)}
        />
      )}

      <PostRunModal
        visible={prikaziModalObjave}
        run={shranjenTek}
        territoryResult={zadnjiRezultatOzemlja}
        coinsEarned={zasluzeniKovanci}
        onCompetitive={(rezultat) => {
          setZadnjiRezultatOzemlja(rezultat);
          if (rezultat.ghost_active) setDuhTekZeUporabljenDanes(true);
        }}
        onClose={() => {
          setPrikaziModalObjave(false);
          setShranjenTek(null);
          setZadnjiRezultatOzemlja(null);
          setZasluzeniKovanci(0);
        }}
        onPost={() => {}}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.md,
  },
  openSettingsBtn: {
    marginTop: Spacing.lg,
    minHeight: 44,
    paddingHorizontal: Spacing.lg,
    justifyContent: 'center',
  },
  header: {
    paddingBottom: Spacing.md,
    paddingHorizontal: Spacing.md,
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomColor: AuroraColors.border,
  },
  headerTint: {
    backgroundColor: AuroraColors.surface,
  },
  headerContent: { marginBottom: Spacing.sm },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  spaceBetween: {
    justifyContent: 'space-between',
  },
  headerTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  headerLogo: {
    width: 28,
    height: 28,
    borderRadius: 7,
  },
  coinPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 9999,
    backgroundColor: AuroraColors.surfaceSolid,
    borderWidth: 1,
    borderColor: AuroraColors.border,
  },
  backBtn: {
    padding: 4,
    marginRight: 2,
  },
  segmentedWrap: {
    marginTop: Spacing.sm,
  },
  statsBar: {
    borderRadius: 16,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    marginTop: Spacing.sm,
    backgroundColor: AuroraColors.surfaceSolid,
    borderWidth: 1,
    borderColor: AuroraColors.primary,
  },
  loopHint: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    borderRadius: 9999,
    paddingVertical: 6,
    paddingHorizontal: Spacing.sm,
    marginTop: Spacing.sm,
  },
  loopHintReady: {
    backgroundColor: AuroraColors.primary,
  },
  loopHintWaiting: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: AuroraColors.border,
  },
  // Compete header is a floating control strip over the map, not a card
  // that pushes it down — most of the screen should read as map.
  competeHeaderCompact: {
    paddingBottom: Spacing.sm,
  },
  competeStatsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  colorDotSmall: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  clanRowCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  togglesRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  ghostToggleCompact: {
    flex: 1,
    paddingVertical: 8,
    marginBottom: 0,
  },
  clanDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  clanRunningForRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: Spacing.sm,
  },
  controlPanel: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    overflow: 'hidden',
    borderTopWidth: 1,
    borderTopColor: AuroraColors.border,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  ghostToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    borderRadius: 9999,
    paddingVertical: 10,
    marginBottom: Spacing.sm,
  },
  ghostToggleActive: {
    backgroundColor: AuroraColors.textMuted,
  },
  ghostToggleInactive: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: AuroraColors.border,
  },
  ghostToggleDisabled: {
    opacity: 0.5,
  },
});
