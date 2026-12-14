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
export type HeroProduct = { productId: string; heroSlug: string };
export type PremiumPlan = { productId: string; label: string; period: string; badge?: string };

export const COIN_PACKS: CoinPack[] = [
  { productId: 'com.filip90.runner.coins.100', coins: 100, label: 'Pouch of coins' },
  { productId: 'com.filip90.runner.coins.550', coins: 550, label: 'Bag of coins', badge: '+10% bonus' },
  { productId: 'com.filip90.runner.coins.1200', coins: 1200, label: 'Chest of coins', badge: 'Best value' },
];

/** Heroes that can be bought with money. They can still be unlocked with coins too. */
export const HERO_PRODUCTS: HeroProduct[] = [
  { productId: 'com.filip90.runner.hero.fire_dragon', heroSlug: 'fire-dragon' },
  { productId: 'com.filip90.runner.hero.kitsune', heroSlug: 'kitsune' },
  { productId: 'com.filip90.runner.hero.shadow_sovereign', heroSlug: 'shadow-sovereign' },
  { productId: 'com.filip90.runner.hero.lich_king', heroSlug: 'lich-king' },
];

export const PREMIUM_PLANS: PremiumPlan[] = [
  { productId: 'com.filip90.runner.premium.monthly', label: 'Monthly', period: 'month' },
  { productId: 'com.filip90.runner.premium.yearly', label: 'Yearly', period: 'year', badge: 'Save 37%' },
];

/** Shown on the Store screen and the Premium paywall (app/premium-paywall.tsx). */
export const PREMIUM_PERKS: { icon: string; text: string }[] = [
  { icon: 'figure.run', text: 'Unlimited Ghost Runs' },
  { icon: 'flame.fill', text: 'Hot zones heat map' },
  { icon: 'star.fill', text: 'Rainbow, gold and sparkle hex skins' },
  { icon: 'person.2.fill', text: 'Clans of up to 40 runners' },
];

export const IN_APP_PRODUCT_IDS = [
  ...COIN_PACKS.map((p) => p.productId),
  ...HERO_PRODUCTS.map((p) => p.productId),
];
export const SUBSCRIPTION_PRODUCT_IDS = PREMIUM_PLANS.map((p) => p.productId);

const CONSUMABLE_IDS = new Set(COIN_PACKS.map((p) => p.productId));
export const isConsumableProduct = (productId: string) => CONSUMABLE_IDS.has(productId);
export const isSubscriptionProduct = (productId: string) => SUBSCRIPTION_PRODUCT_IDS.includes(productId);

// Required by App Review on any screen that sells a subscription. zoneruns.app
// isn't a registered domain, so these point at the hosted privacy/terms/support
// page until a real domain exists — see PRIVACY_POLICY_URL's own comment.
const LEGAL_PAGE_URL = 'https://claude.ai/artifact/QFShS5pEcGNQugkKaXafa7';
export const TERMS_URL = `${LEGAL_PAGE_URL}#terms`;
export const PRIVACY_URL = `${LEGAL_PAGE_URL}#privacy`;
/** For App Store Connect's "Support URL" field (not currently linked from in-app code). */
export const SUPPORT_URL = `${LEGAL_PAGE_URL}#support`;
