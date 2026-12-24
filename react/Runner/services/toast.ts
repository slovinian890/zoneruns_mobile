/**
 * Small messages that show for a moment and go away by themselves. For news
 * that needs no answer. A question ("Delete this run?") still uses Alert.
 */
export type ToastKind = 'success' | 'error' | 'info';

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

let current: Toast | null = null;
let lastId = 0;
const listeners = new Set<() => void>();

const publish = (toast: Toast | null) => {
  current = toast;
  listeners.forEach((listener) => listener());
};

/** A new message replaces the one on the screen. */
const show = (kind: ToastKind) => (title: string, message?: string) =>
  publish({ id: ++lastId, kind, title, message });

export const showSuccess = show('success');
export const showError = show('error');
export const showInfo = show('info');

export const getToast = (): Toast | null => current;

/** Only takes away the message it was meant for, not one that came after it. */
export function hideToast(id: number): void {
  if (current?.id === id) publish(null);
}

export function subscribeToToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const MIN_MS = 2800;
const MAX_MS = 9000;
const MS_PER_LETTER = 55;

/** Long enough to read it. */
export function toastDuration({ title, message = '' }: Pick<Toast, 'title' | 'message'>): number {
  return Math.min(MAX_MS, MIN_MS + (title.length + message.length) * MS_PER_LETTER);
}
