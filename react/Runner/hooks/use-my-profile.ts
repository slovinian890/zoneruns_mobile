import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { getCurrentUser } from '@/services/authService';
import { getMyHeroes } from '@/services/heroesService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import {
  cacheMyCard,
  getCachedMyCard,
  getMyProfileCard,
  type ProfileCard,
  type ProfileTitle,
} from '@/services/profileCardService';
import { getMyTitles, setMyTitle, type RunnerTitle } from '@/services/profileLookService';
import type { RunSummary } from '@/services/runProgress';
import { getMyRunSummaries, localDateYmd } from '@/services/runsService';
import { getCurrentUserStats } from '@/services/statsService';
import type { MyHero, UserStats } from '@/services/supabase';
import { setTrailColor } from '@/services/trailColorService';

/** Null and empty mean "not known yet". Each part loads on its own, so one that fails doesn't take the rest with it. */
interface MyProfile {
  card: ProfileCard | null;
  /** Newest first. */
  runs: RunSummary[] | null;
  stats: UserStats | null;
  heroes: MyHero[];
  titles: RunnerTitle[];
}

interface CachedProgress {
  userId: string;
  runs: RunSummary[];
  stats: UserStats;
}

const PROGRESS_CACHE_KEY = 'my_progress';
const NOTHING_YET: MyProfile = { card: null, runs: null, stats: null, heroes: [], titles: [] };

async function getCachedProgress(): Promise<CachedProgress | null> {
  const [cached, user] = await Promise.all([getCachedJSON<CachedProgress>(PROGRESS_CACHE_KEY), getCurrentUser()]);
  // Another account may have used this phone since.
  return cached && cached.userId === user?.id ? cached : null;
}

/**
 * Everything the own Profile shows. Starts with what the phone remembers, and
 * loads it again every time the screen is opened.
 */
export function useMyProfile() {
  const [profile, setProfile] = useState<MyProfile>(NOTHING_YET);
  const [today, setToday] = useState(() => localDateYmd(new Date()));
  const [isLoading, setIsLoading] = useState(true);
  // The server calls a title new only once, so they wait here until the runner has seen them.
  const [newTitles, setNewTitles] = useState<RunnerTitle[]>([]);
  const latestLoad = useRef(0);
  const cardChanges = useRef(0);
  const goalChanges = useRef(0);
  const wantedTitle = useRef<ProfileTitle | null>(null);
  const isSavingTitle = useRef(false);
  const loadedDay = useRef('');

  const loadTitles = useCallback(async () => {
    const titles = await getMyTitles();
    const reached = titles?.filter((title) => title.is_new) ?? [];
    if (reached.length > 0) setNewTitles((waiting) => [...waiting, ...reached]);
    return titles;
  }, []);

  const load = useCallback(async () => {
    const thisLoad = ++latestLoad.current;
    const isOutdated = () => thisLoad !== latestLoad.current;
    const cardChangesBefore = cardChanges.current;
    const goalChangesBefore = goalChanges.current;
    const day = localDateYmd(new Date());
    loadedDay.current = day;
    setToday(day);
    setIsLoading(true);

    const fromServer = Promise.all([
      getMyProfileCard(day),
      getMyRunSummaries(),
      getCurrentUserStats(),
      getMyHeroes(),
      loadTitles(),
    ]);

    const [cachedCard, cachedProgress] = await Promise.all([getCachedMyCard(), getCachedProgress()]);
    if (isOutdated()) return;
    // Newer than what's on the screen when Customize has just saved a look, but not than a change made since.
    const isCopyCurrent = cardChangesBefore === cardChanges.current;
    setProfile((shown) => ({
      ...shown,
      card: (isCopyCurrent && cachedCard) || shown.card,
      runs: shown.runs ?? cachedProgress?.runs ?? null,
      stats: shown.stats ?? cachedProgress?.stats ?? null,
    }));

    const [firstCard, runs, { stats }, heroes, titles] = await fromServer;
    // Asking for the heroes gives a new runner their first one, and the card may have been put together just before.
    const isHeroMissing = firstCard && !firstCard.hero && heroes.some((hero) => hero.owned && hero.is_active);
    const card = (isHeroMissing && (await getMyProfileCard(day))) || firstCard;
    if (isOutdated()) return;
    // An answer that was already on its way doesn't know what the runner changed meanwhile.
    const isCardCurrent = cardChangesBefore === cardChanges.current;
    const isGoalCurrent = goalChangesBefore === goalChanges.current;
    setProfile((shown) => ({
      card: (isCardCurrent && card) || shown.card,
      runs: runs ?? shown.runs,
      stats:
        stats && shown.stats && !isGoalCurrent
          ? { ...stats, weekly_goal_km: shown.stats.weekly_goal_km }
          : (stats ?? shown.stats),
      heroes: heroes.length > 0 ? heroes : shown.heroes,
      titles: titles ?? shown.titles,
    }));
    setIsLoading(false);

    // The map draws the trail in the colour the phone remembers. The server's is the one others see.
    if (card?.trail_color) void setTrailColor(card.trail_color);
  }, [loadTitles]);

  useFocusEffect(
    useCallback(() => {
      void load();
      // The app can stay open here overnight, and coming back to it doesn't focus the screen again.
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active' && localDateYmd(new Date()) !== loadedDay.current) void load();
      });
      return () => subscription.remove();
    }, [load]),
  );

  // The phone remembers what's on the screen, with the runner's own changes in it.
  const { card, runs, stats } = profile;
  const userId = card?.id;
  useEffect(() => {
    if (card) cacheMyCard(card);
  }, [card]);
  useEffect(() => {
    if (userId && runs && stats) setCachedJSON<CachedProgress>(PROGRESS_CACHE_KEY, { userId, runs, stats });
  }, [userId, runs, stats]);

  /** Shows a change right away. Whoever calls it tells the server. */
  const changeCard = (change: Partial<ProfileCard>) => {
    cardChanges.current++;
    setProfile((shown) => (shown.card ? { ...shown, card: { ...shown.card, ...change } } : shown));
  };

  const changeGoal = (weekly_goal_km: number) => {
    goalChanges.current++;
    setProfile((shown) => (shown.stats ? { ...shown, stats: { ...shown.stats, weekly_goal_km } } : shown));
  };

  /** Null takes the title off. Returns false, with the last saved title back on, when it couldn't be saved. */
  const wearTitle = async (title: RunnerTitle | null): Promise<boolean> => {
    let saved = card?.title ?? null;
    wantedTitle.current = title && { slug: title.slug, name: title.name, color: title.color };
    changeCard({ title: wantedTitle.current });
    // One save at a time, so the last tap also wins on the server. The running one picks this title up.
    if (isSavingTitle.current) return true;

    isSavingTitle.current = true;
    let isSaved = true;
    while (isSaved && saved !== wantedTitle.current) {
      const next = wantedTitle.current;
      isSaved = await setMyTitle(next?.slug ?? null);
      if (isSaved) saved = next;
    }
    isSavingTitle.current = false;
    // Also after a success: a load that began before the save may have brought the old title back.
    changeCard({ title: saved });
    return isSaved;
  };

  return {
    ...profile,
    /** YYYY-MM-DD, as of the last load. */
    today,
    isLoading,
    /** Reached since the runner last looked at their titles. */
    newTitles,
    markTitlesSeen: () => setNewTitles([]),
    reload: load,
    changeCard,
    changeGoal,
    wearTitle,
  };
}
