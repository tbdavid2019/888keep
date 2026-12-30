# Changelog | 更新紀錄

This project records changes chronologically by **date (`YYYY-MM-DD`)** rather than semantic version numbers.
本專案變更紀錄以**日期（`YYYY-MM-DD`）**為主軸記錄，不使用語意化版本號。

---

## 2026-12-30

### English
- **Security dependency updates (Dependabot)**: `mcp-server` zod `3.25.76` → `4.6.7` (major upgrade; `@modelcontextprotocol/sdk` peer range already allows zod 4, and an `overrides` pin forces the `@anthropic-ai/mcpb` dev tool onto the same zod 4 so no vulnerable zod 3 copy remains). Tauri `2.12.7` → `2.13.1` (with wry `0.58.2`, tao `0.38.0`, muda `0.22.3`), which moves the Linux GTK stack to gtk `0.19.0` / glib `0.22.11` and clears the glib `VariantStrIter` unsoundness alert (fixed in glib 0.20). `rust-version` raised `1.90` → `1.94` to match the new Tauri plugin MSRV. Follow-up: `tauri-plugin-http` crate `2.9.0` → `2.10.0` to match `@tauri-apps/plugin-http` (Linux desktop build version check), and minimatch `11.0.10` → `11.0.30` via a `minimatch@11` override for the newly published GHSA-p9q2-3w37-w9wr.

### 繁體中文
- **安全相依更新（Dependabot）**：`mcp-server` zod `3.25.76` → `4.6.7`（大版升級；`@modelcontextprotocol/sdk` peer 範圍已允許 zod 4，並以 `overrides` 釘版讓 `@anthropic-ai/mcpb` dev 工具共用同一份 zod 4，不留有漏洞的 zod 3 副本）。Tauri `2.12.7` → `2.13.1`（連同 wry `0.58.2`、tao `0.38.0`、muda `0.22.3`），Linux GTK 堆疊升至 gtk `0.19.0` / glib `0.22.11`，清除 glib `VariantStrIter` unsoundness 警示（glib 0.20 已修復）。`rust-version` 由 `1.90` 提高至 `1.94` 以符合新版 Tauri plugin 的 MSRV。後續修正：`tauri-plugin-http` crate `2.9.0` → `2.10.0` 對齊 `@tauri-apps/plugin-http`（Linux desktop build 版本檢查），並以 `minimatch@11` override 將 minimatch `11.0.10` → `11.0.30`，修復新發布的 GHSA-p9q2-3w37-w9wr。

## 2026-12-29

- **Node.js 執行環境 (`24.21.0` → `24.24.0`)**：自動更新 `.nvmrc` 至 `24.24.0`。
- **PNPM 正式相依自動更新**：`@tiptap/extension-character-count` (`3.35.1` → `3.35.3`), `@tiptap/extension-link` (`3.35.1` → `3.35.3`), `@tiptap/extension-placeholder` (`3.35.1` → `3.35.3`), `@tiptap/pm` (`3.35.1` → `3.35.3`), `@tiptap/react` (`3.35.1` → `3.35.3`), `@tiptap/starter-kit` (`3.35.1` → `3.35.3`), `@radix-ui/react-toggle` (`1.2.2` → `1.2.7`), `@radix-ui/react-toggle-group` (`1.2.2` → `1.2.7`), `@azure/msal-browser` (`4.27.0` → `4.30.0`), `@capacitor/android` (`8.6.3` → `8.7.2`), `@capacitor/app` (`8.1.2` → `8.1.3`), `@capacitor/browser` (`8.0.5` → `8.0.6`), `@capacitor/cli` (`8.6.3` → `8.7.2`), `@capacitor/core` (`8.6.3` → `8.7.2`), `@capacitor/device` (`8.0.3` → `8.0.4`), `@capacitor/filesystem` (`8.1.6` → `8.1.7`), `@capacitor/ios` (`8.6.3` → `8.7.2`), `@capacitor/keyboard` (`8.0.6` → `8.0.7`), `@capacitor/local-notifications` (`8.3.1` → `8.3.2`), `@capacitor/share` (`8.0.3` → `8.0.4`), `@fontsource-variable/google-sans-flex` (`5.3.2` → `5.3.5`), `@fontsource-variable/vazirmatn` (`5.3.0` → `5.3.1`), `@radix-ui/react-alert-dialog` (`1.2.2` → `1.2.8`), `@radix-ui/react-checkbox` (`1.4.2` → `1.4.8`), `@radix-ui/react-dialog` (`1.3.2` → `1.3.8`), `@radix-ui/react-direction` (`1.2.1` → `1.2.2`), `@radix-ui/react-dropdown-menu` (`2.2.2` → `2.3.3`), `@radix-ui/react-label` (`2.1.18` → `2.1.23`), `@radix-ui/react-popover` (`1.3.2` → `1.5.1`), `@radix-ui/react-scroll-area` (`1.4.1` → `1.4.7`), `@radix-ui/react-slot` (`1.5.1` → `1.5.6`), `@radix-ui/react-switch` (`1.4.2` → `1.4.8`), `@radix-ui/react-tooltip` (`1.4.2` → `1.5.3`), `@supabase/supabase-js` (`2.120.0` → `2.121.0`), `@tanstack/react-query` (`5.108.5` → `5.109.0`), `@tauri-apps/api` (`2.12.5` → `2.13.0`), `@tauri-apps/plugin-dialog` (`2.8.4` → `2.9.0`), `@tauri-apps/plugin-fs` (`2.7.1` → `2.8.0`), `@tauri-apps/plugin-http` (`2.9.0` → `2.10.0`), `dompurify` (`3.5.1` → `3.5.2`), `i18next` (`27.2.12` → `27.2.17`), `lucide-react` (`1.88.0` → `1.96.0`), `react-router-dom` (`7.18.7` → `7.18.8`), `tailwind-merge` (`2.6.0` → `2.6.2`)。
- **PNPM 開發相依自動更新**：`@tauri-apps/cli` (`2.12.6` → `2.13.1`), `@types/node` (`22.20.5` → `22.20.8`), `@types/react` (`18.3.20` → `18.3.33`), `@types/react-dom` (`18.3.6` → `18.3.7`), `eslint` (`10.16.0` → `10.17.0`), `globals` (`17.15.0` → `17.15.1`), `postcss` (`8.5.34` → `8.5.35`), `tailwindcss` (`3.4.17` → `3.4.19`), `typescript` (`5.8.3` → `5.9.3`), `typescript-eslint` (`8.74.0` → `8.77.0`), `vite` (`8.4.1` → `8.4.6`), `wrangler` (`4.175.0` → `4.177.0`)。

