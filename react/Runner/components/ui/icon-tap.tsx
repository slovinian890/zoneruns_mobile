import { createContext, use, useEffect, type ReactElement } from 'react';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { getIconMove } from '@/components/ui/icon-moves';

/** Carries a tap from a button to the icons inside it, without rendering the button again. */
export interface TapSignal {
  subscribe: (listener: () => void) => () => void;
  send: () => void;
}

export function createTapSignal(): TapSignal {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: () => listeners.forEach((listener) => listener()),
  };
}

/** Set by the buttons in components/ui/pressable.tsx. */
export const IconTapContext = createContext<TapSignal | null>(null);

/** Where a row of keyframes is at `progress` (0 to 1), easing in and out of each one. */
export function frameAt(frames: number[] | undefined, progress: number, rest: number): number {
  'worklet';
  if (!frames) return rest;
  const steps = frames.length - 1;
  const step = Math.min(steps - 1, Math.floor(progress * steps));
  const t = progress * steps - step;
  const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
  return frames[step] + (frames[step + 1] - frames[step]) * eased;
}

interface IconTapProps {
  name: string;
  size: number;
  children: ReactElement;
}

/** Plays the icon's move when the button around it is tapped. An icon outside a button stays a plain icon. */
export function IconTap({ name, size, children }: IconTapProps) {
  const taps = use(IconTapContext);
  if (!taps) return children;
  return (
    <MovingIcon name={name} size={size} taps={taps}>
      {children}
    </MovingIcon>
  );
}

function MovingIcon({ name, size, taps, children }: IconTapProps & { taps: TapSignal }) {
  const progress = useSharedValue(0);
  const move = getIconMove(name);
  const { duration } = move;
  const unit = size / 24;

  useEffect(
    () =>
      taps.subscribe(() => {
        progress.set(0);
        // With "reduce motion" on, Reanimated jumps straight to the end, where the icon is at rest.
        progress.set(withTiming(1, { duration, easing: Easing.linear }));
      }),
    [duration, progress, taps],
  );

  const style = useAnimatedStyle(() => {
    const p = progress.get();
    // Reanimated goes through every view it has ever moved on every change of the
    // screen, so also while something scrolls. Most icons are never tapped, and
    // with nothing to say they stay out of that.
    if (p === 0) return {};
    const scale = frameAt(move.scale, p, 1);
    return {
      transform: [
        { translateX: frameAt(move.x, p, 0) * unit },
        { translateY: frameAt(move.y, p, 0) * unit },
        { rotate: `${frameAt(move.rotate, p, 0)}deg` },
        { scaleX: scale * frameAt(move.scaleX, p, 1) },
        { scaleY: scale * frameAt(move.scaleY, p, 1) },
      ],
    };
  });

  return <Animated.View style={[{ transformOrigin: move.origin ?? 'center' }, style]}>{children}</Animated.View>;
}
