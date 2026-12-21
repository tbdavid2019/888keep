// Copyright (c) 2026. Licensed under AGPLv3.
import { registerPlugin } from "@capacitor/core";
import { Capacitor } from "@capacitor/core";
import { Note } from "@/types/note";
import {
  initializeDatabaseWeb,
  encryptDataWeb,
  decryptDataWeb,
  clearWebCryptoKeys,
  clearWebSessionMasterKey,
  changeEncryptionKeyWeb,
  exportCloudMasterKeyWeb,
  importCloudMasterKeyWeb,
  verifyCloudMasterKeyMatchWeb,
  canDecryptCloudMasterKeyWeb,
  getMasterKeyForPinWeb,
  hasV2KeyWeb
} from "./web-crypto";
import { isEncryptionEnabled } from "./pin";
import { normalizeCloudMasterKeyPayload } from "./cloud-master-key";
import { BODY_MAX, LIST_ITEM_MAX, LIST_ITEMS_MAX, TITLE_MAX } from './note-limits';
import { CHECKBOX_REGEX } from '../utils/markdown';
import { normalizeNoteColor } from './note-colors';
import { clearTombstones } from './tombstones';
import { isValidPositionKey } from './note-order';
import { hasNativeStorage, isDesktopApp } from './platform';
import { getSyncSessionEpoch, markLocalVaultDirty } from './cloud-sync-state';
import { desktopNoteStorage } from './desktop-note-storage';
import { trackPendingWrite } from './pending-writes';
import { ALL_VAULT_SPACES, getStoredVaultSpace, spaceScopedKey, type VaultSpace } from './space-storage';
import {
  idbClearAll,
  idbClearSpace,
  idbDeleteNote,
  idbLoadSpaceNotes,
  idbPutNote,
  idbPutNotesBatch,
  idbReplaceSpaceNotes,
  isIndexedDbAvailable,
} from './web-notes-idb';

/** A legacy list-note item, from before checklists moved into markdown content. */
interface LegacyListItem {
  content?: string;
  isCompleted?: boolean;
}

/**
 * A note record as persisted (localStorage JSON or a native plugin row).
 * Loosely typed because rows can come from older app versions or native
 * storage that stringifies fields; parseNote normalises it into a Note.
 */
export interface StoredNote {
  id: string;
  title?: string;
  content?: string;
  type?: string;
  tags?: string | string[];
  items?: string | LegacyListItem[];
  isPinned?: unknown;
  isArchived?: unknown;
  isDeleted?: unknown;
  deletedAt?: number | string;
  createdAt?: number | string;
  updatedAt?: number | string;
  images?: unknown;
  color?: unknown;
  reminder?: number | string;
  recurrence?: Note["recurrence"] | null;
  position?: unknown;
  positionAt?: number | null;
}

export interface WidgetOptions {
  theme: "system" | "light" | "dark";
  sort: "recent" | "alphabetical";
  /** The Language setting: "system" (the phone's language) or a language code. */
  language: string;
}

export interface NoteStoragePlugin {
  loadNotes(): Promise<{ notes: StoredNote[] }>;
  saveNote(options: { note: StoredNote }): Promise<void>;
  deleteNote(options: { id: string }): Promise<void>;
  migrateFromWeb(options: { notes: StoredNote[] }): Promise<void>;
  initialize(options: { key: string }): Promise<void>;
  checkStatus(): Promise<{ isConfigured: boolean; isLocked?: boolean }>;
  changeEncryptionKey(options: { oldPin: string; newPin: string }): Promise<void>;
  /**
   * The four cloud-key methods lock the cloud copy of the master key with the
   * old PIN-derived export key, or, when `kek` is given (base64, 32 bytes), with
   * that key instead: the encryption password's key for the v2 key file
   * (cloud-key-v2.ts). `pin` still unlocks this device's own copy.
   */
  exportMasterKey(options: { pin: string; kek?: string }): Promise<{ payload: string }>;
  importMasterKey(options: { payload: string; pin: string; kek?: string }): Promise<void>;
  verifyCloudMasterKeyMatch(options: { payload: string; pin: string; kek?: string }): Promise<{ isMatch: boolean }>;
  canDecryptCloudMasterKey(options: { payload: string; pin: string; kek?: string }): Promise<{ canDecrypt: boolean }>;
  wipeDatabaseButKeepKeys(): Promise<void>;
  encrypt(options: { data: string }): Promise<{ data: string }>;
  decrypt(options: { data: string }): Promise<{ data: string }>;
  lock(): Promise<void>;
  clearAllData(): Promise<void>;
  /** Android only (no iOS implementation). */
  setSecureWindow(options: { enabled: boolean }): Promise<void>;
  /** Android and iOS: what the home-screen widgets need to know (lib/widget-options.ts). */
  setWidgetOptions(options: WidgetOptions): Promise<void>;
}

