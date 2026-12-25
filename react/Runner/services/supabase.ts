import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, Session, User, AuthChangeEvent } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { keepSignedInOffline, readSavedSession, sessionStorageKey, watchSession } from './savedSession';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Missing Supabase environment variables');
}

// `expo export`'s static web build prerenders every route in Node before any
// browser `window` exists. This module runs at import time, so on that pass
// AsyncStorage's web shim (and GoTrueClient's session/auto-refresh init) would
// touch `window` and crash immediately. Skip persistence/auto-refresh there;
// real browser and native runs are unaffected.
const isServerRender = Platform.OS === 'web' && typeof window === 'undefined';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: isServerRender
    ? {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      }
    : {
        storage: AsyncStorage,
        storageKey: sessionStorageKey(supabaseUrl),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
});

if (!isServerRender) keepSignedInOffline(supabase, AsyncStorage, sessionStorageKey(supabaseUrl));

/** Who is signed in, now and on every change. Use this instead of onAuthStateChange, which says "nobody" when the phone is offline. */
export const watchSignedInUser = (onUser: (userId: string | null) => void): (() => void) =>
  watchSession(
    supabase,
    async () => (isServerRender ? null : readSavedSession(AsyncStorage, sessionStorageKey(supabaseUrl))),
    (session) => onUser(session?.user.id ?? null),
  );

// Re-export useful types from Supabase
export type { Session, User, AuthChangeEvent };

// ============================================
// DATABASE TYPES (matching schema.sql)
// ============================================

export interface Profile {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  location: string | null;
  trail_color: string | null;
  active_hero_id: string | null;
  // Which clan (if any) your runs currently claim/heal hexes for — see
  // set_active_group / migrations/017_clan_hex_warfare.sql.
  active_group_id: string | null;
  // Not settable via UpdateProfileInput — see migrations/023_premium_subscription.sql's
  // protect_premium_columns trigger, which is the real enforcement either way.
  is_premium: boolean;
  /** When the current paid premium period ends (null = never bought, or granted by hand). See migrations/024_in_app_purchases.sql. */
  premium_expires_at?: string | null;
  premium_hex_skin: PremiumHexSkin;
  // These three are changed only through services/profileLookService.ts: the
  // server ignores a plain update of them (migrations/042_profile_looks.sql).
  banner_theme: string;
  title_slug: string | null;
  showcase: ShowcaseRef[];
  created_at: string;
  updated_at: string;
}

/** One thing pinned to a profile's showcase. */
export interface ShowcaseRef {
  kind: 'badge' | 'hero' | 'run';
  id: string;
}

/** Cosmetic hex-tile flair, unlockable with premium — see migrations/023_premium_subscription.sql. */
export type PremiumHexSkin = 'solid' | 'rainbow' | 'gold' | 'sparkle';

export interface ProfileSettings {
  id: string;
  user_id: string;
  profile_visible: boolean;
  stats_visible: boolean;
  runs_visible: boolean;
  achievements_visible: boolean;
  created_at: string;
  updated_at: string;
}

export interface RoutePoint {
  latitude: number;
  longitude: number;
  altitude?: number;
  timestamp?: number;
  speed?: number;
}

export interface RouteData {
  coordinates: RoutePoint[];
  startLocation?: { latitude: number; longitude: number };
  endLocation?: { latitude: number; longitude: number };
  trailColor?: string; // User's chosen trail color (hex)
}

