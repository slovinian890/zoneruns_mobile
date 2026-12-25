import { formatDuration } from '@/components/run/run-row';
import { intervalToSeconds } from '@/services/runsService';

/** Empty when nothing was recorded. */
export function describeDuration(interval: string | null | undefined): string {
  const seconds = intervalToSeconds(interval ?? null);
  return seconds > 0 ? formatDuration(seconds) : '';
}
