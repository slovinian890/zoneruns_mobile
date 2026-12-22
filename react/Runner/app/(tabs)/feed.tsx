import { StyleSheet, View, TouchableOpacity, Alert, RefreshControl, Modal, Platform } from 'react-native';
import { useState, useEffect, useCallback } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { WebView } from 'react-native-webview';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { GettingStartedCard } from '@/components/getting-started-card';
import { useNotificationBadges } from '@/components/notification-badges-provider';
import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { GlassCard } from '@/components/ui/glass-card';
import { Input } from '@/components/ui/input';
import { MeltList } from '@/components/ui/melt-scroll';
import { ScreenHeader } from '@/components/ui/screen-header';
import { StatBlock } from '@/components/ui/stat-block';
import { Button } from '@/components/ui/button';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useFocusEffect, useRouter } from 'expo-router';
import { getFeedPosts, toggleLike, getPostComments, addComment, createPost } from '@/services/socialService';
import { getCurrentUser } from '@/services/authService';
import { formatTimeAgo as oblikujCasPred } from '@/services/formatTimeAgo';
import { dismissGettingStarted, getGettingStarted, type GettingStartedSteps } from '@/services/gettingStartedService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { PostWithAuthor, PostCommentWithAuthor, RouteData } from '@/services/supabase';
import { intervalToSeconds } from '@/services/runsService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';
import { showModerationMenu } from '@/components/moderation-actions';