export interface Run {
  id: string;
  user_id: string;
  title: string | null;
  run_date: string;
  run_time: string | null;
  distance_km: number;
  duration: string | null; // PostgreSQL interval as string
  pace: string | null;
  route_data: RouteData | null;
  created_at: string;
  updated_at: string;
  // Optional columns — may not exist in older DB deployments
  calories?: number | null;
  elevation_m?: number | null;
  avg_heart_rate?: number | null;
  max_heart_rate?: number | null;
  notes?: string | null;
  // Ghost runs still steal territory normally — victims just aren't sent
  // an attack notification for it (see claim_territory_from_run).
  is_ghost?: boolean | null;
  // ── Added by migrations/028_external_runs.sql (Apple Health / Garmin
  // import support) — optional so older cached rows still type-check. ──
  /** Always 'phone' for anything recorded in-app; see services/healthImport for the rest. */
  source?: 'phone' | 'garmin' | 'fit_import' | 'apple_health';
  /** HKWorkout UUID / Garmin activity id. Null for phone runs. */
  external_id?: string | null;
  /** e.g. "Apple Watch Series 9" — set for imported runs, null for phone runs. */
  device_name?: string | null;
  /** Exact UTC instant the run started. Phone runs set this to "now" at save time (see ustaviTek); older phone rows may have it null. */
  started_at?: string | null;
  /** Why this run didn't claim territory, when it didn't: 'user_declined' | 'duplicate' | 'speed' | 'too_old' | a claim_territory_for_user reason. Null when the run claimed normally or was never eligible to try. */
  claim_skipped_reason?: string | null;
  /** Set when this run's time window overlapped an existing run by >50% (e.g. watch + phone recording the same run) — points at the run that actually claimed. */
  duplicate_of?: string | null;
  /**
   * Who the run was for: one of the runner's groups, or null for just themselves.
   * Missing when the database doesn't have it yet (migrations/050_one_team_per_run.sql).
   */
  group_id?: string | null;
  /** One row when this run was competitive (it captured territory), empty otherwise. Only getRun and getUserRuns fetch it. */
  territory_claims?: { id: string }[];
}

export interface UserStats {
  id: string;
  user_id: string;
  total_runs: number;
  total_distance_km: number;
  total_duration: string;
  total_calories: number;
  total_elevation_m: number;
  avg_pace: string | null;
  best_pace: string | null;
  longest_run_km: number;
  weekly_goal_km: number;
  current_streak: number;
  longest_streak: number;
  coins: number;
  created_at: string;
  updated_at: string;
  last_login_date?: string | null;
  login_streak?: number;
  /** Last calendar date a Ghost Run actually applied (suppressed victim notifications) — see claim_territory_from_run. Null/not today = Ghost Run is available. */
  last_ghost_run_date?: string | null;
}

export type PostType = 'social' | 'run' | 'achievement' | 'photo';

