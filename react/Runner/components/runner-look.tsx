/** A runner's photo and name as they appear in lists, with what Premium adds (the photo frame and the certified badge) and whether they're on a run right now. */
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText, type ThemedTextProps } from '@/components/themed-text';
import { Avatar, type AvatarProps } from '@/components/ui/avatar';
import { CertifiedBadge } from '@/components/ui/certified-badge';
import { RunningBadge } from '@/components/ui/running-badge';
import { useRunnerLook } from '@/hooks/use-runner-look';
import { useIsRunning } from '@/hooks/use-running-now';

export function RunnerAvatar({ userId, ...avatar }: Omit<AvatarProps, 'frame'> & { userId: string | null | undefined }) {
  return <Avatar {...avatar} frame={useRunnerLook(userId)?.frame} />;
}

interface RunnerNameProps extends ThemedTextProps {
  userId: string | null | undefined;
  /** For the row of the name and the badges. `style` is for the text. */
  containerStyle?: StyleProp<ViewStyle>;
}

export function RunnerName({ userId, containerStyle, style, ...text }: RunnerNameProps) {
  const look = useRunnerLook(userId);
  const isRunning = useIsRunning(userId);
  return (
    <View style={[styles.row, containerStyle]}>
      <ThemedText numberOfLines={1} {...text} style={[styles.name, style]} />
      {look?.certified && <CertifiedBadge />}
      {isRunning && <RunningBadge />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  name: { flexShrink: 1 },
});
