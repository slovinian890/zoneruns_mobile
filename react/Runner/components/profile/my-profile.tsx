import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ProfileHero, PROFILE_HERO_SIZE, type ProfileHeroHandle } from '@/components/heroes/profile-hero';
import PostRunModal from '@/components/post-run-modal';
import { BadgesTab } from '@/components/profile/badges-tab';
import { EditProfileSheet } from '@/components/profile/edit-profile-sheet';
import { GoalSheet } from '@/components/profile/goal-sheet';
import { useOpenTerritoryOnMap } from '@/components/profile/map-spot';
import { MyBanner } from '@/components/profile/my-banner';
import { NoticeCard } from '@/components/profile/notice-card';
import { PillButton } from '@/components/profile/pill-button';
import { PROFILE_AVATAR_SIZE, ProfileIdentity } from '@/components/profile/profile-identity';
import { ProfileMenu } from '@/components/profile/profile-menu';
import { ProfileShortcuts } from '@/components/profile/profile-shortcuts';
import { RunsTab } from '@/components/profile/runs-tab';
import { ShareProfileSheet } from '@/components/profile/share-profile-sheet';
import { ShowcaseCard } from '@/components/profile/showcase-card';
import { ShowcaseSheet } from '@/components/profile/showcase-sheet';
import { StatsTab } from '@/components/profile/stats-tab';
import { TitleSheet } from '@/components/profile/title-sheet';
import { WeekCard } from '@/components/profile/week-card';
import { ThemedView } from '@/components/themed-view';
import { Avatar } from '@/components/ui/avatar';
import { AvatarFrame } from '@/components/ui/avatar-frame';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { IslandMelt, meltRange, useDropPress, type MeltDrop } from '@/components/ui/island-melt';
import { Pressable } from '@/components/ui/pressable';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useAvatarPicker } from '@/hooks/use-avatar-picker';
import { useIslandTarget } from '@/hooks/use-island-target';
import type { useMyProfile } from '@/hooks/use-my-profile';
import { useWatchRuns } from '@/hooks/use-watch-runs';
import type { ProfileCard } from '@/services/profileCardService';
import type { RunnerTitle } from '@/services/profileLookService';
import { getMyWeek } from '@/services/myProgress';
import { showError } from '@/services/toast';

const TABS = [
  { key: 'stats', label: 'Stats' },
  { key: 'runs', label: 'Runs' },
  { key: 'badges', label: 'Badges' },
];

type SheetName = 'edit' | 'titles' | 'goal' | 'showcase' | 'share';

/** Banner under the status bar. The hero stands on it. */
const BANNER_HEIGHT = 172;
const HERO_BOTTOM = 6;
const CAMERA_BADGE_SIZE = 20;

type MyProfileProps = ReturnType<typeof useMyProfile> & { card: ProfileCard };

