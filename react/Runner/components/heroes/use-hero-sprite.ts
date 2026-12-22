import { useEffect, useRef, useState } from 'react';
import { loadData, Skia, type DataSourceParam, type SkImage } from '@shopify/react-native-skia';

import { getHeroFrame, getHeroSprite, HERO_TIER_COUNT, type HeroFrame } from '@/constants/hero-sprites';

export interface LoadedHero extends HeroFrame {
  slug: string;
  tier: number;
  image: SkImage;
}

const KEEP_IN_MEMORY = 12;
const cache = new Map<string, Promise<SkImage | null>>();

function loadImage(slug: string, tier: number): Promise<SkImage | null> {
  const key = `${slug}/${tier}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const decode = Skia.Image.MakeImageFromEncoded.bind(Skia.Image);
  const loading = loadData(getHeroSprite(slug, tier) as DataSourceParam, decode).catch((error) => {
    console.warn(`Could not load hero sprite ${key}:`, error);
    cache.delete(key);
    return null;
  });
  cache.set(key, loading);
  if (cache.size > KEEP_IN_MEMORY) cache.delete(cache.keys().next().value!);
  return loading;
}

/**
 * The sprite to draw right now. It keeps returning the previous one until the
 * next has loaded, so the stage is never empty, and `onArrive` fires at the
 * moment of the swap so it can be covered by an animation.
 */
export function useHeroSprite(slug: string, tier: number, onArrive: (isSameHero: boolean) => void): LoadedHero | null {
  const [hero, setHero] = useState<LoadedHero | null>(null);
  const shownSlug = useRef<string | null>(null);
  const onArriveRef = useRef(onArrive);
  useEffect(() => {
    onArriveRef.current = onArrive;
  }, [onArrive]);

  useEffect(() => {
    let isCurrent = true;
    const frame = getHeroFrame(slug, tier);
    if (!frame) return;
    loadImage(slug, tier).then((image) => {
      if (!isCurrent || !image) return;
      onArriveRef.current(shownSlug.current === slug);
      shownSlug.current = slug;
      setHero({ slug, tier, image, ...frame });
      // Levelling up is the next likely step, so have it ready.
      if (tier < HERO_TIER_COUNT) void loadImage(slug, tier + 1);
    });
    return () => {
      isCurrent = false;
    };
  }, [slug, tier]);

  return hero;
}
