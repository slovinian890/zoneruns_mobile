import { useCallback, useState } from 'react';
import { LayoutChangeEvent, PixelRatio } from 'react-native';
import type { CaptureOptions } from 'react-native-view-shot';

// react-native-view-shot's default ("original pixel size") captures at the
// device's actual screen density. That's fine on this project's own test
// devices, but budget Android phones ship 2x screens — a share card
// captured at 2x looks soft once it lands in an Instagram story/post, which
// re-renders it larger. Forcing a 3x floor regardless of the device's real
// density keeps every exported card sharp everywhere it gets shared.
const MIN_EXPORT_SCALE = 3;

/**
 * Pair with a ViewShot: spread `captureOptions` into its `options` prop and
 * pass `onLayout` to the ViewShot (or the view it wraps) so the capture
 * resolution is computed from that view's actual rendered size.
 */
export function useExportResolution() {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ width, height });
  }, []);

  const scale = Math.max(PixelRatio.get(), MIN_EXPORT_SCALE);
  const captureOptions: CaptureOptions = {
    format: 'png',
    result: 'tmpfile',
    ...(size && {
      width: Math.round(size.width * scale),
      height: Math.round(size.height * scale),
    }),
  };

  return { onLayout, captureOptions };
}