// The desktop app implements the same plugin in Rust (src-tauri/src/storage).
const NoteStorage = isDesktopApp() ? desktopNoteStorage : registerPlugin<NoteStoragePlugin>("NoteStorage");

// "Native" here means the SQLCipher database: Android, iOS and the desktop app.
const isNative = hasNativeStorage();

// ── Web (IndexedDB + legacy localStorage fallback) storage helpers ─────
const WEB_NOTES_KEY = "open-keep-notes";
const CORRUPT_KEY = `${WEB_NOTES_KEY}-corrupt`;
let webReadFailed = false;   // module-level; blocks writes until reload
let idbDisabled = false;     // flipped on IDB open/write rejection (e.g. restricted browsing)
export const isWebReadFailed = () => webReadFailed;
const canUseIdb = (): boolean => !idbDisabled && isIndexedDbAvailable();

// Per-space in-memory caches hydrated from IndexedDB (or localStorage fallback).
const webNotesBySpace = new Map<VaultSpace, Map<string, Note>>();
const hydratedSpaces = new Set<VaultSpace>();
const hydratingSpacePromises = new Map<VaultSpace, Promise<Map<string, Note>>>();

const invalidateWebNotesCache = (space?: VaultSpace) => {
  if (space) {
    webNotesBySpace.delete(space);
    hydratedSpaces.delete(space);
  } else {
    webNotesBySpace.clear();
    hydratedSpaces.clear();
  }
};

const NOTES_SYNC_CHANNEL_NAME = "888keep-notes-sync";
let notesSyncChannel: BroadcastChannel | null = null;
const ensureNotesSyncChannel = (): BroadcastChannel | null => {
  if (isNative || typeof BroadcastChannel === "undefined") return null;
  if (!notesSyncChannel) {
    try {
      notesSyncChannel = new BroadcastChannel(NOTES_SYNC_CHANNEL_NAME);
      notesSyncChannel.onmessage = (event) => {
        const msg = event.data as { space?: VaultSpace | "all" } | null;
        if (!msg?.space) return;
        invalidateWebNotesCache(msg.space === "all" ? undefined : msg.space);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("notes-updated"));
        }
      };
    } catch {
      notesSyncChannel = null;
    }
  }
  return notesSyncChannel;
};
if (!isNative && typeof window !== "undefined") {
  ensureNotesSyncChannel();
}
const broadcastNotesMutation = (space: VaultSpace | "all"): void => {
  try {
    ensureNotesSyncChannel()?.postMessage({ space });
  } catch {
    // Ignore channel failures
  }
};

/** Clear only transient in-memory crypto key during warm space switches (keeps IndexedDB & localStorage keys intact). */
export const prepareWebSpaceSwitch = (): void => {
  clearWebSessionMasterKey();
};

const readLegacyLocalStorageNotes = (space: VaultSpace): StoredNote[] | null => {
  const key = spaceScopedKey(WEB_NOTES_KEY, space);
  const json = localStorage.getItem(key);
  if (json === null || json === "") return null;
  let parsed: unknown;
  try { parsed = JSON.parse(json); }
  catch { parsed = undefined; }
  if (!Array.isArray(parsed)) {
    preserveCorrupt(spaceScopedKey(CORRUPT_KEY, space), json);
    webReadFailed = true;
    throw new Error("Local notes storage is unreadable");
  }
  return parsed;
};

const hydrateWebSpace = async (space: VaultSpace): Promise<Map<string, Note>> => {
  if (hydratedSpaces.has(space)) {
    return webNotesBySpace.get(space)!;
  }
  const existing = hydratingSpacePromises.get(space);
  if (existing) return existing;

  const task = (async () => {
    const map = new Map<string, Note>();
    if (canUseIdb()) {
      try {
        const idbRows = await idbLoadSpaceNotes(space);
        for (const raw of idbRows) {
          const parsed = parseNote(raw);
          map.set(parsed.id, parsed);
        }

        // One-time transparent migration from legacy localStorage JSON -> IndexedDB
        let legacy: StoredNote[] | null = null;
        try {
          legacy = readLegacyLocalStorageNotes(space);
        } catch (legacyErr) {
          if (map.size === 0) throw legacyErr;
          console.warn("Skipping unreadable legacy localStorage blob because IndexedDB already holds notes:", legacyErr);
          webReadFailed = false;
        }
        if (legacy && legacy.length > 0) {
          const toMigrate: Note[] = [];
          for (const raw of legacy) {
            const parsed = parseNote(raw);
            const cur = map.get(parsed.id);
            if (!cur || parsed.updatedAt > cur.updatedAt) {
              map.set(parsed.id, parsed);
              toMigrate.push(parsed);
            }
          }
          if (toMigrate.length > 0) {
            await idbPutNotesBatch(space, toMigrate);
          }
          try {
            localStorage.removeItem(spaceScopedKey(WEB_NOTES_KEY, space));
          } catch {
            // Ignore cleanup failure after IDB migration succeeded
          }
        } else if (legacy && legacy.length === 0) {
          try {
            localStorage.removeItem(spaceScopedKey(WEB_NOTES_KEY, space));
          } catch {
            // Ignore
          }
        }

        webNotesBySpace.set(space, map);
        hydratedSpaces.add(space);
        return map;
      } catch (err) {
        if (webReadFailed) throw err;
        console.warn("IndexedDB unavailable; falling back to localStorage:", err);
        idbDisabled = true;
        map.clear();
      }
    }

    const legacy = readLegacyLocalStorageNotes(space) ?? [];
    for (const raw of legacy) {
      const parsed = parseNote(raw);
      map.set(parsed.id, parsed);
    }
    webNotesBySpace.set(space, map);
    hydratedSpaces.add(space);
    return map;
  })();

  hydratingSpacePromises.set(space, task);
  try {
    return await task;
  } finally {
    hydratingSpacePromises.delete(space);
  }
};

