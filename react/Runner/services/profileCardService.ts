/**
 * What a profile shows: the card everyone sees, the comparison with another
 * runner, and the two things only the runner sees about themselves (the month
 * in review and where they run most).
 *
 * The server decides what may be seen (supabase/migrations/042_profile_looks.sql):
 * a card never holds an email or a route, and there is none at all when either
 * side has blocked the other.
 *
 * `today` is always the date on this phone, because a run's date is a local date too.
 */

import { getCurrentUser } from './authService';
import { getCachedJSON, setCachedJSON } from './localCache';
import { rememberRunnerLook } from './runnerLooks';
import { HeroRarity, PremiumHexSkin, supabase } from './supabase';

const MY_CARD_CACHE_KEY = 'my_profile_card';

/** One owned map tile. */
export type ProfileTile = [col: number, row: number, level: number];

/** One map tile the runner has run through, and in how many runs. */
export type HeatTile = [col: number, row: number, runs: number];

export interface ProfileTitle {
  slug: string;
  name: string;
  color: string;
}

export interface ProfileHeroInfo {
  id: string;
  slug: string;
  name: string;
  rarity: HeroRarity;
  tier: number;
}

export interface ProfileBadge {
  id: string;
  title: string;
  /** As stored in the database. Turn it into an icon with getAchievementIconName(). */
  icon: string;
  category: string;
  requirement_value: number;
}

export type ShowcaseItem =
  | ({ kind: 'badge' } & ProfileBadge)
  | ({ kind: 'hero' } & ProfileHeroInfo)
  | { kind: 'run'; id: string; km: number; date: string; seconds_per_km: number | null };

export interface PersonalBests {
  longest_run: { run_id: string; km: number; date: string } | null;
  /** Only runs of 1 km or more count. */
  best_pace: { run_id: string; seconds_per_km: number; date: string } | null;
  most_tiles: { run_id: string; tiles: number; date: string } | null;
  /** In days. */
  longest_streak: number;
}

export interface ProfileCard {
  id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  location: string | null;
  avatar_url: string | null;
  trail_color: string | null;
  /** Also what makes someone certified. */
  is_premium: boolean;
  /** Slug of the photo frame. Null once Premium has run out, whatever was saved. */
  frame: string | null;
  /** 'solid' once Premium has run out, whatever was saved. */
  hex_skin: PremiumHexSkin;
  banner_theme: string;
  title: ProfileTitle | null;
  hero: ProfileHeroInfo | null;
  followers: number;
  following: number;
  /** Whether the signed-in runner follows this one. */
  is_following: boolean;
  tiles: number;
  month_km: number;
  streak: number;
  /** The newest 1000 at most, so `tiles` can be higher. */
  cells: ProfileTile[];
  bests: PersonalBests;
  showcase: ShowcaseItem[];
  /** Earned ones, newest first. */
  badges: (ProfileBadge & { description: string; earned_at: string })[];
}

export interface RunnerNumbers {
  tiles: number;
  month_km: number;
  streak: number;
  longest_streak: number;
}

export interface Rivalry {
  me: RunnerNumbers;
  them: RunnerNumbers;
  /** Tiles the signed-in runner took from the other one, and the other way round. */
  i_took: number;
  they_took: number;
}

export interface MonthReview {
  /** First day of the month. */
  month: string;
  runs: number;
  km: number;
  seconds: number;
  active_days: number;
  km_before: number;
  best_run: { run_id: string; title: string | null; date: string; km: number; seconds: number } | null;
  new_tiles: number;
  rival: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    i_took: number;
    they_took: number;
  } | null;
  heroes: ProfileHeroInfo[];
  badges: ProfileBadge[];
}

async function callForJson<T>(
  name: string,
  params?: Record<string, unknown>,
): Promise<{ success: true; data: T | null } | { success: false }> {
  try {
    const { data, error } = await supabase.rpc(name, params);
    if (error) {
      console.warn(`${name} error:`, error.message);
      return { success: false };
    }
    return { success: true, data: (data as T | null) ?? null };
  } catch (e) {
    console.warn(`${name} exception:`, e);
    return { success: false };
  }
}

/** So lists show the same frame and badge as the profile that was just opened or changed. */
const rememberLookOf = ({ id, is_premium, frame }: ProfileCard) => rememberRunnerLook(id, { certified: is_premium, frame: frame ?? null });

/** `card` is null when there is no such runner, or either side blocked the other. */
export async function getProfileCard(
  userId: string,
  today: string,
): Promise<{ success: true; card: ProfileCard | null } | { success: false }> {
  const result = await callForJson<ProfileCard>('get_profile_card', { p_user_id: userId, p_today: today });
  if (!result.success) return result;
  if (result.data) rememberLookOf(result.data);
  return { success: true, card: result.data };
}

/** The signed-in runner's own card. Null when it couldn't be loaded. */
export async function getMyProfileCard(today: string): Promise<ProfileCard | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  const result = await getProfileCard(user.id, today);
  return result.success ? result.card : null;
}

/** The own card as it was last time, to show something before the network answers. */
export async function getCachedMyCard(): Promise<ProfileCard | null> {
  const [card, user] = await Promise.all([getCachedJSON<ProfileCard>(MY_CARD_CACHE_KEY), getCurrentUser()]);
  // Another account may have used this phone since.
  return card && card.id === user?.id ? card : null;
}

/** Call it with the changed card right after saving a new look, so Profile already shows it when it opens. */
export function cacheMyCard(card: ProfileCard): void {
  setCachedJSON(MY_CARD_CACHE_KEY, card);
  rememberLookOf(card);
}

export async function getRivalry(userId: string, today: string): Promise<Rivalry | null> {
  const result = await callForJson<Rivalry>('get_rivalry', { p_user_id: userId, p_today: today });
  return result.success ? result.data : null;
}

/** `month` is any day in that month. */
export async function getMonthReview(month: string): Promise<MonthReview | null> {
  const result = await callForJson<MonthReview>('get_month_review', { p_month: month });
  return result.success ? result.data : null;
}

/** Busiest tiles first. Null when it couldn't be loaded. */
export async function getMyRunHeat(): Promise<HeatTile[] | null> {
  const result = await callForJson<HeatTile[]>('get_my_run_heat');
  return result.success ? (result.data ?? []) : null;
}
