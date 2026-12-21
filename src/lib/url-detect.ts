// Copyright (c) 2026. Licensed under AGPLv3.
// Shared plain-text URL detection for TipTap view decorations and checklist link highlights.

export interface DetectedUrlMatch {
  start: number;
  end: number;
  rawUrl: string;
  href: string;
}

const URL_CANDIDATE_REGEX = /(https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+)/gi;
const TRAILING_PUNCTUATION_REGEX = /[.,;:!?)'"。，、；：！？）】」』》\]}]+$/;

const countChar = (str: string, ch: string): number => {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === ch) count += 1;
  }
  return count;
};

/**
 * Extract valid http/https URLs from plain text, trimming trailing punctuation
 * while preserving balanced parentheses in paths (e.g. Wikipedia links).
 */
export const findDetectedUrlsInText = (text: string): DetectedUrlMatch[] => {
  if (!text) return [];
  const matches: DetectedUrlMatch[] = [];
  URL_CANDIDATE_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = URL_CANDIDATE_REGEX.exec(text)) !== null) {
    let rawUrl = match[0];

    // Trim trailing sentence/CJK punctuation first, then restore balanced ')' if needed
    const punct = rawUrl.match(TRAILING_PUNCTUATION_REGEX)?.[0] ?? "";
    if (punct) {
      let stripped = rawUrl.slice(0, -punct.length);
      // Re-attach leading ')' from stripped punctuation when balanced with '(' in URL
      let idx = 0;
      while (idx < punct.length && punct[idx] === ")" && countChar(stripped, "(") > countChar(stripped, ")")) {
        stripped += ")";
        idx += 1;
      }
      rawUrl = stripped;
    }

    if (!rawUrl) continue;
    const href = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(rawUrl)
      ? rawUrl
      : `https://${rawUrl}`;

    try {
      const parsed = new URL(href);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
      if (!parsed.hostname || !parsed.hostname.includes(".")) continue;
    } catch {
      continue;
    }

    matches.push({
      start: match.index,
      end: match.index + rawUrl.length,
      rawUrl,
      href,
    });
  }

  return matches;
};
