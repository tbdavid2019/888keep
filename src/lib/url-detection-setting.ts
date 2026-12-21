// Copyright (c) 2026. Licensed under AGPLv3.
// User preference for auto-detecting plain-text URLs into clickable links in note view (default ON).
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "openkeep-detect-urls";
const listeners = new Set<() => void>();
let fallbackEnabled = true;

const notify = () => {
  for (const listener of listeners) listener();
};

export const getDetectUrlsEnabled = (): boolean => {
  try {
    if (typeof localStorage === "undefined") return fallbackEnabled;
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? fallbackEnabled : raw !== "false";
  } catch {
    return fallbackEnabled;
  }
};

export const setDetectUrlsEnabled = (enabled: boolean): void => {
  fallbackEnabled = enabled;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, enabled ? "true" : "false");
    }
  } catch {
    // Ignore storage quota / private-mode errors
  }
  notify();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) listener();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
};

export const useUrlDetectionEnabled = (): [boolean, (enabled: boolean) => void] => {
  const enabled = useSyncExternalStore(
    subscribe,
    getDetectUrlsEnabled,
    () => true,
  );
  return [enabled, setDetectUrlsEnabled];
};
