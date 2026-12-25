const hasId = (item: unknown): item is { id: unknown } => typeof item === 'object' && item !== null && 'id' in item;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

function keepSameList(shown: unknown[], next: unknown[]): unknown[] {
  const shownById = new Map(shown.filter(hasId).map((item) => [item.id, item]));
  const merged = next.map((item, i) => keepSame(hasId(item) ? shownById.get(item.id) : shown[i], item));
  const isSame = merged.length === shown.length && merged.every((item, i) => Object.is(item, shown[i]));
  return isSame ? shown : merged;
}

function keepSameMap(shown: Map<unknown, unknown>, next: Map<unknown, unknown>): Map<unknown, unknown> {
  const merged = new Map([...next].map(([key, value]) => [key, keepSame(shown.get(key), value)]));
  const isSame = merged.size === shown.size && [...merged].every(([key, value]) => shown.has(key) && Object.is(value, shown.get(key)));
  return isSame ? shown : merged;
}

function keepSameObject(shown: Record<string, unknown>, next: Record<string, unknown>): Record<string, unknown> {
  const merged = Object.fromEntries(Object.entries(next).map(([key, value]) => [key, keepSame(shown[key], value)]));
  const keys = Object.keys(merged);
  const isSame = keys.length === Object.keys(shown).length && keys.every((key) => key in shown && Object.is(merged[key], shown[key]));
  return isSame ? shown : merged;
}

/**
 * What the server just sent, but with every part that didn't change taken from
 * what's already shown. Screens load again each time they're opened, and almost
 * always get the same answer: this way React sees that and draws nothing again.
 * Items with an `id` are recognised by it, also when their place in the list changed.
 */
export function keepSame<T>(shown: unknown, next: T): T {
  if (Object.is(shown, next)) return next;
  if (Array.isArray(shown) && Array.isArray(next)) return keepSameList(shown, next) as T;
  if (shown instanceof Map && next instanceof Map) return keepSameMap(shown, next) as T;
  if (isPlainObject(shown) && isPlainObject(next)) return keepSameObject(shown, next) as T;
  return next;
}
