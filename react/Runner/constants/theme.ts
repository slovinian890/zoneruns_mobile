/**
 * Ghost Design System — the UI chrome itself (buttons, tabs, borders, icons,
 * links) is neutral black/white/gray, the way the reference app's actual
 * interface is: bold white text on near-black, nothing tinted. The soft
 * iridescent pastel spectrum (Dusk → Blush → Peach → Lime → Mint → Sky)
 * never fills ordinary controls — it only shows up as atmosphere: the
 * blurred ambient background, the one hero action button's sheen, the
 * profile ring, and the territory map's "this hex is mine" color. Confining
 * it to those few spots is what keeps it reading as a deliberate accent
 * instead of "a blue app" — spend it like the reference spends it on its
 * ghost glyph: softly, on one or two things, never as a flat brand fill.
 * Every token below keeps its old name so nothing downstream has to change,
 * only what it resolves to.
 * Built dark-first: the app always renders this palette regardless of the
 * device's system theme. Every color in the app should come from this file —
 * nothing outside it should hold a literal hex/rgb value.
 */

import { Platform } from 'react-native';

export const AuroraColors = {
  // ── Base layers ──
  // bg: the deepest layer, painted once by <AmbientBackground/> behind the
  // whole app. bgElevated: sheets, modals, anything that should read as
  // "above" the ambient background rather than part of it.
  bg: '#0F0F0F',
  bgElevated: '#1A1A1D',
  mapBase: '#0C0C0E',
  // The ground under the streets of the dark map (components/map/map-page.ts).
  mapGround: '#1A1D20',

  // ── Surfaces ──
  // surface: translucent glass (pair with expo-blur) for GlassCard. Neutral
  // white glass over a neutral black base, not a brand-tinted one — the
  // color comes from what drifts behind it, not from the glass itself.
  // surfaceStrong: same idea but for persistent chrome (header bar, tab bar)
  // that needs to stay legible over the busy ambient photo, not just content
  // cards — noticeably less see-through than `surface`.
  // surfaceSolid: an opaque fallback for places blur isn't worth the cost.
  surface: 'rgba(255, 255, 255, 0.1)',
  surfaceStrong: 'rgba(255, 255, 255, 0.18)',
  // headerTint: dark, so grey text on it stays readable (at least 4.5 to 1) over any background.
  headerTint: 'rgba(18, 18, 21, 0.82)',
  surfaceSolid: '#1E1E22',
  // chrome: the tab bar and everything that floats over a map. Solid, so its
  // writing stays readable whatever is behind it. chromeRaised: on top of it.
  chrome: '#1C1D21',
  chromeRaised: '#3A3B40',
  border: 'rgba(255, 255, 255, 0.12)',
  highlight: 'rgba(255, 255, 255, 0.09)', // 1px top edge on glass cards
  scrim: 'rgba(0, 0, 0, 0.85)', // full-screen modal backdrop

  // ── Brand ──
  // Ghost white, not a hue — ordinary buttons, the selected tab, borders and
  // icons stay neutral so the spectrum reads as a rare accent rather than a
  // wash over everything. Territory's "mine" color is its own token below,
  // not this one — map hexes need real color-coding, generic UI chrome doesn't.
  primary: '#F2F2F4',
  primaryPressed: '#C7C7CC',
  // Spent in exactly one place: a press-triggered spark, never a resting
  // fill. Lime — the one warm-bright note against the cooler resting palette.
  neon: '#F4E97A',
  // Soft tinted-primary fill for icon badges/rings (EmptyState, achievements) —
  // primary at low opacity, named so it isn't re-derived as a one-off rgba() string.
  primarySoft: 'rgba(242, 242, 244, 0.12)',
  // Text/icons on a primary- or accent-filled surface need a dark foreground
  // to stay readable now that primary itself is near-white.
  onPrimary: '#0F0F0F',

  // ── Accents ──
  accentAmber: '#F7C48A', // Peach
  accentTerracotta: '#E0716E', // Blush, deepened — gradient-to for danger fills
  accentForest: '#4B527C', // Dusk — the one deep/cool shadow note in the spectrum

  // ── Text ──
  // Near-white, not warm-tinted — "Ghost" — easy to read for more than a
  // glance against the neutral black base.
  text: '#F5F5F7',
  textMuted: '#A3A3AA',
  textFaint: '#68686F',

  // ── Status ──
  success: '#7BDFC2', // Mint shifted toward green, distinct from brand Mint
  warning: '#F7C48A', // Peach
  danger: '#FF9F9E', // Blush

  // ── Territory zone states (the Compete map) ──
  // Mint lives here, not in `primary` — the map is the one place generic UI
  // chrome doesn't apply, since "whose hex is this" has to read as color.
  zoneMine: '#6FD6E3',
  zoneRival: '#FF9F9E',
  zoneContested: '#F7C48A',
  zoneNeutral: '#1A1A1E',

  transparent: 'transparent',

  // ── Legacy aliases ──
  // Older screens were written against these names; repointed to the closest
  // new-palette equivalent so nothing breaks while the whole app reads from
  // the same tokens above. Prefer the names above in new code.
  background: '#0F0F0F', // == bg
  accent: '#F7C48A', // == accentAmber
  textSecondary: '#A3A3AA', // == textMuted
  forestGreen: '#4B527C', // == accentForest
  leafGreen: '#6FD6E3', // == zoneMine (Mint) — kept a spectrum hue, not primary
};

