// Copyright (c) 2026. Licensed under AGPLv3.
import type { Note } from "@/types/note";
import { noteToPlainText } from "@/utils/note-plain-text";

export const DEFAULT_WIKI_BASE_URL = "https://wiki.david888.com";
const MAX_HANDOFF_BYTES = 60_000;

function bytesToBase64Url(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]);
    }
    const b64 = typeof btoa === "function"
        ? btoa(binary)
        : Buffer.from(bytes).toString("base64");
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface WikiHandoffResult {
    url: string;
    markdown: string;
    truncated: boolean;
}

export function buildWikiHandoffFromNote(
    note: Note,
    wikiBaseUrl: string = DEFAULT_WIKI_BASE_URL,
): WikiHandoffResult {
    const title = (note.title || "").trim();
    const rawBody = note.type === "list"
        ? (note.content || "").trim()
        : noteToPlainText({ ...note, title: "" }).trim();

    const tags = Array.isArray(note.tags)
        ? note.tags.map((tag) => tag.trim()).filter(Boolean)
        : [];

    const payload = {
        source: "888keep",
        title,
        content: rawBody,
        tags,
        format: "md",
    };

    const normalizedBase = wikiBaseUrl.replace(/\/+$/, "");
    let encoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
    let truncated = false;

    if (encoded.length > MAX_HANDOFF_BYTES) {
        truncated = true;
        const shortPayload = {
            ...payload,
            content: rawBody.slice(0, 12_000) + "\n\n...(content truncated due to URL limit)",
        };
        encoded = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(shortPayload)));
    }

    const parts: string[] = [];
    if (title) parts.push(`# ${title}`);
    if (rawBody) parts.push(rawBody);
    if (tags.length > 0) {
        parts.push(tags.map((tag) => (tag.startsWith("#") ? tag : `#${tag}`)).join(" "));
    }

    return {
        url: `${normalizedBase}/#888handoff=${encoded}`,
        markdown: parts.join("\n\n"),
        truncated,
    };
}
