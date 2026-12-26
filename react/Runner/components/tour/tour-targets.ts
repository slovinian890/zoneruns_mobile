/** Where the buttons are that the tour points at. A button takes part with `ref={tourTarget('…')}`. */
import type { View } from 'react-native';

export type TourTargetId =
  | 'run-start'
  | 'run-team'
  | 'run-ghost'
  | 'run-week'
  | 'run-coins'
  | 'run-locate'
  | 'map-switch'
  | 'map-clock'
  | 'map-layers'
  | 'map-locate'
  | 'feed-post'
  | 'social-search'
  | 'social-messages'
  | 'profile-customize'
  | 'profile-share'
  | 'profile-settings'
  | 'profile-shortcuts';

// A type and not an interface, because Reanimated only animates those.
export type Spot = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type TargetRef = (node: View | null) => void;

const nodes = new Map<TourTargetId, View>();
const refs = new Map<TourTargetId, TargetRef>();

/** Always the same function for the same button, so React doesn't detach it on every render. */
export function tourTarget(id: TourTargetId): TargetRef {
  let ref = refs.get(id);
  if (!ref) {
    ref = (node) => {
      if (node) nodes.set(id, node);
      else nodes.delete(id);
    };
    refs.set(id, ref);
  }
  return ref;
}

const measure = (node: View) =>
  new Promise<Spot>((resolve) => node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height })));

/** The button's place inside `area`, or null when it isn't there or isn't fully in view. */
export async function findTarget(id: TourTargetId, area: View): Promise<Spot | null> {
  const node = nodes.get(id);
  if (!node) return null;
  const [button, frame] = await Promise.all([measure(node), measure(area)]);
  if (!button.width || !button.height) return null;

  const spot = { ...button, x: button.x - frame.x, y: button.y - frame.y };
  const isInView =
    spot.x >= -1 && spot.y >= -1 && spot.x + spot.width <= frame.width + 1 && spot.y + spot.height <= frame.height + 1;
  return isInView ? spot : null;
}
