/** Turns the tiles from the server into what the map page draws. */
import type { MapMessage } from '@/components/map/map-page-view';
import { AuroraColors } from '@/constants/theme';
import type { HexCell } from '@/services/supabase';
import { isHexAlly, type LandId } from '@/services/territoryService';

export interface Viewer {
  userId: string | null;
  /** The group they run for now. */
  groupId: string | null;
}

/** Same for all tiles of one land. */
export const landKey = ({ userId, ownerGroupId }: LandId): string => ownerGroupId ?? userId;

/** A group's tiles wear the group's colour, everyone else's their own. */
export const tileColor = (tile: HexCell): string =>
  (tile.ownerGroupId ? tile.groupColor : tile.trailColor) || AuroraColors.textFaint;

export const isMine = (tile: LandId, viewer: Viewer): boolean =>
  isHexAlly(tile.userId, tile.ownerGroupId, viewer.userId, viewer.groupId);

/** One tile of every land on the map, in the order in which the page knows their owners. */
export function listLands(tiles: HexCell[]): HexCell[] {
  const lands = new Map<string, HexCell>();
  for (const tile of tiles) if (!lands.has(landKey(tile))) lands.set(landKey(tile), tile);
  return [...lands.values()];
}

/** `labels` are the names written on the land, by land key. */
export function toTilesMessage(tiles: HexCell[], viewer: Viewer, labels?: Map<string, string>): MapMessage {
  const lands = listLands(tiles);
  const places = new Map(lands.map((tile, i) => [landKey(tile), i]));
  return {
    type: 'tiles',
    owners: lands.map((tile) => ({
      colour: tileColor(tile),
      // A group's land shows the group, not what one member likes.
      skin: !tile.ownerGroupId && tile.hexSkin && tile.hexSkin !== 'solid' ? tile.hexSkin : null,
      mine: isMine(tile, viewer),
      group: !!tile.ownerGroupId,
      label: labels?.get(landKey(tile)) ?? null,
    })),
    tiles: tiles.map((tile) => [tile.hexCol, tile.hexRow, places.get(landKey(tile)), tile.level, tile.bountyTotal]),
  };
}