const writeFallbackLocalStorage = (space: VaultSpace, map: Map<string, Note>): void => {
  try {
    localStorage.setItem(spaceScopedKey(WEB_NOTES_KEY, space), JSON.stringify(Array.from(map.values())));
  } catch (e) {
    console.error("Failed to persist web notes", e);
    throw new Error("Browser storage is full or unavailable; notes were not saved", { cause: e });
  }
};

/** Preserve the raw blob once. Returns false if it could not be preserved. */
const preserveCorrupt = (key: string, raw: string): boolean => {
  try {
    const existing = localStorage.getItem(key);
    if (existing === raw) return true;
    if (existing !== null) return false;      // already hold a different snapshot; don't clobber it
    localStorage.setItem(key, raw);
    return localStorage.getItem(key) === raw; // verify the write landed
  } catch (e) {
    console.error("Could not preserve corrupt notes blob", e);
    return false;                              // never let this mask the original fault
  }
};

/** Fallback JSON array loader used for corrupt preservation and desktop migration. */

// Helper to parse tags safely
const parseNote = (n: StoredNote): Note => {
  let parsedTags: string[] = [];
  try {
    if (typeof n.tags === 'string') {
      // If it looks like a JSON array, parse it
      if (n.tags.startsWith('[')) {
        parsedTags = JSON.parse(n.tags);
      } else {
        // If comma separated?
        parsedTags = n.tags.split(',').filter(Boolean);
      }
    } else if (Array.isArray(n.tags)) {
      parsedTags = n.tags;
    }
  } catch (e) {
    console.warn("Failed to parse tags for note", n.id, e);
    parsedTags = [];
  }

  // MIGRATION LOGIC:
  // If it was a list note, convert items to markdown checklist
  let content = n.content || "";
  // Check for legacy "list" type OR if items array exists
  if (n.type === "list" || (n.items && Array.isArray(n.items))) {
    try {
      let items = n.items;
      if (typeof items === 'string') {
        if (items.trim().startsWith('[')) {
          items = JSON.parse(items);
        }
      }

      if (Array.isArray(items)) {
        // Convert legacy items to checklist markdown
        content = items.map((item: LegacyListItem) => {
          const isChecked = item.isCompleted || false;
          const text = item.content || "";
          return `- [${isChecked ? 'x' : ' '}] ${text}`;
        }).join('\n');
      }
    } catch (e) {
      console.warn("Failed to parse legacy items for list note", n.id, e);
    }
  }

  return {
    id: n.id,
    title: n.title || "",
    content: content,
    type: n.type === "list" ? "list" : "text",
    tags: parsedTags,
    // Ensure booleans are booleans
    isPinned: !!n.isPinned,
    isArchived: !!n.isArchived,
    isDeleted: !!n.isDeleted,
    deletedAt: n.deletedAt ? Number(n.deletedAt) : undefined,
    // Ensure numbers are numbers
    createdAt: Number(n.createdAt) || Date.now(),
    updatedAt: Number(n.updatedAt) || Date.now(),
    images: Array.isArray(n.images) ? n.images : [],
    // normalizeNoteColor drops unrecognised ids so a retired swatch or a
    // corrupt row falls back to the default instead of an untinted-but-set note.
    color: normalizeNoteColor(typeof n.color === 'string' ? n.color : undefined),
    reminder: n.reminder ? Number(n.reminder) : undefined,
    recurrence: n.recurrence ?? undefined,
    // Malformed keys (a corrupt row) count as never placed.
    ...(isValidPositionKey(n.position) && { position: n.position }),
    ...(typeof n.positionAt === 'number' && Number.isFinite(n.positionAt) && { positionAt: n.positionAt }),
  };
};

