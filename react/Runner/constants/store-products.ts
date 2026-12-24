/**
 * Everything sold in the in-app store. Each ID here must also exist in:
 *   1. App Store Connect (your app -> Monetization -> In-App Purchases /
 *      Subscriptions), with exactly the same Product ID
 *   2. supabase/migrations/024_in_app_purchases.sql's iap_products table,
 *      which decides what the server credits for it
 *   3. store/ZoneRuns.storekit, the local test file Xcode uses
 *
 * Prices are NOT set here: they come from the App Store (displayPrice), so
 * they're always in the buyer's own currency.
 */

export type CoinPack = { productId: string; coins: number; label: string; badge?: string };
export type PremiumPlan = { productId: string; label: string; period: 'month' | 'year' };

export const COIN_PACKS: CoinPack[] = [
  { productId: 'com.filip90.runner.coins.100', coins: 100, label: 'Pouch of coins' },
  { productId: 'com.filip90.runner.coins.550', coins: 550, label: 'Bag of coins', badge: '+10% bonus' },
  { productId: 'com.filip90.runner.coins.1200', coins: 1200, label: 'Chest of coins', badge: 'Best value' },
];

export const MONTHLY_PLAN: PremiumPlan = { productId: 'com.filip90.runner.premium.monthly', label: 'Monthly', period: 'month' };
export const YEARLY_PLAN: PremiumPlan = { productId: 'com.filip90.runner.premium.yearly', label: 'Yearly', period: 'year' };

/** In the order they're offered. The first one is picked when the Premium popup opens. */
export const PREMIUM_PLANS: PremiumPlan[] = [YEARLY_PLAN, MONTHLY_PLAN];

/**
 * How many percent a year costs less than twelve single months. Worked out
 * from the App Store's prices, so it's right in every country. Null when there
 * is nothing to save, or a price is missing.
 */
export function yearlySaving(monthlyPrice?: number, yearlyPrice?: number): number | null {
  if (!monthlyPrice || !yearlyPrice) return null;
  const percent = Math.floor((1 - yearlyPrice / (monthlyPrice * 12)) * 100);
  return percent > 0 ? percent : null;
}

export const IN_APP_PRODUCT_IDS = COIN_PACKS.map((p) => p.productId);
export const SUBSCRIPTION_PRODUCT_IDS = PREMIUM_PLANS.map((p) => p.productId);

const CONSUMABLE_IDS = new Set(COIN_PACKS.map((p) => p.productId));
export const isConsumableProduct = (productId: string) => CONSUMABLE_IDS.has(productId);
export const isSubscriptionProduct = (productId: string) => SUBSCRIPTION_PRODUCT_IDS.includes(productId);

/**
 * Required by App Review on any screen that sells a subscription, and at
 * sign-up (Guideline 1.2: users must agree to terms that forbid abusive
 * content). Both pages live in the zoneruns_website repo.
 */
export const TERMS_URL = 'https://zonerunswebsite.vercel.app/terms';
export const PRIVACY_URL = 'https://zonerunswebsite.vercel.app/privacy';
/** For App Store Connect's "Support URL" field (not currently linked from in-app code). */
export const SUPPORT_URL = 'https://zonerunswebsite.vercel.app/';
