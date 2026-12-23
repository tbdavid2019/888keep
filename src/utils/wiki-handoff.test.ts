import { describe, expect, it } from "vitest";
import type { Note } from "@/types/note";
import { buildWikiHandoffFromNote } from "./wiki-handoff";

describe("buildWikiHandoffFromNote", () => {
    it("encodes a checklist note with CJK title and tags into an 888wiki handoff URL", () => {
        const note: Note = {
            id: "keep-1",
            title: "週末升級清單",
            content: "- [x] 升級 888wiki 套件\n- [ ] 串接 888keep 晉升按鈕",
            type: "list",
            tags: ["wiki", "productivity"],
            isPinned: false,
            isArchived: false,
            createdAt: 1766448000000,
            updatedAt: 1766448000000,
        };

        const result = buildWikiHandoffFromNote(note);
        expect(result.truncated).toBe(false);
        expect(result.url.startsWith("https://wiki.david888.com/#888handoff=")).toBe(true);

        const encoded = result.url.split("#888handoff=")[1];
        const decoded = JSON.parse(
            Buffer.from(encoded.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"),
        );
        expect(decoded.source).toBe("888keep");
        expect(decoded.title).toBe("週末升級清單");
        expect(decoded.content).toContain("- [x] 升級 888wiki 套件");
        expect(decoded.content).toContain("- [ ] 串接 888keep 晉升按鈕");
        expect(decoded.tags).toEqual(["wiki", "productivity"]);
    });
});
