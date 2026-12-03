/**
 * In-app purchases: the server half of the purchase flow.
 *
 * StoreKit tells the app "the user paid". The app never credits anything
 * itself: it sends Apple's signed transaction to the verify-purchase Edge
 * Function (supabase/functions/verify-purchase), which checks it with Apple
 * and credits coins / the hero / premium in the database. Only once that
 * answers "entitled" does the app finish the StoreKit transaction, so a
 * purchase interrupted half-way (no signal, app killed) is retried on the
 * next launch instead of being lost. See components/store-provider.tsx.
 */
import { toPurchaseConfirmationRequest, type PurchaseConfirmation, type Purchase } from 'expo-iap';

import { supabase } from './supabase';

export async function confirmPurchaseWithServer(purchase: Purchase): Promise<PurchaseConfirmation> {
  const { data, error } = await supabase.functions.invoke('verify-purchase', {
    body: toPurchaseConfirmationRequest(purchase),
  });
  // Throwing leaves the transaction unfinished, so it's retried later.
  if (error) throw error;
  return data as PurchaseConfirmation;
}