## 2026-12-26

### English
- **Comprehensive IME Composition Guard (`src/lib/ime.ts`, `src/lib/ime.test.ts`, UI & Form Components)**:
  - Added shared IME guard utilities (`useImeGuard`, `isImeComposingEvent`, `guardFormKeyDown`) covering `event.isComposing`, legacy `keyCode === 229`, `compositionstart`/`compositionend` tracking, and Safari's post-`compositionend` `keydown (Enter/Escape)` 100ms consumption window.
  - Protected global shortcuts (`Index.tsx`, `SuiteSwitcher.tsx`, `DrawingDialog.tsx`, `main.tsx`), ProseMirror Live Preview (`editor-extensions.ts`), controlled search input with draft state (`TopBar.tsx`), note titles (`NoteEditor.tsx`), checklists and undo/redo (`ChecklistEditor.tsx`), inline note creator (`InlineNoteCreator.tsx`), label/category editors (`NoteLabels.tsx`, `EditLabels.tsx`, `BatchAiTagDialog.tsx`), dialogs (`ui/dialog.tsx`), note cards (`NoteCard.tsx`), PIN/password dialogs (`SyncDialog.tsx`, `ChangePinDialog.tsx`, `AppLockDialog.tsx`, `ChangeEncryptionPasswordDialog.tsx`, `DisableEncryptionDialog.tsx`, `EnableEncryptionDialog.tsx`), and all `<form onSubmit>` flows (`LlmAssistantDialog.tsx`, `AccountDialog.tsx`, `ApiTokensPanel.tsx`, `WebDavConnectForm.tsx`, `LockScreen.tsx`, `AuthGate.tsx`).

### 繁體中文
- **全面修復輸入法（IME）組字按鍵防護（`src/lib/ime.ts`、`src/lib/ime.test.ts` 與各搜尋／編輯／表單元件）**：
  - 建立共用 IME 防護模組（`useImeGuard`、`isImeComposingEvent`、`guardFormKeyDown`），同時涵蓋 `event.isComposing`、`keyCode === 229`、`compositionstart`/`compositionend` 狀態追蹤，以及 Safari 於 `compositionend` 後緊接派發 `keydown (Enter/Escape)` 的 100ms 消費型防誤觸視窗。
  - 全面修補全域快捷鍵（`Index.tsx`、`SuiteSwitcher.tsx`、`DrawingDialog.tsx`、`main.tsx`）、Live Preview 游標外掛（`editor-extensions.ts`）、主搜尋框草稿同步與 `Escape` 防護（`TopBar.tsx`）、筆記標題欄（`NoteEditor.tsx`）、待辦清單與復原／重做（`ChecklistEditor.tsx`）、快速筆記建立列（`InlineNoteCreator.tsx`）、標籤與 AI 分類輸入（`NoteLabels.tsx`、`EditLabels.tsx`、`BatchAiTagDialog.tsx`）、對話框 `Escape` 防護（`ui/dialog.tsx`）、筆記卡片（`NoteCard.tsx`）、密碼／PIN 對話框（`SyncDialog.tsx`、`ChangePinDialog.tsx`、`AppLockDialog.tsx`、`ChangeEncryptionPasswordDialog.tsx`、`DisableEncryptionDialog.tsx`、`EnableEncryptionDialog.tsx`）以及所有 `<form onSubmit>` 表單（`LlmAssistantDialog.tsx`、`AccountDialog.tsx`、`ApiTokensPanel.tsx`、`WebDavConnectForm.tsx`、`LockScreen.tsx`、`AuthGate.tsx`）。

## 2026-12-23

### English
- **888 Suite Integration (`src/utils/wiki-handoff.ts`, `src/components/NoteEditor.tsx`, `src/components/SuiteSwitcher.tsx`)**:
  - Added **Promote to 888wiki** in the note editor menu to convert text or checklist notes (with tags) into a `#888handoff=` draft on `888wiki`, with a one-click toast action to archive the source note.
  - Added a unified **⊞ 888 Suite Switcher** on web for quick navigation across all `david888.com` productivity apps.

