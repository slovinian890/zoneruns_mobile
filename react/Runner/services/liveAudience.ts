/** Who may watch a run live on the map. Friends are people you follow who follow you back. */
export const LIVE_AUDIENCES = ['off', 'friends', 'everyone'] as const;
export type LiveAudience = (typeof LIVE_AUDIENCES)[number];
