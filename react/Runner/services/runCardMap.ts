/**
 * The map on the lock screen: real streets, the tiles the run crossed and its
 * route. This works out what goes where. Swift (LiveRunActivityModule) or an SVG
 * (components/run/lock-card.tsx) only fills and strokes the shapes, in order.
 */
import { AuroraColors } from '@/constants/theme';
import { getPiece, MAX_PIECE_ZOOM, type PieceId, type StreetKind, type StreetShape } from '@/services/streetTiles';
import { HEX_SIZE_M, hexCellKey, latLngToHexCell } from '@/services/territoryService';

export interface MapPoint {
  latitude: number;
  longitude: number;
}

export interface MapShape {
  /** #rrggbb */
  color: string;
  opacity: number;
  /** 0 fills the shape instead of drawing its outline. */
  lineWidth: number;
  /** Each line is x, y, x, y, … in points from the top left. */
  lines: number[][];
}

/** The same in LiveRunWidget.swift. */
export const CARD_MAP = { width: 150, height: 130 };

const EARTH_M = 2 * Math.PI * 6378137;
/** One piece of the map is this big at its own zoom. */
const PIECE_PT = 512;
/** Room around the run, for the start and the runner. */
const PADDING = 14;
/** A run that has just begun would otherwise fill the picture with one street. */
const MIN_SPAN_M = 420;
/** Smaller steps than this can't be seen on the picture. */
const MIN_STEP_PT = 0.6;
/** Tiles smaller than this only show as an area. */
const MIN_EDGE_PT = 5;

/** 0 to 1 over the whole world, y down. */
interface Spot {
  x: number;
  y: number;
}

const toSpot = ({ latitude, longitude }: MapPoint): Spot => ({
  x: longitude / 360 + 0.5,
  y: 0.5 - Math.log(Math.tan(Math.PI / 4 + (latitude * Math.PI) / 360)) / (2 * Math.PI),
});

export interface MapView {
  /** Points per world. */
  scale: number;
  left: number;
  top: number;
}

/** Fits the whole route. Only in steps, so the streets don't move with every update. */
export function fitRoute(route: MapPoint[], { width, height } = CARD_MAP): MapView {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const point of route) {
    const { x, y } = toSpot(point);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  // Metres on this map are stretched away from the equator.
  const minSpan = MIN_SPAN_M / Math.cos((route[0].latitude * Math.PI) / 180) / EARTH_M;
  const needed = Math.min((width - 2 * PADDING) / Math.max(maxX - minX, minSpan), (height - 2 * PADDING) / Math.max(maxY - minY, minSpan));
  const scale = 2 ** (Math.floor(Math.log2(needed) * 4) / 4);
  // A twentieth of the picture at a time, for the same reason.
  const snap = (middle: number, size: number) => Math.round((middle * scale - size / 2) / (size / 20)) * (size / 20);
  return { scale, left: snap((minX + maxX) / 2, width), top: snap((minY + maxY) / 2, height) };
}

/** The pieces of the map under the picture. */
export function piecesFor({ scale, left, top }: MapView, { width, height } = CARD_MAP): PieceId[] {
  const zoom = Math.max(0, Math.min(MAX_PIECE_ZOOM, Math.round(Math.log2(scale / PIECE_PT) + 0.5)));
  const size = scale / 2 ** zoom;
  const pieces: PieceId[] = [];
  for (let x = Math.floor(left / size); x * size < left + width; x++) {
    for (let y = Math.floor(top / size); y * size < top + height; y++) pieces.push({ zoom, x, y });
  }
  return pieces;
}

/** Moves a line onto the picture. Null when all of it is outside. */
function place(line: number[], size: number, dx: number, dy: number, { width, height } = CARD_MAP): number[] | null {
  const placed: number[] = [];
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < line.length; i += 2) {
    const x = Math.round((line[i] * size + dx) * 10) / 10;
    const y = Math.round((line[i + 1] * size + dy) * 10) / 10;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    const isLast = i === line.length - 2;
    const end = placed.length;
    if (end === 0 || isLast || Math.hypot(x - placed[end - 2], y - placed[end - 1]) >= MIN_STEP_PT) placed.push(x, y);
  }
  return maxX < 0 || maxY < 0 || minX > width || minY > height ? null : placed;
}

/** From the bottom up. The colors are those of the maps in the app (components/map/map-page.ts), a little brighter for a small picture. */
const STREET_LOOK: { kind: StreetKind; color: string; width: number }[] = [
  { kind: 'park', color: '#1F2E26', width: 0 },
  { kind: 'water', color: '#21404F', width: 0 },
  { kind: 'stream', color: '#21404F', width: 1 },
  { kind: 'rail', color: '#2C3235', width: 0.8 },
  { kind: 'path', color: '#363C41', width: 0.6 },
  { kind: 'street', color: '#474F55', width: 1 },
  { kind: 'road', color: '#69737B', width: 1.8 },
];

export interface LoadedPiece {
  id: PieceId;
  shapes: StreetShape[];
}

