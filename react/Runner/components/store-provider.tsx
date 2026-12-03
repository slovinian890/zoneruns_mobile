/**
 * In-app store connection — mounted once at the app root (inside AuthGuard).
 *
 * Holds the StoreKit connection (expo-iap, which uses StoreKit 2 on iOS)
 * and one "purchase flow" per signed-in account. The flow sends every
 * purchase to our server to be checked and credited (services/storeService.ts)
 * and only then finishes it with Apple. Because this lives at the root and
 * not inside the store screen, a purchase that got interrupted (app killed,
 * no signal) is picked up and credited automatically on the next launch.
 *
 * Screens use it through useStore(): prices, buy(), restore(), and
 * `entitlementVersion`, which goes up every time something was credited so
 * screens know to reload coins / heroes / premium.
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
import {
  createPurchaseFlow,
  deepLinkToSubscriptions,
  describePurchaseFlowStatus,
  isUserCancelledError,
  useIAP,
  type Purchase,
  type PurchaseFlow,
  type PurchaseFlowGuidanceKey,
  type PurchaseFlowOutcome,
} from 'expo-iap';

import {
  IN_APP_PRODUCT_IDS,
  SUBSCRIPTION_PRODUCT_IDS,
  isConsumableProduct,
  isSubscriptionProduct,
} from '@/constants/store-products';
import { confirmPurchaseWithServer } from '@/services/storeService';
import { supabase } from '@/services/supabase';

export type StorePrice = { displayPrice: string; title: string };

type StoreContextValue = {
  /** False on Android/web, or while StoreKit isn't connected yet. */
  isAvailable: boolean;
  /** productId -> localized price, for products the App Store returned. */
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

const MESSAGES: Partial<Record<PurchaseFlowGuidanceKey, { title: string; body: string }>> = {
  payment_pending: {
    title: 'Waiting for approval',
    body: 'This purchase needs approval (for example Ask to Buy). It will be added as soon as it goes through.',
  },
  change_pending: {
    title: 'Plan change scheduled',
    body: 'Your new plan starts when the current period ends.',
  },
  verification_delayed: {
    title: 'Almost there',
    body: "Your payment went through, but we couldn't confirm it with our server yet. It will be added automatically shortly.",
  },
  access_pending: {
    title: 'Almost there',
    body: "Your payment went through, but we couldn't confirm it with our server yet. It will be added automatically shortly.",
  },
  try_again_later: {
    title: 'Almost there',
    body: "Your payment went through, but we couldn't reach our server. It will be added automatically next time you open the app.",
  },
  owned_by_another_account: {
    title: 'Already used',
    body: 'This purchase is already linked to a different ZoneRuns account on this Apple ID.',
  },
  test_purchase_not_accepted: {
    title: 'Test purchase not accepted',
    body: 'The server is not accepting Xcode test purchases. Set ALLOW_XCODE_PURCHASES=true on your Supabase test project.',
  },
  purchase_not_valid: {
    title: 'Purchase not confirmed',
    body: "Apple couldn't confirm this purchase, so nothing was charged to your ZoneRuns account.",
  },
};