### 繁體中文
- **888 生產力套件跨站聯動（`src/utils/wiki-handoff.ts`、`src/components/NoteEditor.tsx`、`src/components/SuiteSwitcher.tsx`）**：
  - 於筆記編輯器選單新增「**晉升至 888wiki**」，可將純文字或待辦清單（含標籤）一鍵傳送至 `888wiki` 開啟草稿，並於提示列提供「封存此便條」快捷動作。
  - 於網頁版新增統一的 **⊞ 888 套件切換器（App Switcher）**。

## 2026-12-22

### English

#### Added & Improved
- **Snappy Note Open/Close & Zero-Stutter Card Grid Performance (`container-transform.ts`, `Index.tsx`, `use-note-reorder.ts`, `NoteEditor.tsx`, `NoteCard.tsx`)**:
  - Replaced CPU layout-thrashing `left`/`top`/`width`/`height` keyframes in `NoteContainerTransform` (`src/lib/container-transform.ts` + `src/globals.css`) with pure GPU-composited `transform: translate3d(...) scale(...)` + `opacity`, and tightened open/close timings (`350ms`→`150ms`, close total `600ms`→`~195ms`, dialog overlay exit `200ms`→`100ms`).
  - Restored `React.memo` effectiveness on all `SortableNoteCard`s by stabilizing `onSelect` / `onDrop` passed to `useNoteReorder` and memoizing `SortableContext` `items` arrays in `src/pages/Index.tsx` (previously an inline `onSelect` broke memoization and re-rendered every mounted card on every editor open/close).
  - Switched `@dnd-kit` droppable measuring in `src/hooks/use-note-reorder.ts` from always-on `MeasuringStrategy.Always` to `BeforeDragging` when idle (`Always` only while actively dragging), eliminating idle full-grid layout reflows.
  - Wrapped `NoteEditor` in `React.memo`, stabilized its callbacks and `focusTarget` in `Index.tsx`, deferred label-state calculation until `isLabelsOpen`, and memoized checklist/HTML rendering in `NoteCard`.
- **Google Keep–Aligned Note Editor Layout & Bottom Toolbar (`NoteEditor.tsx`)**:
  - Aligned the note dialog layout and bottom toolbar button order directly with Google Keep muscle memory:
    - Removed the heavy desktop top bar divider and placed **Pin (`📌`)** cleanly inline to the right of the note title (keeping a compact `←` + `📌` bar on mobile).
    - Added a right-aligned **`Edited ...`** timestamp directly above the bottom toolbar (clicking opens `FileInfo`).
    - Moved text formatting (`B`, `I`, `U`) into a dedicated strip above the bottom toolbar when **`A`** is toggled on so bottom icons never shift position.
    - Reordered bottom toolbar icons left-to-right to match Google Keep while keeping frequent actions directly accessible: **`A` (Formatting) → `🎨` (Color) → `🔔` (Reminder) → `🖼️` (Image) → `🖌️` (Add drawing) → `☑️` (Checkboxes) → `🏷️` (Labels) → `📥` (Archive) → `⋮` (More options: Delete, Auto-detect URLs, Markdown view, Copy/Share/Save, Note info) → `↩` `↪` (Undo / Redo)**, with **`✨ AI Tags`** and **`Close`** on the right.
    - Applied `overflow-hidden` and a slim inset scrollbar (`.note-editor-scroll`) on the editor dialog so classic OS scrollbars never clip or square off the top-right rounded corner.
    - Removed the redundant bottom-left floating Personal/Family badge in `VaultBanner.tsx` since the top-right `TopBar` space switcher already shows the active vault.
