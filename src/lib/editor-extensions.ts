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
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PmNode } from "@tiptap/pm/model";
import { findDetectedUrlsInText } from "@/lib/url-detect";
import { getDetectUrlsEnabled } from "@/lib/url-detection-setting";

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
const autoDetectPluginKey = new PluginKey<DecorationSet>("autoDetectUrlLinks");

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

  if (!getDetectUrlsEnabled()) return false;
  if (typeof event.button === "number" && event.button !== 0) return false;

  const detected = (event.target as Element | null)?.closest<HTMLElement>("[data-detected-url]");
  const raw = detected?.getAttribute("data-detected-url");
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
