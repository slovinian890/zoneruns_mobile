import { useEffect, useState, type ReactNode } from 'react';
import { Alert, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProfileHero, PROFILE_HERO_SIZE } from '@/components/heroes/profile-hero';
import { showBlockDialog, showReportDialog } from '@/components/moderation-actions';
import { EarnedBadges } from '@/components/profile/earned-badges';
import { useOpenTerritoryOnMap } from '@/components/profile/map-spot';
import { getPersonalBestRows, PersonalBestsList } from '@/components/profile/personal-bests';
import { PillButton } from '@/components/profile/pill-button';
import { PROFILE_AVATAR_SIZE, ProfileIdentity } from '@/components/profile/profile-identity';
import { RivalryCard } from '@/components/profile/rivalry-card';
import { ShowcaseCard } from '@/components/profile/showcase-card';
import { TileBanner } from '@/components/profile/tile-banner';
import { RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { HeaderIconButton } from '@/components/ui/screen-header';
import { SkeletonProfile } from '@/components/ui/skeleton';
import { AuroraColors, Spacing } from '@/constants/theme';
import { getCurrentUser } from '@/services/authService';
import * as Haptics from '@/services/haptics';
import { hasBlocked, unblockUser } from '@/services/moderationService';
import { getProfileCard, getRivalry, type ProfileCard, type Rivalry } from '@/services/profileCardService';
import { localDateYmd } from '@/services/runsService';
import { followUser, unfollowUser } from '@/services/socialService';
import { showError } from '@/services/toast';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

/** Banner under the status bar. The hero stands on it. */
const BANNER_HEIGHT = 172;
const HERO_BOTTOM = 6;
/** The small bar that takes over the buttons once the banner has scrolled away. */
const COMPACT_BAR_HEIGHT = 54;
const BAR_FADE_MS = 150;

type ScreenState =
  | { status: 'loading' }
  | { status: 'failed' }
  /** Gone, or one side blocked the other. */
  | { status: 'hidden'; blockedByMe: boolean }
  | { status: 'shown'; card: ProfileCard; rivalry: Rivalry | null; isMe: boolean };

async function loadProfile(userId: string): Promise<ScreenState> {
  const today = localDateYmd(new Date());
  const [result, rivalry, me] = await Promise.all([
    getProfileCard(userId, today),
    getRivalry(userId, today),
    getCurrentUser(),
  ]);
  if (!result.success) return { status: 'failed' };
  if (!result.card) return { status: 'hidden', blockedByMe: await hasBlocked(userId) };
  const isMe = me?.id === userId;
  return { status: 'shown', card: result.card, rivalry: isMe ? null : rivalry, isMe };
}

function useRunnerProfile(userId: string | undefined) {
  const [state, setState] = useState<ScreenState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    const load = async (): Promise<ScreenState> =>
      userId ? loadProfile(userId) : { status: 'hidden', blockedByMe: false };
    load()
      .catch((): ScreenState => ({ status: 'failed' }))
      .then((loaded) => {
        if (!cancelled) setState(loaded);
      });
    return () => {
      cancelled = true;
    };
  }, [userId, attempt]);

  const setFollowing = (isFollowing: boolean) =>
    setState((current) => {
      if (current.status !== 'shown' || current.card.is_following === isFollowing) return current;
      const followers = Math.max(0, current.card.followers + (isFollowing ? 1 : -1));
      return { ...current, card: { ...current.card, is_following: isFollowing, followers } };
    });

  return {
    state,
    reload: () => setAttempt((n) => n + 1),
    setFollowing,
    markBlocked: () => setState({ status: 'hidden', blockedByMe: true }),
  };
}

/** What stands in place of a profile that can't be shown. */
function Message({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <View style={styles.message}>
      <ThemedText type="body" variant="secondary" style={styles.messageText}>
        {text}
      </ThemedText>
      {children}
    </View>
  );
}

