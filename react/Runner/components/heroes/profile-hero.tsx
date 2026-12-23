import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { useIsFocused } from '@react-navigation/native';

import { HeroStage, type HeroStageHandle } from '@/components/heroes/hero-stage';
import { RARITY_COLORS } from '@/services/heroesService';
import type { MyHero } from '@/services/supabase';
import { AuroraColors } from '@/constants/theme';

export const PROFILE_HERO_SIZE = 190;
/** Reaches past the top of the screen on every phone, so the hero drops in from there. */
const BLEED = { top: 90, sides: 30 };

export interface ProfileHeroHandle {
  /** Leaps out of the frame. Call it as the heroes screen opens. */
  leave: () => void;
  setPressed: (isPressed: boolean) => void;
}

interface ProfileHeroProps {
  hero: Pick<MyHero, 'slug' | 'tier' | 'rarity'>;
  /** Pass false when it's scrolled out of view, to stop drawing it. */
  active?: boolean;
  ref?: Ref<ProfileHeroHandle>;
}

/**
 * The runner's active hero, alive on its hex at the top of their profile. On
 * its way to the heroes screen it leaps out of the frame, and it drops back in
 * once that screen closes. Only a picture: the touch target is the caller's.
 */
export function ProfileHero({ hero, active = true, ref }: ProfileHeroProps) {
  const stage = useRef<HeroStageHandle>(null);
  const hasLeft = useRef(false);
  const isFocused = useIsFocused();

  useImperativeHandle(ref, () => ({
    leave: () => {
      hasLeft.current = true;
      stage.current?.leave();
    },
    setPressed: (isPressed) => stage.current?.setPressed(isPressed),
  }), []);

  useEffect(() => {
    if (!isFocused || !hasLeft.current) return;
    hasLeft.current = false;
    stage.current?.enter();
  }, [isFocused]);

  return (
    <HeroStage
      ref={stage}
      slug={hero.slug}
      tier={hero.tier ?? 1}
      width={PROFILE_HERO_SIZE}
      height={PROFILE_HERO_SIZE}
      bleed={BLEED}
      rarityColor={RARITY_COLORS[hero.rarity] ?? AuroraColors.textMuted}
      active={isFocused && active}
    />
  );
}
