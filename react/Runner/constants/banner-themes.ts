import { AuroraColors } from '@/constants/theme';

/**
 * Colours behind the tiles on a profile banner, top to bottom. Names, prices
 * and who owns which come from the database (public.banner_themes). 'plain' and
 * any theme this version of the app doesn't know yet have no colours.
 */
export const BANNER_THEME_COLORS: Partial<Record<string, [top: string, bottom: string]>> = {
  dawn: [AuroraColors.accentForest, AuroraColors.danger],
  sunset: [AuroraColors.danger, AuroraColors.neon],
  night: [AuroraColors.zoneMine, AuroraColors.accentForest],
};