function drawStreets(pieces: LoadedPiece[], view: MapView): MapShape[] {
  // Paths would cover everything once a whole city is in the picture.
  const isFar = pieces.length > 0 && pieces[0].id.zoom < MAX_PIECE_ZOOM;
  return STREET_LOOK.filter(({ kind }) => !(isFar && kind === 'path'))
    .map(({ kind, color, width }) => ({
      color,
      opacity: 1,
      lineWidth: isFar && kind === 'street' ? 0.6 : width,
      lines: pieces.flatMap(({ id, shapes }) => {
        const size = view.scale / 2 ** id.zoom;
        return shapes
          .filter((shape) => shape.kind === kind && shape.isArea === (width === 0))
          .flatMap(({ lines }) => lines.map((line) => place(line, size, id.x * size - view.left, id.y * size - view.top)))
          .filter((line) => line !== null);
      }),
    }))
    .filter(({ lines }) => lines.length > 0);
}

function drawTiles(crossed: Iterable<string>, color: string, view: MapView): MapShape[] {
  const size = (HEX_SIZE_M / EARTH_M) * view.scale;
  // A little smaller than the tile, so there's a gap between two of them.
  const radius = size > MIN_EDGE_PT ? size * 0.94 : size;
  const lines = [...crossed].map((key) => {
    const [col, row] = key.split(',').map(Number);
    const x = view.scale / 2 + col * 1.5 * size - view.left;
    const y = view.scale / 2 - Math.sqrt(3) * (col / 2 + row) * size - view.top;
    return [0, 1, 2, 3, 4, 5, 0].flatMap((corner) => [
      Math.round((x + radius * Math.cos((corner * Math.PI) / 3)) * 10) / 10,
      Math.round((y + radius * Math.sin((corner * Math.PI) / 3)) * 10) / 10,
    ]);
  });
  return [
    { color, opacity: 0.42, lineWidth: 0, lines },
    ...(size > MIN_EDGE_PT ? [{ color, opacity: 0.9, lineWidth: 0.8, lines }] : []),
  ];
}

const dot = (x: number, y: number, radius: number): number[][] => [
  Array.from({ length: 17 }, (_, i) => (i * Math.PI) / 8).flatMap((angle) => [x + radius * Math.cos(angle), y + radius * Math.sin(angle)]),
];

function drawRoute(route: MapPoint[], color: string, view: MapView): MapShape[] {
  const line = place(route.flatMap((point) => [toSpot(point).x, toSpot(point).y]), view.scale, -view.left, -view.top);
  if (!line) return [];
  const [startX, startY] = line;
  const [endX, endY] = line.slice(-2);
  const shape = (color: string, lineWidth: number, lines: number[][], opacity = 1): MapShape => ({ color, opacity, lineWidth, lines });
  return [
    // From far away the tiles are hidden under the route, and only this shows their color.
    shape(color, 7.5, [line], 0.75),
    shape('#FFFFFF', 3, [line]),
    shape('#FFFFFF', 0, dot(startX, startY, 4.5)),
    shape('#0F0F0F', 0, dot(startX, startY, 2.5)),
    shape('#0F0F0F', 0, dot(endX, endY, 6.5), 0.55),
    shape('#FFFFFF', 0, dot(endX, endY, 5)),
  ];
}

export interface CardMapInput {
  route: MapPoint[];
  /** "col,row" of the tiles the run crossed. */
  crossed: Iterable<string>;
  /** The runner's tile color, #rrggbb. */
  color: string;
}

export function drawCardMap({ route, crossed, color }: CardMapInput, pieces: LoadedPiece[], view: MapView): MapShape[] {
  return [...drawStreets(pieces, view), ...drawTiles(crossed, color, view), ...drawRoute(route, color, view)];
}

export interface CardMap {
  ground: string;
  shapes: MapShape[];
  /** False when some streets couldn't be loaded. */
  isComplete: boolean;
}

/** Null before the first GPS point. Without internet there are no streets, only the run. */
export async function makeCardMap(input: CardMapInput): Promise<CardMap | null> {
  if (input.route.length === 0) return null;
  const view = fitRoute(input.route);
  const ids = piecesFor(view);
  const loaded = await Promise.all(ids.map((id) => getPiece(id).then((shapes) => ({ id, shapes })).catch(() => null)));
  const pieces = loaded.filter((piece) => piece !== null);
  return { ground: AuroraColors.mapGround, shapes: drawCardMap(input, pieces, view), isComplete: pieces.length === ids.length };
}

/** The tiles under a finished route. Its points can be far apart, so those in between count too. */
export function crossedTiles(route: MapPoint[]): string[] {
  const steps = 10;
  const crossed = new Set<string>();
  route.forEach((to, i) => {
    const from = route[Math.max(0, i - 1)];
    for (let step = 1; step <= steps; step++) {
      const part = step / steps;
      const latitude = from.latitude + (to.latitude - from.latitude) * part;
      const longitude = from.longitude + (to.longitude - from.longitude) * part;
      crossed.add(hexCellKey(latLngToHexCell(latitude, longitude)));
    }
  });
  return [...crossed];
}