/**
 * Desktop builds from before the SQLCipher database kept notes in localStorage,
 * unencrypted, as the web app does. Move them into the database once. Notes the
 * database already has win, and the plain copy is only removed after every
 * note reads back from the database; if anything goes wrong it stays put and
 * the move is tried again next launch.
 */
const moveDesktopLocalStorageNotes = async (): Promise<void> => {
  if (localStorage.getItem(WEB_NOTES_KEY) === null) return;
  let notes: StoredNote[];
  try {
    notes = readLegacyLocalStorageNotes("personal") ?? [];
  } catch (error) {
    // Unreadable: kept a copy under the -corrupt key. Leave both alone.
    console.error("Old desktop notes are unreadable; not moving them", error);
    return;
  }
  try {
    if (notes.length > 0) {
      await NoteStorage.migrateFromWeb({ notes });
      const { notes: stored } = await NoteStorage.loadNotes();
      const storedIds = new Set(stored.map((n) => n.id));
      if (!notes.every((n) => storedIds.has(n.id))) {
        console.error("Some notes didn't reach the encrypted database; keeping the old copy");
        return;
      }
    }
    localStorage.removeItem(WEB_NOTES_KEY);
  } catch (error) {
    console.error("Moving notes into the encrypted database failed; keeping the old copy", error);
  }
};

export const loadNotes = async (): Promise<Note[]> => {
  if (!isNative) {
    const map = await hydrateWebSpace(getStoredVaultSpace());
    return Array.from(map.values()).map((n) => ({ ...n }));
  }
  if (isDesktopApp()) {
    await moveDesktopLocalStorageNotes();
  }
  // Let native errors propagate — callers must handle them.
  // Swallowing here made DB corruption indistinguishable from empty DB.
  const { notes } = await NoteStorage.loadNotes();
  return notes.map(parseNote);
};