const auroraTheme = {
  text: AuroraColors.text,
  textSecondary: AuroraColors.textMuted,
  // Not textFaint: usernames, dates and notes use this, and that grey is too dark to read.
  textMuted: AuroraColors.textMuted,
  textFaint: AuroraColors.textFaint,
  background: AuroraColors.bg,
  backgroundSecondary: AuroraColors.bgElevated,
  bg: AuroraColors.bg,
  bgElevated: AuroraColors.bgElevated,
  surface: AuroraColors.surface,
  surfaceSolid: AuroraColors.surfaceSolid,
  scrim: AuroraColors.scrim,
  highlight: AuroraColors.highlight,
  tint: AuroraColors.primary,
  icon: AuroraColors.textMuted,
  tabIconDefault: AuroraColors.textFaint,
  tabIconSelected: AuroraColors.primary,
  border: AuroraColors.border,
  card: AuroraColors.surfaceSolid,
  // Accent colors
  primary: AuroraColors.primary,
  primaryPressed: AuroraColors.primaryPressed,
  onPrimary: AuroraColors.onPrimary,
  secondary: AuroraColors.accentAmber,
  accent: AuroraColors.accentAmber,
  success: AuroraColors.success,
  warning: AuroraColors.warning,
  danger: AuroraColors.danger,
  // Running-specific
  running: AuroraColors.primary,
  runningSecondary: AuroraColors.textMuted,
  runningAccent: AuroraColors.accentAmber,
};

export const Colors = {
  light: auroraTheme,
  dark: auroraTheme,
};

/**
 * Typography System
 * Headline: Neue Haas Grotesk Display (fallback to SF Pro Display)
 * Body: SF Pro Text
 * Android has no name here on purpose: naming its own font ('sans-serif')
 * makes it draw semi-bold text as regular.
 */
export const Typography = {
  // Headline family (for H1, H2, titles)
  headline: Platform.select({
    ios: 'SF Pro Display',
    android: undefined,
    web: "'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif",
    default: 'sans-serif',
  }),
  // Body family (for paragraphs, labels, UI text)
  body: Platform.select({
    ios: 'SF Pro Text',
    android: undefined,
    web: "'SF Pro Text', -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
    default: 'sans-serif',
  }),
};

/**
 * Font Sizes - H1 never exceeds 36px to stay calm
 */
export const FontSizes = {
  h1: 32,
  h2: 24,
  h3: 20,
  body: 16,
  bodySmall: 14,
  caption: 12,
};

/**
 * Line Heights - Consistent vertical rhythm (1.2 for headlines, 1.4 for body)
 */
export const LineHeights = {
  headline: 1.2,
  body: 1.4,
};

/**
 * Spacing System - 10pt modular grid (European design influence)
 */
export const Spacing = {
  xs: 5,
  sm: 10,
  md: 20,
  lg: 30,
  xl: 40,
  xxl: 60,
  xxxl: 80,
};

/**
 * Border Radius - Strict cards with 12px corner radius
 */
export const BorderRadius = {
  card: 12,
  small: 8,
  large: 16,
  full: 9999,
};

/**
 * Animation Timings - Slow, smooth fades (200–300ms)
 */
export const Animation = {
  duration: {
    fast: 200,
    normal: 250,
    slow: 300,
  },
  easing: 'ease-in-out',
};

/**
 * Elevation - cross-platform shadow tokens (iOS shadow* + Android elevation).
 * `glowPrimary` is for the one or two primary-action surfaces per screen — a
 * colored glow, not a generic drop shadow, so it doesn't turn into visual
 * noise if overused.
 */
export const Shadows = {
  card: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 10,
    elevation: 4,
  },
  floating: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  glowPrimary: {
    shadowColor: AuroraColors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 8,
  },
  glowDanger: {
    shadowColor: AuroraColors.danger,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.26,
    shadowRadius: 14,
    elevation: 8,
  },
};

/**
 * Soft Gradient Rings - Signature visual element
 * For profile photos and stats, referencing breath and controlled pacing
 */
export const GradientRings = {
  colors: [
    AuroraColors.zoneMine, // Mint
    AuroraColors.accentTerracotta + 'CC', // Blush, ~80% opacity
    AuroraColors.accentAmber + '80', // Peach, 50% opacity
    AuroraColors.surfaceSolid + '40', // 25% opacity
  ],
  breathing: {
    duration: 3000,
    scaleFrom: 1,
    scaleTo: 1.15,
  },
};

// Legacy font export for compatibility
export const Fonts = Platform.select({
  ios: {
    sans: Typography.body,
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: Typography.body,
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
