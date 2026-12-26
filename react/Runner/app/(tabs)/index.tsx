import { ActivityIndicator, Alert, Linking, StyleSheet, View } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { MapSheet } from '@/components/map/map-sheet';
import { RunMap } from '@/components/map/run-map';
import { toTilesMessage } from '@/components/map/tile-data';
import PostRunModal from '@/components/post-run-modal';
import { askLiveAudience } from '@/components/run/ask-live-audience';
import { GroupPicker } from '@/components/run/group-picker';
import { RunIdle } from '@/components/run/run-idle';
import { describeLoop, RunLive } from '@/components/run/run-live';
import RunCountdown from '@/components/run-countdown';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { tileLookOf, type TileLook } from '@/constants/hex-skins';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useMapTiles } from '@/hooks/use-map-tiles';
import { useMyProgress } from '@/hooks/use-my-progress';
import { useToday } from '@/hooks/use-today';
import { getAppSettings } from '@/services/appSettings';
import { getCurrentUser } from '@/services/authService';
import { getMyWeek } from '@/services/myProgress';
import { coinsForDistance } from '@/services/coinsService';
import { watchConnection } from '@/services/connectionWatch';
import { setCurrentLocation } from '@/services/currentLocation';
import { askForPremium } from '@/services/premiumRequest';
import { startTrack, resumeTrack, trackFix, shouldDisplayFix, TrackState } from '@/services/gpsTracking';
import { getMyActiveGroup } from '@/services/groupsService';
import * as Haptics from '@/services/haptics';
import { keepSame } from '@/services/keepSame';
import { watchLiveLocation } from '@/services/liveLocation';
import { shareLiveRun, type LiveShare } from '@/services/liveTiles';
import { removeFinishedRunCard, TRAIL_STEPS } from '@/services/liveRunActivity';
import {
  showLiveRunNotification,
  showRunEnding,
  dismissLiveRunNotification,
  addStopRunActionListener,
  addPauseRunActionListener,
  addResumeRunActionListener,
  setLiveRunPlaybackState,
  type LiveRunStats,
} from '@/services/liveRunNotificationService';
import {
  startBackgroundLocationTracking,
  stopBackgroundLocationTracking,
  setBackgroundLocationListener,
  getCachedLocation,
  cacheLocation,
} from '@/services/locationTask';
import { startTrackingRunning, stopTrackingRunning, updateRunningTrack } from '@/services/presenceService';
import { getCurrentProfile, getCachedIsPremium } from '@/services/profileService';
import { setRunActive } from '@/services/runActivity';
import { saveRun } from '@/services/runUpload';
import { secondsToInterval, calculatePace, localDateYmd } from '@/services/runsService';
import { isSpotifyConnected, getCurrentlyPlayingTrack, SpotifyTrack } from '@/services/spotifyService';
import { getCurrentUserStats, getCachedCoins } from '@/services/statsService';
import type { ClaimTerritoryResult, MyActiveGroup, PremiumHexSkin, RouteData, Run } from '@/services/supabase';
import { distanceMeters, hexCellKey, isLoopReady, latLngToHexCell, wayBackSteps } from '@/services/territoryService';
import { showInfo, showSuccess } from '@/services/toast';
import { whenTourIsPast } from '@/services/tour';
import { getTrailColor, DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

// Ignore position changes smaller than this (meters) on the map, so a phone
// lying still doesn't re-render the whole screen every second.
const MIN_PREMIK_PRIKAZA_M = 1;

// The first fix of a session can be one the OS remembered from a while ago.
// Older than this it still paints the map, but can't unlock Start run.
const NAJVECJA_STAROST_PRVE_LOKACIJE_MS = 15_000;

// The map moves every second during a run. Tiles that far old are still fine
// then: new ones come as soon as the runner leaves the loaded area.
const STAROST_POLJ_MS = 10 * 60_000;

// ── View modes ──
type Nacin = 'idle' | 'running';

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

const jeIstaSkladba = (ena: SpotifyTrack | null, druga: SpotifyTrack | null): boolean =>
  ena?.name === druga?.name && ena?.artist === druga?.artist;

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const jeNaZaslonu = useIsFocused();
  const usmerjevalnik = useRouter();
  const danes = useToday();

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
  // Set while others may watch this run on the Map tab (Settings).
  const delitevPoljRef = useRef<LiveShare | null>(null);
  const spotifyIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const zadnjaSkladbaRef = useRef<SpotifyTrack | null>(null);
  // Mirrors `pot`, for the way back to the start on the lock-screen card.
  const potRef = useRef<{ latitude: number; longitude: number }[]>([]);
  // The farthest the run has been from its start, for the trail on that card.
  const najdljeOdZacetkaRef = useRef(0);
  // Tile colors and whether they have Premium, also for that card.
  const videzKarticeRef = useRef<{ tiles: TileLook; isPremium: boolean }>({ tiles: tileLookOf('solid', DEFAULT_TRAIL_COLOR), isPremium: false });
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

  // ── The run on the lock screen ──
  // Only from refs, so the 1s tick and the buttons there always send the latest.
  const podatkiZaKartico = useCallback((): LiveRunStats => {
    const zacetek = potRef.current[0];
    const tukaj = zadnjiFixRef.current?.coords;
    const isLoopClosed = isLoopReady(potRef.current);
    const metersToStart = zacetek && tukaj ? distanceMeters(tukaj, zacetek) : 0;
    const { tiles: videzPolj, isPremium } = videzKarticeRef.current;
    return {
      distanceLabel: razdaljaRef.current.toFixed(2),
      durationLabel: oblikujTrajanje(trajanjeRef.current),
      durationSeconds: trajanjeRef.current,
      startedAtMs: zacetniCasRef.current ?? Date.now(),
      paceLabel: oblikujTempo(razdaljaRef.current, trajanjeRef.current),
      hexCount: steviloPrecrtanihPoljRef.current,
      hint: describeLoop({
        metersToStart,
        isLoopClosed,
        isOffline: brezPovezaveRef.current,
      }).title,
      isLoopClosed,
      progress: wayBackSteps(najdljeOdZacetkaRef.current, metersToStart, isLoopClosed, TRAIL_STEPS),
      isOffline: brezPovezaveRef.current,
      isPausedByRunner: rocnaPavzaRef.current,
      tileColors: videzPolj.colors,
      map:
        isPremium && getAppSettings().lockScreenLook === 'map'
          ? { route: potRef.current, crossed: precrtanaPoljaRef.current, color: videzPolj.color }
          : null,
    };
  }, []);

  // ── Post-run modal ──
  const [prikaziModalObjave, setPrikaziModalObjave] = useState(false);
  const [shranjenTek, setShranjenTek] = useState<Run | null>(null);
  const [zadnjiRezultatOzemlja, setZadnjiRezultatOzemlja] = useState<ClaimTerritoryResult | null>(null);
  const [zasluzeniKovanci, setZasluzeniKovanci] = useState(0);

  // ── Trail color ──
  const [barvaSled, setBarvaSled] = useState<string>(DEFAULT_TRAIL_COLOR);

  // ── Tiles on the map ──
  const { tiles, showArea, reload: osveziPolja } = useMapTiles({ maxAgeMs: STAROST_POLJ_MS });
  const [uporabnikId, setUporabnikId] = useState<string>('');
  // The group (if any) your runs currently take and heal tiles for — see
  // set_active_group / migrations/017_clan_hex_warfare.sql. Null = yourself.
  const [mojaSkupina, setMojaSkupina] = useState<MyActiveGroup | null>(null);
  const [izbiraSkupine, setIzbiraSkupine] = useState(false);

  // ── Around the map ──
  const { progress: napredek, reload: osveziNapredek } = useMyProgress();
  const [mojiKovanci, setMojiKovanci] = useState(0);
  // Premium: unlimited Ghost Runs. See migrations/023_premium_subscription.sql.
  const [jePremium, setJePremium] = useState(false);
  const [mojVidezPolj, setMojVidezPolj] = useState<PremiumHexSkin>('solid');
  useEffect(() => {
    videzKarticeRef.current = { tiles: tileLookOf(jePremium ? mojVidezPolj : 'solid', barvaSled), isPremium: jePremium };
  }, [jePremium, mojVidezPolj, barvaSled]);
  const [visinaZgoraj, setVisinaZgoraj] = useState(0);
  const [visinaSpodaj, setVisinaSpodaj] = useState(0);
  const [dotikiLociraj, setDotikiLociraj] = useState(0);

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
      getMyActiveGroup().then((skupina) => setMojaSkupina((prej) => keepSame(prej, skupina)));
      getCurrentUserStats().then((rezultat) => {
        const danes = new Date().toISOString().split('T')[0];
        setDuhTekZeUporabljenDanes(!!rezultat.success && rezultat.stats?.last_ghost_run_date === danes);
        if (rezultat.success && rezultat.stats) setMojiKovanci(rezultat.stats.coins ?? 0);
      });
      getCurrentProfile().then((rezultat) => {
        // Offline, what the phone remembers from above stays.
        if (!rezultat.profile) return;
        setJePremium(!!rezultat.profile.is_premium);
        setMojVidezPolj(rezultat.profile.premium_hex_skin ?? 'solid');
      });
      // The Map tab, a new skin or a rival may have changed the tiles meanwhile.
      void osveziPolja();
    }, [osveziPolja]),
  );

  // Nothing outside this tab may get in the way of a run (see FloatingTabBar).
  useEffect(() => {
    setRunActive(nacin === 'running');
    return () => setRunActive(false);
  }, [nacin]);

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
      setCurrentLocation(lok.coords);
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
        // A new runner first reads what the location is for.
        const dovoljenje = await Location.getForegroundPermissionsAsync();
        if (dovoljenje.status === Location.PermissionStatus.UNDETERMINED) await whenTourIsPast('intro');
        if (preklicano) return;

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
      void delitevPoljRef.current?.stop();
      delitevPoljRef.current = null;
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
      showLiveRunNotification(podatkiZaKartico());
    }, 1000);

    // Show the notification immediately (don't wait for the timer's first
    // tick) so the lock-screen UI appears as soon as the run starts.
    showLiveRunNotification(podatkiZaKartico());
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
      delitevPoljRef.current?.cross({ latitude: lat, longitude: lng }, potRef.current[0]);

      const jeMejnik = novoStevilo > 0 && novoStevilo % 10 === 0;
      if (jeMejnik) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      showLiveRunNotification(podatkiZaKartico(), { justCaptured: true });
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
        potRef.current = [...potRef.current, point];
        najdljeOdZacetkaRef.current = Math.max(najdljeOdZacetkaRef.current, distanceMeters(potRef.current[0], point));
        setPot(potRef.current);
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
  }, [nacin, zacetniCas, sprejmiFix, podatkiZaKartico]);

  // ── Start run ──
  const zacniTek = useCallback(() => {
    setZacetniCas(Date.now());
    setRazdalja(0);
    razdaljaRef.current = 0;
    setTrajanje(0);
    trajanjeRef.current = 0;
    potRef.current = [];
    najdljeOdZacetkaRef.current = 0;
    precrtanaPoljaRef.current = new Set();
    steviloPrecrtanihPoljRef.current = 0;
    setSteviloPrecrtanihPolj(0);
    sledRef.current = startTrack(zadnjiFixRef.current);
    if (sledRef.current.anchor) {
      const { latitude, longitude } = sledRef.current.anchor;
      potRef.current = [{ latitude, longitude }];
    }
    setPot(potRef.current);
    setNacin('running');
    // Rivals hear nothing of a ghost run, so nobody watches it either.
    const { liveTiles } = getAppSettings();
    delitevPoljRef.current = duhTek || !liveTiles || liveTiles === 'off' ? null : shareLiveRun(liveTiles);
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
          if (!jeIstaSkladba(skladba, prejsnja)) {
            zadnjaSkladbaRef.current = skladba;
            updateRunningTrack(kanal, uporabnikId, skladba);
          }
        };
        preveriSkladbo();
        spotifyIntervalRef.current = setInterval(preveriSkladbo, 20_000);
      });
    }
  }, [uporabnikId, duhTek]);

  const pritisniStart = async () => {
    const { countdownSeconds, liveTiles } = getAppSettings();
    if (liveTiles === null && !duhTek) await askLiveAudience();
    if (countdownSeconds > 0) setOdstevanje(countdownSeconds);
    else zacniTek();
  };

  // ── Stop run & save ──
  // Checks minimum duration, calculates pace and calories,
  // prepares route data, and saves the run to the database
  const ustaviTek = useCallback(async () => {
    setNacin('idle');
    void delitevPoljRef.current?.stop();
    delitevPoljRef.current = null;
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
      showInfo('Run too short', 'Run for at least a few seconds to save it.');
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
    // Nothing may touch the lock-screen card as if the run still went on.
    pavziranoRef.current = true;
    const kartica = podatkiZaKartico();
    showRunEnding(kartica, 'saving');

    const shraniTek = async () => {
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

      const rezultat = await saveRun({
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

      showRunEnding(kartica, rezultat === 'waiting' ? 'waiting' : 'saved');
      if (rezultat === 'waiting') {
        showInfo(
          'Saved on your phone',
          'It uploads by itself when you’re back online. You can then make it competitive in your runs, up to 24 hours after the run.',
        );
      } else {
        // Territory is captured from the popup, by its Competitive switch.
        // The previous popup may have been closed before its result arrived.
        setZadnjiRezultatOzemlja(null);
        setZasluzeniKovanci(coinsForDistance(rezultat.run.distance_km));
        setShranjenTek(rezultat.run);
        setPrikaziModalObjave(true);
        if (rezultat.newBadges.length > 0) {
          showSuccess(
            rezultat.newBadges.length === 1 ? 'New badge' : `${rezultat.newBadges.length} new badges`,
            rezultat.newBadges.map((d) => d.title).join(', '),
          );
        }
        void osveziNapredek();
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
    };

    await shraniTek().catch((napaka) => {
      console.error('Error stopping run:', napaka);
      showRunEnding(kartica, 'failed');
      // The run is still in memory until the next one starts.
      Alert.alert('Your run wasn’t saved', napaka instanceof Error ? napaka.message : 'Something went wrong.', [
        { text: 'Discard', style: 'destructive', onPress: removeFinishedRunCard },
        { text: 'Try again', onPress: () => ustaviTekRef.current() },
      ]);
    });
    setShranjevanje(false);
  }, [trajanje, razdalja, pot, barvaSled, duhTek, zacetniCas, osveziNapredek, podatkiZaKartico]);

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
  }, []);

  const posodobiPavzo = useCallback(() => {
    if (rocnaPavzaRef.current || brezPovezaveRef.current) {
      zacniPavzo();
      // Also when it was paused already: losing the internet changes what the card says.
      showLiveRunNotification(podatkiZaKartico(), { paused: true });
      // The lock screen may already show "playing" after a Resume tap that has
      // to wait for the connection.
      setLiveRunPlaybackState(true);
    } else {
      koncajPavzo();
      showLiveRunNotification(podatkiZaKartico());
    }
  }, [zacniPavzo, koncajPavzo, podatkiZaKartico]);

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

  const poljaNaKarti = useMemo(
    () => toTilesMessage(tiles, { userId: uporabnikId || null, groupId: mojaSkupina?.group_id ?? null }),
    [tiles, uporabnikId, mojaSkupina],
  );

  const preklopiDuha = () => {
    if (duhTekZeUporabljenDanes && !jePremium) {
      askForPremium(usmerjevalnik, 'ghost', {
        onUnlocked: () => {
          setJePremium(true);
          setDuhTek(true);
        },
      });
      return;
    }
    if (!duhTek) showInfo('Ghost run is on', 'Rivals won’t get an alert when you take their tiles.');
    setDuhTek(!duhTek);
  };

  // ── Loading / error states ──
  if (nalaganje) {
    return (
      <View style={styles.centeredContainer}>
        <ActivityIndicator size="large" color={AuroraColors.primary} />
        <ThemedText type="body" variant="secondary" style={styles.centeredText}>
          Finding out where you are…
        </ThemedText>
      </View>
    );
  }

  if (sporocilNapake) {
    return (
      <View style={styles.centeredContainer}>
        <IconSymbol name="location.fill" size={44} color={AuroraColors.primary} />
        <ThemedText type="body" variant="secondary" style={styles.centeredText}>
          {sporocilNapake}
        </ThemedText>
        <Button label="Open settings" onPress={() => Linking.openSettings()} />
      </View>
    );
  }

  if (!lokacija) return null;
  const { latitude, longitude } = lokacija.coords;
  const teka = nacin === 'running';

  return (
    <View style={styles.container}>
      <RunMap
        location={{ latitude, longitude }}
        tiles={poljaNaKarti}
        route={pot}
        isRunning={teka}
        trailColor={barvaSled}
        isOnScreen={jeNaZaslonu}
        coveredTop={teka ? visinaZgoraj : insets.top}
        coveredBottom={visinaSpodaj}
        locateTaps={dotikiLociraj}
        onMove={showArea}
      />

      {teka ? (
        <RunLive
          km={razdalja}
          time={oblikujTrajanje(trajanje)}
          pace={oblikujTempo(razdalja, trajanje)}
          tilesCrossed={steviloPrecrtanihPolj}
          metersToStart={pot[0] ? distanceMeters(lokacija.coords, pot[0]) : 0}
          isLoopClosed={isLoopReady(pot)}
          isPaused={pavzirano}
          isOffline={brezPovezave}
          isSaving={shranjevanje}
          onPause={prekiniTek}
          onResume={nadaljujTek}
          onStop={ustaviTek}
          onTopHeight={setVisinaZgoraj}
          onBottomHeight={setVisinaSpodaj}
        />
      ) : (
        <RunIdle
          week={napredek && getMyWeek(napredek, danes)}
          coins={mojiKovanci}
          group={mojaSkupina}
          isGhost={duhTek}
          isGhostLocked={duhTekZeUporabljenDanes && !jePremium}
          isLocated={lokacijaSveza}
          isSaving={shranjevanje}
          onOpenWeek={() => usmerjevalnik.navigate('/(tabs)/profile')}
          onOpenStore={() => usmerjevalnik.push('/store')}
          onLocate={() => setDotikiLociraj((dotiki) => dotiki + 1)}
          onChooseGroup={() => setIzbiraSkupine(true)}
          onGhost={preklopiDuha}
          onStart={pritisniStart}
          onBottomHeight={setVisinaSpodaj}
        />
      )}

      {izbiraSkupine && !teka && (
        <MapSheet onClose={() => setIzbiraSkupine(false)}>
          <GroupPicker
            active={mojaSkupina}
            onPicked={(skupina) => {
              setMojaSkupina(skupina);
              setIzbiraSkupine(false);
            }}
            onOpenGroups={() => {
              setIzbiraSkupine(false);
              usmerjevalnik.push('/groups');
            }}
          />
        </MapSheet>
      )}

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
          // It says to switch this on.
          removeFinishedRunCard();
          // Switching it off gives today's ghost run back.
          if (rezultat?.ghost_active || zadnjiRezultatOzemlja?.ghost_active) setDuhTekZeUporabljenDanes(!!rezultat);
        }}
        onClose={() => {
          removeFinishedRunCard();
          setPrikaziModalObjave(false);
          setShranjenTek(null);
          setZadnjiRezultatOzemlja(null);
          setZasluzeniKovanci(0);
          // It may have taken tiles.
          void osveziPolja();
        }}
        onPost={() => {}}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AuroraColors.mapGround },
  centeredContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: Spacing.md, padding: Spacing.xl },
  centeredText: { textAlign: 'center' },
});
