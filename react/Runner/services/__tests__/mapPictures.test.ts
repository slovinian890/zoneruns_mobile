import type * as MapPictures from '../mapPictures';

const mockFiles = new Set<string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  Directory: class {
    create() {}
  },
  File: class {
    uri: string;
    constructor(_folder: unknown, name: string) {
      this.uri = `file:///${name}`;
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    write() {
      mockFiles.add(this.uri);
    }
  },
}));

let pictures: typeof MapPictures;
beforeEach(() => {
  mockFiles.clear();
  jest.resetModules();
  pictures = require('../mapPictures');
});

type Drawing = Parameters<typeof MapPictures.getMapPicture>[0];
const drawing = (name: string) => ({ name }) as unknown as Drawing;

it('draws one picture at a time, in the order they were asked for', async () => {
  const first = pictures.getMapPicture(drawing('a'), 300, 200);
  const second = pictures.getMapPicture(drawing('b'), 300, 200);
  const firstJob = pictures.getCurrentJob()!;
  expect(firstJob.drawing).toEqual({ name: 'a' });
  pictures.finishJob(firstJob.key, 'AAAA');
  expect(await first).toBe(`file:///${firstJob.key}.jpg`);
  const secondJob = pictures.getCurrentJob()!;
  expect(secondJob.drawing).toEqual({ name: 'b' });
  pictures.finishJob(secondJob.key, 'BBBB');
  expect(await second).toBe(`file:///${secondJob.key}.jpg`);
  expect(pictures.getCurrentJob()).toBeNull();
});

it('draws the same run once, and again when its size changes', () => {
  const ask = (width: number) => pictures.getMapPicture(drawing('a'), width, 200);
  expect(ask(300)).toBe(ask(300));
  expect(ask(320)).not.toBe(ask(300));
});

it('uses a picture that is already on the phone', async () => {
  void pictures.getMapPicture(drawing('a'), 300, 200);
  const { key } = pictures.getCurrentJob()!;
  mockFiles.add(`file:///${key}.jpg`);
  jest.resetModules();
  const later = require('../mapPictures') as typeof MapPictures;
  expect(await later.getMapPicture(drawing('a'), 300, 200)).toBe(`file:///${key}.jpg`);
  expect(later.getCurrentJob()).toBeNull();
});

it('can be asked again when drawing failed', async () => {
  const failed = pictures.getMapPicture(drawing('a'), 300, 200);
  pictures.finishJob(pictures.getCurrentJob()!.key, null);
  expect(await failed).toBeNull();
  void pictures.getMapPicture(drawing('a'), 300, 200);
  expect(pictures.getCurrentJob()).not.toBeNull();
});
