import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { localDateYmd } from '@/services/runsService';

const getToday = () => localDateYmd(new Date());

function msUntilMidnight(): number {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

function subscribeToToday(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const waitForMidnight = () => {
    clearTimeout(timer);
    // A second late, so the timer never fires while it is still yesterday.
    timer = setTimeout(() => {
      onChange();
      waitForMidnight();
    }, msUntilMidnight() + 1000);
  };
  waitForMidnight();
  // Timers stand still while the app is in the background.
  const appState = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    onChange();
    waitForMidnight();
  });
  return () => {
    clearTimeout(timer);
    appState.remove();
  };
}

/**
 * Today as YYYY-MM-DD, also after midnight. `new Date()` while drawing isn't
 * enough: the React Compiler remembers it, and the screen would stay on the day
 * it was first drawn.
 */
export function useToday(): string {
  return useSyncExternalStore(subscribeToToday, getToday);
}
