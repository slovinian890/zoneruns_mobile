/**
 * In-app store connection — mounted once at the app root (inside AuthGuard).
 *
 * Holds the RevenueCat SDK connection and exposes one useStore() API to
 * screens: prices, buy(), restore(), manageSubscription(), and
 * `entitlementVersion`, which goes up every time something was credited so
 * screens know to reload coins / heroes / premium.
 *
 * RevenueCat's app_user_id is kept equal to the Supabase user id (logIn()
 * below), so the revenuecat-webhook Edge Function can credit the right
 * account. The app never credits anything itself: after a purchase it waits
 * for that webhook to write to iap_transactions (services/storeService.ts's
 * waitForTransactionCredit) and only then bumps entitlementVersion.
 *
 * Only the two premium subscriptions are sold through the "default" offering;
 * coin packs and heroes aren't attached to any offering, so they're fetched
 * directly by product id (getProducts) and bought with purchaseStoreProduct
 * instead of purchasePackage.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { Alert, Platform } from 'react-native';
import Purchases, {
  LOG_LEVEL,
  type CustomerInfo,
  type PurchasesPackage,
  type PurchasesStoreProduct,
} from 'react-native-purchases';

import { IN_APP_PRODUCT_IDS, SUBSCRIPTION_PRODUCT_IDS } from '@/constants/store-products';
import { waitForTransactionCredit } from '@/services/storeService';
import { supabase } from '@/services/supabase';

export type StorePrice = { displayPrice: string; title: string };

type StoreContextValue = {
  /**
   * False on web, on production Android (no Play Billing products exist), while RevenueCat
   * isn't configured, or before offerings/products load. True on iOS and, in dev builds only,
   * on Android too (RevenueCat Test Store works there — see isAndroidTestStore below).
   */
  isAvailable: boolean;
  /** productId -> localized price, for products the "default" offering returned. */
  prices: Record<string, StorePrice>;
  /** The product a purchase sheet is currently open for, if any. */
  purchasingId: string | null;
  isRestoring: boolean;
  /** Bumps after anything is credited, so screens can refetch. */
  entitlementVersion: number;
  buy: (productId: string) => Promise<void>;
  restore: () => Promise<void>;
  manageSubscription: () => Promise<void>;
};

const StoreContext = createContext<StoreContextValue | null>(null);

export function useStore(): StoreContextValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore must be used inside <StoreProvider>');
  return value;
}

const SUBSCRIPTION_PRODUCT_ID_SET = new Set<string>(SUBSCRIPTION_PRODUCT_IDS);

// Purchases.configure() must only run once per process, even across Fast
// Refresh remounts of this provider.
let sdkConfigured = false;

