import { memo, useMemo } from 'react';

import { buildRunMapPage, describeRun } from '@/components/feed/run-map-page';
import { MapPageView } from '@/components/map/map-page-view';
import type { RunCard } from '@/services/supabase';

const PAGE = buildRunMapPage(false);
const ignoreEvents = () => {};

interface RunMapProps {
  card: RunCard;
  trailColor?: string | null;
}

/** The streets under one run, to drag and zoom. A list shows <RunPicture/> instead: a live map per row is too heavy. */
export const RunMap = memo(function RunMap({ card, trailColor }: RunMapProps) {
  const state = useMemo(() => [{ type: 'draw', drawing: describeRun(card, trailColor) }], [card, trailColor]);
  return <MapPageView html={PAGE} state={state} onEvent={ignoreEvents} />;
});
