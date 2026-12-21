// Copyright (c) 2026. Licensed under AGPLv3.
// IndexedDB-backed Web storage for notes (keyed per space + note id) and compact
// sync metadata (sharded manifest caches, uploaded cloud image blob markers).
// Replaces the single ~5 MiB localStorage JSON blob so 5,000+ notes and dual
// personal/family vaults live locally without hitting QuotaExceededError.

import type { StoredNote } from "@/lib/note-storage";
import type { VaultSpace } from "@/lib/space-storage";

const DB_NAME = "888keep-vault-db";
const DB_VERSION = 1;
const NOTES_STORE = "notes";
const META_STORE = "meta";

interface StoredNoteRow {
    storageKey: string;
    space: VaultSpace;
    note: StoredNote;
}

interface MetaRow {
    key: string;
    value: unknown;
}

let openDbPromise: Promise<IDBDatabase> | null = null;

export const isIndexedDbAvailable = (): boolean =>
    typeof indexedDB !== "undefined" && indexedDB !== null;

const rowKey = (space: VaultSpace, noteId: string): string => `${space}::${noteId}`;

const openDb = (): Promise<IDBDatabase> => {
    if (!isIndexedDbAvailable()) {
        return Promise.reject(new Error("IndexedDB is unavailable"));
    }
    if (openDbPromise) return openDbPromise;

    openDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(NOTES_STORE)) {
                const store = db.createObjectStore(NOTES_STORE, { keyPath: "storageKey" });
                store.createIndex("by_space", "space", { unique: false });
            }
            if (!db.objectStoreNames.contains(META_STORE)) {
                db.createObjectStore(META_STORE, { keyPath: "key" });
            }
        };
        req.onsuccess = () => {
            const db = req.result;
            db.onversionchange = () => {
                db.close();
                openDbPromise = null;
            };
            resolve(db);
        };
        req.onerror = () => {
            openDbPromise = null;
            reject(req.error ?? new Error("Failed to open IndexedDB"));
        };
        req.onblocked = () => {
            openDbPromise = null;
            reject(new Error("IndexedDB open blocked"));
        };
    });

    return openDbPromise;
};

const txPromise = (tx: IDBTransaction): Promise<void> =>
    new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });

/** Load all stored note records belonging to `space`. */
export const idbLoadSpaceNotes = async (space: VaultSpace): Promise<StoredNote[]> => {
    const db = await openDb();
    return await new Promise<StoredNote[]>((resolve, reject) => {
        const tx = db.transaction(NOTES_STORE, "readonly");
        const index = tx.objectStore(NOTES_STORE).index("by_space");
        const req = index.getAll(IDBKeyRange.only(space));
        req.onsuccess = () => {
            const rows = (req.result as StoredNoteRow[]) ?? [];
            resolve(rows.map((r) => r.note));
        };
        req.onerror = () => reject(req.error ?? new Error("Failed to load space notes from IndexedDB"));
    });
};

/** Persist or update a single note inside `space` (O(1) single-row IDB write). */
export const idbPutNote = async (space: VaultSpace, note: StoredNote): Promise<void> => {
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, "readwrite");
    tx.objectStore(NOTES_STORE).put({
        storageKey: rowKey(space, note.id),
        space,
        note,
    } satisfies StoredNoteRow);
    await txPromise(tx);
};

/** Persist a batch of notes atomically within a single IndexedDB transaction. */
export const idbPutNotesBatch = async (space: VaultSpace, notes: StoredNote[]): Promise<void> => {
    if (notes.length === 0) return;
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, "readwrite");
    const store = tx.objectStore(NOTES_STORE);
    for (const note of notes) {
        store.put({
            storageKey: rowKey(space, note.id),
            space,
            note,
        } satisfies StoredNoteRow);
    }
    await txPromise(tx);
};

/** Delete a single note by id from `space`. */
export const idbDeleteNote = async (space: VaultSpace, noteId: string): Promise<void> => {
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, "readwrite");
    tx.objectStore(NOTES_STORE).delete(rowKey(space, noteId));
    await txPromise(tx);
};