// Generates a mini Leaflet map for feed posts
const generirajFeedPotHTML = (podatkiPoti: RouteData, jeTema: boolean): string => {
  const koordinate = podatkiPoti.coordinates || [];
  if (koordinate.length === 0) return '';

  const barvaLinije = podatkiPoti.trailColor || DEFAULT_TRAIL_COLOR;

  // Free, keyless OSM raster tiles. CARTO's free basemaps now require an API key,
  // so dark mode is faked with a CSS filter on the tile pane instead of a separate tile set.
  const urlPlosice = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

  const koordinateJSON = JSON.stringify(koordinate.map(k => [k.latitude, k.longitude]));

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    * { margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; }
    #map { width: 100%; height: 100%; background: ${AuroraColors.mapBase}; }
    .leaflet-control-attribution { display: none !important; }
    .leaflet-control-zoom { display: none !important; }
    ${jeTema ? '.leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.95) contrast(0.9) saturate(0.85); }' : ''}
    .start-dot { width: 10px; height: 10px; border-radius: 50%; background: ${AuroraColors.success}; border: 2px solid ${AuroraColors.text}; }
    .end-dot { width: 10px; height: 10px; border-radius: 50%; background: ${AuroraColors.danger}; border: 2px solid ${AuroraColors.text}; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var coords = ${koordinateJSON};
    var map = L.map('map', {
      zoomControl: false, attributionControl: false,
      dragging: false, scrollWheelZoom: false, doubleClickZoom: false,
      touchZoom: false, boxZoom: false, keyboard: false
    });
    L.tileLayer('${urlPlosice}', { maxZoom: 19, subdomains: 'abc' }).addTo(map);
    if (coords.length > 0) {
      L.polyline(coords, { color: '${barvaLinije}', weight: 7, opacity: 0.2 }).addTo(map);
      var line = L.polyline(coords, { color: '${barvaLinije}', weight: 3, opacity: 0.9 }).addTo(map);
      var startIcon = L.divIcon({ className: 'start-dot', iconSize: [10,10], iconAnchor: [5,5] });
      var endIcon = L.divIcon({ className: 'end-dot', iconSize: [10,10], iconAnchor: [5,5] });
      L.marker(coords[0], { icon: startIcon }).addTo(map);
      L.marker(coords[coords.length-1], { icon: endIcon }).addTo(map);
      map.fitBounds(line.getBounds(), { padding: [20, 20] });
    }
  </script>
</body>
</html>`;
};

// Generates a full-screen Leaflet map for the details modal
const generirajPodrobnostiZemljevidHTML = (podatkiPoti: RouteData, jeTema: boolean): string => {
  const koordinate = podatkiPoti.coordinates || [];
  if (koordinate.length === 0) return '';

  const barvaLinije = podatkiPoti.trailColor || DEFAULT_TRAIL_COLOR;

  // Free, keyless OSM raster tiles. CARTO's free basemaps now require an API key,
  // so dark mode is faked with a CSS filter on the tile pane instead of a separate tile set.
  const urlPlosice = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

  const koordinateJSON = JSON.stringify(koordinate.map(k => [k.latitude, k.longitude]));

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    * { margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; }
    #map { width: 100%; height: 100%; background: ${AuroraColors.mapBase}; }
    .leaflet-control-attribution { font-size: 9px !important; }
    ${jeTema ? '.leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.95) contrast(0.9) saturate(0.85); }' : ''}
    .start-dot { width: 14px; height: 14px; border-radius: 50%; background: ${AuroraColors.success}; border: 3px solid ${AuroraColors.text}; box-shadow: 0 2px 6px rgba(0,0,0,0.3); }
    .end-dot { width: 14px; height: 14px; border-radius: 50%; background: ${AuroraColors.danger}; border: 3px solid ${AuroraColors.text}; box-shadow: 0 2px 6px rgba(0,0,0,0.3); }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var coords = ${koordinateJSON};
    var map = L.map('map', { zoomControl: true, attributionControl: true });
    L.tileLayer('${urlPlosice}', { maxZoom: 19, subdomains: 'abc' }).addTo(map);
    if (coords.length > 0) {
      L.polyline(coords, { color: '${barvaLinije}', weight: 10, opacity: 0.2, lineCap: 'round', lineJoin: 'round' }).addTo(map);
      var line = L.polyline(coords, { color: '${barvaLinije}', weight: 4, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(map);
      var startIcon = L.divIcon({ className: 'start-dot', iconSize: [14,14], iconAnchor: [7,7] });
      var endIcon = L.divIcon({ className: 'end-dot', iconSize: [14,14], iconAnchor: [7,7] });
      L.marker(coords[0], { icon: startIcon }).addTo(map).bindPopup('Start');
      L.marker(coords[coords.length-1], { icon: endIcon }).addTo(map).bindPopup('End');
      map.fitBounds(line.getBounds(), { padding: [30, 30] });
    }
  </script>
</body>
</html>`;
};

const FEED_CACHE_KEY = 'feed';

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const jeTema = true;
  const usmerjevalnik = useRouter();
  const { markFeedSeen: oznaciFeedVideno } = useNotificationBadges();
  const [objave, setObjave] = useState<PostWithAuthor[]>([]);
  const [nalaganje, setNalaganje] = useState(true);
  useAmbientVariant(nalaganje ? 'loading' : 'default');
  const [osvezevanje, setOsvezevanje] = useState(false);
  const [napakaFeeda, setNapakaFeeda] = useState<string | null>(null);
  // New-user checklist above the posts — null when there's nothing to show.
  const [prviKoraki, setPrviKoraki] = useState<GettingStartedSteps | null>(null);
  const [trenutniUporabnikId, setTrenutniUporabnikId] = useState<string | null>(null);
  const [razsirjenaObjavaId, setRazsirjenaObjavaId] = useState<string | null>(null);
  const [komentarji, setKomentarji] = useState<{ [key: string]: PostCommentWithAuthor[] }>({});

  // After a block, drop that runner's posts and comments from what is already on screen.
  const skrijBlokiranega = (uporabnikId: string) => {
    setObjave((prej) => prej.filter((o) => o.user_id !== uporabnikId));
    setKomentarji((prej) =>
      Object.fromEntries(
        Object.entries(prej).map(([objavaId, seznam]) => [objavaId, seznam.filter((k) => k.user_id !== uporabnikId)])
      )
    );
  };
  const [besediloKomentarja, setBesediloKomentarja] = useState<{ [key: string]: string }>({});
  const [posiljamKomentar, setPosiljamKomentar] = useState(false);

  // Details modal state
  const [podrobnostiObjave, setPodrobnostiObjave] = useState<PostWithAuthor | null>(null);

  // New post composer state
  const [prikaziUrejevalnik, setPrikaziUrejevalnik] = useState(false);
  const [besediloNoveObjave, setBesediloNoveObjave] = useState('');
  const [objavljanje, setObjavljanje] = useState(false);

  useEffect(() => {
    naloziUporabnika();
  }, []);

  // Paint the last-known feed instantly, before the real fetch below even
  // starts — avoids a blocking spinner on cold start / first visit.
  useEffect(() => {
    getCachedJSON<PostWithAuthor[]>(FEED_CACHE_KEY).then((cached) => {
      if (cached) {
        setObjave(cached);
        setNalaganje(false);
      }
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      naloziObjave();
      getGettingStarted().then(setPrviKoraki);
    }, [])
  );

  const naloziUporabnika = async () => {
    const uporabnik = await getCurrentUser();
    if (uporabnik) setTrenutniUporabnikId(uporabnik.id);
  };

  const naloziObjave = async () => {
    try {
      const rezultat = await getFeedPosts({ page: 1, limit: 20 });
      if (rezultat.error) {
        setNapakaFeeda(rezultat.error);
        setObjave([]);
      } else {
        setNapakaFeeda(null);
        setObjave(rezultat.data ?? []);
        setCachedJSON(FEED_CACHE_KEY, rezultat.data ?? []);
        // Everything up to the newest post just shown counts as seen, so the
        // tab badge clears — and anything posted after this moment still counts.
        oznaciFeedVideno(rezultat.data?.[0]?.created_at);
      }
    } catch (napaka) {
      console.error('[FeedScreen] Error loading posts:', napaka);
      setNapakaFeeda(napaka instanceof Error ? napaka.message : 'Failed to load feed');
    } finally {
      setNalaganje(false);
      setOsvezevanje(false);
    }
  };

  const osveziPodatke = () => {
    setOsvezevanje(true);
    naloziObjave();
    getGettingStarted().then(setPrviKoraki);
  };

  const skrijPrveKorake = () => {
    setPrviKoraki(null);
    if (trenutniUporabnikId) dismissGettingStarted(trenutniUporabnikId);
  };

  // Post a new text post to the feed
  const objaviNaFeed = async () => {
    const besedilo = besediloNoveObjave.trim();
    if (!besedilo) return;
    if (!trenutniUporabnikId) {
      Alert.alert('Error', 'Please sign in to post');
      return;
    }

    setObjavljanje(true);
    const rezultat = await createPost({ type: 'social', content: besedilo });
    setObjavljanje(false);

    if (rezultat.success) {
      setBesediloNoveObjave('');
      setPrikaziUrejevalnik(false);
      naloziObjave();
    } else {
      Alert.alert('Error', rezultat.error || 'Failed to post');
    }
  };

  // Toggle like – sends request to the server and updates the count locally
  const obdelajVsecek = async (objava: PostWithAuthor) => {
    if (!trenutniUporabnikId) {
      Alert.alert('Error', 'Please sign in to like posts');
      return;
    }
    const rezultat = await toggleLike(objava.id);
    if (rezultat.success) {
      setObjave(prej =>
        prej.map(o =>
          o.id === objava.id
            ? {
                ...o,
                is_liked: rezultat.liked,
                likes_count: rezultat.liked
                  ? (o.likes_count ?? 0) + 1
                  : Math.max(0, (o.likes_count ?? 0) - 1),
              }
            : o
        )
      );
    }
  };

  const preklopiKomentarje = async (objavaId: string) => {
    if (razsirjenaObjavaId === objavaId) {
      setRazsirjenaObjavaId(null);
    } else {
      setRazsirjenaObjavaId(objavaId);
      if (!komentarji[objavaId]) {
        const rezultat = await getPostComments(objavaId);
        setKomentarji(prej => ({ ...prej, [objavaId]: rezultat.data }));
      }
    }
  };

  const dodajKomentar = async (objavaId: string) => {
    const besedilo = besediloKomentarja[objavaId]?.trim();
    if (!besedilo) return;
    if (!trenutniUporabnikId) {
      Alert.alert('Error', 'Please sign in to comment');
      return;
    }
    setPosiljamKomentar(true);
    const rezultat = await addComment({ post_id: objavaId, content: besedilo });
    setPosiljamKomentar(false);
    if (rezultat.success) {
      setBesediloKomentarja(prej => ({ ...prej, [objavaId]: '' }));
      const rezultatKomentarjev = await getPostComments(objavaId);
      setKomentarji(prej => ({ ...prej, [objavaId]: rezultatKomentarjev.data }));
      setObjave(prej =>
        prej.map(o =>
          o.id === objavaId ? { ...o, comments_count: (o.comments_count ?? 0) + 1 } : o
        )
      );
    } else {
      Alert.alert('Error', rezultat.error || 'Failed to add comment');
    }
  };

  const oblikujTrajanje = (interval: string | null): string => {
    if (!interval) return '0:00';
    const sekunde = intervalToSeconds(interval);
    const ure = Math.floor(sekunde / 3600);
    const minute = Math.floor((sekunde % 3600) / 60);
    const sek = sekunde % 60;
    if (ure > 0) return `${ure}:${minute.toString().padStart(2, '0')}:${sek.toString().padStart(2, '0')}`;
    return `${minute}:${sek.toString().padStart(2, '0')}`;
  };

  const oblikujCasTeka = (casTeka: string | null | undefined): string => {
    if (!casTeka) return '';
    const deli = casTeka.split(':');
    if (deli.length >= 2) {
      const u = parseInt(deli[0]);
      const m = deli[1];
      const ampm = u >= 12 ? 'PM' : 'AM';
      const u12 = u % 12 || 12;
      return `${u12}:${m} ${ampm}`;
    }
    return casTeka;
  };

  const obdelajPritiskUporabnika = (uporabnikId: string) => {
    if (uporabnikId === trenutniUporabnikId) {
      usmerjevalnik.push('/(tabs)/profile');
    } else {
      usmerjevalnik.push({ pathname: '/user-profile', params: { userId: uporabnikId } });
    }
  };

  const imaPodatkePoti = (objava: PostWithAuthor): boolean => {
    try {
      const podatkiPoti = objava.runs?.route_data as RouteData | undefined;
      return !!(podatkiPoti?.coordinates && podatkiPoti.coordinates.length >= 2);
    } catch {
      return false;
    }
  };

  const izrisiMiniZemljevid = (podatkiPoti: RouteData) => {
    try {
      const html = generirajFeedPotHTML(podatkiPoti, jeTema);
      if (!html) return null;
      return (
        <View style={styles.miniMapContainer}>
          <WebView
            source={{ html }}
            style={styles.miniMapWebView}
            scrollEnabled={false}
            originWhitelist={['*']}
            javaScriptEnabled
            domStorageEnabled
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            cacheEnabled
          />
        </View>
      );
    } catch {
      return null;
    }
  };

  // ── Details modal ──
  const izrisiModalPodrobnosti = () => {
    if (!podrobnostiObjave) return null;
    const tek = podrobnostiObjave.runs;
    const profilPodrobnosti = podrobnostiObjave.profiles;
    const podatkiPoti = tek?.route_data as RouteData | undefined;
    let imaPot = false;
    try {
      imaPot = !!(podatkiPoti?.coordinates && podatkiPoti.coordinates.length >= 2);
    } catch { /* ignore */ }

    return (
      <Modal visible={!!podrobnostiObjave} transparent animationType="slide" onRequestClose={() => setPodrobnostiObjave(null)}>
        <View style={styles.detailOverlay}>
          <ThemedView style={styles.detailModal}>
            <View style={styles.sheetHandle} />
            {/* Header */}
            <View style={styles.detailHeader}>
              <View style={styles.detailHeaderLeft}>
                <Avatar uri={profilPodrobnosti?.avatar_url} size={40} />
                <View>
                  <ThemedText type="bodyBold">
                    {profilPodrobnosti?.display_name || profilPodrobnosti?.username || 'Runner'}
                  </ThemedText>
                  <ThemedText type="caption" variant="muted">
                    {tek?.run_date
                      ? new Date(tek.run_date).toLocaleDateString('en-US', {
                          weekday: 'short', month: 'short', day: 'numeric',
                        })
                      : oblikujCasPred(podrobnostiObjave.created_at)}
                    {tek?.run_time ? ` at ${oblikujCasTeka(tek.run_time)}` : ''}
                  </ThemedText>
                </View>
              </View>
              <TouchableOpacity onPress={() => setPodrobnostiObjave(null)} style={styles.closeButton} hitSlop={8}>
                <IconSymbol name="xmark" size={22} color={AuroraColors.text} />
              </TouchableOpacity>
            </View>

            {/* Route map */}
            {imaPot && podatkiPoti && (
              <View style={styles.detailMapContainer}>
                <WebView
                  source={{ html: generirajPodrobnostiZemljevidHTML(podatkiPoti, jeTema) }}
                  style={styles.detailMapWebView}
                  scrollEnabled={false}
                  originWhitelist={['*']}
                  javaScriptEnabled
                  domStorageEnabled
                  cacheEnabled
                />
              </View>
            )}

            {/* Run stats */}
            {tek && (
              <View style={styles.detailStats}>
                <StatBlock
                  stats={[
                    { value: Number(tek.distance_km || 0).toFixed(2), label: 'km' },
                    { value: oblikujTrajanje(tek.duration ?? null), label: 'time' },
                    { value: tek.pace ?? '0:00', label: 'pace/km' },
                  ]}
                />
              </View>
            )}

            {/* Description */}
            {podrobnostiObjave.content ? (
              <View style={styles.detailDescription}>
                <ThemedText type="body">{podrobnostiObjave.content}</ThemedText>
              </View>
            ) : null}

            {/* Like and comment counts */}
            <View style={styles.detailFooter}>
              <View style={styles.detailFooterItem}>
                <IconSymbol name="heart.fill" size={16} color={AuroraColors.primary} />
                <ThemedText type="bodySmall" variant="muted">{podrobnostiObjave.likes_count ?? 0} likes</ThemedText>
              </View>
              <View style={styles.detailFooterItem}>
                <IconSymbol name="bubble.left" size={16} color={AuroraColors.textMuted} />
                <ThemedText type="bodySmall" variant="muted">{podrobnostiObjave.comments_count ?? 0} comments</ThemedText>
              </View>
            </View>
          </ThemedView>
        </View>
      </Modal>
    );
  };

  // ── Post card ──
  const izrisiObjavo = ({ item }: { item: PostWithAuthor }) => {
    if (!item) return null;
    const profil = item.profiles;
    const prikaziZemljevid = imaPodatkePoti(item);

    return (
      <GlassCard style={styles.postCard}>
        {/* User header */}
        <View style={styles.postHeader}>
          <TouchableOpacity style={styles.userInfo} onPress={() => obdelajPritiskUporabnika(item.user_id)} activeOpacity={0.7}>
            <Avatar uri={profil?.avatar_url} size={40} />
            <View style={styles.userDetails}>
              <ThemedText type="bodyBold">
                {profil?.display_name || profil?.username || 'Unknown'}
              </ThemedText>
              <ThemedText type="caption" variant="muted">
                {oblikujCasPred(item.created_at)}
              </ThemedText>
            </View>
          </TouchableOpacity>
          {item.user_id !== trenutniUporabnikId && (
            <TouchableOpacity
              onPress={() =>
                showModerationMenu(
                  { contentType: 'post', reportedUserId: item.user_id, contentId: item.id },
                  profil?.display_name || profil?.username || 'this runner',
                  () => skrijBlokiranega(item.user_id)
                )
              }
              hitSlop={10}
              style={styles.postMenuButton}
              accessibilityRole="button"
              accessibilityLabel="Report or block">
              <IconSymbol name="ellipsis" size={18} color={AuroraColors.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {/* Post text */}
        {item.content && (
          <ThemedText type="body" style={styles.description}>
            {item.content}
          </ThemedText>
        )}

        {/* Attached image (e.g. an exported monthly overview from Analytics) */}
        {item.image_url && (
          <View style={styles.postImageContainer}>
            <Image source={{ uri: item.image_url }} style={styles.postImage} contentFit="contain" />
          </View>
        )}

        {/* Mini route map (tap to open details) */}
        {prikaziZemljevid && item.runs?.route_data && (
          <TouchableOpacity activeOpacity={0.9} onPress={() => setPodrobnostiObjave(item)}>
            {izrisiMiniZemljevid(item.runs.route_data as RouteData)}
            <View style={styles.mapOverlayLabel}>
              <IconSymbol name="map.fill" size={12} color={AuroraColors.onPrimary} />
              <ThemedText type="caption" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
                Tap to view route
              </ThemedText>
            </View>
          </TouchableOpacity>
        )}

        {/* Run stats summary */}
        {item.runs && (
          <TouchableOpacity activeOpacity={0.8} onPress={() => setPodrobnostiObjave(item)} style={styles.runStats}>
            <StatBlock
              stats={[
                { value: Number(item.runs.distance_km || 0).toFixed(2), label: 'km' },
                { value: oblikujTrajanje(item.runs.duration ?? null), label: 'time' },
                { value: item.runs.pace ?? '0:00', label: 'pace/km' },
              ]}
            />
          </TouchableOpacity>
        )}

        {/* Like and comment buttons */}
        <View style={styles.postActions}>
          <TouchableOpacity style={styles.actionButton} onPress={() => obdelajVsecek(item)} activeOpacity={0.7}>
            <IconSymbol
              name={item.is_liked ? 'heart.fill' : 'heart'}
              size={20}
              color={item.is_liked ? AuroraColors.primary : AuroraColors.textMuted}
            />
            <ThemedText type="bodySmall" variant={item.is_liked ? 'primary' : 'muted'}>
              {item.likes_count ?? 0}
            </ThemedText>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButton} onPress={() => preklopiKomentarje(item.id)} activeOpacity={0.7}>
            <IconSymbol
              name="bubble.left"
              size={20}
              color={razsirjenaObjavaId === item.id ? AuroraColors.primary : AuroraColors.textMuted}
            />
            <ThemedText type="bodySmall" variant={razsirjenaObjavaId === item.id ? 'primary' : 'muted'}>
              {item.comments_count ?? 0}
            </ThemedText>
          </TouchableOpacity>
          {item.runs && (
            <TouchableOpacity style={styles.actionButton} onPress={() => setPodrobnostiObjave(item)} activeOpacity={0.7}>
              <IconSymbol name="arrow.up.right.square" size={20} color={AuroraColors.textMuted} />
              <ThemedText type="bodySmall" variant="muted">Details</ThemedText>
            </TouchableOpacity>
          )}
        </View>

        {/* Comments section */}
        {razsirjenaObjavaId === item.id && (
          <View style={styles.commentsSection}>
            {komentarji[item.id] && komentarji[item.id].length > 0 && (
              <View style={styles.commentsList}>
                {komentarji[item.id].map((komentar) => (
                  <View key={komentar.id} style={styles.commentItem}>
                    <TouchableOpacity
                      style={styles.commentHeader}
                      onPress={() => obdelajPritiskUporabnika(komentar.user_id)}
                      onLongPress={
                        komentar.user_id === trenutniUporabnikId
                          ? undefined
                          : () =>
                              showModerationMenu(
                                { contentType: 'comment', reportedUserId: komentar.user_id, contentId: komentar.id },
                                komentar.profiles?.display_name || komentar.profiles?.username || 'this runner',
                                () => skrijBlokiranega(komentar.user_id)
                              )
                      }
                      activeOpacity={0.7}>
                      <Avatar uri={komentar.profiles?.avatar_url} size={28} />
                      <View style={styles.commentContent}>
                        <ThemedText type="bodySmall" variant="primary">
                          {komentar.profiles?.display_name || komentar.profiles?.username || 'Unknown'}
                        </ThemedText>
                        <ThemedText type="bodySmall" style={styles.commentText}>
                          {komentar.content}
                        </ThemedText>
                        <ThemedText type="caption" variant="muted">
                          {oblikujCasPred(komentar.created_at)}
                        </ThemedText>
                      </View>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}

            {/* Comment input */}
            <View style={styles.commentInputRow}>
              <View style={styles.commentInputWrap}>
                <Input
                  value={besediloKomentarja[item.id] || ''}
                  onChangeText={(besedilo) => setBesediloKomentarja((prej) => ({ ...prej, [item.id]: besedilo }))}
                  placeholder="Add a comment..."
                  multiline
                  editable={!posiljamKomentar}
                  style={styles.commentInput}
                />
              </View>
              <TouchableOpacity
                onPress={() => dodajKomentar(item.id)}
                disabled={!besediloKomentarja[item.id]?.trim() || posiljamKomentar}
                style={[styles.sendButton, (!besediloKomentarja[item.id]?.trim() || posiljamKomentar) && { opacity: 0.5 }]}
                activeOpacity={0.7}>
                <IconSymbol name="arrow.up.circle.fill" size={32} color={AuroraColors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </GlassCard>
    );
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
      <ScreenHeader title="Feed" actions={[{ icon: 'plus', onPress: () => setPrikaziUrejevalnik(true), accessibilityLabel: 'New post' }]} />

      {napakaFeeda ? (
        <EmptyState
          icon="exclamationmark.triangle.fill"
          title="Couldn't load feed"
          subtitle={napakaFeeda}
          ctaLabel="Try again"
          onPressCta={osveziPodatke}
        />
      ) : (
        <MeltList
          data={objave}
          renderItem={izrisiObjavo}
          keyExtractor={(element) => element.id}
          ListHeaderComponent={
            prviKoraki ? (
              <GettingStartedCard
                steps={prviKoraki}
                onStartRun={() => usmerjevalnik.push('/(tabs)')}
                onFindRunners={() => usmerjevalnik.push('/(tabs)/friends')}
                onJoinGroup={() => usmerjevalnik.push('/groups')}
                onDismiss={skrijPrveKorake}
              />
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              icon="newspaper.fill"
              title="No posts yet"
              subtitle="Finish a run and post it to see it here!"
              ctaLabel="Find runners"
              onPressCta={() => usmerjevalnik.push('/(tabs)/friends')}
            />
          }
          contentContainerStyle={[styles.postsList, { paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.lg }]}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={osvezevanje} onRefresh={osveziPodatke} tintColor={AuroraColors.primary} />}
        />
      )}

      {izrisiModalPodrobnosti()}

      <Modal visible={prikaziUrejevalnik} transparent animationType="slide" onRequestClose={() => setPrikaziUrejevalnik(false)}>
        <View style={styles.detailOverlay}>
          <ThemedView style={styles.composerModal}>
            <View style={styles.sheetHandle} />
            <View style={styles.detailHeader}>
              <ThemedText type="h3">New post</ThemedText>
              <TouchableOpacity onPress={() => setPrikaziUrejevalnik(false)} style={styles.closeButton} hitSlop={8}>
                <IconSymbol name="xmark" size={22} color={AuroraColors.text} />
              </TouchableOpacity>
            </View>
            <View style={styles.composerContent}>
              <Input
                value={besediloNoveObjave}
                onChangeText={setBesediloNoveObjave}
                placeholder="What's new?"
                multiline
                maxLength={280}
                autoFocus
                editable={!objavljanje}
              />
              <ThemedText type="caption" variant="muted" style={styles.composerCharCount}>
                {besediloNoveObjave.length}/280
              </ThemedText>
              <Button
                label={objavljanje ? 'Posting...' : 'Post'}
                onPress={objaviNaFeed}
                disabled={!besediloNoveObjave.trim() || objavljanje}
                loading={objavljanje}
              />
            </View>
          </ThemedView>
        </View>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  composerModal: {
    backgroundColor: AuroraColors.bgElevated,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  composerContent: {
    padding: Spacing.md,
  },
  composerCharCount: {
    textAlign: 'right',
    marginTop: Spacing.xs,
    marginBottom: Spacing.md,
  },
  postsList: { padding: Spacing.md },
  postCard: {
    marginBottom: Spacing.md,
  },
  postHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  userInfo: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  userDetails: { flex: 1 },
  description: { marginBottom: Spacing.sm },
  postImageContainer: {
    width: '100%',
    aspectRatio: 0.8,
    borderRadius: BorderRadius.small,
    overflow: 'hidden',
    marginBottom: Spacing.sm,
  },
  postImage: { width: '100%', height: '100%' },
  miniMapContainer: {
    height: 160,
    borderRadius: BorderRadius.small,
    overflow: 'hidden',
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: AuroraColors.border,
  },
  miniMapWebView: { flex: 1, backgroundColor: 'transparent' },
  mapOverlayLabel: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: AuroraColors.primary + 'CC',
  },
  runStats: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.small,
    marginBottom: Spacing.sm,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  postActions: {
    flexDirection: 'row',
    paddingTop: Spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
    gap: Spacing.lg,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: 4,
  },
  postMenuButton: { padding: Spacing.xs, marginLeft: 'auto' },
  commentsSection: {
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
  },
  commentsList: { marginBottom: Spacing.sm },
  commentItem: { marginBottom: Spacing.sm },
  commentHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xs },
  commentContent: { flex: 1 },
  commentText: { marginTop: 2, marginBottom: 2 },
  commentInputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.xs,
  },
  commentInputWrap: { flex: 1 },
  commentInput: {
    maxHeight: 100,
    fontFamily: Platform.select({
      ios: 'SF Pro Text',
      android: 'sans-serif',
      default: 'sans-serif',
    }),
  },
  sendButton: { paddingBottom: Spacing.xs },
  detailOverlay: {
    flex: 1,
    backgroundColor: AuroraColors.scrim,
    justifyContent: 'flex-end',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: Spacing.sm,
    backgroundColor: AuroraColors.border,
  },
  detailModal: {
    backgroundColor: AuroraColors.bgElevated,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AuroraColors.border,
  },
  detailHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  closeButton: { padding: Spacing.xs },
  detailMapContainer: {
    height: 260,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AuroraColors.border,
  },
  detailMapWebView: { flex: 1, backgroundColor: 'transparent' },
  detailStats: {
    paddingVertical: Spacing.md,
    marginHorizontal: Spacing.md,
    marginTop: Spacing.md,
    borderRadius: BorderRadius.card,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  detailDescription: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
  },
  detailFooter: {
    flexDirection: 'row',
    gap: Spacing.lg,
    padding: Spacing.md,
    marginTop: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
  },
  detailFooterItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
});
