/**
 * Changing how a profile looks: trail colour, tile skin, banner, photo frame,
 * hero, title and showcase. The server owns every rule (who may use what,
 * prices, what counts as earned), see supabase/migrations/042_profile_looks.sql
 * and 046_avatar_frames.sql.
 */

import { PremiumHexSkin, ShowcaseRef, supabase } from './supabase';

export const MAX_SHOWCASE_ITEMS = 4;

export interface RunnerTitle {
  slug: string;
  name: string;
  /** What earns it, such as "Finish 10 runs". */
  requirement: string;
  color: string;
  goal: number;
  progress: number;
  earned: boolean;
  /** Earned since the last time this was asked. */
  is_new: boolean;
}

export interface BannerTheme {
  slug: string;
  name: string;
  coinCost: number;
  premiumOnly: boolean;
  /** Free, or already bought. A Premium-only banner is never owned: it comes with Premium. */
  owned: boolean;
}

/** Every frame needs Premium, also the bought ones. The art is in constants/avatar-frames.ts. */
export interface PhotoFrame {
  slug: string;
  name: string;
  /** 0 for the ones that come with Premium. */
  coinCost: number;
  /** Comes with Premium, or already bought. */
  owned: boolean;
}

export interface BuyResult {
  success: boolean;
  reason?: 'not_signed_in' | 'not_for_sale' | 'premium_only' | 'already_owned' | 'not_enough_coins';
  cost?: number;
  coins?: number;
}

/** Only what's given changes. */
export interface LookChanges {
  trailColor?: string;
  hexSkin?: PremiumHexSkin;
  banner?: string;
  /** Slug of a photo frame, or NO_FRAME (constants/avatar-frames.ts) to take it off. */
  frame?: string;
  heroId?: string;
}

export interface SaveLookResult {
  success: boolean;
  reason?: 'not_signed_in' | 'premium_only' | 'not_owned' | 'not_found' | 'bad_color';
}

/** All titles with the runner's progress. Null when they couldn't be loaded. */
export async function getMyTitles(): Promise<RunnerTitle[] | null> {
  try {
    const { data, error } = await supabase.rpc('get_my_titles');
    if (error) {
      console.warn('getMyTitles error:', error.message);
      return null;
    }
    return (data ?? []) as RunnerTitle[];
  } catch (e) {
    console.warn('getMyTitles exception:', e);
    return null;
  }
}

/** Null takes the title off. */
export async function setMyTitle(slug: string | null): Promise<boolean> {
  try {
    const { data, error } = await supabase.rpc('set_my_title', { p_slug: slug });
    if (error) {
      console.warn('setMyTitle error:', error.message);
      return false;
    }
    return data === true;
  } catch (e) {
    console.warn('setMyTitle exception:', e);
    return false;
  }
}

/** Returns what was saved, or null when saving failed. Things the runner doesn't own are left out by the server. */
export async function setMyShowcase(items: ShowcaseRef[]): Promise<ShowcaseRef[] | null> {
  try {
    const { data, error } = await supabase.rpc('set_my_showcase', {
      p_items: items.slice(0, MAX_SHOWCASE_ITEMS).map(({ kind, id }) => ({ kind, id })),
    });
    if (error) {
      console.warn('setMyShowcase error:', error.message);
      return null;
    }
    return (data ?? []) as ShowcaseRef[];
  } catch (e) {
    console.warn('setMyShowcase exception:', e);
    return null;
  }
}

/** Every banner, in the order to show them. Null when they couldn't be loaded. */
export async function getBannerThemes(): Promise<BannerTheme[] | null> {
  try {
    // Row security returns only this runner's own purchases.
    const { data, error } = await supabase
      .from('banner_themes')
      .select('slug, name, coin_cost, premium_only, user_banners(theme_slug)')
      .order('sort_order');
    if (error) {
      console.warn('getBannerThemes error:', error.message);
      return null;
    }
    return data.map((theme) => ({
      slug: theme.slug,
      name: theme.name,
      coinCost: theme.coin_cost,
      premiumOnly: theme.premium_only,
      owned: (theme.coin_cost === 0 && !theme.premium_only) || theme.user_banners.length > 0,
    }));
  } catch (e) {
    console.warn('getBannerThemes exception:', e);
    return null;
  }
}

/** Every photo frame, in the order to show them. Null when they couldn't be loaded. */
export async function getPhotoFrames(): Promise<PhotoFrame[] | null> {
  try {
    // Row security returns only this runner's own purchases.
    const { data, error } = await supabase
      .from('avatar_frames')
      .select('slug, name, coin_cost, user_frames(frame_slug)')
      .order('sort_order');
    if (error) {
      console.warn('getPhotoFrames error:', error.message);
      return null;
    }
    return data.map((frame) => ({
      slug: frame.slug,
      name: frame.name,
      coinCost: frame.coin_cost,
      owned: frame.coin_cost === 0 || frame.user_frames.length > 0,
    }));
  } catch (e) {
    console.warn('getPhotoFrames exception:', e);
    return null;
  }
}

async function buy(name: string, params: Record<string, string>): Promise<BuyResult> {
  try {
    const { data, error } = await supabase.rpc(name, params);
    if (error) {
      console.warn(`${name} error:`, error.message);
      return { success: false };
    }
    return (data as BuyResult) ?? { success: false };
  } catch (e) {
    console.warn(`${name} exception:`, e);
    return { success: false };
  }
}

export const buyBanner = (slug: string): Promise<BuyResult> => buy('buy_banner', { p_theme: slug });

/** Only works with Premium. */
export const buyFrame = (slug: string): Promise<BuyResult> => buy('buy_frame', { p_frame: slug });

export async function saveProfileLook(changes: LookChanges): Promise<SaveLookResult> {
  try {
    const { data, error } = await supabase.rpc('save_profile_look', {
      p_trail_color: changes.trailColor,
      p_hex_skin: changes.hexSkin,
      p_banner: changes.banner,
      p_hero_id: changes.heroId,
      p_frame: changes.frame,
    });
    if (error) {
      console.warn('saveProfileLook error:', error.message);
      return { success: false };
    }
    return (data as SaveLookResult) ?? { success: false };
  } catch (e) {
    console.warn('saveProfileLook exception:', e);
    return { success: false };
  }
}
