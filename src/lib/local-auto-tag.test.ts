// Copyright (c) 2026. Licensed under AGPLv3.
import { describe, expect, it } from "vitest";
import { suggestLocalTags } from "./local-auto-tag";

describe("suggestLocalTags (zero-quota local pre-tagger)", () => {
  it("reuses existing user labels with ASCII word-boundary protection", () => {
    const tags = suggestLocalTags(
      {
        title: "GLSoft server setup",
        content: "<p>Check email wait list for AI tools</p>",
        tags: [],
      },
      ["GLSoft", "AI", "mail"],
      "zh-TW",
    );
    expect(tags).toContain("GLSoft");
    expect(tags).toContain("AI");
    // "mail" must not match inside "email"
    expect(tags).not.toContain("mail");
  });

  it("detects common technical and life rules without calling any LLM", () => {
    const tags = suggestLocalTags(
      {
        title: "telegram summary",
        content: "<p>@quantaar_bot ssh david@10.111.111.8 docker compose</p>",
        tags: [],
      },
      [],
      "zh-TW",
    );
    expect(tags).toContain("Telegram");
    expect(tags).toContain("SSH伺服器");
    expect(tags).toContain("Docker");
    expect(tags.length).toBeLessThanOrEqual(4);
  });

  it("skips already-applied tags and empty notes", () => {
    expect(
      suggestLocalTags({ title: "", content: "", tags: [] }, ["GLSoft"], "zh-TW"),
    ).toEqual([]);

    const tags = suggestLocalTags(
      { title: "Docker hub", content: "", tags: ["Docker"] },
      ["Docker"],
      "en",
    );
    expect(tags).not.toContain("Docker");
  });
});