- **Non-Destructive Markdown Display & Live Preview (`⌘⇧M` / Toolbar `⋮` / Settings)**:
  - Added display-only Markdown rendering (`src/lib/note-markdown-display.ts`, `src/lib/markdown-display-setting.ts`, and Obsidian-style cursor-aware ProseMirror Live Preview decorations `MarkdownDisplayLinks` in `src/lib/editor-extensions.ts` + `src/globals.css`) supporting headings (`# `–`###### `), bold (`**...**`), italic (`*...*`), inline code (`` `...` ``), fenced code blocks (```` ``` ````), strikethrough (`~~...~~`), blockquotes (`> `), lists (`•` bullets / numbered lists), horizontal rules (`---`), and clickable links (`[label](url)`) across `NoteCard`, `NoteEditor`, and `InlineNoteCreator` without ever mutating stored note content (safe against snake_case keys like `re_...`).
  - Inside `NoteEditor`, syntax markers (`# `, `**`, `*`, `` ` ``, `~~`, `> `, `- `, `---`, ```` ``` ````, `[...](url)`) collapse visually just like card view until you click/navigate onto that specific line to edit it, and return to clean rendered form on blur.
  - Users can toggle Markdown rendering ON/OFF anytime via **`⋮` → Render Markdown** in `NoteEditor`, the switch in `SettingsDialog`, or the global keyboard shortcut **`⌘⇧M` / `Ctrl+Shift+M`** (documented in `ShortcutsDialog`).
- **Fixed Enter Line-Break & Paragraph Spacing Consistency (Google Keep Parity)**:
  - Added `prose-p:my-0` (and tight heading/list spacing) to `NoteEditor.tsx` and `InlineNoteCreator.tsx` to match `NoteCard.tsx`, eliminating the `1.25em` blank-line gap between pasted/imported `<p>` blocks while keeping intentional empty `<p></p>` lines visible on cards via `.prose:not(.ProseMirror) p:empty::before`.
  - Scoped `HardBreakOnEnter` (`src/lib/editor-extensions.ts`) to top-level plain paragraphs (`depth === 1`) so `Enter` inside bullet lists, numbered lists, headings, blockquotes, and code blocks behaves naturally.
- **Fixed Persistent `HTTP 412` Sync Loops on Cloudflare Compression (`W/` Weak ETag)**:
  - Fixed a root cause in `worker/vault.js` and `src/lib/cf-vault.ts` where Cloudflare's edge compression (`br`/`gzip` on `application/json`) weakened strong R2 `ETag` headers into `W/"..."` on `GET` responses, causing subsequent `PUT`/`DELETE` requests sending `If-Match: W/"..."` to fail R2's strong precondition check with `412 Precondition Failed` (`"The notes file changed on the server during sync"`) across edits, deletions, AI tagging, and space switches.
  - Normalized `If-Match` to strong ETags in `worker/vault.js` and emitted `X-Vault-Etag` (consumed by `src/lib/cf-vault.ts`), with a regression test in `src/lib/cf-vault-etag.test.ts`.
- **Immediate Cloud Sync for AI Batch Tagging & Pending Sync Indicator**:
  - Updated `BatchAiTagDialog` (`src/components/BatchAiTagDialog.tsx`) and `Index.tsx` (`syncNowForBatch`) so AI batch tagging (full completion, stop, or partial/429 stop), zero-quota local pre-tagging, and bulk tag clearing **immediately trigger cloud sync** instead of sitting in a 5-minute countdown window where closing the tab or sleeping the device aborted uploads.
  - Added clock-skew-safe `updatedAt: Math.max(now, note.updatedAt + 1)` in `handleApplyBatchTags` and `handleClearAllTags` so minor clock differences across devices never cause older cloud copies to overwrite newly generated tags.
  - Reduced `AUTO_SYNC_BATCH_MS` from 5 minutes to **2 seconds** (Google Keep-like responsiveness), added immediate cloud sync when closing the note editor with unsaved edits (`handleEditorClose`), added automatic cloud pull on tab resume (`visibilitychange` -> visible) and network reconnect (`online`), and added `pendingImmediateSyncRef` so any immediate flush requested while another sync is in flight automatically runs a follow-up sync once the active sync finishes.
  - Updated `NoteEditor.tsx` to flush pending 500ms autosaves on web `visibilitychange` (hidden), `pagehide`, and `beforeunload` (preventing single-note AI hashtag edits from being dropped if a tab closes quickly).
  - Added a reactive unsynced-changes dot indicator (`useLocalVaultDirty`) and `awaitPendingWrites()` pre-flush to the `TopBar` Sync button (`src/components/TopBar.tsx`, `src/lib/cloud-sync-state.ts`).
- **Cleaned Up Branding, Links & Bilingual Documentation**:
  - Updated `public/CHANGELOG.md`, `ChangelogDialog.tsx`, `LaunchCard.tsx`, `InstallAppSettings.tsx`, `InstallAppDialog.tsx`, `SettingsDialog.tsx` (export filenames `888keep-export-YYYY-MM-DD.zip`), `Legal.tsx`, and `zh-TW.json` so every UI screen, legal page, install dialog, and changelog belongs cleanly to 888keep without external third-party website or store links.
  - Rewrote `README.md`, `CHANGELOG.md`, and `public/CHANGELOG.md` in parallel **English & 繁體中文**.

### 繁體中文

#### 新增與優化（Added & Improved）
- **大幅優化開啟／關閉筆記與卡片列表前端流暢度（`container-transform.ts`、`Index.tsx`、`use-note-reorder.ts`、`NoteEditor.tsx`、`NoteCard.tsx`）**：
  - 將 `NoteContainerTransform`（`src/lib/container-transform.ts` 與 `src/globals.css`）原本每幀觸發主執行緒重排的 `left`/`top`/`width`/`height` 動畫改為純 GPU 合成的 `transform: translate3d(...) scale(...)` ＋ `opacity`，並將開關動畫大幅提速（總關閉耗時由 `600ms` 降至約 `195ms`，遮罩離場由 `200ms` 降至 `100ms`）。
  - 修復 `src/pages/Index.tsx` 傳給 `useNoteReorder` 的行內函式導致全部 `SortableNoteCard` 之 `React.memo` 失效的問題，並將 `SortableContext` 的 `items` 與可見清單記憶化，開關筆記不再觸發背景數十至數百張卡片全部重繪。
  - 將 `src/hooks/use-note-reorder.ts` 之 `@dnd-kit` 測量策略由常駐 `MeasuringStrategy.Always` 改為待機 `BeforeDragging`（僅拖曳時切為 `Always`），避免平時開關視窗對所有卡片強制執行 `getBoundingClientRect()` 重排。
  - 將 `NoteEditor` 加上 `React.memo`、穩定傳入 callback 與 `focusTarget`、僅於開啟標籤視窗時計算標籤狀態，並於 `NoteCard` 記憶化清單與 HTML 轉換結果。
- **全面對齊 Google Keep 筆記視窗與底部工具列順序（`NoteEditor.tsx`）**：
  - 依 Google Keep 肌肉記憶重整整個筆記編輯視窗與底部工具列配置：
    - 桌面版移除上方分隔頂欄，將 **釘選（`📌`）** 移至標題列右上角對齊（手機版保留簡潔 `←` ＋ `📌` 頂欄）；點擊標題或下方標籤皆更貼近原生體感。
    - 於底部工具列右上方加入 **`上次編輯時間：...`** 顯示（點擊可查看完整筆記資訊）。
    - 開啟文字樣式 **`A`** 時改於底部工具列上方展開獨立格式列（`B`、`I`、`U`），確保底部圖示位置固定不跳動。
    - 底部工具列由左至右精準對齊 Google Keep 順序並保留高頻快捷按鈕：**`A`（格式）→ `🎨`（背景顏色）→ `🔔`（提醒）→ `🖼️`（新增圖片）→ `🖌️`（新增繪圖）→ `☑️`（顯示／隱藏核取方塊）→ `🏷️`（標籤）→ `📥`（封存）→ `⋮`（更多選項：刪除、自動偵測網址、Markdown 顯示、複製／分享／匯出、筆記資訊）→ `↩` `↪`（復原／重做）**，右側配置 **`✨ AI 標籤`** 與 **`關閉`**。
    - 為筆記彈窗補上 `overflow-hidden` 與細緻內縮捲軸（`.note-editor-scroll`），修正部分系統顯示實體捲軸時破壞視窗右上角圓角的問題。
    - 移除 `VaultBanner.tsx` 左下角多餘的個人／家庭懸浮標籤，保留頂部工具列切換狀態單一明確。
- **支援筆記 Markdown 視覺化顯示與編輯器即時 Live Preview（`⌘⇧M`／工具列 `⋮`／設定）**：
  - 新增純顯示層 Markdown 渲染引擎（`src/lib/note-markdown-display.ts`、`src/lib/markdown-display-setting.ts` 與游標感知 Live Preview 外掛 `MarkdownDisplayLinks` / `src/globals.css`），於筆記卡片（`NoteCard`）、編輯器（`NoteEditor`）與快速建立列（`InlineNoteCreator`）即時呈現標題（`# `～`###### `）、粗體、斜體、行內程式碼、多行程式碼區塊（```` ``` ````）、刪除線、引言、項目清單、分隔線與可點擊 `[文字](網址)` 連結，**絕不改寫原始儲存內容**，並保護 `re_...` 等底線金鑰不誤判。
  - 點進編輯器檢視時，語法符號（`# `、`---`、`**`、`` ` ``、`>`、`- `、`[...](url)` 等）會如同卡片列表一樣自動隱藏渲染為標題／分隔線／引言／圓點清單；僅在點擊或移動游標進入該行編輯時才會顯示該行原始語法，移開或失焦即恢復乾淨排版。
  - 使用者可隨時透過 `NoteEditor` 底部 **`⋮` → 筆記內渲染 Markdown 顯示**、`Settings` 開關或全域快捷鍵 **`⌘⇧M` / `Ctrl+Shift+M`** 一鍵關閉，切回純原始文字檢視（已收錄於 `?` 快捷鍵說明）。
- **修復編輯器 Enter 換行與段落間距不一致問題（對齊 Google Keep 體驗）**：
  - 於 `NoteEditor.tsx` 與 `InlineNoteCreator.tsx` 補齊與 `NoteCard.tsx` 一致的 `prose-p:my-0`（以及標題／清單緊湊間距），消除貼上、匯入或清單轉文字之 `<p>` 段落與 `<br>` 換行之間出現 `1.25em` 莫名空行的落差，並於 `src/globals.css` 確保空白 `<p></p>` 在筆記卡片上維持單行高度。
  - 將 `HardBreakOnEnter`（`src/lib/editor-extensions.ts`）限定於頂層純文字段落（`depth === 1`），讓項目符號清單、編號清單、標題、引言與程式碼區塊內的 `Enter` 行為恢復正常。
- **修復 Cloudflare 邊緣壓縮弱化 ETag（`W/"..."`）導致的 `412` 同步卡死與空間切換阻擋問題**：
  - 根除 `worker/vault.js` 與 `src/lib/cf-vault.ts` 之條件寫入缺陷：Cloudflare 邊緣節點對 `application/json` 啟用 `br`/`gzip` 壓縮時會把 R2 強驗證碼 `ETag` 轉為弱驗證碼 `W/"..."`，導致後續 `PUT`/`DELETE` 帶入 `If-Match: W/"..."` 時全數被 R2 強比對拒絕並拋出 `412`（`The notes file changed on the server during sync`），使刪除、AI 標籤與切換個人／家庭空間同步失敗。
  - 於 `worker/vault.js` 將 `If-Match` 正規化為強 ETag、於回應附上不被邊緣壓縮改寫的 `X-Vault-Etag`（`src/lib/cf-vault.ts` 優先讀取），並補上 `src/lib/cf-vault-etag.test.ts` 單元測試驗證。
- **修復 AI 批次標籤未立即同步至雲端與跨裝置遺失問題**：
  - 更新 `BatchAiTagDialog`（`src/components/BatchAiTagDialog.tsx`）與 `Index.tsx`（`syncNowForBatch`）：完成 AI 批次分類（含中途停止、部分完成或遇 429 停止）、本地免費預分類與清空全部標籤後，皆會**立即觸發雲端同步**並顯示同步狀態與結果提示，不再停留在長達 5 分鐘的倒數視窗內，避免關掉分頁或裝置休眠導致尚未上傳雲端。
  - `handleApplyBatchTags` 與 `handleClearAllTags` 改採 `updatedAt: Math.max(now, note.updatedAt + 1)`，防止裝置間些微時鐘誤差導致舊版雲端資料蓋掉剛產生的標籤。
  - 將一般編輯批次同步視窗 `AUTO_SYNC_BATCH_MS` 由 5 分鐘縮短為 **2 秒**（貼近 Google Keep 即時體感），關閉筆記編輯器有異動時立即同步雲端，切回瀏覽器分頁（`visibilitychange`）或重新連網（`online`）時自動背景拉取最新雲端狀態，並新增 `pendingImmediateSyncRef` 佇列補送機制：若觸發立即同步或離頁沖刷時剛好有前一次同步正在進行，結束後會立刻接續執行一次同步，不再退回等待計時器。
  - 補齊 `NoteEditor.tsx` 於 Web 端的 `visibilitychange`（切背景）、`pagehide` 與 `beforeunload` 立即落盤機制，確保單篇筆記使用 AI Hashtag 後於 500ms 內關閉或離開分頁也不會遺失。
  - 於 `src/lib/cloud-sync-state.ts` 新增 `useLocalVaultDirty` 響應式追蹤，並在 `TopBar.tsx`「同步」按鈕顯示未同步本機變更提示圓點，手動點擊同步前先等待 `awaitPendingWrites()` 完成。
- **全面整理品牌連結與中英文並行文件**：
  - 全面清理 `public/CHANGELOG.md`、`ChangelogDialog.tsx`、`LaunchCard.tsx`、`InstallAppSettings.tsx`、`InstallAppDialog.tsx`、`Legal.tsx`、`zh-TW.json` 與 `SettingsDialog.tsx`（匯出檔名改為 `888keep-export-YYYY-MM-DD.zip`），確保所有應用程式介面、更新內容、安裝引導與條款頁面皆專屬於 888keep，不再連結至外部第三方網站或商店。
  - 重整 `README.md`、`CHANGELOG.md` 與 `public/CHANGELOG.md`，全面採用 **English 與繁體中文並行**格式。

---

## 2026-12-21

### English

#### Added
- **Scalable 5,000+ Note Architecture (IndexedDB Dual-Space + Lazy R2 Image Blobs + 16-Shard Sync)**:
  - Upgraded web local storage from a single `localStorage` JSON blob to **IndexedDB** (`src/lib/web-notes-idb.ts`, `src/lib/space-storage.ts`) with per-space isolation (`personal` / `family`), O(1) single-note writes, and transparent legacy migration.
  - Offloaded image attachments into independent R2 objects via `/api/vault/:space/blobs/:blobId` (`worker/vault.js`, `src/lib/image-storage.ts`, `src/lib/cf-vault.ts`) with lazy on-demand fetching and local caching (90%–99% smaller note sync payloads).
  - Added deterministic **16-shard content-addressed manifest sync** (`src/lib/cf-vault-sharding.ts`) automatically enabled at 200+ notes, reducing bandwidth and Worker CPU by ~16× on edits.
  - Standardized UI branding to **888keep** (`src/i18n/index.ts`) and added the clickable **`david888.com`** attribution card in Settings → About.
- **Note View URL Auto-Detection Toggle (On by Default)**:
  - Added shared plain-text URL detector `src/lib/url-detect.ts`, setting persistence `src/lib/url-detection-setting.ts`, ProseMirror decoration plugin `AutoDetectUrlLinks` (`src/lib/editor-extensions.ts`), and toolbar/Settings toggles.
- **API Token Rotation & Custom Expiration**:
  - Added `POST /api/auth/tokens/:id/rotate` (`worker/agent.js`) with atomic D1 transactions, optional 1–168 hour grace window, and preset or custom (1–3,650 days) expiration in `ApiTokensPanel.tsx`.
- **Google Keep-Style Drawing Notes & Quick Image Creation**:
  - Added `DrawingDialog.tsx` and `src/lib/drawing-canvas.ts` powered by `perfect-freehand` (pressure-sensitive pen, highlighter, eraser, 4 stroke widths, 10 colors, 4 paper styles, 100-step undo/redo, PNG export) plus shortcut `D` and quick buttons.
- **Note Deep Linking**:
  - Bidirectional URL sync (`/?note=<id>` and `/note/<id>`) supporting browser back navigation and direct refresh/paste links.
- **Two-Phase Closed-Taxonomy AI Batch Auto-Tagging**:
  - Added `POST /api/ai/hashtags/taxonomy` and strict whitelist enforcement in `POST /api/ai/hashtags/batch`; revamped `BatchAiTagDialog.tsx` into a two-stage pipeline (Step 1 propose & lock 4–25 categories, Step 2 strict classification + local zero-quota matcher `src/lib/local-auto-tag.ts` + bulk tag reset), with sidebar tags sorted by note count.

#### Fixed & Improved
- **Clean Space Switching & In-Flight Sync Coordination**:
  - Tracked cross-tab local dirty state (`markLocalVaultDirty` / `hasLocalVaultDirty`) so clean space switches abort idle startup pulls immediately instead of stalling; added `awaitActiveCloudSyncs()` and one-shot `markPostSwitchCloudSyncComplete` markers to prevent space-switch collisions and duplicate post-switch syncs.
  - Batched large vault write-backs via `saveNotesBatch()`, added `getSyncSessionEpoch` / `AbortSignal` guards, raised CF Vault request timeout to 90s, and added one-click force-switch recovery.
- **UI & Performance**:
  - Added TopBar search clear (`X`) button + `Esc` shortcut; raised nested modal/popover/dropdown/alert z-index above `NoteEditor`; improved light-mode toolbar/back-icon contrast (`text-foreground/85`); enabled Workbox `skipWaiting` & `clientsClaim`.
  - Added title/body visual divider, fixed double-close bounce in `NoteEditor`, introduced 5-minute batched sync + R2 `ETag`/`304` conditional reads, and optimized 500+ note rendering (`WeakMap` search cache, `useFlipLayout` deps fix, `React.memo` cards, progressive 60-card batches).

### 繁體中文

#### 新增（Added）
- **5,000+ 篇大型筆記庫可擴展架構（IndexedDB 雙空間分庫＋圖片 R2 懶載入＋16 分片增量同步）**：
  - Web 本地儲存由單包 `localStorage` 升級為 **IndexedDB** 雙空間隔離分庫（`src/lib/web-notes-idb.ts`、`src/lib/space-storage.ts`），單筆寫入達 O(1) 且自動無痛遷移舊資料。
  - 附件圖片拆離至獨立 R2 物件端點 `/api/vault/:space/blobs/:blobId`（`worker/vault.js`、`src/lib/image-storage.ts`、`src/lib/cf-vault.ts`），支援按需懶載入與本機快取（同步封包瘦身 90%–99%）。
  - 新增 **16 分片雜湊與 Manifest 增量同步**（`src/lib/cf-vault-sharding.ts`），筆記達 200 篇自動升級為 `notes_manifest.json`＋內容尋址分片，單篇編輯只上傳單一分片＋清單。
  - 全站品牌顯示統一替換為 **888keep**，並於設定「關於」區塊加入 **`david888.com` 技術提供**卡片。
- **檢視筆記自動偵測 URL 開關（預設開啟）**：
  - 新增純文字 URL 偵測器 `src/lib/url-detect.ts`、設定持久化 `src/lib/url-detection-setting.ts` 與純顯示層 ProseMirror 裝飾外掛 `AutoDetectUrlLinks`，於 `NoteEditor` 工具列與設定支援一鍵切換。
- **API Token 輪換（Rotate）機制與自訂有效期限**：
  - Worker 新增 `POST /api/auth/tokens/:id/rotate`，支援 D1 原子輪換、1～168 小時平滑切換寬限期及 1～3,650 天／presets 效期設定。
- **Google Keep 風格「繪圖記事」與快捷圖片建立**：
  - 新增 `DrawingDialog.tsx` 與 `src/lib/drawing-canvas.ts`（整合 `perfect-freehand` 壓感鋼筆、螢光筆、橡皮擦、4 種背景紙張、100 步 Undo/Redo 與 PNG 匯出），整合快捷鍵 `D` 與首頁建立列。
- **筆記路由直達（Deep Linking）**：
  - 支援 `/?note=<id>` 與 `/note/<id>` 雙向網址同步及瀏覽器上一頁關閉編輯器。
- **兩階段「封閉式分類表」AI 批次自動分類**：
  - 新增 `POST /api/ai/hashtags/taxonomy`（1 次請求歸納 4～25 個主分類）與 `POST /api/ai/hashtags/batch` 嚴格白名單模式；`BatchAiTagDialog.tsx` 支援一鍵自動接續、滑桿調整數量、一鍵清空舊標籤、覆蓋重分與零額度本地關鍵字預分類，左側邊欄依筆記數量排序。

#### 修復與優化（Fixed & Improved）
- **空間切換隔離與並發同步保護**：
  - 新增跨分頁未同步異動追蹤（`markLocalVaultDirty` / `hasLocalVaultDirty`）、`awaitActiveCloudSyncs()` 平順等待、一次性切換完成標記、批次寫回 `saveNotesBatch()`、工作階段世代 (`getSyncSessionEpoch`) 與 `AbortSignal` 保護、90 秒逾時與強制切換復原按鈕。
- **介面與大量筆記效能優化**：
  - TopBar 搜尋框新增 `X` 清除按鈕與 `Esc` 清空；修正巢狀彈窗/浮層被 `NoteEditor` 遮擋之 `z-index`；全面提升工具列與返回箭頭對比度（`text-foreground/85`）；啟用 Workbox `skipWaiting` 與 `clientsClaim`。
  - 新增標題/內文分隔線、修正編輯器關閉雙重閃爍、導入 R2 `ETag`/`304` 條件讀取與 500+ 篇筆記快取（`WeakMap` 搜尋快取、`useFlipLayout` 修正、`React.memo` 與每批 60 張漸進渲染）。

---

## 2026-12-20

### English

#### Added
- **Passwordless Authentication (Passkey + Email OTP)**: Primary WebAuthn/FIDO2 Passkey sign-in (`@simplewebauthn/server`, Conditional UI, Signal API sync) with 6-digit Email OTP fallback and 3-tier mail failover (AWS SES SMTP → AWS Mail Manager SMTP → Resend API).
- **Invite-Only Family Management (Cloudflare D1)**: `ADMIN_EMAIL` bootstrap, email & shareable invite links, invite revocation, and member enable/disable controls.
- **Dual-Space R2 Cloud Vault**: Isolated `personal` (`users/{userId}/...`) and shared `family` (`shared/family/...`) vaults with TopBar segmented switcher (`Personal` / `Family`) and compact bottom-left space info popover.
- **Bilingual Localization & Typography**: One-click `繁體中文` / `English` toggle before and after login, complete 734-string `zh-TW` translation, bundled `JetBrains Mono` font, and unified `16px` (`12pt`) minimum font floor.
- **Keyboard Shortcuts, WebMCP & Personal LLM API**: Full shortcut suite (`C`, `L`, `D`, `/`, `Cmd/Ctrl+K`, `Shift+S`, `A`, `V`, `Cmd/Ctrl+Shift+S`, `?`), native WebMCP browser tools, and scoped revocable Bearer API tokens (`888k_...`) for `/api/agent/v1/*`, `/SKILL.md`, `/llms.txt`, and `/llms-full.txt`.
- **Multi-Provider AI Gateway**: 4-layer ordered fallback chain supporting Cloudflare Workers AI (`env.AI`) and OpenAI-compatible endpoints, single-note AI hashtag generation, live model discovery, and grounded note Q&A.
- **SEO, Custom Domain & Install Guide**: Bound `keep.david888.com`, added `public/og-image.png`, Open Graph / Twitter / JSON-LD metadata, `docs/screenshots/`, and `AI_INSTALL_GUIDELINE.md`.

#### Hardened
- Strengthened R2 conditional writes/deletes (`If-Match` + atomic tombstones), cross-tab space/account switch barriers, strict `userId`/`space` checks, atomic OTP cooldowns, SMTP socket timeout cleanup, SSRF host allowlisting (`KNOWN_LLM_HOSTS` / `ALLOWED_LLM_HOSTS`, port 443, no redirects), and prompt-injection context boundaries.

### 繁體中文

#### 新增（Added）
- **無密碼認證系統（Passkey 為主 + Email OTP 為輔）**：以 WebAuthn/FIDO2 Passkey（支援 Conditional UI 與 Signal API 同步）為主、6 位數 Email 驗證碼為輔，搭配三層寄信自動備援（AWS SES SMTP → AWS Mail Manager SMTP → Resend API）。
- **家庭成員邀請制（Cloudflare D1）**：支援 `ADMIN_EMAIL` 初始化管理員、Email 或分享連結邀請家人、撤銷邀請與停用／啟用成員。
- **個人／家庭共享雙空間 R2 雲端同步**：嚴格隔離之 `personal`（`users/{userId}/...`）與共享 `family`（`shared/family/...`）空間，頂部雙分頁切換器與左下角低調空間說明彈窗。
- **雙語切換與字體排印最佳化**：登入前後皆支援一鍵切換 `繁體中文` / `English`，補齊全部 734 筆介面繁中翻譯，本地打包 `JetBrains Mono` 並統一全站可讀文字最小下限為 `16px`（`12pt`）。
- **鍵盤快捷鍵、WebMCP 與個人 LLM 授權**：完整快捷鍵（`C`、`L`、`D`、`/`、`⌘K`、`⇧S`、`A`、`V`、`⌘⇧S`、`?`）、瀏覽器原生 WebMCP 工具，以及限定權限與空間之 Bearer API Token（`888k_...`）與 `/api/agent/v1/*`、`/SKILL.md`、`/llms.txt`、`/llms-full.txt`。
- **多節點 AI 閘道**：支援 Cloudflare Workers AI（`env.AI`）與任意 OpenAI 相容 API 之 4 層自動備援鏈、動態取得模型清單、單篇 AI Hashtag 與筆記內容問答助手。
- **SEO、自訂網域與部署指南**：綁定 `keep.david888.com`，新增 `public/og-image.png`、Open Graph / JSON-LD 標籤、4 張高解析度截圖與 `AI_INSTALL_GUIDELINE.md`。

#### 安全與穩定性強化（Hardened）
- 加固 R2 條件寫入/刪除（強制 `If-Match` 與原子 tombstone 替換）、跨分頁切換 barrier、嚴格 `userId`/`space` 驗證、原子 OTP 冷卻與防列舉、SMTP 逾時 Socket 清理、AI Gateway SSRF 白名單（僅限 HTTPS 443 與禁止重導向）與 Prompt Injection 隔離邊界。