function truncateHTML(html: string, maxTextLength: number): { trimmedHtml: string, wasTrimmed: boolean } {
  if (html.length <= maxTextLength) {
    return { trimmedHtml: html, wasTrimmed: false };
  }

  if (typeof DOMParser === 'undefined') {
    // No DOM to parse with (should not happen in a WebView or browser). There is
    // no safe way to cut HTML without one, so leave the note untouched rather
    // than risk corrupting it -- the editor already caps input at this size.
    return { trimmedHtml: html, wasTrimmed: false };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  let currentLength = 0;
  let wasTrimmed = false;

  function traverseAndTruncate(node: Node) {
    if (wasTrimmed) {
      node.parentNode?.removeChild(node);
      return;
    }

    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent || '';
      if (currentLength + text.length > maxTextLength) {
        const allowed = maxTextLength - currentLength;
        node.textContent = text.substring(0, allowed);
        currentLength += allowed;
        wasTrimmed = true;
      } else {
        currentLength += text.length;
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const children = Array.from(node.childNodes);
      for (const child of children) {
        traverseAndTruncate(child);
      }
    }
  }

  Array.from(doc.body.childNodes).forEach(traverseAndTruncate);
  
  return { 
    trimmedHtml: doc.body.innerHTML, 
    wasTrimmed 
  };
}

const applyNoteLimits = (
  note: Note,
  skipLimits?: boolean
): { finalNote: Note; wasTrimmed: boolean } => {
  if (skipLimits) return { finalNote: note, wasTrimmed: false };

  let wasTrimmed = false;
  let newTitle = note.title;
  if (newTitle && newTitle.length > TITLE_MAX) {
    newTitle = newTitle.substring(0, TITLE_MAX);
    wasTrimmed = true;
  }

  let newContent = note.content || "";
  if (note.type === 'list') {
    const lines = note.content.split('\n');
    const trimmedLines = [];
    for (const line of lines) {
      if (trimmedLines.length >= LIST_ITEMS_MAX) {
        wasTrimmed = true;
        break;
      }
      const match = line.match(CHECKBOX_REGEX);
      if (match) {
        const prefix = match[1] + '- [' + match[2] + '] ';
        let text = match[3];
        if (text.length > LIST_ITEM_MAX) {
          text = text.substring(0, LIST_ITEM_MAX);
          wasTrimmed = true;
        }
        trimmedLines.push(prefix + text);
      } else {
        if (line.length > LIST_ITEM_MAX) {
          trimmedLines.push(line.substring(0, LIST_ITEM_MAX));
          wasTrimmed = true;
        } else {
          trimmedLines.push(line);
        }
      }
    }
    newContent = trimmedLines.join('\n');
  } else {
    const { trimmedHtml, wasTrimmed: trimmed } = truncateHTML(newContent, BODY_MAX);
    if (trimmed) {
      newContent = trimmedHtml;
      wasTrimmed = true;
    }
  }

  const finalNote = wasTrimmed ? { ...note, title: newTitle, content: newContent } : note;
  return { finalNote, wasTrimmed };
};

export const saveNote = async (note: Note, options?: { skipLimits?: boolean }): Promise<boolean> =>
  trackPendingWrite((async () => {
    const space = getStoredVaultSpace();
    markLocalVaultDirty(space);
    const { finalNote, wasTrimmed } = applyNoteLimits(note, options?.skipLimits);

    if (!isNative) {
      if (webReadFailed) throw new Error("Refusing to overwrite unreadable notes storage");
      const map = await hydrateWebSpace(space);
      if (canUseIdb()) {
        try {
          await idbPutNote(space, finalNote);
          map.set(finalNote.id, finalNote);
          broadcastNotesMutation(space);
          return wasTrimmed;
        } catch (err) {
          console.warn("IndexedDB write failed; falling back to localStorage:", err);
          idbDisabled = true;
        }
      }
      const prev = map.get(finalNote.id);
      map.set(finalNote.id, finalNote);
      try {
        writeFallbackLocalStorage(space, map);
      } catch (err) {
        if (prev) map.set(finalNote.id, prev);
        else map.delete(finalNote.id);
        throw err;
      }
      broadcastNotesMutation(space);
      return wasTrimmed;
    }
    // Let native errors propagate to caller for proper error handling.
    const noteToSave = {
      ...finalNote,
      type: finalNote.type || 'text' // Implicitly set type for compatibility
    };
    await NoteStorage.saveNote({ note: noteToSave });
    return wasTrimmed;
  })());

/**
 * Persists a batch of notes atomically on web (single IndexedDB / localStorage write) and
 * with best-effort rollback on native SQLCipher. Throws on persistence failure.
 */
export const saveNotesBatch = async (
  notes: Note[],
  options?: { skipLimits?: boolean; expectedEpoch?: number; fromCloudSync?: boolean },
): Promise<boolean> =>
  trackPendingWrite((async () => {
    const space = getStoredVaultSpace();
    const isStaleEpoch = () =>
      options?.expectedEpoch !== undefined && options.expectedEpoch !== getSyncSessionEpoch();
    if (notes.length === 0 || isStaleEpoch()) return false;
    if (!options?.fromCloudSync) {
      markLocalVaultDirty(space);
    }
    let anyTrimmed = false;
    const prepared = notes.map((note) => {
      const { finalNote, wasTrimmed } = applyNoteLimits(note, options?.skipLimits);
      if (wasTrimmed) anyTrimmed = true;
      return finalNote;
    });

    if (!isNative) {
      if (webReadFailed) throw new Error("Refusing to overwrite unreadable notes storage");
      const map = await hydrateWebSpace(space);
      if (isStaleEpoch()) return false;
      if (canUseIdb()) {
        try {
          await idbPutNotesBatch(space, prepared);
          if (isStaleEpoch()) return false;
          for (const finalNote of prepared) {
            map.set(finalNote.id, finalNote);
          }
          broadcastNotesMutation(space);
          return anyTrimmed;
        } catch (err) {
          if (isStaleEpoch()) return false;
          console.warn("IndexedDB batch write failed; falling back to localStorage:", err);
          idbDisabled = true;
        }
      }
      const snapshot = new Map(map);
      for (const finalNote of prepared) {
        map.set(finalNote.id, finalNote);
      }
      try {
        writeFallbackLocalStorage(space, map);
      } catch (err) {
        webNotesBySpace.set(space, snapshot);
        throw err;
      }
      broadcastNotesMutation(space);
      return anyTrimmed;
    }

    const prevById = new Map((await loadNotes()).map((n) => [n.id, n]));
    if (isStaleEpoch()) return false;
    const writtenIds: string[] = [];
    try {
      for (const finalNote of prepared) {
        if (isStaleEpoch()) {
          throw new Error("Vault session changed during batch write");
        }
        await NoteStorage.saveNote({
          note: { ...finalNote, type: finalNote.type || 'text' },
        });
        writtenIds.push(finalNote.id);
        if (isStaleEpoch()) {
          throw new Error("Vault session changed during batch write");
        }
      }
    } catch (err) {
      for (const id of writtenIds.reverse()) {
        const prev = prevById.get(id);
        try {
          if (prev) {
            await NoteStorage.saveNote({ note: { ...prev, type: prev.type || 'text' } });
          } else {
            await NoteStorage.deleteNote({ id });
          }
        } catch {
          // Best-effort rollback on native failure
        }
      }
      if (isStaleEpoch()) return false;
      throw err;
    }
    return anyTrimmed;
  })());

/** Permanently removes the note on every platform. Moving to the Bin is a saveNote with isDeleted. */
export const deleteNote = async (
  id: string,
  options?: { expectedEpoch?: number; fromCloudSync?: boolean },
): Promise<void> =>
  trackPendingWrite((async () => {
    const space = getStoredVaultSpace();
    if (options?.expectedEpoch !== undefined && options.expectedEpoch !== getSyncSessionEpoch()) {
      return;
    }
    if (!options?.fromCloudSync) {
      markLocalVaultDirty(space);
    }
    if (!isNative) {
      if (webReadFailed) throw new Error("Refusing to overwrite unreadable notes storage");
      const map = await hydrateWebSpace(space);
      if (options?.expectedEpoch !== undefined && options.expectedEpoch !== getSyncSessionEpoch()) {
        return;
      }
      if (canUseIdb()) {
        try {
          await idbDeleteNote(space, id);
          map.delete(id);
          broadcastNotesMutation(space);
          return;
        } catch (err) {
          console.warn("IndexedDB delete failed; falling back to localStorage:", err);
          idbDisabled = true;
        }
      }
      const prev = map.get(id);
      map.delete(id);
      try {
        writeFallbackLocalStorage(space, map);
      } catch (err) {
        if (prev) map.set(id, prev);
        throw err;
      }
      broadcastNotesMutation(space);
      return;
    }
    // Let native errors propagate to caller for proper error handling.
    await NoteStorage.deleteNote({ id });
  })());

export const migrateWebNotes = async (notes: StoredNote[]): Promise<void> => {
  // Pre-convert legacy web notes to the new format before sending migration
  const migratedNotes = notes.map(n => {
    let content = n.content || "";
    if (n.type === "list" || (n.items && Array.isArray(n.items))) {
      const items = n.items;
      if (Array.isArray(items)) {
        content = items.map((item: LegacyListItem) => `- [${item.isCompleted ? 'x' : ' '}] ${item.content}`).join('\n');
      }
    }

    return {
      ...n,
      content,
      type: 'text', // Normalize to text type for native DB
      items: undefined // Remove legacy items
    };
  });

  if (!isNative) {
    const space = getStoredVaultSpace();
    const map = await hydrateWebSpace(space);
    const toAdd: Note[] = [];
    for (const raw of migratedNotes) {
      if (!map.has(raw.id)) {
        const parsed = parseNote(raw);
        map.set(parsed.id, parsed);
        toAdd.push(parsed);
      }
    }
    if (toAdd.length > 0) {
      if (canUseIdb()) {
        try {
          await idbPutNotesBatch(space, toAdd);
          broadcastNotesMutation(space);
          return;
        } catch (err) {
          console.warn("IndexedDB migration write failed; falling back to localStorage:", err);
          idbDisabled = true;
        }
      }
      writeFallbackLocalStorage(space, map);
      broadcastNotesMutation(space);
    }
    return;
  }

  try {
    await NoteStorage.migrateFromWeb({ notes: migratedNotes });
  } catch (error) {
    console.error("Error migrating web notes:", error);
  }
};

const getEffectivePin = (pin: string) => pin === "" ? "OPENKEEP_DEFAULT_UNENCRYPTED_PIN" : pin;

export const initializeDatabase = async (key: string): Promise<void> => {
  const effectiveKey = getEffectivePin(key);
  if (!isNative) {
    try {
      await initializeDatabaseWeb(effectiveKey);
      return;
    } catch (error) {
      console.error("Error initializing web database:", error);
      throw error;
    }
  }
  try {
    await NoteStorage.initialize({ key: effectiveKey });
  } catch (error) {
    console.error("Error initializing database:", error);
    throw error;
  }
};

export const checkDatabaseStatus = async (): Promise<{ isConfigured: boolean; isLocked?: boolean }> => {
  if (!isNative) return { isConfigured: true }; // Web is always "configured"
  try {
    const status = await NoteStorage.checkStatus();
    return status;
  } catch (error) {
    console.error("Error checking database status:", error);
    return { isConfigured: false };
  }
};

export const encryptData = async (data: string): Promise<string> => {
  if (!isEncryptionEnabled()) {
    return data;
  }

  if (!isNative) {
    try {
      return await encryptDataWeb(data);
    } catch (e) {
      // Encryption is on, so handing the input back would let a caller write it out
      // unencrypted (every cloud uploader would have uploaded it as-is). Fail instead.
      if ((e as Error).message === "No master key available") {
        throw new Error("Encryption is on but the vault is locked; refusing to write unencrypted data", { cause: e });
      }
      throw e;
    }
  }
  try {
    const result = await NoteStorage.encrypt({ data });
    return result.data;
  } catch (error) {
    console.error("Error encrypting data:", error);
    throw error;
  }
};

/**
 * Desktop only: encrypts with this device's master key whether or not a PIN is
 * set (encryptData passes data through when encryption is off). The key is
 * always there on desktop, held by Credential Manager, so local files such as
 * images can always be encrypted at rest, as the notes database is.
 * decryptData reads the result.
 */
export const encryptWithDeviceKey = async (data: string): Promise<string> => {
  if (!isDesktopApp()) throw new Error("encryptWithDeviceKey is desktop only");
  const result = await NoteStorage.encrypt({ data });
  return result.data;
};

export const decryptData = async (data: string): Promise<string> => {
  if (!isNative) {
    try {
      return await decryptDataWeb(data);
    } catch (e) {
      // If we try to decrypt but it fails, it might be unencrypted plain JSON, or we lack the key
      if ((e as Error).message === "No master key available" || (e as Error).message === "Invalid encrypted data") {
        return data; // Return as-is
      }
      throw e;
    }
  }
  try {
    const result = await NoteStorage.decrypt({ data });
    return result.data;
  } catch (error) {
    console.error("Error decrypting data:", error);
    throw error;
  }
};

/**
 * Android only: FLAG_SECURE on the app's window while App Lock is on (C3-27), so
 * the recent-apps screen shows a blank card instead of the open notes. It also
 * blocks screenshots, which is why it follows the setting rather than being on
 * for everyone. iOS would need its own snapshot cover (not built yet).
 */
export const setSecureWindow = async (enabled: boolean): Promise<void> => {
  if (Capacitor.getPlatform() !== "android") return;
  try {
    await NoteStorage.setSecureWindow({ enabled });
  } catch (error) {
    console.warn("Could not update the secure window flag:", error);
  }
};

/** Phones only: see syncWidgetOptions in lib/widget-options.ts. */
export const setNativeWidgetOptions = async (options: WidgetOptions): Promise<void> => {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await NoteStorage.setWidgetOptions(options);
  } catch (error) {
    console.warn("Could not update the widgets' options:", error);
  }
};

