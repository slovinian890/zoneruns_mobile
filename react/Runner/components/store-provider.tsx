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
import Purchases, { LOG_LEVEL, type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';

import { IN_APP_PRODUCT_IDS, SUBSCRIPTION_PRODUCT_IDS } from '@/constants/store-products';
import { waitForTransactionCredit } from '@/services/storeService';
import { supabase } from '@/services/supabase';

export type StorePrice = { displayPrice: string; title: string };

type StoreContextValue = {
  /** False on Android/web, while RevenueCat isn't configured, or before the "default" offering loads. */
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

const ALL_PRODUCT_IDS = new Set<string>([...IN_APP_PRODUCT_IDS, ...SUBSCRIPTION_PRODUCT_IDS]);

// Purchases.configure() must only run once per process, even across Fast
// Refresh remounts of this provider.
let sdkConfigured = false;

export function StoreProvider({ children }: PropsWithChildren) {
  const isIos = Platform.OS === 'ios';
  const [ready, setReady] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [packages, setPackages] = useState<Record<string, PurchasesPackage>>({});
  const [purchasingId, setPurchasingId] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [entitlementVersion, setEntitlementVersion] = useState(0);
  const loggedInUserId = useRef<string | null>(null);

  // ── configure the SDK once ──
  useEffect(() => {
    if (!isIos) return;
    const apiKey = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;
    if (!apiKey) {
      console.warn('Store: EXPO_PUBLIC_REVENUECAT_IOS_KEY is not set — the store is disabled.');
      return;
    }
    if (!sdkConfigured) {
      Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.WARN : LOG_LEVEL.ERROR);
      Purchases.configure({ apiKey });
      sdkConfigured = true;
    }
    setReady(true);
  }, [isIos]);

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

  // ── load the "default" offering's packages (one per product we sell) ──
  useEffect(() => {
    if (!ready) return;
    Purchases.getOfferings()
      .then((offerings) => {
        const offering = offerings.all.default ?? offerings.current;
        const byProductId: Record<string, PurchasesPackage> = {};
        for (const pkg of offering?.availablePackages ?? []) {
          if (ALL_PRODUCT_IDS.has(pkg.product.identifier)) byProductId[pkg.product.identifier] = pkg;
        }
        setPackages(byProductId);
      })
      .catch((error) => console.warn('Store: could not load offerings', error));
  }, [ready]);

  const prices = useMemo(() => {
    const map: Record<string, StorePrice> = {};
    for (const [productId, pkg] of Object.entries(packages)) {
      map[productId] = { displayPrice: pkg.product.priceString, title: pkg.product.title };
    }
    return map;
  }, [packages]);

  const buy = useCallback(
    async (productId: string) => {
      const pkg = packages[productId];
      if (!pkg || purchasingId) return;
      setPurchasingId(productId);
      try {
        const { transaction } = await Purchases.purchasePackage(pkg);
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
    [packages, purchasingId]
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
    }
  }, []);

  const value = useMemo<StoreContextValue>(
    () => ({
      isAvailable: isIos && ready && Object.keys(packages).length > 0,
      prices,
      purchasingId,
      isRestoring,
      entitlementVersion,
      buy,
      restore,
      manageSubscription,
    }),
    [isIos, ready, packages, prices, purchasingId, isRestoring, entitlementVersion, buy, restore, manageSubscription]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
