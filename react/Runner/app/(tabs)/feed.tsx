import { StyleSheet, View, TouchableOpacity, Alert, RefreshControl, Modal, Platform } from 'react-native';
import { useState, useEffect, useCallback } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { RunMap } from '@/components/feed/run-map';
import { RunPostCard } from '@/components/feed/run-post-card';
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
import { getFeedPosts, likePost, setReaction, getPostComments, addComment, createPost } from '@/services/socialService';
import { getCurrentUser } from '@/services/authService';
import { formatTimeAgo as oblikujCasPred } from '@/services/formatTimeAgo';
import { dismissGettingStarted, getGettingStarted, type GettingStartedSteps } from '@/services/gettingStartedService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { PostWithAuthor, PostCommentWithAuthor, ReactionKind } from '@/services/supabase';
import { intervalToSeconds } from '@/services/runsService';
import * as Haptics from '@/services/haptics';
import { applyReaction, type PostReactions } from '@/services/runCardsService';
import { showModerationMenu } from '@/components/moderation-actions';

const FEED_CACHE_KEY = 'feed';

const zadnjiKomentar = (komentarji: PostCommentWithAuthor[]): PostWithAuthor['latest_comment'] => {
  const zadnji = komentarji[komentarji.length - 1];
  if (!zadnji) return null;
  return {
    author: zadnji.profiles?.display_name || zadnji.profiles?.username || 'Unknown',
    content: zadnji.content,
    user_id: zadnji.user_id,
  };
};

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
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
    setObjave((prej) =>
      prej
        .filter((o) => o.user_id !== uporabnikId)
        .map((o) => (o.latest_comment?.user_id === uporabnikId ? { ...o, latest_comment: null } : o))
    );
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

  // Shows the reaction right away and puts the old one back if the server refuses it.
  const obdelajReakcijo = async (objava: PostWithAuthor, vrsta: ReactionKind) => {
    if (!trenutniUporabnikId) {
      Alert.alert('Error', 'Please sign in to react to posts');
      return;
    }
    const nastavi = ({ counts, mine, total }: PostReactions) =>
      setObjave(prej =>
        prej.map(o =>
          o.id === objava.id
            ? { ...o, reactions: counts, my_reaction: mine, is_liked: mine !== null, likes_count: total }
            : o
        )
      );
    const prej: PostReactions = {
      counts: objava.reactions ?? null,
      mine: objava.my_reaction ?? null,
      total: objava.likes_count ?? 0,
    };
    const potem = applyReaction(prej, vrsta);

    Haptics.selectionAsync();
    nastavi(potem);
    // Without reactions on the server yet, a plain like is all it accepts.
    const rezultat =
      potem.mine && !prej.counts ? await likePost(objava.id) : await setReaction(objava.id, potem.mine);
    if (!rezultat.success) nastavi(prej);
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
          o.id === objavaId
            ? { ...o, comments_count: (o.comments_count ?? 0) + 1, latest_comment: zadnjiKomentar(rezultatKomentarjev.data) ?? o.latest_comment }
            : o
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

  // ── Details modal ──
  const izrisiModalPodrobnosti = () => {
    if (!podrobnostiObjave) return null;
    const tek = podrobnostiObjave.runs;
    const profilPodrobnosti = podrobnostiObjave.profiles;
    const kartica = podrobnostiObjave.run_card;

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
            {kartica && (kartica.route || kartica.center) && (
              <View style={styles.detailMapContainer}>
                <RunMap card={kartica} trailColor={tek?.trail_color} interactive />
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
                <ThemedText type="bodySmall" variant="muted">{podrobnostiObjave.likes_count ?? 0} reactions</ThemedText>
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

  const izrisiKomentarje = (item: PostWithAuthor) => (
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
  );

  // ── Post card ──
  const izrisiObjavo = ({ item }: { item: PostWithAuthor }) => {
    if (!item) return null;
    const profil = item.profiles;
    const odpriMeni = () =>
      showModerationMenu(
        { contentType: 'post', reportedUserId: item.user_id, contentId: item.id },
        profil?.display_name || profil?.username || 'this runner',
        () => skrijBlokiranega(item.user_id)
      );

    if (item.runs) {
      return (
        <RunPostCard
          post={item}
          duration={oblikujTrajanje(item.runs.duration ?? null)}
          isOwn={item.user_id === trenutniUporabnikId}
          commentsOpen={razsirjenaObjavaId === item.id}
          onOpenRun={() => setPodrobnostiObjave(item)}
          onOpenAuthor={() => obdelajPritiskUporabnika(item.user_id)}
          onReact={(vrsta) => obdelajReakcijo(item, vrsta)}
          onToggleComments={() => preklopiKomentarje(item.id)}
          onOpenMenu={item.user_id === trenutniUporabnikId ? undefined : odpriMeni}>
          {razsirjenaObjavaId === item.id && izrisiKomentarje(item)}
        </RunPostCard>
      );
    }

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
              onPress={odpriMeni}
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

        {/* Like and comment buttons */}
        <View style={styles.postActions}>
          <TouchableOpacity style={styles.actionButton} onPress={() => obdelajReakcijo(item, item.my_reaction ?? 'fire')} activeOpacity={0.7}>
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
        </View>

        {razsirjenaObjavaId === item.id && izrisiKomentarje(item)}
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
          // Every post with a route opens a web page for its map, so keep only the ones near the screen.
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={3}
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
