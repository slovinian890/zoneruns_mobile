import type { Router } from 'expo-router';

/** What someone tapped that needs Premium. The popup opens with this one. */
export type PremiumLead = 'heat' | 'skins' | 'frames' | 'banner' | 'ghost' | 'competitive' | 'groups' | 'clock' | 'tiles' | 'lockscreen' | 'live';

interface PremiumRequest {
  /** What exactly they picked, such as the skin 'rainbow' or the frame 'frost'. */
  pick?: string;
  /** What that costs in coins on top of Premium. */
  coins?: number;
  /** Turns on what they wanted. Runs right after the popup closed, and only if they have Premium by then. */
  onUnlocked?: () => void;
}

// Kept here because a route can only be given text.
let waiting: (() => void) | undefined;

/** Opens the Premium popup. Leave `lead` out when nothing in particular was tapped. */
export function askForPremium(router: Pick<Router, 'push'>, lead?: PremiumLead, { pick, coins, onUnlocked }: PremiumRequest = {}): void {
  waiting = onUnlocked;
  router.push({
    pathname: '/premium-paywall',
    params: { ...(lead && { lead }), ...(pick && { pick }), ...(coins && { coins: String(coins) }) },
  });
}

/** For the popup, once it has closed. */
export function finishPremiumRequest(hasPremium: boolean): void {
  const onUnlocked = waiting;
  waiting = undefined;
  if (hasPremium) onUnlocked?.();
}