export const clearAllData = async (options?: { allSpaces?: boolean }): Promise<void> => {
  if (!isNative) {
    const allSpaces = options?.allSpaces !== false;
    if (allSpaces) {
      for (const s of ALL_VAULT_SPACES) {
        localStorage.removeItem(spaceScopedKey(WEB_NOTES_KEY, s));
        localStorage.removeItem(spaceScopedKey(CORRUPT_KEY, s));
      }
      localStorage.removeItem(`${LOCAL_STORAGE_KEY}-corrupt`);
      webReadFailed = false;
      invalidateWebNotesCache();
      clearTombstones({ allSpaces: true });
      clearWebCryptoKeys(true);
      broadcastNotesMutation("all");
      if (isIndexedDbAvailable()) {
        await idbClearAll();
      }
      return;
    }
    const space = getStoredVaultSpace();
    clearTombstones();
    localStorage.removeItem(spaceScopedKey(WEB_NOTES_KEY, space));
    localStorage.removeItem(spaceScopedKey(CORRUPT_KEY, space));
    webReadFailed = false;
    invalidateWebNotesCache(space);
    clearWebCryptoKeys();
    broadcastNotesMutation(space);
    if (isIndexedDbAvailable()) {
      await idbClearSpace(space);
    }
    return;
  }
  clearTombstones();
  try {
    await NoteStorage.clearAllData();
  } catch (error) {
    console.error("Error clearing data:", error);
    throw error;
  }
};

