import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { buildRunMapPage } from '@/components/feed/run-map-page';
import { MapPageView, type MapMessage } from '@/components/map/map-page-view';
import { finishJob, getCurrentJob, subscribeToJobs } from '@/services/mapPictures';

const PAGE = buildRunMapPage(true);
/** A picture that takes longer isn't coming: no internet, or a phone that can't draw maps. */
const GIVE_UP_MS = 20_000;
/** The page stays around a little, because loading it is most of the work. */
const KEEP_PAGE_MS = 15_000;

/**
 * Draws the pictures that services/mapPictures.ts is asked for. Sits once at the
 * root of the app, under the app's background, which hides it. See-through or off
 * the screen wouldn't do: a phone doesn't draw what can't be seen.
 */
export function MapPicturePainter() {
  const job = useSyncExternalStore(subscribeToJobs, getCurrentJob, getCurrentJob);
  const [hasPage, setHasPage] = useState(false);
  const [size, setSize] = useState({ width: 1, height: 1 });

  if (job && !hasPage) setHasPage(true);
  if (job && (job.width !== size.width || job.height !== size.height)) setSize({ width: job.width, height: job.height });

  useEffect(() => {
    const timer = job ? setTimeout(() => finishJob(job.key, null), GIVE_UP_MS) : setTimeout(() => setHasPage(false), KEEP_PAGE_MS);
    return () => clearTimeout(timer);
  }, [job]);

  const state = useMemo(() => [job && { type: 'draw', key: job.key, drawing: job.drawing }], [job]);
  const onEvent = ({ type, key, jpeg }: MapMessage) => {
    if (type === 'picture') finishJob(String(key), String(jpeg));
    if (type === 'failed') finishJob(String(key), null);
  };

  if (!hasPage || Platform.OS === 'web') return null;
  return (
    <View
      style={[styles.easel, size]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <MapPageView html={PAGE} state={state} onEvent={onEvent} />
    </View>
  );
}

const styles = StyleSheet.create({
  easel: { position: 'absolute', top: 0, left: 0 },
});
