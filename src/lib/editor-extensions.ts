// Copyright (c) 2026. Licensed under AGPLv3.
//
// Shared TipTap extensions used by both NoteEditor and InlineNoteCreator.
// These live here rather than in either component because registering two
// separately-created Link extensions produces "[tiptap warn]: Duplicate
// extension names found: ['link']" and a RangeError (autolink plugin key
// collision) under StrictMode's double-render in dev. See Sentry OPENKEEP-H.
import { Extension } from "@tiptap/react";
import Link from "@tiptap/extension-link";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Node as PmNode } from "@tiptap/pm/model";
import { findDetectedUrlsInText } from "@/lib/url-detect";
import { getDetectUrlsEnabled } from "@/lib/url-detection-setting";
import { findMarkdownInlineSpans } from "@/lib/note-markdown-display";
import { getMarkdownDisplayEnabled } from "@/lib/markdown-display-setting";
import { isImeComposingEvent } from "@/lib/ime";

// Make Enter insert a line break (<br>) in plain paragraphs instead of creating
// a new <p>, while letting headings, lists, blockquotes, and code blocks handle Enter normally.
export const HardBreakOnEnter = Extension.create({
  name: "hardBreakOnEnter",
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { $from } = this.editor.state.selection;
        if ($from.parent.type.name !== "paragraph" || $from.depth !== 1) {
          return false;
        }
        return this.editor.commands.setHardBreak();
      },
    };
  },
});

// By default in TipTap, Link's inclusive() returns this.options.autolink (true),
// which means typing immediately after a link causes new text to be swallowed
// inside the link mark. Setting inclusive: false ensures newly typed text
// remains plain text.
export const CustomLink = Link.extend({
  inclusive: false,
});

// Shared config for the link extension, so both editors behave identically.
export const LINK_OPTIONS = {
  openOnClick: true,
  autolink: true,
  linkOnPaste: true,
  HTMLAttributes: {
    class: "underline decoration-info/60 text-info hover:text-info/80 cursor-pointer",
  },
} as const;

export const AUTO_DETECT_URL_META = "autoDetectUrlChanged";
export const MARKDOWN_DISPLAY_META = "markdownDisplayChanged";
const autoDetectPluginKey = new PluginKey<DecorationSet>("autoDetectUrlLinks");
const markdownDisplayPluginKey = new PluginKey<MarkdownPluginState>("markdownDisplay");

const buildUrlDecorations = (doc: PmNode): DecorationSet => {
  if (!getDetectUrlsEnabled()) return DecorationSet.empty;

  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock") return false;
    if (!node.isText || !node.text) return;
    if (node.marks.some((mark) => mark.type.name === "link" || mark.type.name === "code")) {
      return;
    }

    for (const match of findDetectedUrlsInText(node.text)) {
      decorations.push(
        Decoration.inline(pos + match.start, pos + match.end, {
          class: "underline decoration-info/60 text-info hover:text-info/80 cursor-pointer break-all",
          "data-detected-url": match.href,
          role: "link",
          title: match.href,
        }),
      );
    }
  });

  return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
};

/**
 * Display-only plain-text URL detector (ProseMirror Decorations).
 * Never mutates note HTML or marks untouched notes dirty on open.
 */