/** The own Profile, once there is something to show. */
export function MyProfile({
  card,
  runs,
  stats,
  heroes,
  titles,
  today,
  isLoading,
  newTitles,
  markTitlesSeen,
  reload,
  changeCard,
  changeGoal,
  wearTitle,
}: MyProfileProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const openTerritoryOnMap = useOpenTerritoryOnMap();
  const watchRuns = useWatchRuns();
  const photo = useAvatarPicker((avatar_url) => changeCard({ avatar_url }));
  const [tab, setTab] = useState('stats');
  const [openSheet, setOpenSheet] = useState<SheetName | null>(null);

  // The photo and the hero are drawn by <IslandMelt/> above the page, because
  // a ScrollView would clip them at its edge. The page keeps their places free
  // and takes the touches, so both have to agree on where those places are.
  const { width } = useWindowDimensions();
  const island = useIslandTarget();
  const reducedMotion = useReducedMotion();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });
  const heroRef = useRef<ProfileHeroHandle>(null);
  const photoPress = useDropPress();
  const bannerHeight = insets.top + BANNER_HEIGHT;
  const heroY = bannerHeight - HERO_BOTTOM - PROFILE_HERO_SIZE / 2;
  const photoY = bannerHeight + Spacing.sm + PROFILE_AVATAR_SIZE / 2;
  const heroMelt = meltRange(heroY, island);
  const photoMelt = meltRange(photoY, island);

  // Once a picture has left its place, touching that place must do nothing.
  // With reduced motion the pictures never leave it.
  const heroPlaceStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: !reducedMotion && scrollY.get() > heroMelt.liftOff ? -2000 : 0 }],
  }));
  const photoPlaceStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: !reducedMotion && scrollY.get() > photoMelt.liftOff ? -2000 : 0 }],
  }));

  /** Closes only this sheet: one that finishes saving late mustn't close the one opened after it. */
  const closeSheet = (sheet: SheetName) => setOpenSheet((open) => (open === sheet ? null : open));

  const openTitles = () => {
    markTitlesSeen();
    setOpenSheet('titles');
  };

  const wear = async (title: RunnerTitle | null) => {
    if (await wearTitle(title)) return;
    showError('Title not saved', 'Check your internet and try again.');
  };

  const openHeroes = () => {
    heroRef.current?.leave();
    router.push('/heroes');
  };

  const openRun = (runId: string) => router.push({ pathname: '/replay', params: { runId } });
  const openPeople = (list: 'followers' | 'following') =>
    router.push({ pathname: '/connections', params: { list } });

  const heroDrop: MeltDrop | null = card.hero && {
    x: width / 2,
    y: heroY,
    width: PROFILE_HERO_SIZE,
    height: PROFILE_HERO_SIZE,
    round: false,
    content: (visible) => card.hero && <ProfileHero ref={heroRef} hero={card.hero} active={visible} />,
  };
  const photoDrop: MeltDrop = {
    x: Spacing.md + PROFILE_AVATAR_SIZE / 2,
    y: photoY,
    width: PROFILE_AVATAR_SIZE,
    height: PROFILE_AVATAR_SIZE,
    round: true,
    pressed: photoPress.pressed,
    content: (
      <>
        <Avatar uri={card.avatar_url} size={PROFILE_AVATAR_SIZE} />
        {photo.uploading && (
          <View style={styles.uploading}>
            <ActivityIndicator color={AuroraColors.text} />
          </View>
        )}
      </>
    ),
    // The frame isn't part of the drop, or the photo would no longer be a clean circle when it melts.
    badge: (
      <>
        {card.frame && <AvatarFrame slug={card.frame} size={PROFILE_AVATAR_SIZE} animated />}
        <View style={styles.cameraBadge}>
          <IconSymbol name="camera.fill" size={10} color={AuroraColors.onPrimary} />
        </View>
      </>
    ),
  };

  return (
    <ThemedView style={styles.container}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        // Letting go halfway takes a picture all the way in, or back out.
        snapToOffsets={reducedMotion ? undefined : [0, ...(heroDrop ? [heroMelt.end] : []), photoMelt.end]}
        snapToEnd={false}
        // The banner reaches under the status bar, so iOS mustn't push it down.
        contentInsetAdjustmentBehavior="never"
        contentContainerStyle={{ paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.lg }}
        showsVerticalScrollIndicator={false}>
        <MyBanner
          card={card}
          width={width}
          height={bannerHeight}
          scrollY={scrollY}
          leftAction={{ icon: 'paintbrush.fill', onPress: () => router.push('/customize'), accessibilityLabel: 'Customize your profile', tourId: 'profile-customize' }}
          rightActions={[
            { icon: 'square.and.arrow.up', onPress: () => setOpenSheet('share'), accessibilityLabel: 'Share your profile', tourId: 'profile-share' },
            { icon: 'gearshape.fill', onPress: () => router.push('/settings'), accessibilityLabel: 'Settings', tourId: 'profile-settings' },
          ]}>
          <Animated.View style={[styles.heroPlace, { left: (width - PROFILE_HERO_SIZE) / 2 }, card.hero && heroPlaceStyle]}>
            {card.hero ? (
              <Pressable
                // The hero answers the touch itself: it crouches, then leaps off to the heroes screen.
                onPress={openHeroes}
                onPressIn={() => heroRef.current?.setPressed(true)}
                onPressOut={() => heroRef.current?.setPressed(false)}
                style={styles.heroTouch}
                accessibilityRole="button"
                accessibilityLabel={`Hero: ${card.hero.name}, level ${card.hero.tier}. Open your heroes`}
              />
            ) : (
              <View style={styles.noHero}>
                <PillButton label="Choose a hero" onPress={() => router.push('/heroes')} />
              </View>
            )}
          </Animated.View>
        </MyBanner>

        <View style={styles.identity}>
          <ProfileIdentity
            card={card}
            avatar={
              <Animated.View style={photoPlaceStyle}>
                <Pressable
                  onPress={photo.choose}
                  onPressIn={photoPress.onPressIn}
                  onPressOut={photoPress.onPressOut}
                  disabled={photo.uploading}
                  style={styles.photoTouch}
                  accessibilityRole="button"
                  accessibilityLabel="Change profile photo"
                  accessibilityState={{ busy: photo.uploading }}
                />
              </Animated.View>
            }
            action={<PillButton label="Edit" onPress={() => setOpenSheet('edit')} accessibilityLabel="Edit profile" />}
            onPressTitle={openTitles}
            onPressFollowers={() => openPeople('followers')}
            onPressFollowing={() => openPeople('following')}
            onPressTiles={card.cells.length > 0 ? () => openTerritoryOnMap(card.cells) : undefined}
          />
        </View>

        <View style={[styles.block, styles.shortcuts]}>
          <ProfileShortcuts userId={card.id} heroes={heroes} coins={stats?.coins ?? null} />
        </View>
        {runs && stats && (
          <View style={styles.block}>
            <WeekCard week={getMyWeek({ userId: card.id, runs, stats }, today)} onPress={() => setOpenSheet('goal')} />
          </View>
        )}
        {!isLoading && !(runs && stats) && (
          <View style={styles.block}>
            <NoticeCard
              icon="exclamationmark.triangle.fill"
              title={runs ? 'Your stats couldn’t be loaded' : 'Your runs couldn’t be loaded'}
              text="Tap to try again."
              onPress={() => void reload()}
            />
          </View>
        )}
        {newTitles.length > 0 && (
          <View style={styles.block}>
            <NoticeCard
              icon="star.fill"
              title={newTitles.length === 1 ? `New title: ${newTitles[0].name}` : `${newTitles.length} new titles`}
              text={newTitles.length === 1 ? 'Tap to wear it on your profile.' : 'Tap to choose one for your profile.'}
              onPress={openTitles}
            />
          </View>
        )}
        {watchRuns.enabled && watchRuns.queue.length > 0 && (
          <View style={styles.block}>
            <NoticeCard
              icon="applewatch"
              title={`${watchRuns.queue.length} watch ${watchRuns.queue.length === 1 ? 'run' : 'runs'} to review`}
              text="Choose a caption, and whether each one takes tiles."
              onPress={watchRuns.startReview}
            />
          </View>
        )}

        <View style={styles.block}>
          <ShowcaseCard items={card.showcase} onEdit={() => setOpenSheet('showcase')} />
        </View>

        <View style={styles.block}>
          <SegmentedControl segments={TABS} value={tab} onChange={setTab} />
        </View>
        <View style={[styles.block, styles.cards]}>
          {tab === 'stats' && runs && stats && (
            <StatsTab runs={runs} today={today} bests={card.bests} onOpenRun={openRun} />
          )}
          {tab === 'runs' && runs && (
            <RunsTab
              runs={runs}
              today={today}
              total={stats && { runs: stats.total_runs, km: Number(stats.total_distance_km) }}
              onOpenRun={openRun}
              onOpenAll={() => router.push('/runs')}
            />
          )}
          {tab === 'badges' && (
            <BadgesTab
              card={card}
              stats={stats}
              titles={titles}
              onOpenTitles={openTitles}
              onOpenAll={() => router.push('/badges')}
            />
          )}
        </View>

        <View style={[styles.block, styles.menu]}>
          <ProfileMenu watchRuns={watchRuns} />
        </View>
      </Animated.ScrollView>

      <IslandMelt scrollY={scrollY} first={heroDrop ?? photoDrop} second={heroDrop ? photoDrop : null} />

      <EditProfileSheet
        visible={openSheet === 'edit'}
        texts={card}
        onClose={() => closeSheet('edit')}
        onSaved={(texts) => {
          changeCard(texts);
          closeSheet('edit');
        }}
      />
      <TitleSheet
        visible={openSheet === 'titles'}
        titles={titles}
        isLoading={isLoading}
        worn={card.title?.slug ?? null}
        onClose={() => closeSheet('titles')}
        onWear={(title) => void wear(title)}
        onRetry={() => void reload()}
      />
      <GoalSheet
        visible={openSheet === 'goal'}
        goalKm={stats?.weekly_goal_km ?? 0}
        onClose={() => closeSheet('goal')}
        onSaved={changeGoal}
      />
      <ShowcaseSheet
        visible={openSheet === 'showcase'}
        card={card}
        heroes={heroes}
        onClose={() => closeSheet('showcase')}
        onSaved={async () => {
          // The page behind it still has the old showcase until then.
          await reload();
          closeSheet('showcase');
        }}
      />
      <ShareProfileSheet visible={openSheet === 'share'} card={card} onClose={() => closeSheet('share')} />
      {Platform.OS === 'ios' && (
        <PostRunModal
          mode="watch"
          visible={watchRuns.isReviewing}
          pending={watchRuns.queue[0] ?? null}
          queuePosition={{ index: watchRuns.review.handled, total: watchRuns.review.total }}
          onPosted={() => void watchRuns.reviewNext()}
          onDiscarded={() => void watchRuns.reviewNext()}
          onLater={watchRuns.closeReview}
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
  heroPlace: {
    position: 'absolute',
    bottom: HERO_BOTTOM,
    width: PROFILE_HERO_SIZE,
    height: PROFILE_HERO_SIZE,
  },
  heroTouch: {
    flex: 1,
  },
  noHero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoTouch: {
    width: PROFILE_AVATAR_SIZE,
    height: PROFILE_AVATAR_SIZE,
  },
  uploading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.full,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  cameraBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: CAMERA_BADGE_SIZE,
    height: CAMERA_BADGE_SIZE,
    borderRadius: CAMERA_BADGE_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: AuroraColors.bg,
    backgroundColor: AuroraColors.primary,
  },
  // The photo is drawn above the page at exactly this distance from the banner.
  identity: {
    marginTop: Spacing.sm,
    marginHorizontal: Spacing.md,
  },
  block: {
    marginTop: Spacing.sm,
    marginHorizontal: Spacing.md,
  },
  shortcuts: {
    marginTop: Spacing.md - 4,
  },
  cards: {
    gap: Spacing.sm,
  },
  menu: {
    marginTop: Spacing.lg,
  },
});
