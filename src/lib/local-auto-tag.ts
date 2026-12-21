// Copyright (c) 2026. Licensed under AGPLv3.
// Zero-quota in-browser rule & existing-label matcher for batch pre-tagging.

import type { Note } from "@/types/note";
import { htmlToPlainText } from "@/utils/note-markdown-format";

interface LocalRule {
  zhTW: string;
  en: string;
  pattern: RegExp;
}

const LOCAL_TAG_RULES: readonly LocalRule[] = [
  { zhTW: "SSH伺服器", en: "SSH", pattern: /\bssh\b|@[0-9]{1,3}\.[0-9]{1,3}|root@/i },
  { zhTW: "Telegram", en: "Telegram", pattern: /\btelegram\b|@[\w]+_bot\b|t\.me\//i },
  { zhTW: "Discord", en: "Discord", pattern: /\bdiscord\b/i },
  { zhTW: "Slack", en: "Slack", pattern: /\bslack\b/i },
  { zhTW: "Docker", en: "Docker", pattern: /\bdocker(?:\s+compose|\s+hub)?\b|dockerfile/i },
  { zhTW: "Git", en: "Git", pattern: /\bgit(?:hub|lab)?\b|\bgit\s+(?:clone|pull|push|commit)\b/i },
  { zhTW: "網路設定", en: "Networking", pattern: /\b(?:mikrotik|dhcp|vlan|vpn|wireguard|tailscale|nginx|cloudflare|dns)\b/i },
  { zhTW: "AI工具", en: "AI", pattern: /\b(?:openai|chatgpt|gpt-?4|claude|gemini|deepseek|groq|ollama|mcp|llm)\b/i },
  { zhTW: "開發筆記", en: "Dev", pattern: /\b(?:api|endpoint|token|oauth|sql|postgres|sqlite|typescript|python|node\.js)\b/i },
  { zhTW: "財務帳單", en: "Finance", pattern: /\b(?:invoice|receipt|bank)\b|銀行|帳號|匯款|發票|保單|保險|信用卡/i },
  { zhTW: "旅遊行程", en: "Travel", pattern: /\b(?:flight|hotel|booking|airbnb)\b|機票|飯店|住宿|行程|護照/i },
  { zhTW: "待辦清單", en: "Checklist", pattern: /(?:^|\n)\s*-\s*\[[ xX]\]\s+/ },
];

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const matchesExistingTag = (haystack: string, tag: string): boolean => {
  const clean = tag.trim();
  if (clean.length < 2) return false;
  // ASCII-only tags require word boundaries so "AI" doesn't match "email" or "wait"
  if (/^[a-zA-Z0-9_-]+$/.test(clean)) {
    const re = new RegExp(`(?<![a-zA-Z0-9_])${escapeRegExp(clean)}(?![a-zA-Z0-9_])`, "i");
    return re.test(haystack);
  }
  return haystack.toLowerCase().includes(clean.toLowerCase());
};

const toPlainText = (html: string): string => {
  if (!html) return "";
  if (typeof DOMParser !== "undefined") {
    return htmlToPlainText(html);
  }
  return html
    .replace(/<br\s*\/?>|<\/(?:p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
};

/**
 * Generates up to 4 tags locally with zero LLM / server requests by matching
 * existing user labels and common technical/life keyword patterns.
 */
export const suggestLocalTags = (
  note: Pick<Note, "title" | "content" | "tags">,
  existingTags: string[],
  locale: string,
): string[] => {
  const plainBody = toPlainText(note.content || "").slice(0, 1500);
  const haystack = `${note.title || ""}\n${plainBody}`;
  if (!haystack.trim()) return [];

  const found: string[] = [];
  const seenLower = new Set(note.tags.map((t) => t.toLowerCase()));

  const addTag = (tag: string) => {
    const clean = tag.trim();
    if (!clean || seenLower.has(clean.toLowerCase())) return;
    seenLower.add(clean.toLowerCase());
    found.push(clean);
  };

  // 1. Prefer reusing user's existing labels first
  for (const tag of existingTags) {
    if (found.length >= 4) break;
    if (matchesExistingTag(haystack, tag)) {
      addTag(tag);
    }
  }

  // 2. Apply built-in keyword rules
  const isEn = locale === "en";
  for (const rule of LOCAL_TAG_RULES) {
    if (found.length >= 4) break;
    if (rule.pattern.test(haystack)) {
      addTag(isEn ? rule.en : rule.zhTW);
    }
  }

  return found.slice(0, 4);
};
