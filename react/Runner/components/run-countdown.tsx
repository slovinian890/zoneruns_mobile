import { useEffect, useRef, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { AuroraColors, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';

// Well under a second, so each number changes on time even if a tick is late.
const TICK_MS = 100;

const popIn = {
  from: { opacity: 0, transform: [{ scale: 1.3 }] },
  to: { opacity: 1, transform: [{ scale: 1 }] },
};

interface RunCountdownProps {
  seconds: number;
  onDone: () => void;
  onCancel: () => void;
}

/**
 * Full-screen 3-2-1 before a run starts recording, so there's time to put the
 * phone away. Mount it to start counting; it calls `onDone` once at zero.
 */
export default function RunCountdown({ seconds, onDone, onCancel }: RunCountdownProps) {
  const [remaining, setRemaining] = useState(seconds);
  const reducedMotion = useReducedMotion();

  // Parent re-renders on every GPS fix; a new callback must not restart the count.
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const endsAt = Date.now() + seconds * 1000;
    const timer = setInterval(() => {
      const left = Math.ceil((endsAt - Date.now()) / 1000);
      if (left > 0) {
        setRemaining(left);
        return;
      }
      clearInterval(timer);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onDoneRef.current();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [seconds]);

  useEffect(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  }, [remaining]);

  return (
    <Modal transparent statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.screen}>
        <ThemedText type="h3" variant="secondary">Get ready</ThemedText>
        <Animated.View
          key={remaining}
          style={
            !reducedMotion && {
              animationName: popIn,
              animationDuration: '220ms',
              animationTimingFunction: 'ease-out',
            }
          }>
          <ThemedText style={styles.number} accessibilityLiveRegion="assertive">
            {remaining}
          </ThemedText>
        </Animated.View>
        <Button label="Cancel" variant="secondary" onPress={onCancel} style={styles.cancel} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.lg,
    backgroundColor: AuroraColors.bg,
  },
  number: {
    fontSize: 160,
    lineHeight: 180,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: AuroraColors.text,
    textAlign: 'center',
  },
  cancel: {
    minWidth: 160,
  },
});