export const AutoDetectUrlLinks = Extension.create({
  name: "autoDetectUrlLinks",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: autoDetectPluginKey,
        state: {
          init: (_config, state) => buildUrlDecorations(state.doc),
          apply: (tr, oldSet, _oldState, newState) => {
            if (tr.docChanged || tr.getMeta(AUTO_DETECT_URL_META) !== undefined) {
              return buildUrlDecorations(newState.doc);
            }
            return oldSet;
          },
        },
        props: {
          decorations(state) {
            return autoDetectPluginKey.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

const MD_HEADING_RE = /^(#{1,6})(\s+)(.+)$/;
const MD_HR_RE = /^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/;
const MD_QUOTE_RE = /^>(\s?)(.*)$/;
const MD_UL_RE = /^([-*]\s+)(.+)$/;
const MD_OL_RE = /^(\d+\.\s+)(.+)$/;
const MD_FENCE_RE = /^```/;

interface PmTextRun {
  textStart: number;
  textEnd: number;
  pmStart: number;
  hasLinkOrCodeMark: boolean;
}

const mapOffsetToPm = (runs: PmTextRun[], offset: number): number | null => {
  for (const run of runs) {
    if (offset >= run.textStart && offset <= run.textEnd) {
      return run.pmStart + (offset - run.textStart);
    }
  }
  return null;
};

const addInlineDecor = (
  decorations: Decoration[],
  runs: PmTextRun[],
  startOffset: number,
  endOffset: number,
  attrs: Record<string, string>,
) => {
  if (endOffset <= startOffset) return;
  for (const run of runs) {
    if (run.hasLinkOrCodeMark) continue;
    const segStart = Math.max(startOffset, run.textStart);
    const segEnd = Math.min(endOffset, run.textEnd);
    if (segEnd > segStart) {
      const from = run.pmStart + (segStart - run.textStart);
      const to = run.pmStart + (segEnd - run.textStart);
      decorations.push(Decoration.inline(from, to, attrs));
    }
  }
};

export const buildMarkdownDecorations = (
  doc: PmNode,
  activeCursorPos: number | null = null,
): DecorationSet => {
  if (!getMarkdownDisplayEnabled()) return DecorationSet.empty;

  const decorations: Decoration[] = [];
  let inCodeFence = false;

  doc.forEach((blockNode, blockOffset) => {
    if (blockNode.type.name !== "paragraph") {
      inCodeFence = false;
      return;
    }

    // Split paragraph children across <br> (hardBreak) into logical lines
    interface LogicalLine {
      text: string;
      runs: PmTextRun[];
    }
    const lines: LogicalLine[] = [{ text: "", runs: [] }];
    const contentBase = blockOffset + 1;

    blockNode.forEach((child, childOffset) => {
      if (child.type.name === "hardBreak") {
        lines.push({ text: "", runs: [] });
        return;
      }
      if (!child.isText || !child.text) return;
      const cur = lines[lines.length - 1];
      const textStart = cur.text.length;
      cur.text += child.text;
      cur.runs.push({
        textStart,
        textEnd: cur.text.length,
        pmStart: contentBase + childOffset,
        hasLinkOrCodeMark: child.marks.some(
          (m) => m.type.name === "link" || m.type.name === "code",
        ),
      });
    });

    for (const line of lines) {
      const lineText = line.text;
      const trimmed = lineText.trim();
      const firstRun = line.runs[0];
      const lastRun = line.runs[line.runs.length - 1];
      const linePmStart = firstRun ? firstRun.pmStart : null;
      const linePmEnd = lastRun ? lastRun.pmStart + (lastRun.textEnd - lastRun.textStart) : null;
      const isActiveLine =
        activeCursorPos !== null &&
        linePmStart !== null &&
        linePmEnd !== null &&
        activeCursorPos >= linePmStart &&
        activeCursorPos <= linePmEnd;

      const syntaxClass = isActiveLine ? "text-muted-foreground/50" : "md-live-syntax-hide";

      if (MD_FENCE_RE.test(trimmed)) {
        inCodeFence = !inCodeFence;
        addInlineDecor(decorations, line.runs, 0, lineText.length, {
          class: isActiveLine ? "font-mono text-xs text-muted-foreground/75" : "md-live-fence-hide",
        });
        continue;
      }

      if (inCodeFence) {
        addInlineDecor(decorations, line.runs, 0, lineText.length, {
          class: "font-mono text-[0.92em] bg-muted/75 rounded px-1",
        });
        continue;
      }

      if (!lineText) continue;

      if (MD_HR_RE.test(trimmed)) {
        addInlineDecor(decorations, line.runs, 0, lineText.length, {
          class: isActiveLine ? "text-muted-foreground/60 tracking-widest" : "md-live-hr",
        });
        continue;
      }

      let contentStartOffset = 0;
      const headingMatch = lineText.match(MD_HEADING_RE);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const markerEnd = headingMatch[1].length + headingMatch[2].length;
        addInlineDecor(decorations, line.runs, 0, markerEnd, {
          class: isActiveLine ? "text-muted-foreground/50 font-mono" : "md-live-syntax-hide",
        });
        const headingClass =
          level === 1
            ? "text-[1.35em] font-bold"
            : level === 2
              ? "text-[1.2em] font-bold"
              : level === 3
                ? "text-[1.08em] font-bold"
                : "font-bold";
        addInlineDecor(decorations, line.runs, markerEnd, lineText.length, {
          class: headingClass,
        });
        contentStartOffset = markerEnd;
      } else {
        const quoteMatch = lineText.match(MD_QUOTE_RE);
        if (quoteMatch) {
          const markerEnd = 1 + quoteMatch[1].length;
          addInlineDecor(decorations, line.runs, 0, markerEnd, {
            class: isActiveLine ? "text-brand font-bold font-mono" : "md-live-quote-marker",
          });
          addInlineDecor(decorations, line.runs, markerEnd, lineText.length, {
            class: "italic text-muted-foreground",
          });
          contentStartOffset = markerEnd;
        } else {
          const ulMatch = lineText.match(MD_UL_RE);
          if (ulMatch) {
            const markerEnd = ulMatch[1].length;
            addInlineDecor(decorations, line.runs, 0, markerEnd, {
              class: isActiveLine ? "font-mono font-semibold text-brand" : "md-live-ul-marker",
            });
            contentStartOffset = markerEnd;
          } else {
            const olMatch = lineText.match(MD_OL_RE);
            if (olMatch) {
              const markerEnd = olMatch[1].length;
              addInlineDecor(decorations, line.runs, 0, markerEnd, {
                class: "font-semibold text-brand",
              });
              contentStartOffset = markerEnd;
            }
          }
        }
      }

      // Inline Markdown formatting inside the remaining text
      const inlineSlice = lineText.slice(contentStartOffset);
      for (const span of findMarkdownInlineSpans(inlineSlice)) {
        const absStart = contentStartOffset + span.start;
        const absEnd = contentStartOffset + span.end;
        const absInnerStart = contentStartOffset + span.innerStart;
        const absInnerEnd = contentStartOffset + span.innerEnd;

        addInlineDecor(decorations, line.runs, absStart, absInnerStart, {
          class: syntaxClass,
        });
        addInlineDecor(decorations, line.runs, absInnerEnd, absEnd, {
          class: syntaxClass,
        });

        switch (span.kind) {
          case "code":
            addInlineDecor(decorations, line.runs, absInnerStart, absInnerEnd, {
              class: "font-mono text-[0.92em] bg-muted/75 rounded px-1 py-0.5",
            });
            break;
          case "bold":
            addInlineDecor(decorations, line.runs, absInnerStart, absInnerEnd, {
              class: "font-bold",
            });
            break;
          case "italic":
            addInlineDecor(decorations, line.runs, absInnerStart, absInnerEnd, {
              class: "italic",
            });
            break;
          case "strike":
            addInlineDecor(decorations, line.runs, absInnerStart, absInnerEnd, {
              class: "line-through text-muted-foreground",
            });
            break;
          case "link": {
            const pmFrom = mapOffsetToPm(line.runs, absInnerStart);
            const pmTo = mapOffsetToPm(line.runs, absInnerEnd);
            if (pmFrom !== null && pmTo !== null && pmTo > pmFrom && span.href) {
              addInlineDecor(decorations, line.runs, absInnerStart, absInnerEnd, {
                class: "underline decoration-info/60 text-info hover:text-info/80 cursor-pointer",
                "data-markdown-link": span.href,
                role: "link",
                title: span.href,
              });
            }
            break;
          }
        }
      }
    }
  });

  return decorations.length > 0 ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
};

interface MarkdownPluginState {
  userInteracted: boolean;
  decorations: DecorationSet;
}

/**
 * Display-only Markdown Live Preview (ProseMirror Decorations) for NoteEditor & InlineNoteCreator.
 * Hides syntax delimiters on non-active lines (like Obsidian Live Preview) without mutating note HTML.
 */
export const MarkdownDisplayLinks = Extension.create({
  name: "markdownDisplay",
  addProseMirrorPlugins() {
    const markUserInteracted = (view: EditorView) => {
      const prev = markdownDisplayPluginKey.getState(view.state);
      if (!prev?.userInteracted) {
        queueMicrotask(() => {
          if (!view.isDestroyed) {
            view.dispatch(view.state.tr.setMeta(MARKDOWN_DISPLAY_META, "interact"));
          }
        });
      }
      return false;
    };

    return [
      new Plugin<MarkdownPluginState>({
        key: markdownDisplayPluginKey,
        state: {
          init: (_config, state) => ({
            userInteracted: false,
            decorations: buildMarkdownDecorations(state.doc, null),
          }),
          apply: (tr, oldState, _oldState, newState) => {
            const meta = tr.getMeta(MARKDOWN_DISPLAY_META);
            let nextInteracted = oldState.userInteracted;
            if (meta === "interact") nextInteracted = true;
            else if (meta === "blur" || meta === "reset") nextInteracted = false;

            const interactedChanged = nextInteracted !== oldState.userInteracted;
            if (tr.docChanged || meta !== undefined || (nextInteracted && tr.selectionSet) || interactedChanged) {
              const activePos = nextInteracted ? newState.selection.$from.pos : null;
              return {
                userInteracted: nextInteracted,
                decorations: buildMarkdownDecorations(newState.doc, activePos),
              };
            }
            return oldState;
          },
        },
        props: {
          decorations(state) {
            return markdownDisplayPluginKey.getState(state)?.decorations ?? DecorationSet.empty;
          },
          handleDOMEvents: {
            mousedown: (view) => markUserInteracted(view),
            touchstart: (view) => markUserInteracted(view),
            keydown: (view, event) => {
              if (isImeComposingEvent(event)) {
                return false;
              }
              if (["Escape", "Tab", "Shift", "Control", "Alt", "Meta"].includes(event.key)) {
                return false;
              }
              return markUserInteracted(view);
            },
            blur: (view) => {
              const prev = markdownDisplayPluginKey.getState(view.state);
              if (prev?.userInteracted) {
                queueMicrotask(() => {
                  if (!view.isDestroyed) {
                    view.dispatch(view.state.tr.setMeta(MARKDOWN_DISPLAY_META, "blur"));
                  }
                });
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});

// For both editors' editorProps.handleClick, which runs before the Link
// extension's own click handler. That handler passes the link straight to
// window.open, which throws on an address that isn't a valid URL, such as the
// broken links ChatGPT's copied HTML can contain (Sentry OPENKEEP-1M). Claiming
// the click leaves the caret in the text; the link itself is kept as it is, so
// opening a note never changes it.
export const handleInvalidLinkClick = (
  _view: unknown,
  _pos: number,
  event: MouseEvent,
): boolean => {
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>("a[href]");
  if (!link) return false;
  try {
    // Not URL.canParse: old Android WebViews don't have it. link.href is
    // already absolute, or the raw attribute if it couldn't be parsed.
    new URL(link.href);
    return false;
  } catch {
    return true;
  }
};

/**
 * Handles clicks on both stored <a> links (safely guarding invalid URLs)
 * and display-only auto-detected URL decorations when enabled.
 */
export const handleEditorLinkClick = (
  view: unknown,
  pos: number,
  event: MouseEvent,
): boolean => {
  if (handleInvalidLinkClick(view, pos, event)) return true;

  if (typeof event.button === "number" && event.button !== 0) return false;

  const targetEl = event.target as Element | null;
  const mdLink = getMarkdownDisplayEnabled()
    ? targetEl?.closest<HTMLElement>("[data-markdown-link]")?.getAttribute("data-markdown-link")
    : null;
  const detectedUrl = getDetectUrlsEnabled()
    ? targetEl?.closest<HTMLElement>("[data-detected-url]")?.getAttribute("data-detected-url")
    : null;
  const raw = mdLink || detectedUrl;
  if (!raw) return false;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    event.preventDefault();
    window.open(parsed.href, "_blank", "noopener,noreferrer");
    return true;
  } catch {
    return false;
  }
};
