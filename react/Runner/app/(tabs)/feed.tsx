import { FlatList, StyleSheet, View, RefreshControl, Modal } from 'react-native';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RunMap } from '@/components/feed/run-map';
import { FeedPost, type FeedPostActions } from '@/components/feed/feed-post';
import { NewPostModal } from '@/components/feed/new-post-modal';
import { describeDuration } from '@/components/feed/run-duration';
import { ThemedView } from '@/components/themed-view';
import { RunnerAvatar, RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { GettingStartedCard } from '@/components/getting-started-card';
import { useNotificationBadges } from '@/components/notification-badges-provider';
import { EmptyState } from '@/components/ui/empty-state';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SkeletonPosts } from '@/components/ui/skeleton';
import { StatBlock } from '@/components/ui/stat-block';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useFocusEffect, useRouter } from 'expo-router';
import { useToday } from '@/hooks/use-today';
import { getFeedPosts, likePost, setReaction, getPostComments, addComment } from '@/services/socialService';
import { getCurrentUser } from '@/services/authService';
import { formatTimeAgo as oblikujCasPred } from '@/services/formatTimeAgo';
import { dismissGettingStarted, getGettingStarted, type GettingStartedSteps } from '@/services/gettingStartedService';
import { keepSame } from '@/services/keepSame';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { PostWithAuthor, PostCommentWithAuthor, ReactionKind } from '@/services/supabase';
import { describeWhen } from '@/services/runProgress';
import { showError } from '@/services/toast';
import * as Haptics from '@/services/haptics';
import { applyReaction, type PostReactions } from '@/services/runCardsService';
import { TouchableOpacity } from '@/components/ui/pressable';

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
  const danes = useToday();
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
  const skrijBlokiranega = useCallback((uporabnikId: string) => {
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
  }, []);
  const [osnutki] = useState(() => new Map<string, string>());
  // Posts whose comments were asked for already.
  const zahtevaniKomentarji = useRef(new Set<string>());
  // When the posts last loaded. Makes the list write "6h ago" anew, also when no post changed.
  const [nalozenoOb, setNalozenoOb] = useState(0);

  // Details modal state
  const [podrobnostiObjave, setPodrobnostiObjave] = useState<PostWithAuthor | null>(null);

  // New post composer state
  const [prikaziUrejevalnik, setPrikaziUrejevalnik] = useState(false);

  useEffect(() => {
    getCurrentUser().then((uporabnik) => uporabnik && setTrenutniUporabnikId(uporabnik.id));
  }, []);

  const naloziObjave = useCallback(async () => {
    const { data, error } = await getFeedPosts({ page: 1, limit: 20 }).catch((napaka) => {
      console.error('[FeedScreen] Error loading posts:', napaka);
      return { data: [], error: napaka instanceof Error ? napaka.message : 'Failed to load feed' };
    });
    // Without internet the posts already on screen stay.
    setNapakaFeeda(error ?? null);
    if (!error) {
      setObjave((prej) => keepSame(prej, data ?? []));
      setCachedJSON(FEED_CACHE_KEY, data ?? []);
      // Everything up to the newest post just shown counts as seen, so the
      // tab badge clears — and anything posted after this moment still counts.
      oznaciFeedVideno(data?.[0]?.created_at);
    }
    setNalozenoOb(Date.now());
    setNalaganje(false);
    setOsvezevanje(false);
  }, [oznaciFeedVideno]);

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
      getGettingStarted().then((koraki) => setPrviKoraki((prej) => keepSame(prej, koraki)));
    }, [naloziObjave])
  );

  const osveziPodatke = () => {
    setOsvezevanje(true);
    naloziObjave();
    getGettingStarted().then(setPrviKoraki);
  };

  const skrijPrveKorake = () => {
    setPrviKoraki(null);
    if (trenutniUporabnikId) dismissGettingStarted(trenutniUporabnikId);
  };

  // Shows the reaction right away and puts the old one back if the server refuses it.
  const obdelajReakcijo = useCallback(async (objava: PostWithAuthor, vrsta: ReactionKind) => {
    if (!trenutniUporabnikId) {
      showError('Sign in to react');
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
  }, [trenutniUporabnikId]);

  const preklopiKomentarje = useCallback(async (objavaId: string) => {
    setRazsirjenaObjavaId((prej) => (prej === objavaId ? null : objavaId));
    if (zahtevaniKomentarji.current.has(objavaId)) return;
    zahtevaniKomentarji.current.add(objavaId);
    const rezultat = await getPostComments(objavaId);
    setKomentarji(prej => ({ ...prej, [objavaId]: rezultat.data }));
  }, []);

  const dodajKomentar = useCallback(async (objavaId: string, besedilo: string) => {
    if (!trenutniUporabnikId) {
      showError('Sign in to comment');
      return false;
    }
    const rezultat = await addComment({ post_id: objavaId, content: besedilo });
    if (!rezultat.success) {
      showError('Your comment isn’t up yet', rezultat.error || 'Check your internet and try again.');
      return false;
    }
    getPostComments(objavaId).then((rezultatKomentarjev) => {
      setKomentarji(prej => ({ ...prej, [objavaId]: rezultatKomentarjev.data }));
      setObjave(prej =>
        prej.map(o =>
          o.id === objavaId
            ? { ...o, comments_count: (o.comments_count ?? 0) + 1, latest_comment: zadnjiKomentar(rezultatKomentarjev.data) ?? o.latest_comment }
            : o
        )
      );
    });
    return true;
  }, [trenutniUporabnikId]);

  const obdelajPritiskUporabnika = useCallback((uporabnikId: string) => {
    if (uporabnikId === trenutniUporabnikId) {
      usmerjevalnik.push('/(tabs)/profile');
    } else {
      usmerjevalnik.push({ pathname: '/user-profile', params: { userId: uporabnikId } });
    }
  }, [trenutniUporabnikId, usmerjevalnik]);

  const dejanja = useMemo<FeedPostActions>(
    () => ({
      openRun: setPodrobnostiObjave,
      openRunner: obdelajPritiskUporabnika,
      react: obdelajReakcijo,
      toggleComments: preklopiKomentarje,
      drafts: osnutki,
      sendComment: dodajKomentar,
      hideRunner: skrijBlokiranega,
    }),
    [obdelajPritiskUporabnika, obdelajReakcijo, preklopiKomentarje, osnutki, dodajKomentar, skrijBlokiranega],
  );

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
                <RunnerAvatar userId={podrobnostiObjave.user_id} uri={profilPodrobnosti?.avatar_url} size={40} />
                <View style={styles.userDetails}>
                  <RunnerName userId={podrobnostiObjave.user_id} type="bodyBold">
                    {profilPodrobnosti?.display_name || profilPodrobnosti?.username || 'Runner'}
                  </RunnerName>
                  <ThemedText type="caption" variant="muted">
                    {tek?.run_date
                      ? describeWhen(tek.run_date, tek.run_time, danes)
                      : oblikujCasPred(podrobnostiObjave.created_at)}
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
                <RunMap card={kartica} trailColor={tek?.trail_color} />
              </View>
            )}

            {/* Run stats */}
            {tek && Number(tek.distance_km) > 0 && (
              <View style={styles.detailStats}>
                <StatBlock
                  stats={[
                    { value: Number(tek.distance_km).toFixed(2), label: 'km' },
                    { value: describeDuration(tek.duration) || '–', label: 'time' },
                    { value: tek.pace ?? '–', label: 'per km' },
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
              {!!podrobnostiObjave.likes_count && (
                <View style={styles.detailFooterItem}>
                  <IconSymbol name="heart.fill" size={16} color={AuroraColors.primary} />
                  <ThemedText type="bodySmall" variant="muted">{podrobnostiObjave.likes_count} {podrobnostiObjave.likes_count === 1 ? 'reaction' : 'reactions'}</ThemedText>
                </View>
              )}
              {!!podrobnostiObjave.comments_count && (
                <View style={styles.detailFooterItem}>
                  <IconSymbol name="bubble.left" size={16} color={AuroraColors.textMuted} />
                  <ThemedText type="bodySmall" variant="muted">{podrobnostiObjave.comments_count} {podrobnostiObjave.comments_count === 1 ? 'comment' : 'comments'}</ThemedText>
                </View>
              )}
            </View>
          </ThemedView>
        </View>
      </Modal>
    );
  };

  const izrisiObjavo = ({ item }: { item: PostWithAuthor }) => (
    <FeedPost
      post={item}
      postedAgo={oblikujCasPred(item.created_at)}
      myId={trenutniUporabnikId}
      commentsOpen={razsirjenaObjavaId === item.id}
      comments={razsirjenaObjavaId === item.id ? komentarji[item.id] : undefined}
      actions={dejanja}
    />
  );

  if (nalaganje) {
    return (
      <ThemedView style={styles.container}>
        <ScreenHeader title="Feed" />
        <SkeletonPosts />
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader title="Feed" actions={[{ icon: 'plus', onPress: () => setPrikaziUrejevalnik(true), accessibilityLabel: 'New post', tourId: 'feed-post' }]} />

      {napakaFeeda && objave.length === 0 ? (
        <EmptyState
          icon="exclamationmark.triangle.fill"
          title="Couldn't load feed"
          subtitle={napakaFeeda}
          ctaLabel="Try again"
          onPressCta={osveziPodatke}
        />
      ) : (
        <FlatList
          data={objave}
          renderItem={izrisiObjavo}
          extraData={nalozenoOb}
          initialNumToRender={3}
          maxToRenderPerBatch={3}
          windowSize={7}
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

      <NewPostModal
        visible={prikaziUrejevalnik}
        isSignedIn={!!trenutniUporabnikId}
        onClose={() => setPrikaziUrejevalnik(false)}
        onPosted={() => void naloziObjave()}
      />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  postsList: { padding: Spacing.md },
  userDetails: { flex: 1 },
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
