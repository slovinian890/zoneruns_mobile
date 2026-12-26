/**
 * Streets, water and parks from OpenFreeMap, the same map data as the maps in the
 * app. Those are drawn by a web page, and a locked iPhone draws no web pages. This
 * reads the data itself, for the map on the lock screen (services/runCardMap.ts).
 *
 * The data comes in square pieces ("vector tiles"). Here they are called map
 * pieces, because a tile in this app is a hexagon.
 */
const SOURCE_URL = 'https://tiles.openfreemap.org/planet';
const TIMEOUT_MS = 10_000;
/** A run rarely needs more than four at a time. */
const MAX_KEPT = 16;

/** Beyond this the source has no more detail. */
export const MAX_PIECE_ZOOM = 14;

export type StreetKind = 'water' | 'stream' | 'park' | 'rail' | 'path' | 'street' | 'road';

export interface StreetShape {
  kind: StreetKind;
  isArea: boolean;
  /** Each line is x, y, x, y, … where 0 to 1 is the width of the piece. */
  lines: number[][];
}

export interface PieceId {
  zoom: number;
  x: number;
  y: number;
}

// ── Reading the format (protocol buffers, see github.com/mapbox/vector-tile-spec) ──

class Reader {
  position = 0;
  constructor(private bytes: Uint8Array) {}

  get isDone() {
    return this.position >= this.bytes.length;
  }

  number(): number {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (this.isDone) throw new Error('Map piece is cut off');
      const byte = this.bytes[this.position++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
      scale *= 128;
    }
  }

  block(): Uint8Array {
    const length = this.number();
    const block = this.bytes.subarray(this.position, this.position + length);
    this.position += length;
    return block;
  }

  skip(wireType: number): void {
    if (wireType === 0) this.number();
    else if (wireType === 1) this.position += 8;
    else if (wireType === 2) this.block();
    else if (wireType === 5) this.position += 4;
    else throw new Error('Unknown map piece');
  }
}

/** Calls `read` for every field. It returns false for the ones it doesn't want. */
function readFields(bytes: Uint8Array, read: (field: number, reader: Reader) => boolean): void {
  const reader = new Reader(bytes);
  while (!reader.isDone) {
    const key = reader.number();
    if (!read(key >>> 3, reader)) reader.skip(key & 7);
  }
}

function readNumbers(bytes: Uint8Array): number[] {
  const reader = new Reader(bytes);
  const numbers: number[] = [];
  while (!reader.isDone) numbers.push(reader.number());
  return numbers;
}

function toText(bytes: Uint8Array): string {
  let text = '';
  // Only compared with plain English words, so other letters may come out wrong.
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

const unzigzag = (value: number) => (value % 2 === 0 ? value / 2 : -(value + 1) / 2);

function readLines(commands: number[], extent: number, isArea: boolean): number[][] {
  const lines: number[][] = [];
  let line: number[] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < commands.length; ) {
    const command = commands[i] & 7;
    const count = commands[i++] >>> 3;
    if (command === 7) {
      if (isArea && line.length >= 2) line.push(line[0], line[1]);
      continue;
    }
    for (let n = 0; n < count; n++) {
      x += unzigzag(commands[i++]);
      y += unzigzag(commands[i++]);
      if (command === 1) {
        line = [];
        lines.push(line);
      }
      line.push(x / extent, y / extent);
    }
  }
  return lines.filter(({ length }) => length >= 4);
}

const LINE = 2;
const AREA = 3;
const ROADS = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'];