export function StoreProvider({ children }: PropsWithChildren) {
  const isIos = Platform.OS === 'ios';
  const [userId, setUserId] = useState<string | null>(null);
  const [flow, setFlow] = useState<PurchaseFlow<Purchase> | undefined>(undefined);
  const [purchasingId, setPurchasingId] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [entitlementVersion, setEntitlementVersion] = useState(0);
  const restoringRef = useRef(false);

  // ── who is signed in ──
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user?.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  // ── one purchase flow per account (expo-iap's rule) ──
  useEffect(() => {
    if (!isIos || !userId) {
      setFlow(undefined);
      return;
    }
    const next = createPurchaseFlow({
      confirmWithBackend: (purchase) => confirmPurchaseWithServer(purchase),
      isConsumable: isConsumableProduct,
    });
    setFlow(next);
    return () => next.dispose();
  }, [isIos, userId]);

  const onOutcome = useCallback((outcome: PurchaseFlowOutcome<Purchase>) => {
    setPurchasingId((current) => (current === outcome.purchase.productId ? null : current));

    if (outcome.status.status === 'failed') {
      console.warn('Store: purchase flow failed', outcome.status.error);
    }

    const guidance = describePurchaseFlowStatus(outcome.status);
    if (guidance.key === 'access_granted') {
      setEntitlementVersion((v) => v + 1);
      if (!restoringRef.current) {
        Alert.alert('Thank you!', 'Your purchase has been added to your account.');
      }
      return;
    }
    if (restoringRef.current) return;
    const message = MESSAGES[guidance.key];
    if (message) Alert.alert(message.title, message.body);
  }, []);

  const onPurchaseError = useCallback((error: unknown) => {
    setPurchasingId(null);
    if (isUserCancelledError(error)) return;
    console.warn('Store: purchase error', error);
    Alert.alert('Purchase failed', 'The purchase could not be completed. You have not been charged.');
  }, []);

  const { connected, products, subscriptions, fetchProducts, requestPurchase } = useIAP({
    purchaseFlow: flow,
    onPurchaseFlowOutcome: onOutcome,
    onPurchaseError,
    onError: (error) => console.warn('Store: error', error),
  });

  // ── load prices once StoreKit is connected ──
  useEffect(() => {
    if (!connected) return;
    fetchProducts({ skus: IN_APP_PRODUCT_IDS, type: 'in-app' }).catch(() => {});
    fetchProducts({ skus: SUBSCRIPTION_PRODUCT_IDS, type: 'subs' }).catch(() => {});
  }, [connected, fetchProducts]);

  const prices = useMemo(() => {
    const map: Record<string, StorePrice> = {};
    for (const p of [...products, ...subscriptions]) {
      map[p.id] = { displayPrice: p.displayPrice, title: p.title };
    }
    return map;
  }, [products, subscriptions]);

  const buy = useCallback(
    async (productId: string) => {
      if (!connected || !flow || purchasingId) return;
      setPurchasingId(productId);
      try {
        const apple = { sku: productId, appAccountToken: userId };
        if (isSubscriptionProduct(productId)) {
          await requestPurchase({ request: { apple }, type: 'subs' });
        } else {
          await requestPurchase({ request: { apple }, type: 'in-app' });
        }
      } catch (error) {
        onPurchaseError(error);
      }
    },
    [connected, flow, purchasingId, userId, requestPurchase, onPurchaseError]
  );

  const restore = useCallback(async () => {
    if (!flow || restoringRef.current) return;
    restoringRef.current = true;
    setIsRestoring(true);
    try {
      const outcomes = await flow.recoverPurchases({ includeFinished: true });
      const restored = outcomes.filter((o) => o.status.status === 'entitled').length;
      Alert.alert(
        restored > 0 ? 'Purchases restored' : 'Nothing to restore',
        restored > 0
          ? 'Your heroes and premium are back on this account.'
          : 'No previous heroes or premium were found for this Apple ID.'
      );
    } catch (error) {
      console.warn('Store: restore failed', error);
      Alert.alert('Restore failed', 'Please check your connection and try again.');
    } finally {
      restoringRef.current = false;
      setIsRestoring(false);
      setEntitlementVersion((v) => v + 1);
    }
  }, [flow]);

  const manageSubscription = useCallback(async () => {
    try {
      await deepLinkToSubscriptions(undefined);
    } catch (error) {
      console.warn('Store: could not open subscriptions', error);
    }
  }, []);

  const value = useMemo<StoreContextValue>(
    () => ({
      isAvailable: isIos && connected && !!flow,
      prices,
      purchasingId,
      isRestoring,
      entitlementVersion,
      buy,
      restore,
      manageSubscription,
    }),
    [isIos, connected, flow, prices, purchasingId, isRestoring, entitlementVersion, buy, restore, manageSubscription]
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