/** Another runner's profile. It never links to their runs: a route can show where someone lives. */
export default function UserProfileScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const { state, reload, setFollowing, markBlocked } = useRunnerProfile(userId);
  const openTerritoryOnMap = useOpenTerritoryOnMap();
  const [isHeroInView, setIsHeroInView] = useState(true);
  const [isBannerGone, setIsBannerGone] = useState(false);
  const [isSavingFollow, setIsSavingFollow] = useState(false);

  const bannerHeight = insets.top + BANNER_HEIGHT;

  const saveFollowing = async (isFollowing: boolean) => {
    setFollowing(isFollowing);
    setIsSavingFollow(true);
    const result = await (isFollowing ? followUser(userId) : unfollowUser(userId));
    setIsSavingFollow(false);
    if (result.success) return;
    setFollowing(!isFollowing);
    showError(isFollowing ? 'You don’t follow them yet' : 'You still follow them', result.error || 'Check your internet and try again.');
  };

  const pressFollow = (card: ProfileCard) => {
    // The button already shows the new state while it's being saved.
    if (isSavingFollow) return;
    if (!card.is_following) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      void saveFollowing(true);
      return;
    }
    Alert.alert('Unfollow', `Are you sure you want to unfollow ${card.display_name || card.username}?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unfollow', style: 'destructive', onPress: () => void saveFollowing(false) },
    ]);
  };

  const unblock = async () => {
    const result = await unblockUser(userId);
    if (result.success) reload();
    else showError('They’re still blocked', result.error || 'Check your internet and try again.');
  };

  const report = { text: 'Report this runner', onPress: () => showReportDialog({ contentType: 'user', reportedUserId: userId }) };

  const openMenu = (name: string) =>
    Alert.alert(name, undefined, [
      report,
      { text: `Block ${name}`, style: 'destructive', onPress: () => showBlockDialog(userId, name, markBlocked) },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const openBlockedMenu = () =>
    Alert.alert('Blocked runner', undefined, [
      report,
      { text: 'Unblock', onPress: () => void unblock() },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const topBar = (onOpenMenu?: () => void) => (
    <View style={[styles.topBar, { top: insets.top + 8 }]} pointerEvents="box-none">
      <HeaderIconButton icon="chevron.left" onPress={() => router.back()} accessibilityLabel="Go back" />
      {onOpenMenu && <HeaderIconButton icon="ellipsis" onPress={onOpenMenu} accessibilityLabel="Report or block" />}
    </View>
  );

  if (state.status !== 'shown') {
    const isBlockedByMe = state.status === 'hidden' && state.blockedByMe;
    return (
      <ThemedView style={styles.container}>
        {state.status === 'loading' && (
          <SkeletonProfile />
        )}
        {state.status === 'failed' && (
          <Message text="Couldn't load this profile">
            <PillButton label="Try again" onPress={reload} />
          </Message>
        )}
        {isBlockedByMe && (
          <Message text="You blocked this runner">
            <PillButton label="Unblock" onPress={() => void unblock()} />
          </Message>
        )}
        {state.status === 'hidden' && !isBlockedByMe && <Message text="This profile isn't available." />}
        {topBar(isBlockedByMe ? openBlockedMenu : undefined)}
      </ThemedView>
    );
  }

  const { card, rivalry, isMe } = state;
  const name = card.display_name || card.username;

  return (
    <ThemedView style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        // The banner reaches under the status bar, so iOS mustn't push it down.
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.lg }}
        scrollEventThrottle={16}
        onScroll={({ nativeEvent }) => {
          setIsHeroInView(nativeEvent.contentOffset.y < bannerHeight);
          setIsBannerGone(nativeEvent.contentOffset.y > BANNER_HEIGHT);
        }}>
        <View style={{ height: bannerHeight }}>
          <TileBanner
            tiles={card.cells}
            color={card.trail_color || DEFAULT_TRAIL_COLOR}
            skin={card.hex_skin}
            theme={card.banner_theme}
            width={width}
            height={bannerHeight}
          />
          {card.hero && (
            <View style={[styles.hero, { left: (width - PROFILE_HERO_SIZE) / 2 }]}>
              <ProfileHero hero={card.hero} active={isHeroInView} />
            </View>
          )}
          {topBar(isMe ? undefined : () => openMenu(name))}
        </View>

        <View style={styles.content}>
          <ProfileIdentity
            card={card}
            avatar={<Avatar uri={card.avatar_url} size={PROFILE_AVATAR_SIZE} frame={card.frame} animatedFrame />}
            action={
              !isMe && (
                <View style={styles.actions}>
                  <PillButton
                    label={card.is_following ? 'Following' : 'Follow'}
                    tone={card.is_following ? 'glass' : 'light'}
                    onPress={() => pressFollow(card)}
                    accessibilityLabel={card.is_following ? `Following ${name}. Unfollow` : `Follow ${name}`}
                  />
                  <HeaderIconButton
                    icon="paperplane.fill"
                    onPress={() => router.push({ pathname: '/chat', params: { userId } })}
                    accessibilityLabel={`Message ${name}`}
                  />
                </View>
              )
            }
          />
          <ShowcaseCard items={card.showcase} />
          {rivalry && <RivalryCard name={name} rivalry={rivalry} />}
          {card.cells.length > 0 && <Button label="Show on the map" onPress={() => openTerritoryOnMap(card.cells)} />}
          <EarnedBadges badges={card.badges} />
          {getPersonalBestRows(card.bests).length > 0 && <PersonalBestsList bests={card.bests} />}
        </View>
      </ScrollView>
      {isBannerGone && (
        <Animated.View entering={FadeIn.duration(BAR_FADE_MS)} exiting={FadeOut.duration(BAR_FADE_MS)} style={styles.compactBar}>
          <ThemedView style={[styles.compactRow, { height: insets.top + COMPACT_BAR_HEIGHT, paddingTop: insets.top }]}>
            <HeaderIconButton icon="chevron.left" onPress={() => router.back()} accessibilityLabel="Go back" />
            <RunnerName userId={card.id} type="bodyBold" containerStyle={styles.compactName}>
              {name}
            </RunnerName>
            {isMe ? (
              <View style={styles.noButton} />
            ) : (
              <HeaderIconButton icon="ellipsis" onPress={() => openMenu(name)} accessibilityLabel="Report or block" />
            )}
          </ThemedView>
        </Animated.View>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  message: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.lg,
  },
  messageText: {
    textAlign: 'center',
  },
  compactBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AuroraColors.border,
  },
  compactName: {
    flex: 1,
    justifyContent: 'center',
  },
  // As wide as the button on the other side, so the name stays in the middle.
  noButton: {
    width: 38,
  },
  topBar: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  hero: {
    position: 'absolute',
    bottom: HERO_BOTTOM,
  },
  content: {
    gap: Spacing.sm,
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
});
