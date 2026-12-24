import type { ImageSource } from 'expo-image';

/** The frame picture is this many times as wide as the photo inside it. Has to match scripts/build-avatar-frames.js. */
export const FRAME_SCALE = 1.5;

/** What the server calls a photo without a frame. */
export const NO_FRAME = 'none';

interface FrameArt {
  /** The animated picture. */
  loop: ImageSource;
  /** One moment of it, for lists and for people who turned motion off. */
  still: ImageSource;
}

/** By slug, as in the avatar_frames table. Names and prices come from there. */
export const AVATAR_FRAMES: Record<string, FrameArt | undefined> = {
  aurora: {
    loop: require('@/assets/images/avatar-frames/aurora.webp'),
    still: require('@/assets/images/avatar-frames/aurora-still.webp'),
  },
  conquest: {
    loop: require('@/assets/images/avatar-frames/conquest.webp'),
    still: require('@/assets/images/avatar-frames/conquest-still.webp'),
  },
  victory: {
    loop: require('@/assets/images/avatar-frames/victory.webp'),
    still: require('@/assets/images/avatar-frames/victory-still.webp'),
  },
  heartbeat: {
    loop: require('@/assets/images/avatar-frames/heartbeat.webp'),
    still: require('@/assets/images/avatar-frames/heartbeat-still.webp'),
  },
  wildfire: {
    loop: require('@/assets/images/avatar-frames/wildfire.webp'),
    still: require('@/assets/images/avatar-frames/wildfire-still.webp'),
  },
  frost: {
    loop: require('@/assets/images/avatar-frames/frost.webp'),
    still: require('@/assets/images/avatar-frames/frost-still.webp'),
  },
  thunder: {
    loop: require('@/assets/images/avatar-frames/thunder.webp'),
    still: require('@/assets/images/avatar-frames/thunder-still.webp'),
  },
  royal: {
    loop: require('@/assets/images/avatar-frames/royal.webp'),
    still: require('@/assets/images/avatar-frames/royal-still.webp'),
  },
};