export const changeEncryptionKey = async (oldPin: string, newPin: string): Promise<void> => {
  const effectiveOldPin = getEffectivePin(oldPin);
  const effectiveNewPin = getEffectivePin(newPin);
  if (!isNative) {
    await changeEncryptionKeyWeb(effectiveOldPin, effectiveNewPin);
    return;
  }
  try {
    await NoteStorage.changeEncryptionKey({ oldPin: effectiveOldPin, newPin: effectiveNewPin });
  } catch (error) {
    console.error("Error changing encryption key:", error);
    throw error;
  }
};

/**
 * True if `pin` unwraps this device's master key. This is the only PIN check:
 * nothing is compared against a stored PIN, because none is stored.
 *
 * ⚠️ A pre-V2 native install (no wrapped key yet; the PIN-derived key IS the DB
 * key) accepts any PIN here. migrateLegacyPins' native step upgrades those, and
 * every unlock through initialize() upgrades too.
 */
export const verifyEncryptionPin = async (pin: string): Promise<boolean> => {
  const effectivePin = getEffectivePin(pin);
  if (!isNative) {
    // Without a wrapped key the web fallback derives a key from any PIN; nothing
    // is encrypted in that state, so there is nothing a PIN could be "right" for.
    if (!hasV2KeyWeb()) return false;
    try {
      await getMasterKeyForPinWeb(effectivePin);
      return true;
    } catch {
      return false;
    }
  }
  try {
    await NoteStorage.exportMasterKey({ pin: effectivePin });
    return true;
  } catch {
    return false;
  }
};

