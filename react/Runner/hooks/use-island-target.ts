import { useMemo } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The shape at the top of the phone that scrolled content melts into, in screen points. */
export interface IslandTarget {
  centerX: number;
  centerY: number;
  halfWidth: number;
  halfHeight: number;
}

// Only Dynamic Island iPhones have a top inset this tall; notch models stop at 50.
const ISLAND_MIN_INSET = 59;
const NOTCH_MIN_INSET = 44;

/**
 * Where the Dynamic Island is. iOS doesn't expose its frame, but it always
 * sits the same distance above the safe area. Notch iPhones use the notch, and
 * everything else a pool hidden just above the top edge of the screen.
 */
export function useIslandTarget(): IslandTarget {
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();

  return useMemo(() => {
    const centerX = width / 2;
    if (Platform.OS === 'ios' && top >= ISLAND_MIN_INSET) {
      return { centerX, centerY: top - 29.5, halfWidth: 62.5, halfHeight: 18.5 };
    }
    if (Platform.OS === 'ios' && top >= NOTCH_MIN_INSET) {
      return { centerX, centerY: 8, halfWidth: 70, halfHeight: 20 };
    }
    return { centerX, centerY: -22, halfWidth: 54, halfHeight: 20 };
  }, [top, width]);
}