/** Replace all notes for `space` atomically inside one IndexedDB transaction. */
export const idbReplaceSpaceNotes = async (space: VaultSpace, notes: StoredNote[]): Promise<void> => {
    const db = await openDb();
    const tx = db.transaction(NOTES_STORE, "readwrite");
    const store = tx.objectStore(NOTES_STORE);
    const index = store.index("by_space");
    await new Promise<void>((resolve, reject) => {
        const keysReq = index.getAllKeys(IDBKeyRange.only(space));
        keysReq.onsuccess = () => {
            const keys = keysReq.result ?? [];
            for (const key of keys) {
                store.delete(key);
            }
            for (const note of notes) {
                store.put({
                    storageKey: rowKey(space, note.id),
                    space,
                    note,
                } satisfies StoredNoteRow);
            }
            resolve();
        };
        keysReq.onerror = () => reject(keysReq.error ?? new Error("Failed to clear space keys in IndexedDB"));
    });
    await txPromise(tx);
};

/** Clear all notes and space-prefixed metadata for `space`. */
export const idbClearSpace = async (space: VaultSpace): Promise<void> => {
    const db = await openDb();
    const tx = db.transaction([NOTES_STORE, META_STORE], "readwrite");
    const notesStore = tx.objectStore(NOTES_STORE);
    const notesIndex = notesStore.index("by_space");
    const metaStore = tx.objectStore(META_STORE);

    await Promise.all([
        new Promise<void>((resolve, reject) => {
            const keysReq = notesIndex.getAllKeys(IDBKeyRange.only(space));
            keysReq.onsuccess = () => {
                for (const key of keysReq.result ?? []) {
                    notesStore.delete(key);
                }
                resolve();
            };
            keysReq.onerror = () => reject(keysReq.error);
        }),
        new Promise<void>((resolve, reject) => {
            const metaKeysReq = metaStore.getAllKeys();
            metaKeysReq.onsuccess = () => {
                const scopedPrefix = `:${space}:`;
                const scopedSuffix = `:${space}`;
                for (const key of metaKeysReq.result ?? []) {
                    if (
                        typeof key === "string" &&
                        (key.includes(scopedPrefix) || key.endsWith(scopedSuffix))
                    ) {
                        metaStore.delete(key);
                    }
                }
                resolve();
            };
            metaKeysReq.onerror = () => reject(metaKeysReq.error);
        }),
    ]);

    await txPromise(tx);
};

/** Wipe every note and metadata entry across all spaces (logout / user isolation). */
export const idbClearAll = async (): Promise<void> => {
    const db = await openDb();
    const tx = db.transaction([NOTES_STORE, META_STORE], "readwrite");
    tx.objectStore(NOTES_STORE).clear();
    tx.objectStore(META_STORE).clear();
    await txPromise(tx);
};

/** Read a typed entry from the IndexedDB metadata store (returns null if missing or unavailable). */
export const idbGetMeta = async <T>(key: string): Promise<T | null> => {
    if (!isIndexedDbAvailable()) return null;
    try {
        const db = await openDb();
        return await new Promise<T | null>((resolve, reject) => {
            const tx = db.transaction(META_STORE, "readonly");
            const req = tx.objectStore(META_STORE).get(key);
            req.onsuccess = () => {
                const row = req.result as MetaRow | undefined;
                resolve(row ? (row.value as T) : null);
            };
            req.onerror = () => reject(req.error);
        });
    } catch {
        return null;
    }
};

/** Write a metadata entry to the IndexedDB metadata store cleanly. */
export const idbSetMeta = async <T>(key: string, value: T): Promise<void> => {
    if (!isIndexedDbAvailable()) return;
    try {
        const db = await openDb();
        const tx = db.transaction(META_STORE, "readwrite");
        tx.objectStore(META_STORE).put({ key, value } satisfies MetaRow);
        await txPromise(tx);
    } catch {
        // Non-critical cache write
    }
};

/** Delete all metadata entries whose key starts with `prefix`. */
export const idbDeleteMetaByPrefix = async (prefix: string): Promise<void> => {
    if (!isIndexedDbAvailable()) return;
    try {
        const db = await openDb();
        const tx = db.transaction(META_STORE, "readwrite");
        const store = tx.objectStore(META_STORE);
        await new Promise<void>((resolve, reject) => {
            const req = store.getAllKeys();
            req.onsuccess = () => {
                for (const key of req.result ?? []) {
                    if (typeof key === "string" && key.startsWith(prefix)) {
                        store.delete(key);
                    }
                }
                resolve();
            };
            req.onerror = () => reject(req.error);
        });
        await txPromise(tx);
    } catch {
        // Ignore cleanup errors
    }
};
