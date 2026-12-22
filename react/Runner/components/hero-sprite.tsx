import { Image } from 'expo-image';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { getHeroSprite } from '@/constants/hero-sprites';
import { getHeroTraits } from '@/constants/hero-traits';

interface HeroSpriteProps {
  slug: string;
  tier: number;
  size?: number;
  /** Breathes softly, feet planted. Leave off for locked or preview tiles. */
  animated?: boolean;
  /** Shows only its shape, in a dim shade of its own colour. */
  locked?: boolean;
}

const breathe = {
  from: { transform: [{ scaleX: 1 }, { scaleY: 1 }] },
  to: { transform: [{ scaleX: 0.985 }, { scaleY: 1.045 }] },
};

/**
 * A hero as a small picture, for lists and cards. The big living version,
 * which can be touched, is HeroStage.
 */
export function HeroSprite({ slug, tier, size = 64, animated = false, locked = false }: HeroSpriteProps) {
  const reducedMotion = useReducedMotion();
  const source = getHeroSprite(slug, tier);
  if (!source) return null;

  return (
    <Animated.View
      style={[
        { width: size, height: size, transformOrigin: 'bottom' },
        animated && !reducedMotion && {
          animationName: breathe,
          // A different pace per hero, so a row of them never moves in step.
          animationDuration: `${1300 + (slug.length % 5) * 130}ms`,
          animationTimingFunction: 'ease-in-out',
          animationIterationCount: 'infinite',
          animationDirection: 'alternate',
        },
      ]}>
      <Image
        source={source}
        style={{ width: size, height: size, opacity: locked ? 0.42 : 1 }}
        contentFit="contain"
        contentPosition="bottom"
        tintColor={locked ? getHeroTraits(slug).accent : undefined}
      />
    </Animated.View>
  );
}
