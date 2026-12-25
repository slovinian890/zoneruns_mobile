import { Text } from 'react-native';
import { withTiming } from 'react-native-reanimated';

import { getIconMove } from '@/components/ui/icon-moves';
import { createTapSignal, frameAt, IconTap } from '@/components/ui/icon-tap';
import { Pressable } from '@/components/ui/pressable';

const { act, create } = jest.requireActual('react-test-renderer');

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'AnimatedView' },
  Easing: { linear: (t: number) => t },
  useSharedValue: () => ({ get: () => 0, set: () => {} }),
  useAnimatedStyle: () => ({}),
  withTiming: jest.fn(),
}));

const ICONS = [
  'house.fill', 'person.fill', 'gearshape.fill', 'chevron.left', 'chevron.right', 'xmark', 'plus', 'ellipsis',
  'magnifyingglass', 'paperplane.fill', 'figure.run', 'flame.fill', 'heart', 'heart.fill', 'bubble.left',
  'newspaper.fill', 'trash', 'lock.fill', 'eye.fill', 'trophy.fill', 'crown.fill', 'coins.fill', 'arrow.clockwise',
  'bounty.fill', 'location.fill', 'hexagon.fill', 'bell.fill', 'sun.max.fill', 'an icon without a move',
];
/** Angles these icons look the same at, so stopping there looks like standing still. */
const SAME_LOOK_EVERY: Record<string, number> = { 'hexagon.fill': 60, 'gearshape.fill': 90, 'sun.max.fill': 90, xmark: 90, plus: 90, 'bounty.fill': 90 };

/** React Native's own Pressable, inside ours. */
const nativeButton = (tree: any, index: number) => tree.root.findAllByType(Pressable)[index].children[0];

describe('icon moves', () => {
  it.each(ICONS)('%s starts and ends at rest', (name) => {
    const move = getIconMove(name);
    for (const end of [0, 1]) {
      expect(frameAt(move.x, end, 0)).toBe(0);
      expect(frameAt(move.y, end, 0)).toBe(0);
      expect(frameAt(move.rotate, end, 0) % (SAME_LOOK_EVERY[name] ?? 360)).toBe(0);
      for (const frames of [move.scale, move.scaleX, move.scaleY]) expect(frameAt(frames, end, 1)).toBe(1);
    }
  });

  it('passes through every keyframe', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map((p) => frameAt([0, 8, -4, 2, 0], p, 0))).toEqual([0, 8, -4, 2, 0]);
  });
});

describe('tapping', () => {
  it('reaches every icon that is listening, and none that has gone', () => {
    const taps = createTapSignal();
    const [stays, leaves] = [jest.fn(), jest.fn()];
    taps.subscribe(stays);
    taps.subscribe(leaves)();
    taps.send();
    expect(stays).toHaveBeenCalledTimes(1);
    expect(leaves).not.toHaveBeenCalled();
  });

  it('moves the icons in the tapped button only, and still calls onPress', () => {
    const onPress = jest.fn();
    let tree: any;
    act(() => {
      tree = create(
        <>
          <IconTap name="plus" size={24}><Text>loose</Text></IconTap>
          <Pressable onPress={jest.fn()}><IconTap name="xmark" size={24}><Text>other</Text></IconTap></Pressable>
          <Pressable onPress={onPress}><IconTap name="bell.fill" size={24}><Text>bell</Text></IconTap></Pressable>
        </>,
      );
    });
    expect(tree.root.findAllByType('AnimatedView')).toHaveLength(2);

    act(() => nativeButton(tree, 1).props.onPress({}));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(withTiming).toHaveBeenCalledTimes(1);
    expect(withTiming).toHaveBeenCalledWith(1, expect.objectContaining({ duration: getIconMove('bell.fill').duration }));
  });

  it('leaves a Pressable without onPress alone, and passes on whether it is pressed', () => {
    let tree: any;
    act(() => {
      tree = create(<Pressable>{({ pressed }) => <Text>{pressed ? 'down' : 'up'}</Text>}</Pressable>);
    });
    expect(nativeButton(tree, 0).props.onPress).toBeUndefined();
    expect(tree.root.findByType(Text).props.children).toBe('up');
  });
});
