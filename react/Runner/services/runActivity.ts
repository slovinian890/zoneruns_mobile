/** Whether a run is being recorded, for everything outside the Run tab. */
let isRunning = false;
const listeners = new Set<() => void>();

export const isRunActive = (): boolean => isRunning;

export function setRunActive(active: boolean): void {
  if (active === isRunning) return;
  isRunning = active;
  listeners.forEach((listener) => listener());
}

export function subscribeToRunActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
