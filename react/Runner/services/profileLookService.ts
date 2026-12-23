/**
 * Changing how a profile looks: trail colour, tile skin, banner, hero, title
 * and showcase. The server owns every rule (who may use what, prices, what
 * counts as earned), see supabase/migrations/042_profile_looks.sql.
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

export interface BuyBannerResult {
  success: boolean;
  reason?: 'not_signed_in' | 'not_for_sale' | 'already_owned' | 'not_enough_coins';
  cost?: number;
  coins?: number;
}

/** Only what's given changes. */
export interface LookChanges {
  trailColor?: string;
  hexSkin?: PremiumHexSkin;
  banner?: string;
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

export async function buyBanner(slug: string): Promise<BuyBannerResult> {
  try {
    const { data, error } = await supabase.rpc('buy_banner', { p_theme: slug });
    if (error) {
      console.warn('buyBanner error:', error.message);
      return { success: false };
    }
    return (data as BuyBannerResult) ?? { success: false };
  } catch (e) {
    console.warn('buyBanner exception:', e);
    return { success: false };
  }
}

export async function saveProfileLook(changes: LookChanges): Promise<SaveLookResult> {
  try {
    const { data, error } = await supabase.rpc('save_profile_look', {
      p_trail_color: changes.trailColor,
      p_hex_skin: changes.hexSkin,
      p_banner: changes.banner,
      p_hero_id: changes.heroId,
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
