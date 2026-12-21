// Copyright (c) 2026. Licensed under AGPLv3.
// Tracks in-flight local persistence writes across the app so cloud syncs,
// lifecycle flushes, space switches, and logout never read or wipe stale state.

const activeWrites = new Set<Promise<unknown>>();

export function trackPendingWrite<T>(write: Promise<T>): Promise<T> {
  activeWrites.add(write);
  const settle = () => {
    activeWrites.delete(write);
  };
  write.then(settle, settle);
  return write;
}

export function hasPendingWrites(): boolean {
  return activeWrites.size > 0;
}

export async function awaitPendingWrites(): Promise<void> {
  while (activeWrites.size > 0) {
    await Promise.allSettled([...activeWrites]);
  }
}
