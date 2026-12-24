/** Where the runner is now, for screens that don't follow the GPS themselves. The Run tab keeps it up to date. */
interface Place {
  latitude: number;
  longitude: number;
}

let current: Place | null = null;
const listeners = new Set<() => void>();

export const getCurrentLocation = (): Place | null => current;

export function setCurrentLocation({ latitude, longitude }: Place): void {
  current = { latitude, longitude };
  listeners.forEach((listener) => listener());
}

export function subscribeToCurrentLocation(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
