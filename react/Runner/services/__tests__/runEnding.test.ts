/** What the lock screen is told in every moment of a run. */
import { addStopRunActionListener, showLiveRunNotification, showRunEnding, type LiveRunStats } from '../liveRunNotificationService';

const mockShow = jest.fn();
const mockSaving = jest.fn();
const mockFinish = jest.fn();
let mockMap: string | null = 'map-1.jpg';
jest.mock('../liveRunActivity', () => {
  const buttons: Record<string, () => void> = {};
  return {
    buttons,
    showRunCard: (...args: unknown[]) => mockShow(...args),
    showRunCardSaving: (...args: unknown[]) => mockSaving(...args),
    finishRunCard: (...args: unknown[]) => mockFinish(...args),
    getRunCardMap: () => mockMap,
    onRunCardButton: (button: string, listener: () => void) => { buttons[button] = listener; },
  };
});

const stats = (more: Partial<LiveRunStats> = {}): LiveRunStats => ({
  distanceLabel: '3.42', durationLabel: '17:46', paceLabel: '5:12', hexCount: 14, durationSeconds: 1066, startedAtMs: 0,
  hint: '1.3 km back to your start', isLoopClosed: false, progress: 10, isOffline: false, isPausedByRunner: false,
  tileColors: ['#4FC3F7'], map: null, ...more,
});
const map = { route: [{ latitude: 46, longitude: 14 }], crossed: new Set<string>(), color: '#4FC3F7' };
const shown = async (more?: Partial<LiveRunStats>, paused = false) => {
  await showLiveRunNotification(stats(more), { paused });
  return mockShow.mock.calls.at(-1)[0];
};

beforeEach(() => {
  jest.clearAllMocks();
  mockMap = 'map-1.jpg';
});

it('can only be ended from the card once the runner paused it', async () => {
  expect(await shown()).toMatchObject({ canEnd: false, hint: '1.3 km back to your start', isMap: false });
  expect(await shown({ isPausedByRunner: true }, true)).toMatchObject({ canEnd: true, hint: 'Paused. Resume or end your run' });
  expect(await shown({ isOffline: true }, true)).toMatchObject({ canEnd: false, hint: 'No internet. Your run waits for it' });
  const stop = jest.fn();
  addStopRunActionListener(stop);
  jest.requireMock('../liveRunActivity').buttons.onStop();
  expect(stop).toHaveBeenCalledTimes(1);
});

it('says the same next to a map, in fewer words', async () => {
  expect(await shown({ map })).toMatchObject({ isMap: true, picture: 'map-1.jpg' });
  expect(await shown({ map, isLoopClosed: true })).toMatchObject({ hint: 'Loop closed' });
  mockMap = null;
  expect(await shown({ map })).toMatchObject({ isMap: false, picture: '' });
});

it('tells how saving went, and keeps the card when the runner has to do something', () => {
  showRunEnding(stats(), 'saving');
  expect(mockSaving).toHaveBeenCalledWith(expect.objectContaining({ title: 'Saving your run', isPaused: false, canEnd: false }));
  showRunEnding(stats(), 'saved');
  expect(mockFinish).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Run saved' }), true);
  showRunEnding(stats(), 'failed');
  expect(mockFinish).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'Open ZoneRuns to try again' }), false);
});