/** What a thing on the map is drawn as, or null to leave it out. */
function kindOf(layer: string, shape: number, about: Record<string, string>): StreetKind | null {
  if (about.brunnel === 'tunnel') return null;
  if (shape === AREA) {
    if (layer === 'water') return 'water';
    if (layer === 'park') return 'park';
    if (layer === 'landcover' && about.class === 'wood') return 'park';
    if (layer === 'landuse' && about.class === 'cemetery') return 'park';
    return null;
  }
  if (shape !== LINE) return null;
  if (layer === 'waterway') return 'stream';
  if (layer !== 'transportation') return null;
  if (ROADS.includes(about.class)) return 'road';
  if (['minor', 'service'].includes(about.class)) return 'street';
  if (['path', 'track', 'pedestrian'].includes(about.class)) return 'path';
  return about.class === 'rail' ? 'rail' : null;
}

const LAYERS = ['water', 'waterway', 'park', 'landcover', 'landuse', 'transportation'];

export function readPiece(bytes: Uint8Array): StreetShape[] {
  const shapes: StreetShape[] = [];
  readFields(bytes, (field, piece) => {
    if (field !== 3) return false;
    let name = '';
    let extent = 4096;
    const features: Uint8Array[] = [];
    const keys: string[] = [];
    const values: string[] = [];
    readFields(piece.block(), (part, layer) => {
      if (part === 1) name = toText(layer.block());
      else if (part === 2) features.push(layer.block());
      else if (part === 3) keys.push(toText(layer.block()));
      else if (part === 4) {
        let value = '';
        readFields(layer.block(), (type, reader) => {
          if (type !== 1) return false;
          value = toText(reader.block());
          return true;
        });
        values.push(value);
      } else if (part === 5) extent = layer.number();
      else return false;
      return true;
    });
    if (!LAYERS.includes(name)) return true;

    for (const feature of features) {
      let shape = 0;
      let tags: number[] = [];
      let commands = new Uint8Array(0);
      readFields(feature, (part, reader) => {
        if (part === 2) tags = readNumbers(reader.block());
        else if (part === 3) shape = reader.number();
        else if (part === 4) commands = new Uint8Array(reader.block());
        else return false;
        return true;
      });
      const about: Record<string, string> = {};
      for (let i = 0; i + 1 < tags.length; i += 2) about[keys[tags[i]]] = values[tags[i + 1]];
      const kind = kindOf(name, shape, about);
      if (kind) shapes.push({ kind, isArea: shape === AREA, lines: readLines(readNumbers(commands), extent, shape === AREA) });
    }
    return true;
  });
  return shapes;
}

// ── Loading ──

async function download(url: string): Promise<Response> {
  const giveUp = new AbortController();
  const timer = setTimeout(() => giveUp.abort(), TIMEOUT_MS);
  try {
    const answer = await fetch(url, { signal: giveUp.signal });
    if (!answer.ok) throw new Error(`Map answered ${answer.status}`);
    return answer;
  } finally {
    clearTimeout(timer);
  }
}

/** The address changes every week, with fresh map data. */
let address: Promise<string> | null = null;
const pieces = new Map<string, Promise<StreetShape[]>>();

function getAddress(): Promise<string> {
  address ??= download(SOURCE_URL)
    .then((answer) => answer.json())
    .then(({ tiles }) => tiles[0]);
  address.catch(() => {
    address = null;
  });
  return address;
}

/** Rejects without internet. A piece that was loaded before is still there then. */
export function getPiece({ zoom, x, y }: PieceId): Promise<StreetShape[]> {
  const key = `${zoom}/${x}/${y}`;
  const known = pieces.get(key);
  // Back at the end of the line, because the first in it goes first.
  pieces.delete(key);
  const piece =
    known ??
    getAddress()
      .then((url) => download(url.replace('{z}', `${zoom}`).replace('{x}', `${x}`).replace('{y}', `${y}`)))
      .then((answer) => answer.arrayBuffer())
      .then((bytes) => readPiece(new Uint8Array(bytes)));
  pieces.set(key, piece);
  if (!known) {
    piece.catch(() => {
      if (pieces.get(key) === piece) pieces.delete(key);
    });
  }
  if (pieces.size > MAX_KEPT) pieces.delete(pieces.keys().next().value!);
  return piece;
}