export interface Post {
  id: string;
  user_id: string;
  type: PostType;
  title: string | null;
  content: string | null;
  run_id: string | null;
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

export type ReactionKind = 'fire' | 'crown' | 'swords' | 'skull';

/** What a feed post shows about its run. The first and last 200 m of the route are already cut. */
export interface RunCard {
  /** [lng, lat] points. Null when the run is too short to show without giving away where it was. */
  route: [number, number][] | null;
  /** [lng, lat] rounded to about 1 km. */
  center: [number, number] | null;
  /** [col, row] hexes the run left in the runner's hands. */
  tiles: [number, number][];
  captured: number;
  weakened: number;
  cleared: number;
  /** Highest Runner Rank badge (100, 200, ...). */
  rankRuns: number | null;
  groupName: string | null;
  run: Pick<Run, 'distance_km' | 'duration' | 'pace' | 'run_date' | 'run_time'> & { trail_color?: string | null };
}

// Post with joined profile data for feed display
export interface PostWithAuthor extends Post {
  profiles: Pick<Profile, 'username' | 'display_name' | 'avatar_url'>;
  /** Null for a post without a run. */
  runs?: RunCard['run'] | null;
  run_card?: RunCard | null;
  /** Null while the server only knows plain likes. */
  reactions?: Partial<Record<ReactionKind, number>> | null;
  my_reaction?: ReactionKind | null;
  latest_comment?: { author: string; content: string; user_id: string } | null;
  likes_count?: number;
  comments_count?: number;
  is_liked?: boolean;
}

export interface PostLike {
  id: string;
  post_id: string;
  user_id: string;
  created_at: string;
}

export interface PostComment {
  id: string;
  post_id: string;
  user_id: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface PostCommentWithAuthor extends PostComment {
  profiles: Pick<Profile, 'username' | 'display_name' | 'avatar_url'>;
}

export interface Follower {
  id: string;
  follower_id: string;
  following_id: string;
  created_at: string;
}

export interface FollowerWithProfile extends Follower {
  profiles: Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  category: string;
  requirement_type: string | null;
  requirement_value: number | null;
  created_at: string;
}

export interface UserAchievement {
  id: string;
  user_id: string;
  achievement_id: string;
  earned_at: string;
}

export interface UserAchievementWithDetails extends UserAchievement {
  achievements: Achievement;
}

// ============================================
// INPUT TYPES (for creating/updating records)
// ============================================

export interface CreateRunInput {
  title?: string;
  run_date: string;
  run_time?: string;
  distance_km: number;
  duration?: string;
  pace?: string;
  route_data?: RouteData;
  // These only work if the corresponding columns have been added to the DB
  calories?: number;
  elevation_m?: number;
  avg_heart_rate?: number;
  max_heart_rate?: number;
  notes?: string;
  is_ghost?: boolean;
  /**
   * Exact UTC instant the run started (see migrations/028_external_runs.sql).
   * ustaviTek sets this to the run's real start (the `zacetniCas` state, not
   * the pause-shifted ref) so claim_territory_for_user's 7-day check and
   * find_overlapping_run's >50%-overlap guard have something to compare
   * imported watch/Garmin runs against. `source` defaults to 'phone'
   * server-side and isn't set here — only the import pipeline writes it.
   */
  started_at?: string;
}

export interface UpdateRunInput extends Partial<CreateRunInput> {}

export interface UpdateProfileInput {
  username?: string;
  display_name?: string | null;
  bio?: string | null;
  location?: string | null;
  avatar_url?: string | null;
  trail_color?: string;
  // is_premium deliberately isn't a field here — granting it is server-only
  // (RevenueCat webhook / manual SQL for now). See Profile['is_premium'].
  premium_hex_skin?: PremiumHexSkin;
}

// ============================================
// TERRITORY TYPES
// ============================================

/** A GeoJSON Polygon/MultiPolygon as returned by ST_AsGeoJSON */
export interface TerritoryGeoJSON {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: number[][][] | number[][][][];
}

/** One user's claimed area within the current map bounds (from get_territories_in_bounds) */
export interface TerritoryFeature {
  user_id: string;
  username: string;
  display_name: string | null;
  trail_color: string;
  area_m2: number;
  geojson: TerritoryGeoJSON;
}

/** How many enemy tiles a run knocked down from one level to the next one below it. */
export interface TileLevelDrop {
  from: number;
  to: number;
  tiles: number;
}

/** Result of the claim_territory_from_run RPC */
export interface ClaimTerritoryResult {
  success: boolean;
  /**
   * `loop_not_closed` / `invalid_polygon` / `area_too_small` can no longer come
   * back here — as of migrations/026_path_claim_mode.sql, any of those just
   * means the claim falls back to `claim_mode: 'path'` instead of failing.
   */
  reason?: 'already_claimed' | 'run_not_found' | 'not_owner' | 'too_few_points' | 'daily_limit_reached' | 'too_old' | 'duplicate' | 'speed';
  gap_m?: number;
  area_m2?: number;
  /**
   * 'loop' = closed a real >=300m² loop and filled its interior. 'path' =
   * fallback: only the hexes the raw GPS line actually passed through.
   * Both modes claim empty hexes for free and contest (weaken/neutralize)
   * an enemy-owned hex the same way — 'path' just can't fill an interior
   * it never enclosed, so it only ever touches hexes it literally crossed.
   * See migrations/026_path_claim_mode.sql and 031_path_mode_contests_enemy_hexes.sql.
   */
  claim_mode?: 'loop' | 'path';
  /** Brand-new hexes this claim actually added — 0 is possible (e.g. a path claim over ground you already fully own). */
  claimed_hex_count?: number;
  claimed_area_m2?: number;
  /**
   * Path-mode only: hexes you already owned that this run's path passed
   * through and leveled up for free (same effect as fortifyHex, capped at
   * MAX_HEX_LEVEL) — see migration 029_path_mode_levels_own_hexes.sql.
   */
  leveled_up_hex_count?: number;
  /** Enemy hexes hit hard enough to knock down a defense level, but not enough to finish — see migration 012 (loop) and 031 (path). */
  weakened_count?: number;
  /** The levels behind weakened_count. Added by the app (makeRunCompetitive), not returned by the RPC; missing if it couldn't be read. */
  weakened_levels?: TileLevelDrop[];
  /** Enemy hexes that were already at level 1 and just got finished — they go neutral, not to you. See migration 016 (loop) and 031 (path). */
  neutralized_count?: number;
  /** Coins paid out this run from bounties on hexes just neutralized above. */
  bounty_earned?: number;
  total_area_m2?: number;
  stolen?: Array<{ user_id: string; area_m2: number; zones_lost: number }>;
  /**
   * Whether Ghost Run actually suppressed victim notifications for this
   * claim. Can be false even when the run was *saved* with is_ghost=true —
   * Ghost Run only works once a day (see migrations/019_ghost_run_daily_limit.sql);
   * if already used today, this claim proceeds normally and victims are notified.
   */
  ghost_active?: boolean;
  /** True when this claim ran 21:00–06:00 local and gained at least one brand-new hex — those start at level 3 instead of the usual 2. See migration 020. */
  night_bonus?: boolean;
}

// ============================================
// HEX GRID / FORTIFY / BOUNTY
// ============================================

/** One taken tile from get_hexes_in_bounds. */
export interface HexCell {
  hexCol: number;
  hexRow: number;
  userId: string;
  username: string | null;
  trailColor: string | null;
  /** The owner's chosen skin, if they have Premium. Null or 'solid' without one. */
  hexSkin: PremiumHexSkin | null;
  /** Current defense level (1..maxLevel). */
  level: number;
  /** Fortified ceiling — what the tile heals back up to when its owner runs over it. */
  maxLevel: number;
  /** Sum of every active bounty on this hex, from any placer. */
  bountyTotal: number;
  /** Sum of the current user's own active bounty on this hex (0 if none). */
  myBounty: number;
  /** Clan that owns this hex, if any — null means it's personally owned (or unclaimed). See migrations/017_clan_hex_warfare.sql. */
  ownerGroupId: string | null;
  groupName: string | null;
  groupColor: string | null;
}

/**
 * One claimed hex's recent contest frequency, from get_hex_heat_in_bounds —
 * premium-only "hot zones" overlay (migrations/023_premium_subscription.sql).
 * Empty for non-premium callers rather than an error.
 */
export interface HexHeatCell {
  hexCol: number;
  hexRow: number;
  /** Times this hex was weakened or stolen in the lookback window. 0 = calm. */
  flipCount: number;
}

/** Result of the fortify_hex RPC. */
export interface FortifyHexResult {
  success: boolean;
  reason?: 'not_authenticated' | 'not_claimed' | 'not_owner' | 'max_level' | 'insufficient_coins';
  new_level?: number;
  cost?: number;
  coins?: number;
}

/** Result of the place_bounty RPC. */
export interface PlaceBountyResult {
  success: boolean;
  reason?: 'not_authenticated' | 'invalid_hex_count' | 'amount_too_small' | 'invalid_target' | 'insufficient_coins';
  per_hex_amount?: number;
  total_charged?: number;
  hex_count?: number;
  min_amount?: number;
  cost?: number;
  coins?: number;
}

/** Result of the cancel_my_bounty RPC. */
export interface CancelBountyResult {
  success: boolean;
  reason?: 'not_authenticated' | 'no_bounty';
  refunded?: number;
}

/** Result of the set_active_group RPC. */
export interface SetActiveGroupResult {
  success: boolean;
  reason?: 'not_authenticated' | 'not_member';
  group_id?: string | null;
}

/** The caller's own active clan, from get_my_active_group — null if running solo. */
export interface MyActiveGroup {
  group_id: string;
  name: string;
  color: string;
}

// ============================================
// HEROES
// ============================================

export type HeroRarity = 'common' | 'rare' | 'epic' | 'legendary';

/** One row from get_my_heroes() — catalog entry joined with this user's ownership. */
export interface MyHero {
  hero_id: string;
  slug: string;
  name: string;
  rarity: HeroRarity;
  unlock_cost: number;
  owned: boolean;
  tier: number | null;
  is_active: boolean;
}

export interface HeroActionResult {
  success: boolean;
  reason?: 'already_owned' | 'hero_not_found' | 'not_enough_coins' | 'not_owned' | 'max_tier';
  cost?: number;
  coins?: number;
  new_tier?: number;
}

// ============================================
// COINS
// ============================================

/** One row from coin_transactions — a run reward, daily login bonus, hex
 * fortify spend, bounty place/payout/refund, or a bought profile banner or photo frame. */
export interface CoinTransaction {
  id: string;
  user_id: string;
  run_id: string | null;
  amount: number;
  distance_km: number;
  kind: 'run' | 'login' | 'fortify' | 'bounty_place' | 'bounty_payout' | 'bounty_refund' | 'purchase' | 'purchase_refund' | 'banner' | 'frame' | 'tile';
  created_at: string;
}

/** Result of the claim_daily_login RPC. */
export interface ClaimDailyLoginResult {
  success: boolean;
  reason?: 'not_authenticated' | 'already_claimed';
  coins_awarded?: number;
  streak?: number;
}

// ============================================
// LEADERBOARD TYPES
// ============================================

/** One row from get_territory_leaderboard — solo, all-time, by held area. */
export interface TerritoryLeaderboardEntry {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  trail_color: string;
  area_m2: number;
  rank: number;
}

/** One row from get_weekly_leaderboard — solo, this week's net area change. */
export interface WeeklyLeaderboardEntry {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  trail_color: string;
  gained_m2: number;
  lost_m2: number;
  net_m2: number;
  rank: number;
}

/** One row from get_weekly_group_leaderboard — clans, this week's net area change. */
export interface WeeklyGroupLeaderboardEntry {
  group_id: string;
  name: string;
  color: string;
  member_count: number;
  gained_m2: number;
  lost_m2: number;
  net_m2: number;
  rank: number;
}

// ============================================
// ATTACK NOTIFICATION TYPES
// ============================================

/** What one competitive run did to your tiles (see migrations/054_attack_alerts.sql). At least one of the two counts is above 0. */
export interface AttackAlert {
  id: string;
  victim_id: string;
  attacker_id: string;
  attacker_name: string;
  run_id: string;
  tiles_taken: number;
  /** Still yours, but a level lower. */
  tiles_weakened: number;
  place_label: string | null;
  read_at: string | null;
  created_at: string;
}

// ============================================
// MESSAGE TYPES
// ============================================

export interface Message {
  id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  created_at: string;
  read_at: string | null;
}

export interface Conversation {
  partner_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  last_message: string;
  last_message_at: string;
  last_sender_id: string;
  unread_count: number;
}

export interface UpdateProfileSettingsInput {
  profile_visible?: boolean;
  stats_visible?: boolean;
  runs_visible?: boolean;
  achievements_visible?: boolean;
}

// ============================================
// GROUP TYPES
// ============================================

export interface Group {
  id: string;
  name: string;
  description: string | null;
  color: string;
  is_public: boolean;
  invite_code: string;
  member_count: number;
  /** 20 for a free-tier creator, 40 for a premium one — fixed at creation, see migrations/023_premium_subscription.sql. */
  member_limit: number;
  created_by: string | null;
  created_at: string;
}

export type GroupRole = 'owner' | 'member';

export interface GroupMember {
  group_id: string;
  user_id: string;
  role: GroupRole;
  joined_at: string;
}

/** One row of a group's "My Groups" list — the group plus the caller's role in it. */
export interface GroupWithRole extends Group {
  role: GroupRole;
}

/** One member row from get_group_stats, ranked by their own claimed territory. */
export interface GroupMemberStat {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  area_m2: number;
}

/** One row from get_group_leaderboard. */
export interface GroupLeaderboardEntry {
  group_id: string;
  name: string;
  color: string;
  member_count: number;
  total_area_m2: number;
  rank: number;
}

/** One group's merged/unioned member territory, clipped to the map viewport. */
export interface GroupTerritoryFeature {
  group_id: string;
  name: string;
  color: string;
  area_m2: number;
  geojson: TerritoryGeoJSON;
}

export interface GroupMessage {
  id: string;
  group_id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

export interface GroupMessageWithAuthor extends GroupMessage {
  profiles: Pick<Profile, 'username' | 'display_name' | 'avatar_url'>;
}

export interface CreatePostInput {
  type: PostType;
  title?: string;
  content?: string;
  run_id?: string;
  image_url?: string;
}

export interface CreateCommentInput {
  post_id: string;
  content: string;
}

// ============================================
// PAGINATION TYPES
// ============================================

export interface PaginationParams {
  page?: number;
  limit?: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  count: number;
  page: number;
  limit: number;
  hasMore: boolean;
}
