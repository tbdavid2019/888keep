// Copyright (c) 2026. Licensed under AGPLv3.
// Non-destructive display-only Markdown rendering for NoteCard HTML and
// shared inline/block Markdown matching for the TipTap editor decoration plugin.

import { sanitizeNoteHtml } from "@/lib/note-html-sanitizer";

export interface MarkdownInlineMatch {
  kind: "code" | "link" | "bold" | "italic" | "strike";
  start: number;
  end: number;
  /** Offset range of the inner visible content (excluding delimiter syntax). */
  innerStart: number;
  innerEnd: number;
  href?: string;
}

const SAFE_LINK_PROTOCOL_RE = /^(?:https?:|mailto:)/i;

export const isSafeMarkdownHref = (raw: string): string | null => {
  try {
    const parsed = new URL(raw.trim());
    return SAFE_LINK_PROTOCOL_RE.test(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
};

/**
 * Find non-overlapping inline Markdown spans in a single plain-text line:
 * `code`, [label](url), **bold** / __bold__, *italic* / _italic_, ~~strike~~.
 * Guards against snake_case identifiers (`re_YY5z_6m1`) and URLs inside spans.
 */
export const findMarkdownInlineSpans = (text: string): MarkdownInlineMatch[] => {
  if (!text) return [];
  const matches: MarkdownInlineMatch[] = [];
  const occupied: Array<{ start: number; end: number }> = [];

  const isFree = (start: number, end: number) =>
    !occupied.some((o) => start < o.end && end > o.start);
  const claim = (m: MarkdownInlineMatch) => {
    matches.push(m);
    occupied.push({ start: m.start, end: m.end });
  };

  // 1. Inline code (`...`) first so markers inside code are ignored
  for (const m of text.matchAll(/`([^`\n]+?)`/g)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (isFree(start, end)) {
      claim({ kind: "code", start, end, innerStart: start + 1, innerEnd: end - 1 });
    }
  }

  // 2. Markdown links [label](https://...)
  for (const m of text.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (!isFree(start, end)) continue;
    const href = isSafeMarkdownHref(m[2]);
    if (!href) continue;
    claim({
      kind: "link",
      start,
      end,
      innerStart: start + 1,
      innerEnd: start + 1 + m[1].length,
      href,
    });
  }

  // 3. Bold (**text** or __text__)
  for (const m of text.matchAll(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (m[1] === "__") {
      const prev = start > 0 ? text[start - 1] : "";
      const next = end < text.length ? text[end] : "";
      if (/[A-Za-z0-9]/.test(prev) || /[A-Za-z0-9]/.test(next)) continue;
    }
    if (isFree(start, end)) {
      claim({ kind: "bold", start, end, innerStart: start + 2, innerEnd: end - 2 });
    }
  }

  // 4. Strikethrough (~~text~~)
  for (const m of text.matchAll(/~~(?=\S)(.+?)(?<=\S)~~/g)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (isFree(start, end)) {
      claim({ kind: "strike", start, end, innerStart: start + 2, innerEnd: end - 2 });
    }
  }

  // 5. Italic (*text* or _text_) — never trigger inside snake_case/URLs
  for (const m of text.matchAll(/(?<!\*)(\*|_)(?!\1)(?=\S)(.+?)(?<=\S)\1(?!\1)/g)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const prev = start > 0 ? text[start - 1] : "";
    const next = end < text.length ? text[end] : "";
    if (m[1] === "_" && (/[A-Za-z0-9]/.test(prev) || /[A-Za-z0-9]/.test(next))) continue;
    if (m[1] === "*" && (prev === "*" || next === "*")) continue;
    if (isFree(start, end)) {
      claim({ kind: "italic", start, end, innerStart: start + 1, innerEnd: end - 1 });
    }
  }

  matches.sort((a, b) => a.start - b.start);
  return matches;
};

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeAttr = (value: string): string =>
  escapeHtml(value).replace(/"/g, "&quot;");

const renderInlinePlainSegment = (text: string): string => {
  const spans = findMarkdownInlineSpans(text);
  if (spans.length === 0) return escapeHtml(text);

  let out = "";
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) {
      out += escapeHtml(text.slice(cursor, span.start));
    }
    const inner = escapeHtml(text.slice(span.innerStart, span.innerEnd));
    switch (span.kind) {
      case "code":
        out += `<code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">${inner}</code>`;
        break;
      case "link":
        out += `<a href="${escapeAttr(span.href || "")}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
        break;
      case "bold":
        out += `<strong>${inner}</strong>`;
        break;
      case "italic":
        out += `<em>${inner}</em>`;
        break;
      case "strike":
        out += `<del>${inner}</del>`;
        break;
    }
    cursor = span.end;
  }
  if (cursor < text.length) {
    out += escapeHtml(text.slice(cursor));
  }
  return out;
};

/**
 * Transform inline Markdown inside an HTML fragment belonging to one line,
 * leaving existing HTML tags (`<strong>`, `<a>`, `<code>`, etc.) and their
 * inner text untouched so rich formatting is preserved.
 */
const renderLineHtmlInlineMarkdown = (lineHtml: string): string => {
  if (!lineHtml) return "";
  if (!lineHtml.includes("<")) return renderInlinePlainSegment(lineHtml);

  const tokens = lineHtml.split(/(<[^>]+>)/g);
  let out = "";
  let skipDepth = 0;
  for (const token of tokens) {
    if (!token) continue;
    if (token.startsWith("<")) {
      const tagMatch = token.match(/^<\/?\s*([a-z0-9]+)/i);
      const tag = tagMatch?.[1]?.toLowerCase();
      if (tag === "a" || tag === "code" || tag === "pre") {
        if (token.startsWith("</")) {
          skipDepth = Math.max(0, skipDepth - 1);
        } else if (!token.endsWith("/>")) {
          skipDepth += 1;
        }
      }
      out += token;
      continue;
    }
    out += skipDepth > 0 ? token : renderInlinePlainSegment(token);
  }
  return out;
};

const extractPlainTextForLine = (lineHtml: string): string => {
  if (!lineHtml.includes("<")) return lineHtml;
  return lineHtml
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
};

const HEADING_RE = /^(#{1,6})\s+(.+)$/;
const HR_RE = /^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/;
const QUOTE_RE = /^>\s?(.*)$/;
const UL_RE = /^[-*]\s+(.+)$/;
const OL_RE = /^(\d+)\.\s+(.+)$/;
const FENCE_RE = /^```(.*)$/;

const renderLinesToMarkdownHtml = (lineHtmls: string[]): string => {
  const out: string[] = [];
  let inCodeFence = false;
  let codeLines: string[] = [];
  let listKind: "ul" | "ol" | null = null;
  let listItems: string[] = [];

  const flushList = () => {
    if (!listKind) return;
    out.push(`<${listKind}>${listItems.map((item) => `<li>${item}</li>`).join("")}</${listKind}>`);
    listKind = null;
    listItems = [];
  };

  for (const rawLineHtml of lineHtmls) {
    const plain = extractPlainTextForLine(rawLineHtml).trimEnd();
    const trimmed = plain.trim();

    if (inCodeFence) {
      if (FENCE_RE.test(trimmed)) {
        out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        inCodeFence = false;
        codeLines = [];
      } else {
        codeLines.push(plain);
      }
      continue;
    }

    if (FENCE_RE.test(trimmed)) {
      flushList();
      inCodeFence = true;
      codeLines = [];
      continue;
    }

    // Only treat plain-text lines (without wrapping HTML block tags) as block syntax
    const canParseBlock = !/^<(?:h[1-6]|ul|ol|li|blockquote|pre)\b/i.test(rawLineHtml.trim());

    if (canParseBlock && HR_RE.test(trimmed)) {
      flushList();
      out.push("<hr />");
      continue;
    }

    const headingMatch = canParseBlock ? rawLineHtml.match(HEADING_RE) : null;
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      out.push(`<h${level}>${renderLineHtmlInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }

    const ulMatch = canParseBlock ? rawLineHtml.match(UL_RE) : null;
    if (ulMatch) {
      if (listKind !== "ul") {
        flushList();
        listKind = "ul";
      }
      listItems.push(renderLineHtmlInlineMarkdown(ulMatch[1]));
      continue;
    }

    const olMatch = canParseBlock ? rawLineHtml.match(OL_RE) : null;
    if (olMatch) {
      if (listKind !== "ol") {
        flushList();
        listKind = "ol";
      }
      listItems.push(renderLineHtmlInlineMarkdown(olMatch[2]));
      continue;
    }

    flushList();

    const quoteMatch = canParseBlock ? rawLineHtml.match(QUOTE_RE) : null;
    if (quoteMatch) {
      out.push(`<blockquote><p>${renderLineHtmlInlineMarkdown(quoteMatch[1])}</p></blockquote>`);
      continue;
    }

    if (!rawLineHtml.trim()) {
      out.push("<p></p>");
    } else {
      out.push(`<p>${renderLineHtmlInlineMarkdown(rawLineHtml)}</p>`);
    }
  }

  flushList();
  if (inCodeFence) {
    out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }

  return out.join("");
};

const mdRenderCache = new Map<string, string>();
const MD_CACHE_MAX = 1000;

/**
 * Convert stored note HTML (or plain text) into display HTML with Markdown
 * rendered cleanly, then sanitize with DOMPurify. Never mutates input.
 */
export const renderNoteHtmlWithMarkdown = (content: string): string => {
  if (!content) return "";
  const cached = mdRenderCache.get(content);
  if (cached !== undefined) return cached;

  let transformed: string;
  if (!content.includes("<")) {
    transformed = renderLinesToMarkdownHtml(content.split(/\r?\n/));
  } else if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(content, "text/html");
    const lines: string[] = [];
    let currentLine = "";

    const pushLine = () => {
      lines.push(currentLine);
      currentLine = "";
    };

    for (const node of Array.from(doc.body.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const textLines = (node.textContent || "").split(/\r?\n/);
        textLines.forEach((part, idx) => {
          if (idx > 0) pushLine();
          currentLine += escapeHtml(part);
        });
        continue;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      if (tag === "p" || tag === "div") {
        if (currentLine) pushLine();
        const parts = el.innerHTML.split(/<br\s*\/?>/gi);
        for (const part of parts) {
          lines.push(part);
        }
      } else if (tag === "br") {
        pushLine();
      } else {
        if (currentLine) pushLine();
        // Existing rich block elements (<pre>, <ul>, <ol>, <h1>..<h6>, <blockquote>) pass straight through
        lines.push(el.outerHTML);
      }
    }
    if (currentLine) pushLine();
    transformed = renderLinesToMarkdownHtml(lines);
  } else {
    transformed = content;
  }

  const sanitized = sanitizeNoteHtml(transformed);
  if (mdRenderCache.size >= MD_CACHE_MAX) {
    mdRenderCache.clear();
  }
  mdRenderCache.set(content, sanitized);
  return sanitized;
};