export function StoreProvider({ children }: PropsWithChildren) {
  const isIos = Platform.OS === 'ios';
  // RevenueCat's Test Store works on Android too (it's a fake, platform-agnostic storefront —
  // see components/store-provider.tsx's module doc), so dev builds can test purchases on an
  // Android emulator/device without a real App Store build. Production Android still has no
  // store (no Play Billing products exist), so this only ever applies in __DEV__.
  const isAndroidTestStore = __DEV__ && Platform.OS === 'android' && !!process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
  const storeEnabled = isIos || isAndroidTestStore;
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [packages, setPackages] = useState<Record<string, PurchasesPackage>>({});
  const [products, setProducts] = useState<Record<string, PurchasesStoreProduct>>({});
  const [purchasingId, setPurchasingId] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [entitlementVersion, setEntitlementVersion] = useState(0);
  const loggedInUserId = useRef<string | null>(null);

  // ── configure the SDK once ──
  useEffect(() => {
    if (!storeEnabled) return;
    // Development builds use the RevenueCat Test Store key so testing never touches real
    // App Store purchases; production (iOS only) always uses the real `appl_` key. Falls
    // back to the production key in dev if the test key isn't set up yet.
    const apiKey = isIos
      ? (__DEV__ && process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY) || process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
      : process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY;
    if (!apiKey) {
      console.warn('Store: no RevenueCat API key is set — the store is disabled.');
      return;
    }
    // Belt-and-suspenders: never let a Test Store key reach a non-dev build, even if
    // eas.json/env got misconfigured. (RevenueCat's SDK also refuses this on its own by
    // crashing in Release builds — this disables the store instead, instead of crashing.)
    if (!__DEV__ && apiKey.startsWith('test_')) {
      console.warn('Store: refusing to configure Purchases with a Test Store key in a non-dev build.');
      return;
    }
    if (!sdkConfigured) {
      Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.WARN : LOG_LEVEL.ERROR);
      Purchases.configure({ apiKey });
      sdkConfigured = true;
    }
    setReady(true);
  }, [isIos, storeEnabled]);

  // ── who is signed in ──
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user?.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  // ── keep RevenueCat's app_user_id equal to the Supabase user id ──
  useEffect(() => {
    if (!ready) return;
    if (userId) {
      if (loggedInUserId.current === userId) return;
      Purchases.logIn(userId)
        .then(() => {
          loggedInUserId.current = userId;
        })
        .catch((error) => console.warn('Store: logIn failed', error));
    } else if (loggedInUserId.current) {
      loggedInUserId.current = null;
      Purchases.logOut().catch((error) => console.warn('Store: logOut failed', error));
    }
  }, [ready, userId]);

  // ── load the "default" offering's packages — just the premium subscriptions ──
  useEffect(() => {
    if (!ready) return;
    Purchases.getOfferings()
      .then((offerings) => {
        const offering = offerings.all.default ?? offerings.current;
        const byProductId: Record<string, PurchasesPackage> = {};
        for (const pkg of offering?.availablePackages ?? []) {
          if (SUBSCRIPTION_PRODUCT_ID_SET.has(pkg.product.identifier)) byProductId[pkg.product.identifier] = pkg;
        }
        setPackages(byProductId);
      })
      .catch((error) => console.warn('Store: could not load offerings', error));
  }, [ready]);

  // ── coins and heroes aren't in an offering — load them directly by product id ──
  useEffect(() => {
    if (!ready) return;
    Purchases.getProducts(IN_APP_PRODUCT_IDS)
      .then((storeProducts) => {
        const byProductId: Record<string, PurchasesStoreProduct> = {};
        for (const product of storeProducts) byProductId[product.identifier] = product;
        setProducts(byProductId);
      })
      .catch((error) => console.warn('Store: could not load products', error));
  }, [ready]);

  const prices = useMemo(() => {
    const map: Record<string, StorePrice> = {};
    for (const [productId, pkg] of Object.entries(packages)) {
      map[productId] = { displayPrice: pkg.product.priceString, title: pkg.product.title };
    }
    for (const [productId, product] of Object.entries(products)) {
      map[productId] = { displayPrice: product.priceString, title: product.title };
    }
    return map;
  }, [packages, products]);

  const buy = useCallback(
    async (productId: string) => {
      const pkg = packages[productId];
      const product = products[productId];
      if ((!pkg && !product) || purchasingId) return;
      setPurchasingId(productId);
      try {
        const { transaction } = pkg
          ? await Purchases.purchasePackage(pkg)
          : await Purchases.purchaseStoreProduct(product!);
        const transactionId = transaction?.transactionIdentifier;
        const credited = transactionId ? await waitForTransactionCredit(transactionId) : false;
        setEntitlementVersion((v) => v + 1);
        Alert.alert(
          credited ? 'Thank you!' : 'Almost there',
          credited
            ? 'Your purchase has been added to your account.'
            : "Your payment went through, but we couldn't confirm it yet. It will be added automatically shortly."
        );
      } catch (error) {
        const cancelled = (error as { userCancelled?: boolean } | null)?.userCancelled;
        if (!cancelled) {
          console.warn('Store: purchase error', error);
          Alert.alert('Purchase failed', 'The purchase could not be completed. You have not been charged.');
        }
      } finally {
        setPurchasingId(null);
      }
    },
    [packages, products, purchasingId]
  );

  const restore = useCallback(async () => {
    if (isRestoring) return;
    setIsRestoring(true);
    try {
      const info: CustomerInfo = await Purchases.restorePurchases();
      const found = info.nonSubscriptionTransactions.length > 0 || Object.keys(info.entitlements.active).length > 0;
      Alert.alert(
        found ? 'Purchases restored' : 'Nothing to restore',
        found
          ? 'Your heroes and premium are back on this account.'
          : 'No previous heroes or premium were found for this Apple ID.'
      );
    } catch (error) {
      console.warn('Store: restore failed', error);
      Alert.alert('Restore failed', 'Please check your connection and try again.');
    } finally {
      setIsRestoring(false);
      setEntitlementVersion((v) => v + 1);
    }
  }, [isRestoring]);

  const manageSubscription = useCallback(async () => {
    try {
      await Purchases.showManageSubscriptions();
    } catch (error) {
      console.warn('Store: could not open subscriptions', error);
      // Android has no equivalent to Apple's native "manage subscriptions"
      // sheet in this SDK — without this, the button silently does nothing.
      Alert.alert(
        'Not available here',
        isIos
          ? "Couldn't open your subscription settings. Please check your connection and try again."
          : 'Manage or cancel your subscription from the App Store on your iPhone.'
      );
    }
  }, [isIos]);

  const value = useMemo<StoreContextValue>(
    () => ({
      isAvailable: storeEnabled && ready && (Object.keys(packages).length > 0 || Object.keys(products).length > 0),
      prices,
      purchasingId,
      isRestoring,
      entitlementVersion,
      buy,
      restore,
      manageSubscription,
    }),
    [
      storeEnabled,
      ready,
      packages,
      products,
      prices,
      purchasingId,
      isRestoring,
      entitlementVersion,
      buy,
      restore,
      manageSubscription,
    ]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
