/**
 * Pictures of run maps. Each one is drawn once, by the hidden page of
 * <MapPicturePainter/>, and then kept on the phone. One at a time: drawing a map
 * is heavy, and a feed asks for many.
 */
import { Directory, File, Paths } from 'expo-file-system';

import type { RunDrawing } from '@/components/feed/run-map-page';

export interface MapPictureJob {
  /** Says exactly what's in the picture, so a changed run gets a new one. */
  key: string;
  drawing: RunDrawing;
  width: number;
  height: number;
}

interface WaitingJob {
  job: MapPictureJob;
  finish: (uri: string | null) => void;
}

/** Raise it when the look of the maps changes, or old pictures stay. */
const LOOK_VERSION = 1;

let waiting: WaitingJob[] = [];
const asked = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();
const publish = (next: WaitingJob[]) => {
  waiting = next;
  listeners.forEach((listener) => listener());
};

export const getCurrentJob = (): MapPictureJob | null => waiting[0]?.job ?? null;

export function subscribeToJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function hash(text: string): string {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = (Math.imul(b, 33) + code) | 0;
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

const folder = () => new Directory(Paths.cache, 'run-maps');
const fileFor = (key: string) => new File(folder(), `${key}.jpg`);

/** Where the picture is on the phone. Null when it couldn't be drawn, for example without internet: ask again later. */
export function getMapPicture(drawing: RunDrawing, width: number, height: number): Promise<string | null> {
  const key = hash(JSON.stringify([LOOK_VERSION, width, height, drawing]));
  const known = asked.get(key);
  if (known) return known;

  const file = fileFor(key);
  const picture = file.exists
    ? Promise.resolve(file.uri)
    : new Promise<string | null>((finish) => publish([...waiting, { job: { key, drawing, width, height }, finish }]));
  asked.set(key, picture);
  return picture;
}

/** The painter is done with a job. */
export function finishJob(key: string, jpegBase64: string | null): void {
  const done = waiting.find(({ job }) => job.key === key);
  if (!done) return;
  let uri: string | null = null;
  try {
    if (jpegBase64) {
      folder().create({ intermediates: true, idempotent: true });
      const file = fileFor(key);
      file.write(jpegBase64, { encoding: 'base64' });
      uri = file.uri;
    }
  } catch (error) {
    console.warn('finishJob error:', (error as Error).message);
  }
  if (!uri) asked.delete(key);
  done.finish(uri);
  publish(waiting.filter((other) => other !== done));
}
