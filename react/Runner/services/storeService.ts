/**
 * In-app purchases: the server-side half of the purchase flow.
 *
 * RevenueCat tells the app "the user paid". The app never credits anything
 * itself: the revenuecat-webhook Edge Function (supabase/functions/
 * revenuecat-webhook) does that once RevenueCat calls it, by writing a row
 * to iap_transactions (see supabase/migrations/024_in_app_purchases.sql).
 * This just polls for that row so the UI knows when to refetch coins /
 * heroes / premium. See components/store-provider.tsx.
 */
import { supabase } from './supabase';

const POLL_INTERVAL_MS = 1500;
const MAX_ATTEMPTS = 10; // ~15s total

/** Waits until the webhook has recorded this transaction, or gives up. */
export async function waitForTransactionCredit(transactionId: string): Promise<boolean> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { data } = await supabase
      .from('iap_transactions')
      .select('transaction_id')
      .eq('transaction_id', transactionId)
      .maybeSingle();
    if (data) return true;
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
  return false;
}
