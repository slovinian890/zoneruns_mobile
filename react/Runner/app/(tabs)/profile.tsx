import { StyleSheet, View, TouchableOpacity, Alert, Animated, Platform, useWindowDimensions } from 'react-native';
import Reanimated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { Button } from '@/components/ui/button';
import { GlassCard } from '@/components/ui/glass-card';
import { Input } from '@/components/ui/input';
import { IslandMelt, meltDistance, useDropPress } from '@/components/ui/island-melt';
import { MeltItem, MeltScrollView, MeltSection } from '@/components/ui/melt-scroll';
import { ScreenHeader } from '@/components/ui/screen-header';
import { StatBlock } from '@/components/ui/stat-block';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { HEX_SKIN_STOPS } from '@/constants/hex-skins';
import { AuroraColors, Spacing } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useHeaderTopPadding } from '@/hooks/use-header-top-padding';
import { useIslandTarget } from '@/hooks/use-island-target';
import { useFocusEffect, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { getCurrentProfile, updateProfile, uploadAvatar, getCachedIsPremium } from '@/services/profileService';
import { getCurrentUserStats } from '@/services/statsService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { UserStats, MyHero, PremiumHexSkin } from '@/services/supabase';
import { TRAIL_COLORS, getTrailColor, setTrailColor as shraniBarvoSledi, DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';
import { getMyTerritoryStats } from '@/services/territoryService';
import { getMyHeroes } from '@/services/heroesService';
import { HeroSprite } from '@/components/hero-sprite';
import { ProfileHero, PROFILE_HERO_SIZE, type ProfileHeroHandle } from '@/components/heroes/profile-hero';
import { connectSpotify, disconnectSpotify, isSpotifyConnected } from '@/services/spotifyService';
import { getCurrentUser } from '@/services/authService';
import PostRunModal from '@/components/post-run-modal';
import type { PendingWatchRun } from '@/services/healthImport/types';
import { isAvailable as isHealthKitAvailable, requestReadAccess, clearAccessRequestedFlag } from '@/services/healthImport/healthKitClient';
import { syncNow } from '@/services/healthImport/sync';
import { getQueue, oldestFirst, clearAllForUser } from '@/services/healthImport/queue';
import { isHealthImportEnabled, setHealthImportEnabled, getLastCheckedAt, setLastCheckedAt, clearLastCheckedAt } from '@/services/healthImport/settings';

const HEX_SKINS: { key: PremiumHexSkin; label: string }[] = [
  { key: 'solid', label: 'None' },
  { key: 'rainbow', label: 'Rainbow' },
  { key: 'gold', label: 'Gold' },
  { key: 'sparkle', label: 'Sparkle' },
];

/** Still version of a hex-battle-map.tsx skin: same gradient, without the slow turn it has on the map. */
function HexSkinPreview({ skin, trailColor }: { skin: PremiumHexSkin; trailColor: string }) {
  if (skin === 'solid') {
    return <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: trailColor }} />;
  }
  const stops = HEX_SKIN_STOPS[skin];
  return (
    <Svg width={44} height={44} style={{ borderRadius: 22, overflow: 'hidden' }}>
      <Defs>
        <LinearGradient id={`skin-${skin}`} x1="0%" y1="0%" x2="100%" y2="100%">
          {stops.map((color, i) => (
            <Stop key={color + i} offset={`${(i / (stops.length - 1)) * 100}%`} stopColor={color} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect width={44} height={44} rx={22} fill={`url(#skin-${skin})`} />
    </Svg>
  );
}

const AVATAR_SLOT = 120;
const AVATAR_SIZE = 110;
const HERO_WIDTH = PROFILE_HERO_SIZE;
const HERO_HEIGHT = PROFILE_HERO_SIZE;

const PROFILE_CACHE_KEY = 'profile_core';
const STATS_CACHE_KEY = 'profile_stats';
const HEXCOUNT_CACHE_KEY = 'profile_hexcount';
const HERO_CACHE_KEY = 'profile_hero';

interface CachedProfileCore {
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarUrl: string | null;
  hexSkin: PremiumHexSkin;
}

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const [statistika, setStatistika] = useState<UserStats | null>(null);
  const [uporabniskoIme, setUporabniskoIme] = useState('');
  const [prikaznoIme, setPrikaznoIme] = useState('');
  const [opis, setOpis] = useState('');
  const [lokacija, setLokacija] = useState('');
  const [slikaProfilaUrl, setSlikaProfilaUrl] = useState<string | null>(null);
  const [nalaganje, setNalaganje] = useState(true);
  useAmbientVariant(nalaganje ? 'loading' : 'default');
  const [shranjevanje, setShranjevanje] = useState(false);
  const [izbranaBarvaSled, setIzbranaBarvaSled] = useState(DEFAULT_TRAIL_COLOR);
  const [steviloPolj, setSteviloPolj] = useState(0);
  // Premium: unlocks animated hex skins (see hex-battle-map.tsx) — not
  // settable from here, only by the future billing webhook / manual testing
  // (migrations/023_premium_subscription.sql's protect_premium_columns).
  const [jePremium, setJePremium] = useState(false);
  const [izbranHexSkin, setIzbranHexSkin] = useState<PremiumHexSkin>('solid');
  const [aktivniJunak, setAktivniJunak] = useState<MyHero | null>(null);
  const [spotifyPovezan, setSpotifyPovezan] = useState(false);
  const [spotifyNalaganje, setSpotifyNalaganje] = useState(false);
  // ── Apple Watch runs (Apple Health) — iOS only, see services/healthImport/ ──
  const [appleHealthEnabled, setAppleHealthEnabled] = useState(false);
  const [appleHealthBusy, setAppleHealthBusy] = useState(false);
  const [appleHealthLastChecked, setAppleHealthLastChecked] = useState<string | null>(null);
  const [watchQueue, setWatchQueue] = useState<PendingWatchRun[]>([]);
  const [reviewVisible, setReviewVisible] = useState(false);
  const [reviewTotal, setReviewTotal] = useState(0);
  const [reviewHandled, setReviewHandled] = useState(0);
  const usmerjevalnik = useRouter();

  // ── Melting into the Dynamic Island on scroll ──
  // The photo and hero are drawn by <IslandMelt/> above the page (a ScrollView
  // would clip them at its edge), so their spots in the page are worked out
  // here from their sizes. Only the header and the hero's caption are measured,
  // because those grow with the user's text size.
  const { width: sirinaZaslona } = useWindowDimensions();
  const zgornjiOdmik = useHeaderTopPadding();
  const scrollY = useSharedValue(0);
  const [visinaGlave, setVisinaGlave] = useState(zgornjiOdmik + 34 + Spacing.md);
  const [visinaJunaka, setVisinaJunaka] = useState(HERO_HEIGHT + 21);
  const pritiskSlike = useDropPress();
  const pritiskJunaka = useDropPress();
  const junakRef = useRef<ProfileHeroHandle>(null);
  const vrhVsebine = visinaGlave + Spacing.md;
  // Narrower phones close the gap between the two before anything runs off the side.
  const razmik = Math.max(0, Math.min(Spacing.lg, sirinaZaslona - 2 * Spacing.md - AVATAR_SLOT - HERO_WIDTH));
  const sirinaVrste = AVATAR_SLOT + (aktivniJunak ? razmik + HERO_WIDTH : 0);
  const visinaVrste = aktivniJunak ? Math.max(AVATAR_SLOT, visinaJunaka) : AVATAR_SLOT;

  const slikaY = vrhVsebine + visinaVrste / 2;
  // Letting go halfway snaps them all the way in or back out; past that the page scrolls freely.
  const tockeZaskoka = [0, meltDistance(slikaY, useIslandTarget())];

  // The halo and the hero's name can't melt with them, so they get out of the way first.
  const spremljevalecStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [0, 45], [1, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(scrollY.get(), [0, 45], [1, 0.8], Extrapolation.CLAMP) }],
  }));

  // The touch targets stay in the page, so once the pictures are on their way
  // they move off screen. Otherwise an empty spot would still open the heroes.
  const tarceStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: scrollY.get() > 60 ? -2000 : 0 }],
  }));

  // Animacija dihanja za profilno sliko
  const dihalniPulz = useRef(new Animated.Value(1)).current;
  const vFokusu = useIsFocused();

  useEffect(() => {
    if (!vFokusu) return;
    const dihanje = Animated.loop(
      Animated.sequence([
        Animated.timing(dihalniPulz, {
          toValue: 1.03,
          duration: 2500,
          useNativeDriver: true,
        }),
        Animated.timing(dihalniPulz, {
          toValue: 1,
          duration: 2500,
          useNativeDriver: true,
        }),
      ])
    );
    dihanje.start();
    return () => dihanje.stop();
  }, [vFokusu, dihalniPulz]);

  // Paint the last-known profile instantly, before the real fetches below
  // even start — avoids a blocking spinner on cold start / first visit.
  useEffect(() => {
    getCachedJSON<CachedProfileCore>(PROFILE_CACHE_KEY).then((c) => {
      if (!c) return;
      setUporabniskoIme(c.username);
      setPrikaznoIme(c.displayName);
      setOpis(c.bio);
      setLokacija(c.location);
      setSlikaProfilaUrl(c.avatarUrl);
      setIzbranHexSkin(c.hexSkin);
      setNalaganje(false);
    });
    getCachedIsPremium().then((v) => { if (v !== null) setJePremium(v); });
    getCachedJSON<UserStats>(STATS_CACHE_KEY).then((c) => { if (c) setStatistika(c); });
    getCachedJSON<number>(HEXCOUNT_CACHE_KEY).then((c) => { if (c !== null) setSteviloPolj(c); });
    getCachedJSON<MyHero | null>(HERO_CACHE_KEY).then((c) => { if (c !== null) setAktivniJunak(c); });
  }, []);

  useFocusEffect(
    useCallback(() => {
      naloziProfil();
      naloziStatistiko();
      getTrailColor().then(setIzbranaBarvaSled);
      getMyTerritoryStats().then((s) => { setSteviloPolj(s.hexCount); setCachedJSON(HEXCOUNT_CACHE_KEY, s.hexCount); });
      getMyHeroes().then((junaki) => {
        const aktivni = junaki.find((j) => j.is_active) ?? null;
        setAktivniJunak(aktivni);
        setCachedJSON(HERO_CACHE_KEY, aktivni);
      });
      isSpotifyConnected().then(setSpotifyPovezan);
      if (Platform.OS === 'ios') void naloziInPreveriAppleHealth();
    }, [])
  );

  // Loads the on/off state + last-checked time, then — if already
  // enabled — syncs again right now. Run every time Profile is opened
  // (useFocusEffect, same as the other loads above), not just once, so
  // this keeps pulling newly-finished watch runs without needing a
  // separate app-wide background trigger.
  const naloziInPreveriAppleHealth = async () => {
    const uporabnik = await getCurrentUser();
    if (!uporabnik) return;

    const omogoceno = await isHealthImportEnabled(uporabnik.id);
    setAppleHealthEnabled(omogoceno);
    setAppleHealthLastChecked(await getLastCheckedAt(uporabnik.id));
    setWatchQueue(oldestFirst(await getQueue(uporabnik.id)));

    if (!omogoceno) return;

    const rezultat = await syncNow(uporabnik.id);
    if (rezultat.ran) {
      const zdaj = new Date().toISOString();
      await setLastCheckedAt(uporabnik.id, zdaj);
      setAppleHealthLastChecked(zdaj);
      setWatchQueue(oldestFirst(await getQueue(uporabnik.id)));
    }
  };

  // Tap when off: explains what's read, requests HealthKit access, and
  // runs the first sync. Tap when already on: just checks again now —
  // turning the feature OFF is a separate, quieter action (see
  // izkljuciAppleHealth below).
  const obdelajAppleHealth = () => {
    if (appleHealthBusy) return;

    if (!appleHealthEnabled) {
      Alert.alert(
        'Apple Watch runs',
        'ZoneRuns reads your outdoor runs and their GPS routes from Apple Health, so runs recorded on your Apple Watch — even with no phone along — can be reviewed and claim territory. Nothing is saved or claimed until you choose to post each run.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Continue', onPress: () => void omogociAppleHealth() },
        ],
      );
      return;
    }

    void preveriZdajAppleHealth();
  };

  const omogociAppleHealth = async () => {
    if (!isHealthKitAvailable()) {
      Alert.alert('Not available', 'Apple Health isn’t available on this device.');
      return;
    }
    const uporabnik = await getCurrentUser();
    if (!uporabnik) return;

    setAppleHealthBusy(true);
    try {
      await requestReadAccess();
      await setHealthImportEnabled(uporabnik.id, true);
      setAppleHealthEnabled(true);

      const rezultat = await syncNow(uporabnik.id);
      const zdaj = new Date().toISOString();
      await setLastCheckedAt(uporabnik.id, zdaj);
      setAppleHealthLastChecked(zdaj);
      const vrsta = oldestFirst(await getQueue(uporabnik.id));
      setWatchQueue(vrsta);

      // HealthKit never reports whether read access was actually granted,
      // only that the prompt was shown — an empty first sync is the only
      // signal we get, so hint at Settings instead of claiming an error.
      if (rezultat.ran && vrsta.length === 0) {
        Alert.alert('No runs found?', 'Check Health → Sharing → Apps → ZoneRuns to confirm access is turned on.');
      }
    } finally {
      setAppleHealthBusy(false);
    }
  };

  const preveriZdajAppleHealth = async () => {
    const uporabnik = await getCurrentUser();
    if (!uporabnik) return;
    setAppleHealthBusy(true);
    try {
      await syncNow(uporabnik.id);
      const zdaj = new Date().toISOString();
      await setLastCheckedAt(uporabnik.id, zdaj);
      setAppleHealthLastChecked(zdaj);
      setWatchQueue(oldestFirst(await getQueue(uporabnik.id)));
    } finally {
      setAppleHealthBusy(false);
    }
  };

  const izkljuciAppleHealth = () => {
    Alert.alert(
      'Turn off Apple Watch runs?',
      'Syncing stops, and any runs still waiting to be reviewed are cleared from the queue.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: async () => {
            const uporabnik = await getCurrentUser();
            if (!uporabnik) return;
            await clearAllForUser(uporabnik.id);
            await clearAccessRequestedFlag();
            await setHealthImportEnabled(uporabnik.id, false);
            await clearLastCheckedAt(uporabnik.id);
            setAppleHealthEnabled(false);
            setAppleHealthLastChecked(null);
            setWatchQueue([]);
          },
        },
      ],
    );
  };

  const osveziVrstoTekov = async () => {
    const uporabnik = await getCurrentUser();
    if (!uporabnik) return;
    setWatchQueue(oldestFirst(await getQueue(uporabnik.id)));
  };

  const odpriPregledTekov = () => {
    if (watchQueue.length === 0) return;
    setReviewTotal(watchQueue.length);
    setReviewHandled(0);
    setReviewVisible(true);
  };

  // After a run is posted or discarded, the queue shrinks — re-fetch so
  // the NEXT call shows the new oldest run, while queuePosition keeps
  // counting up against the total snapshotted when the review opened
  // ("1 of 3" → "2 of 3"), not against the shrinking live length.
  const naNaslednjiTekVPregledu = async () => {
    const steviloZdaj = reviewHandled + 1;
    setReviewHandled(steviloZdaj);
    await osveziVrstoTekov();
    if (steviloZdaj >= reviewTotal) {
      setReviewVisible(false);
    }
  };

  const obdelajSpotify = async () => {
    setSpotifyNalaganje(true);
    try {
      if (spotifyPovezan) {
        Alert.alert('Disconnect Spotify', 'Friends will stop seeing what you’re listening to while you run.', [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Disconnect',
            style: 'destructive',
            onPress: async () => {
              await disconnectSpotify();
              setSpotifyPovezan(false);
            },
          },
        ]);
        return;
      }

      const rezultat = await connectSpotify();
      if (rezultat.success) {
        setSpotifyPovezan(true);
      } else if (rezultat.error !== 'canceled') {
        Alert.alert('Spotify', rezultat.error || 'Could not connect to Spotify');
      }
    } finally {
      setSpotifyNalaganje(false);
    }
  };

  const naloziProfil = async () => {
    try {
      const rezultat = await getCurrentProfile();
      if (rezultat.success && rezultat.profile) {
        setUporabniskoIme(rezultat.profile.username);
        setPrikaznoIme(rezultat.profile.display_name || '');
        setOpis(rezultat.profile.bio || '');
        setLokacija(rezultat.profile.location || '');
        setSlikaProfilaUrl(rezultat.profile.avatar_url);

        // The server is the source of truth for trail color (visible to
        // others on their territory) – sync the local cache if it differs.
        if (rezultat.profile.trail_color) {
          setIzbranaBarvaSled(rezultat.profile.trail_color);
          shraniBarvoSledi(rezultat.profile.trail_color);
        }
        setJePremium(rezultat.profile.is_premium);
        setIzbranHexSkin(rezultat.profile.premium_hex_skin);
        setCachedJSON<CachedProfileCore>(PROFILE_CACHE_KEY, {
          username: rezultat.profile.username,
          displayName: rezultat.profile.display_name || '',
          bio: rezultat.profile.bio || '',
          location: rezultat.profile.location || '',
          avatarUrl: rezultat.profile.avatar_url,
          hexSkin: rezultat.profile.premium_hex_skin,
        });
      }
    } catch (napaka) {
      console.error('Error loading profile:', napaka);
    } finally {
      setNalaganje(false);
    }
  };

  const naloziStatistiko = async () => {
    try {
      const rezultat = await getCurrentUserStats();
      if (rezultat.success && rezultat.stats) {
        setStatistika(rezultat.stats);
        setCachedJSON(STATS_CACHE_KEY, rezultat.stats);
      }
    } catch (napaka) {
      console.error('Error loading stats:', napaka);
    }
  };

  // The last skin stays saved when Premium runs out and comes back with it.
  // Until then the hexes show the trail color, so the picker says "None".
  const prikazanHexSkin: PremiumHexSkin = jePremium ? izbranHexSkin : 'solid';

  const izberiHexSkin = async (skin: PremiumHexSkin) => {
    if (!jePremium) {
      if (skin !== 'solid') {
        usmerjevalnik.push({ pathname: '/premium-paywall', params: { feature: 'Animated hex skins' } });
      }
      return;
    }
    const prejsnjiSkin = izbranHexSkin;
    setIzbranHexSkin(skin);
    const rezultat = await updateProfile({ premium_hex_skin: skin });
    if (!rezultat.success || !rezultat.profile) {
      setIzbranHexSkin(prejsnjiSkin);
      Alert.alert('Hex skin not saved', 'Check your connection and try again.');
      return;
    }
    // The server refuses the change if Premium ran out in the meantime, so show what it kept.
    setIzbranHexSkin(rezultat.profile.premium_hex_skin);
    setJePremium(rezultat.profile.is_premium);
  };

  // Pick an image from the gallery, upload it to the server, and update the profile image URL
  const izberSliko = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission required', 'Please allow access to your photo library to add a profile picture.');
        return;
      }

      const rezultat = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!rezultat.canceled && rezultat.assets[0]) {
        setShranjevanje(true);
        // The picked/cropped asset's real format — on Android, expo-image-picker's
        // crop UI (allowsEditing) commonly re-encodes the result as PNG even when
        // the source photo was a JPEG, so this can't be assumed to be image/jpeg.
        const rezultatNalozitve = await uploadAvatar(rezultat.assets[0].uri, rezultat.assets[0].mimeType);
        if (rezultatNalozitve.success && rezultatNalozitve.url) {
          setSlikaProfilaUrl(rezultatNalozitve.url);
          Alert.alert('Success', 'Profile picture updated!');
        } else {
          Alert.alert('Error', rezultatNalozitve.error || 'Failed to upload image');
        }
        setShranjevanje(false);
      }
    } catch (napaka) {
      console.error('Error picking image:', napaka);
      Alert.alert('Error', 'Failed to pick image');
      setShranjevanje(false);
    }
  };

  const posnamiSliko = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission required', 'Please allow camera access to take a picture.');
        return;
      }

      const rezultat = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!rezultat.canceled && rezultat.assets[0]) {
        setShranjevanje(true);
        const rezultatNalozitve = await uploadAvatar(rezultat.assets[0].uri, rezultat.assets[0].mimeType);
        if (rezultatNalozitve.success && rezultatNalozitve.url) {
          setSlikaProfilaUrl(rezultatNalozitve.url);
          Alert.alert('Success', 'Profile picture updated!');
        } else {
          Alert.alert('Error', rezultatNalozitve.error || 'Failed to upload image');
        }
        setShranjevanje(false);
      }
    } catch (napaka) {
      console.error('Error taking picture:', napaka);
      Alert.alert('Error', 'Failed to take picture');
      setShranjevanje(false);
    }
  };

  const prikaziIzbirnikSlik = () => {
    Alert.alert(
      'Profile picture',
      'Choose an option',
      [
        { text: 'Camera', onPress: posnamiSliko },
        { text: 'Gallery', onPress: izberSliko },
        { text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  const shraniProfil = async () => {
    if (!uporabniskoIme.trim()) {
      Alert.alert('Error', 'Username cannot be empty');
      return;
    }

    setShranjevanje(true);
    const rezultat = await updateProfile({
      username: uporabniskoIme.trim(),
      display_name: prikaznoIme.trim() || null,
      bio: opis.trim() || null,
      location: lokacija.trim() || null,
    });
    setShranjevanje(false);

    if (rezultat.success) {
      Alert.alert('Success', 'Profile updated!');
    } else {
      Alert.alert('Error', rezultat.error || 'Failed to update profile');
    }
  };

  if (nalaganje) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ThemedText type="body" variant="secondary">Loading...</ThemedText>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <MeltScrollView
        scrollY={scrollY}
        edge={insets.top}
        snapToOffsets={tockeZaskoka}
        snapToEnd={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: vrhVsebine, paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.lg },
        ]}
        showsVerticalScrollIndicator={false}>
        <MeltSection style={styles.profileSection}>
          <Reanimated.View style={[styles.avatarRow, { gap: razmik }, tarceStyle]}>
            <TouchableOpacity
              onPress={prikaziIzbirnikSlik}
              onPressIn={pritiskSlike.onPressIn}
              onPressOut={pritiskSlike.onPressOut}
              style={styles.imageContainer}
              disabled={shranjevanje}
              accessibilityRole="button"
              accessibilityLabel="Change profile photo">
              <Reanimated.View style={[styles.breathingRing, spremljevalecStyle]}>
                <Animated.View style={[styles.breathingHalo, { transform: [{ scale: dihalniPulz }] }]} />
              </Reanimated.View>
            </TouchableOpacity>

            {aktivniJunak && (
              <TouchableOpacity
                // The hero answers the touch itself: it crouches, then leaps off to the heroes screen.
                activeOpacity={1}
                onPress={() => {
                  junakRef.current?.leave();
                  usmerjevalnik.push('/heroes');
                }}
                onPressIn={() => junakRef.current?.setPressed(true)}
                onPressOut={() => junakRef.current?.setPressed(false)}
                onLayout={(event) => setVisinaJunaka(event.nativeEvent.layout.height)}
                style={styles.heroContainer}
                accessibilityRole="button"
                accessibilityLabel={`Hero: ${aktivniJunak.name}, level ${aktivniJunak.tier ?? 1}. Open your heroes`}>
                <View style={styles.heroSlot} />
                <Reanimated.View style={spremljevalecStyle}>
                  <ThemedText type="caption" variant="secondary" numberOfLines={1} style={styles.heroLabel}>
                    {aktivniJunak.name} · Lv {aktivniJunak.tier ?? 1}
                  </ThemedText>
                </Reanimated.View>
              </TouchableOpacity>
            )}
          </Reanimated.View>

          <MeltItem style={styles.inputContainer}>
            <ThemedText type="bodyBold" style={styles.label}>Username</ThemedText>
            <Input value={uporabniskoIme} onChangeText={setUporabniskoIme} placeholder="Enter username" editable={!shranjevanje} />
          </MeltItem>

          <MeltItem style={styles.inputContainer}>
            <ThemedText type="bodyBold" style={styles.label}>Display name</ThemedText>
            <Input value={prikaznoIme} onChangeText={setPrikaznoIme} placeholder="Enter display name" editable={!shranjevanje} />
          </MeltItem>

          <MeltItem style={styles.inputContainer}>
            <ThemedText type="bodyBold" style={styles.label}>Bio</ThemedText>
            <Input value={opis} onChangeText={setOpis} placeholder="Tell us about yourself" multiline editable={!shranjevanje} />
          </MeltItem>

          <MeltItem style={styles.inputContainer}>
            <View style={styles.labelWithIcon}>
              <IconSymbol name="location.fill" size={16} color={AuroraColors.textMuted} />
              <ThemedText type="bodyBold" style={styles.label}>Location</ThemedText>
            </View>
            <Input
              value={lokacija}
              onChangeText={setLokacija}
              placeholder="Enter your location (e.g. Ljubljana, Slovenia)"
              editable={!shranjevanje}
            />
          </MeltItem>

          <MeltItem style={styles.saveButton}>
            <Button
              label={shranjevanje ? 'Saving...' : 'Save profile'}
              onPress={shraniProfil}
              disabled={shranjevanje}
              loading={shranjevanje}
            />
          </MeltItem>
        </MeltSection>

        {/* ── Trail color picker ── */}
        <MeltSection style={styles.trailColorSection}>
          <MeltItem>
            <View style={styles.trailColorHeader}>
              <IconSymbol name="paintbrush.fill" size={18} color={AuroraColors.primary} />
              <ThemedText type="h3" style={{ marginLeft: Spacing.xs }}>Trail color</ThemedText>
            </View>
            <ThemedText type="bodySmall" variant="muted" style={{ marginBottom: Spacing.md }}>
              Choose the color of your running trail on the map
            </ThemedText>
          </MeltItem>
          <MeltItem style={styles.colorGrid}>
            {TRAIL_COLORS.map((bs) => (
              <TouchableOpacity
                key={bs.hex}
                activeOpacity={0.7}
                onPress={() => {
                  setIzbranaBarvaSled(bs.hex);
                  shraniBarvoSledi(bs.hex);
                  updateProfile({ trail_color: bs.hex });
                }}
                style={[
                  styles.colorSwatch,
                  { backgroundColor: bs.hex },
                  izbranaBarvaSled === bs.hex && styles.colorSwatchSelected,
                ]}
              >
                {izbranaBarvaSled === bs.hex && (
                  <IconSymbol name="checkmark" size={16} color={AuroraColors.text} />
                )}
              </TouchableOpacity>
            ))}
          </MeltItem>
          {/* Trail preview */}
          <MeltItem>
            <View style={styles.trailPreview}>
              <View style={[styles.trailPreviewDot, { backgroundColor: AuroraColors.success }]} />
              <View style={[styles.trailPreviewLine, { backgroundColor: izbranaBarvaSled }]} />
              <View style={[styles.trailPreviewDot, { backgroundColor: AuroraColors.danger }]} />
            </View>
            <ThemedText type="caption" variant="muted" style={{ textAlign: 'center' }}>
              {TRAIL_COLORS.find((bs) => bs.hex === izbranaBarvaSled)?.name ?? 'Custom'}
            </ThemedText>
          </MeltItem>
        </MeltSection>

        {/* ── Premium hex skin picker ── */}
        <MeltSection style={styles.trailColorSection}>
          <MeltItem>
            <View style={styles.trailColorHeader}>
              <IconSymbol name="hexagon.fill" size={18} color={AuroraColors.primary} />
              <ThemedText type="h3" style={{ marginLeft: Spacing.xs }}>Hex skin</ThemedText>
              {!jePremium && <IconSymbol name="lock.fill" size={14} color={AuroraColors.textMuted} style={{ marginLeft: Spacing.xs }} />}
            </View>
            <ThemedText type="bodySmall" variant="muted" style={{ marginBottom: Spacing.md }}>
              {jePremium
                ? 'Give the hexes you hold on the battle map some flair'
                : 'Premium flair for the hexes you hold on the battle map'}
            </ThemedText>
          </MeltItem>
          <MeltItem style={styles.colorGrid}>
            {HEX_SKINS.map((skin) => (
              <TouchableOpacity
                key={skin.key}
                activeOpacity={0.7}
                onPress={() => izberiHexSkin(skin.key)}
                style={styles.hexSkinOption}>
                <View
                  style={[
                    styles.hexSkinSwatch,
                    prikazanHexSkin === skin.key && styles.colorSwatchSelected,
                    !jePremium && skin.key !== 'solid' && styles.hexSkinSwatchLocked,
                  ]}>
                  <HexSkinPreview skin={skin.key} trailColor={izbranaBarvaSled} />
                  {prikazanHexSkin === skin.key && (
                    <View style={styles.hexSkinCheckOverlay}>
                      <IconSymbol name="checkmark" size={16} color={AuroraColors.text} />
                    </View>
                  )}
                  {!jePremium && skin.key !== 'solid' && (
                    <View style={styles.hexSkinLockBadge}>
                      <IconSymbol name="lock.fill" size={12} color={AuroraColors.text} />
                    </View>
                  )}
                </View>
                <ThemedText type="caption" variant="muted">{skin.label}</ThemedText>
              </TouchableOpacity>
            ))}
          </MeltItem>
        </MeltSection>

        <MeltSection style={styles.statsSection}>
          <MeltItem>
            <ThemedText type="h3" style={styles.sectionTitle}>Your stats</ThemedText>
          </MeltItem>
          <MeltItem>
            <GlassCard style={styles.statsCard}>
              <StatBlock
                stats={[
                  { value: String(statistika?.total_runs ?? 0), label: 'Total runs' },
                  { value: statistika?.total_distance_km?.toFixed(1) ?? '0.0', label: 'Distance (km)' },
                ]}
              />
              <View style={styles.statsRowGap} />
              <StatBlock
                stats={[
                  { value: String(statistika?.current_streak ?? 0), label: 'Current streak' },
                  { value: statistika?.best_pace ?? '--', label: 'Best pace' },
                ]}
              />
            </GlassCard>
          </MeltItem>

          <MeltItem>
            <GlassCard style={styles.territoryCardWrap}>
              <View style={styles.territoryCard}>
                <IconSymbol name="hexagon.fill" size={22} color={AuroraColors.primary} />
                <View style={{ flex: 1 }}>
                  <ThemedText type="h3" variant="primary">{steviloPolj.toLocaleString()}</ThemedText>
                  <ThemedText type="bodySmall" variant="muted">Tiles captured</ThemedText>
                </View>
              </View>
            </GlassCard>
          </MeltItem>

          {/* Store leads the list (not buried below it) — it's the app's one
              monetization entry point, so it gets first billing here. */}
          <MeltItem>
            <GlassCard onPress={() => usmerjevalnik.push('/store')} style={styles.territoryCardWrap}>
              <View style={styles.territoryCard}>
                <View style={styles.storeIconWrap}>
                  <IconSymbol name="bag.fill" size={20} color={AuroraColors.accentAmber} />
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText type="h3" variant="primary">Store</ThemedText>
                  <ThemedText type="bodySmall" variant="muted">
                    {statistika?.coins ?? 0} coins · heroes & Premium
                  </ThemedText>
                </View>
                <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
              </View>
            </GlassCard>
          </MeltItem>

          <MeltItem>
            <GlassCard onPress={() => usmerjevalnik.push('/badges')} style={styles.territoryCardWrap}>
              <View style={styles.territoryCard}>
                <IconSymbol name="trophy.fill" size={22} color={AuroraColors.primary} />
                <View style={{ flex: 1 }}>
                  <ThemedText type="h3" variant="primary">Achievements</ThemedText>
                  <ThemedText type="bodySmall" variant="muted">{statistika?.coins ?? 0} coins · unlock badges</ThemedText>
                </View>
                <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
              </View>
            </GlassCard>
          </MeltItem>

          <MeltItem>
            <GlassCard onPress={() => usmerjevalnik.push('/heroes')} style={styles.territoryCardWrap}>
              <View style={styles.territoryCard}>
                <View style={styles.heroCardPreview}>
                  {aktivniJunak ? (
                    <HeroSprite slug={aktivniJunak.slug} tier={aktivniJunak.tier ?? 1} size={34} />
                  ) : (
                    <IconSymbol name="star.fill" size={22} color={AuroraColors.primary} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <ThemedText type="h3" variant="primary">Heroes</ThemedText>
                  <ThemedText type="bodySmall" variant="muted">Unlock and upgrade your heroes</ThemedText>
                </View>
                <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
              </View>
            </GlassCard>
          </MeltItem>

          <MeltItem>
            <GlassCard onPress={() => usmerjevalnik.push('/leaderboard')} style={styles.territoryCardWrap}>
              <View style={styles.territoryCard}>
                <IconSymbol name="chart.line.uptrend.xyaxis" size={22} color={AuroraColors.primary} />
                <View style={{ flex: 1 }}>
                  <ThemedText type="h3" variant="primary">Leaderboard</ThemedText>
                  <ThemedText type="bodySmall" variant="muted">Compare yourself with other runners</ThemedText>
                </View>
                <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
              </View>
            </GlassCard>
          </MeltItem>

          <MeltItem>
            <GlassCard onPress={() => usmerjevalnik.push('/groups')} style={styles.territoryCardWrap}>
              <View style={styles.territoryCard}>
                <IconSymbol name="person.2.fill" size={22} color={AuroraColors.primary} />
                <View style={{ flex: 1 }}>
                  <ThemedText type="h3" variant="primary">Groups</ThemedText>
                  <ThemedText type="bodySmall" variant="muted">Compete as a team with friends</ThemedText>
                </View>
                <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
              </View>
            </GlassCard>
          </MeltItem>

          <MeltItem>
            <GlassCard onPress={obdelajSpotify} style={styles.territoryCardWrap}>
              <View style={styles.territoryCard}>
                <IconSymbol name="music.note" size={22} color={AuroraColors.primary} />
                <View style={{ flex: 1 }}>
                  <ThemedText type="h3" variant="primary">Spotify</ThemedText>
                  <ThemedText type="bodySmall" variant="muted">
                    {spotifyNalaganje
                      ? 'Working…'
                      : spotifyPovezan
                        ? 'Connected — friends see what you’re playing while you run'
                        : 'Share what you’re listening to while you run'}
                  </ThemedText>
                </View>
                {spotifyPovezan ? (
                  <IconSymbol name="checkmark.circle.fill" size={20} color={AuroraColors.primary} />
                ) : (
                  <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
                )}
              </View>
            </GlassCard>
          </MeltItem>

          {/* ── Apple Watch runs (Apple Health) — iOS only ── */}
          {Platform.OS === 'ios' && (
            <>
              <MeltItem>
                <GlassCard onPress={obdelajAppleHealth} style={styles.territoryCardWrap}>
                  <View style={styles.territoryCard}>
                    <ThemedText style={styles.appleHealthEmoji}>⌚️</ThemedText>
                    <View style={{ flex: 1 }}>
                      <ThemedText type="h3" variant="primary">Apple Watch runs</ThemedText>
                      <ThemedText type="bodySmall" variant="muted">
                        {appleHealthBusy
                          ? 'Checking…'
                          : !appleHealthEnabled
                            ? 'Import outdoor runs recorded on your Apple Watch'
                            : appleHealthLastChecked
                              ? `Connected — last checked ${new Date(appleHealthLastChecked).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                              : 'Connected — tap to check now'}
                      </ThemedText>
                    </View>
                    {appleHealthEnabled ? (
                      <IconSymbol name="checkmark.circle.fill" size={20} color={AuroraColors.primary} />
                    ) : (
                      <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
                    )}
                  </View>
                </GlassCard>
              </MeltItem>

              {appleHealthEnabled && watchQueue.length > 0 && (
                <MeltItem>
                  <GlassCard onPress={odpriPregledTekov} style={styles.territoryCardWrap}>
                    <View style={styles.territoryCard}>
                      <IconSymbol name="exclamationmark.triangle.fill" size={20} color={AuroraColors.accentAmber} />
                      <View style={{ flex: 1 }}>
                        <ThemedText type="h3" variant="primary">
                          {watchQueue.length} watch {watchQueue.length === 1 ? 'run' : 'runs'} to review
                        </ThemedText>
                        <ThemedText type="bodySmall" variant="muted">Choose a caption and whether each one counts for territory</ThemedText>
                      </View>
                      <IconSymbol name="chevron.right" size={18} color={AuroraColors.textFaint} />
                    </View>
                  </GlassCard>
                </MeltItem>
              )}

              {appleHealthEnabled && (
                <TouchableOpacity style={styles.turnOffLink} onPress={izkljuciAppleHealth} activeOpacity={0.7}>
                  <ThemedText type="bodySmall" variant="muted">Turn off Apple Watch runs</ThemedText>
                </TouchableOpacity>
              )}
            </>
          )}
        </MeltSection>
      </MeltScrollView>

      <View
        style={styles.header}
        pointerEvents="box-none"
        onLayout={(event) => setVisinaGlave(event.nativeEvent.layout.height)}>
        <ScreenHeader
          title="Profile"
          meltWith={scrollY}
          actions={[{ icon: 'gearshape.fill', onPress: () => usmerjevalnik.push('/settings'), accessibilityLabel: 'Settings' }]}
        />
      </View>

      <IslandMelt
        scrollY={scrollY}
        first={{
          x: sirinaZaslona / 2 - sirinaVrste / 2 + AVATAR_SLOT / 2,
          y: slikaY,
          width: AVATAR_SIZE,
          height: AVATAR_SIZE,
          round: true,
          pressed: pritiskSlike.pressed,
          content: slikaProfilaUrl ? (
            <Image source={{ uri: slikaProfilaUrl }} style={styles.profileImage} />
          ) : (
            <View style={styles.profileImagePlaceholder}>
              <IconSymbol name="person.fill" size={48} color={AuroraColors.primary} />
            </View>
          ),
          badge: (
            <View style={styles.editBadge}>
              <IconSymbol name="camera.fill" size={16} color={AuroraColors.onPrimary} />
            </View>
          ),
        }}
        second={
          aktivniJunak && {
            x: sirinaZaslona / 2 + sirinaVrste / 2 - HERO_WIDTH / 2,
            y: vrhVsebine + visinaVrste / 2 - visinaJunaka / 2 + HERO_HEIGHT / 2,
            width: HERO_WIDTH,
            height: HERO_HEIGHT,
            round: false,
            pressed: pritiskJunaka.pressed,
            content: (visible) => <ProfileHero ref={junakRef} hero={aktivniJunak} active={visible} />,
          }
        }
      />

      {Platform.OS === 'ios' && (
        <PostRunModal
          mode="watch"
          visible={reviewVisible}
          pending={watchQueue[0] ?? null}
          queuePosition={{ index: reviewHandled, total: reviewTotal }}
          onPosted={() => void naNaslednjiTekVPregledu()}
          onDiscarded={() => void naNaslednjiTekVPregledu()}
          onLater={() => setReviewVisible(false)}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    paddingHorizontal: Spacing.md,
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  profileSection: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.lg,
    marginBottom: Spacing.md,
  },
  imageContainer: {
    position: 'relative',
    width: AVATAR_SLOT,
    height: AVATAR_SLOT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroContainer: {
    alignItems: 'center',
    gap: 4,
    width: HERO_WIDTH,
  },
  heroSlot: {
    width: HERO_WIDTH,
    height: HERO_HEIGHT,
  },
  heroLabel: {
    maxWidth: HERO_WIDTH,
  },
  heroCardPreview: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  breathingRing: {
    position: 'absolute',
    width: 130,
    height: 130,
  },
  breathingHalo: {
    flex: 1,
    borderRadius: 65,
    backgroundColor: AuroraColors.primarySoft,
  },
  profileImage: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    borderWidth: 2,
    borderColor: AuroraColors.primary,
  },
  profileImagePlaceholder: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: AuroraColors.primary,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  editBadge: {
    position: 'absolute',
    bottom: -5,
    right: -5,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    borderColor: AuroraColors.bg,
    backgroundColor: AuroraColors.primary,
  },
  inputContainer: {
    width: '100%',
    marginBottom: Spacing.md,
  },
  label: {
    marginBottom: Spacing.sm,
  },
  labelWithIcon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  saveButton: {
    marginTop: Spacing.sm,
    width: '100%',
  },
  statsSection: {
    marginTop: Spacing.md,
  },
  sectionTitle: {
    marginBottom: Spacing.md,
  },
  statsCard: {
    marginBottom: Spacing.md,
  },
  statsRowGap: {
    height: Spacing.md,
  },
  territoryCardWrap: {
    marginBottom: Spacing.md,
  },
  territoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  appleHealthEmoji: {
    fontSize: 22,
    width: 22,
    textAlign: 'center',
  },
  storeIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.accentAmber + '26',
  },
  turnOffLink: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
  },
  trailColorSection: {
    marginBottom: Spacing.lg,
    paddingTop: Spacing.md,
  },
  trailColorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  colorSwatch: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorSwatchSelected: {
    borderWidth: 3,
    borderColor: AuroraColors.text,
    transform: [{ scale: 1.15 }],
  },
  trailPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
    paddingHorizontal: Spacing.xl,
  },
  trailPreviewDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  trailPreviewLine: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    marginHorizontal: 4,
  },
  hexSkinOption: {
    alignItems: 'center',
    gap: 4,
  },
  hexSkinSwatch: {
    width: 44,
    height: 44,
    borderRadius: 22,
    position: 'relative',
    overflow: 'hidden',
  },
  hexSkinCheckOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  hexSkinSwatchLocked: {
    opacity: 0.4,
  },
  hexSkinLockBadge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
});