export const exportMasterKey = async (pin: string, kek?: string): Promise<string> => {
  const effectivePin = getEffectivePin(pin);
  if (!isNative) {
    return await exportCloudMasterKeyWeb(effectivePin, kek);
  }
  try {
    const result = await NoteStorage.exportMasterKey(kek ? { pin: effectivePin, kek } : { pin: effectivePin });
    const payload = normalizeCloudMasterKeyPayload(result.payload);
    if (!payload) throw new Error("The exported master key is empty");
    return payload;
  } catch (error) {
    console.error("Error exporting master key:", error);
    throw error;
  }
};

export const importMasterKey = async (payload: string, pin: string, kek?: string): Promise<void> => {
  const effectivePin = getEffectivePin(pin);
  const normalizedPayload = normalizeCloudMasterKeyPayload(payload);
  if (!normalizedPayload) {
    throw new Error("Invalid cloud master key payload");
  }

  if (!isNative) {
    await importCloudMasterKeyWeb(normalizedPayload, effectivePin, kek);
    return;
  }
  try {
    await NoteStorage.importMasterKey({ payload: normalizedPayload, pin: effectivePin, ...(kek ? { kek } : {}) });
  } catch (error) {
    console.error("Error importing master key:", error);
    throw error;
  }
};

export const verifyCloudMasterKeyMatch = async (payload: string, pin: string, kek?: string): Promise<boolean> => {
  const effectivePin = getEffectivePin(pin);
  const normalizedPayload = normalizeCloudMasterKeyPayload(payload);
  if (!normalizedPayload) return false;

  if (!isNative) {
    return await verifyCloudMasterKeyMatchWeb(normalizedPayload, effectivePin, kek);
  }
  try {
    const result = await NoteStorage.verifyCloudMasterKeyMatch({ payload: normalizedPayload, pin: effectivePin, ...(kek ? { kek } : {}) });
    return result.isMatch;
  } catch (error) {
    console.error("Error verifying master key match:", error);
    throw error;
  }
};

export const canDecryptCloudMasterKey = async (payload: string, pin: string, kek?: string): Promise<boolean> => {
  const effectivePin = getEffectivePin(pin);
  const normalizedPayload = normalizeCloudMasterKeyPayload(payload);
  if (!normalizedPayload) return false;

  if (!isNative) {
    return await canDecryptCloudMasterKeyWeb(normalizedPayload, effectivePin, kek);
  }
  try {
    const result = await NoteStorage.canDecryptCloudMasterKey({ payload: normalizedPayload, pin: effectivePin, ...(kek ? { kek } : {}) });
    return result.canDecrypt;
  } catch (error) {
    const err = error as { code?: string };
    // Native plugin not rebuilt yet — same crypto logic runs in JS via Web Crypto.
    if (err.code === "UNIMPLEMENTED") {
      return await canDecryptCloudMasterKeyWeb(normalizedPayload, effectivePin, kek);
    }
    console.error("Error checking cloud master key decryption:", error);
    return false;
  }
};

export const wipeDatabaseButKeepKeys = async (): Promise<void> => {
  if (!isNative) {
    const space = getStoredVaultSpace();
    localStorage.removeItem(spaceScopedKey(WEB_NOTES_KEY, space));
    invalidateWebNotesCache(space);
    broadcastNotesMutation(space);
    if (isIndexedDbAvailable()) {
      await idbReplaceSpaceNotes(space, []);
    }
    return;
  }
  try {
    await NoteStorage.wipeDatabaseButKeepKeys();
  } catch (error) {
    console.error("Error wiping database:", error);
    throw error;
  }
};

/**
 * - key_mismatch: the cloud key isn't unlocked by this device's PIN.
 * - first_connect: same key, but this device hasn't synced with this cloud before.
 * - pin_required: encryption is on, but the PIN hasn't been entered this session
 *   and the cloud key has changed since it was last verified.
 * - encryption_disabled_elsewhere: this device has a PIN, and the cloud key now
 *   opens with the empty PIN, i.e. another device turned encryption off.
 */
export type SyncConflictReason = "key_mismatch" | "first_connect" | "pin_required" | "encryption_disabled_elsewhere";

export type SyncResult = 
    | { status: "success" }
    | { status: "conflict", cloudPayload: string, reason?: SyncConflictReason }
    | { status: "error", message: string };

// Legacy LocalStorage helpers
const LOCAL_STORAGE_KEY = "markdown-notes-app";
export const getLegacyWebNotes = (): StoredNote[] => {
  const json = localStorage.getItem(LOCAL_STORAGE_KEY);
  if (json === null || json === "") return [];
  let parsed: unknown;
  try { parsed = JSON.parse(json); }
  catch { parsed = undefined; }
  if (!Array.isArray(parsed)) {
    preserveCorrupt(`${LOCAL_STORAGE_KEY}-corrupt`, json);
    return [];
  }
  return parsed;
};
