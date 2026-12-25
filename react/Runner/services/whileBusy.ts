/**
 * Keeps `setBusy` on while `work` runs, and turns it off also when that fails.
 * Use it instead of try/finally inside a component or hook: React Compiler can't
 * read a `finally` and then leaves the whole component as slow as it was written.
 */
export async function whileBusy<T>(setBusy: (isBusy: boolean) => void, work: () => Promise<T>): Promise<T> {
  setBusy(true);
  try {
    return await work();
  } finally {
    setBusy(false);
  }
}
