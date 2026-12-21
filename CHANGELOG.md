# Changelog

本專案變更紀錄以**日期（YYYY-MM-DD）**為主軸記錄，不使用語意化版本號。

---

## 2026-12-21

### 新增（Added）
- **5,000+ 篇大型筆記庫可擴展架構（IndexedDB 雙空間分庫＋圖片 R2 懶載入＋16 分片增量同步）**：
  - **Web 本地儲存升級至 IndexedDB ＋雙空間隔離分庫**：新增 `src/lib/space-storage.ts` 與 `src/lib/web-notes-idb.ts`，並更新 `src/lib/note-storage.ts`、`src/lib/tombstones.ts`、`src/lib/custom-tags.ts`、`src/lib/web-crypto.ts`、`src/lib/pin.ts`、`src/lib/cloud-key-v2.ts` 與 `src/lib/cloud-sync-runner.ts` 依空間隔離保存本地筆記、標籤與同步中繼資料（自動將既有 `localStorage` 資料無痛遷移至 IndexedDB，突破瀏覽器 ~5 MiB 容量上限；單筆編輯只需 O(1) 單列寫入）。切換「個人 ↔ 家庭共享」空間時保留各自 IndexedDB 與圖片快取，無需清空整包重抓。
  - **雲端圖片獨立 R2 物件與按需懶載入（Lazy Image Loading）**：`worker/vault.js` 新增 `/api/vault/:space/blobs/:blobId` 端點（搭配 `ETag` / `no-store` 安全快取控制避免金鑰輪換或跨帳號誤用）；`src/lib/image-storage.ts` 與 `src/lib/cf-vault.ts` 將附件圖片拆離出主 JSON，每張圖片僅首次上傳一次，其餘裝置只在實際開啟／顯示卡片時才按需向 R2 抓取並快取於本機，大幅瘦身同步封包（可減少 90%–99% 傳輸體積）。
  - **16 分片雜湊與 Manifest 增量同步（Sharded Manifest Sync）**：新增 `src/lib/cf-vault-sharding.ts` 與 `src/lib/cf-vault-sharding.test.ts`，筆記達 200 篇以上即自動升級為 `notes_manifest.json`＋16 個內容尋址分片（`notes_chunk_<bucket>_<hash>.json`），未來即使累積至 5,000+ 篇，編輯單篇筆記也只上傳變動的單一分片＋清單（約節省 16 倍上傳頻寬與 Worker CPU），並完整相容既有單檔 `notes.json` 舊版空間無痛平滑升級。
  - **品牌與技術提供標示（`888keep` × `david888.com`）**：於 `src/i18n/index.ts` 的 `t()` 全域將顯示文字內的 `Open Keep` 統一替換為 `888keep`，並於 `src/components/SettingsDialog.tsx`「關於」區塊加入可點擊的 **`david888.com` 技術提供**卡片（`src/lib/vault-i18n.ts`）。

### 修復（Fixed）
- **消弭未異動任何筆記時切換空間仍被「正在同步中」擋下的問題**：
  - 於 `src/lib/cloud-sync-state.ts`、`src/lib/note-storage.ts` 與 `src/lib/tombstones.ts` 新增本機未同步異動追蹤（`markLocalVaultDirty` / `hasLocalVaultDirty` / `clearLocalVaultDirtyIfClean`，僅由使用者編輯／刪除／標籤變更觸發，`fromCloudSync: true` 雲端回寫不觸發）。
  - 更新 `src/context/vault-auth-provider.tsx` 的 `switchSpace` 與 `logout`：若本機無任何未同步變更，切換空間將直接中止背景啟動拉取並立即完成切換，不再等待或彈出「正在同步中」提示；僅於確實有未同步異動時才等待背景同步或上傳沖刷。
  - 更新 `src/lib/pwa.ts` 於頁面載入即主動呼叫一次 `registration.update()`，加速取得新部署版本，避免分頁長時間停留在舊版快取。
- **消弭切換空間時的「正在同步中」撞車與重複啟動同步問題**：
  - 於 `src/lib/cloud-sync-runner.ts` 新增 `awaitActiveCloudSyncs(timeoutMs)`，並更新 `src/context/vault-auth-provider.tsx` 的 `switchSpace`：若點擊切換空間時背景正在自動同步，會自動切換為等待畫面並平順等待最多 8 秒待其完成後無縫切換，不再立刻退回錯誤；僅於真正逾時或失敗時才提示「略過同步直接切換」。
  - 於 `src/lib/cloud-sync-state.ts` 與 `src/pages/Index.tsx` 加入一次性的空間切換完成標記（`markPostSwitchCloudSyncComplete` / `consumePostSwitchCloudSyncComplete`），僅跳過剛完成切換重掛載時的重複啟動 `performAutoSync()`（不影響正常重開／重整的啟動同步）。
- **修復大型筆記庫切換「個人 ↔ 家庭共享」空間同步逾時與卡關問題**：
  - 改進 `src/lib/cloud-sync-runner.ts` 雲端合併回寫邏輯：以單次 `saveNotesBatch()` 批次寫入取代對每篇筆記逐一呼叫 `saveNote()`，消除 500+ 篇筆記回寫時的 O(N²) `localStorage` 重複序列化瓶頸，並以同步工作階段世代檢查（`getSyncSessionEpoch`）與引用計數狀態追蹤防止強制切換空間時舊同步覆寫新空間快取。
  - 調高 `src/lib/cf-vault.ts` 單次請求逾時至 90 秒，於 `GET` / `PUT` / `DELETE` 安全解析伺服器 JSON 錯誤訊息，並搭配 `src/lib/cloud-sync-state.ts` 的 `invalidateSyncSessions()` / `AbortSignal` 於切換空間時立即中止逾期請求，同時於 `worker/vault.js` 省去多餘整檔字串 `.trim()` 拷貝且維持完整 JSON 結構驗證。
  - 強化 `src/context/vault-auth-provider.tsx` 的 `switchSpace` 錯誤提示：顯示具體失敗原因，並在同步忙線／衝突／中止提示上提供一鍵「略過同步直接切換（`space.forceSwitchBtn`）」動作按鈕。

### 新增（Added）
- **檢視筆記自動偵測 URL 開關（預設開啟）**：
  - 新增共用純文字 URL 偵測器 `src/lib/url-detect.ts` 與偏好設定儲存 `src/lib/url-detection-setting.ts`（`localStorage` 預設開啟，可隨時切換）。
  - 於 TipTap 編輯器擴充 [src/lib/editor-extensions.ts](file:///Users/david/Documents/git/tbdavid2019/888keep/src/lib/editor-extensions.ts) 加入純顯示層 ProseMirror `Decoration` 外掛 `AutoDetectUrlLinks` 與安全點擊開啟處理 `handleEditorLinkClick`（僅對未編輯過筆記做視覺裝飾、絕不改寫筆記內容或觸發無效同步），並讓清單編輯元件 `LinkHighlightedTextarea` 共用相同偵測器與開關狀態。
  - 在 `NoteEditor` 底部工具列新增一鍵切換按鈕（`Link2`）並於 `SettingsDialog` 新增開關控制，方便使用者依情境開啟點擊開啟連結或關閉以專心選取編輯網址文字；同步新增 `src/lib/url-detect.test.ts` 單元測試與雙語文案。
- **API Token 輪換（Rotate）機制與自訂有效期限**：
  - Worker 新增 `POST /api/auth/tokens/:id/rotate` 端點（`worker/agent.js`），支援以 D1 原子交易（`env.DB.batch`）輪換 API Token，可選擇「立即作廢舊 Token」或「保留 1～168 小時寬限期（如 24 小時平滑切換）」，並支援沿用原有效期限、presets（7／30／90／365 天／永不過期）或 1～3,650 天自訂有效期限。
  - 前端 `ApiTokensPanel`（`src/components/ApiTokensPanel.tsx`）與 `passkey-client.ts` 新增輪換確認對話框、自訂天數欄位、Token 效期狀態標籤（已過期／即將到期）與雙語翻譯（`src/lib/vault-i18n.ts`）。
- **Google Keep 風格「繪圖記事」與快捷圖片建立**：
  - 新增 `DrawingDialog`（`src/components/DrawingDialog.tsx`）與 `src/lib/drawing-canvas.ts`，導入 **`perfect-freehand`** 套件實現依手寫速度與觸控筆壓感（`PointerEvent.pressure` + `getCoalescedEvents`）動態變化的鋼筆筆鋒，並提供螢光筆、橡皮擦、4 段筆刷粗細、10 色調色盤、4 種背景紙張（空白／方格／點陣／橫線）、100 步 Undo/Redo（支援 `⌘Z` / `Ctrl+Z`）、一鍵清除（可復原）、PNG 匯出與關閉未儲存確認對話框。
  - 繪圖完成後以與現有 `image-storage.ts` 一致的 JPEG 附件格式儲存，自動相容本地端對端加密、Cloudflare R2／WebDAV／雲端硬碟同步與卡片圖片預覽。
  - 比照 Google Keep 於首頁收合列（`InlineNoteCreator`）右側新增「新增繪圖記事」與「新增圖片記事」快捷按鈕，並同步於展開編輯列、`NoteEditor` 工具列、行動端 FAB 選單（`AddNoteOptions`）、鍵盤快捷鍵 `D` 與快捷鍵說明面板（`ShortcutsDialog`）全面整合，完整支援繁體中文與英文介面（`src/lib/vault-i18n.ts`）。
  - 新增 `src/lib/drawing-canvas.test.ts` 單元測試涵蓋筆刷設定、歷史步數裁切、多工具路徑繪製與紙張樣式渲染。
- **筆記路由直達（Deep Linking）**：
  - `App.tsx` 與 `Index.tsx` 支援雙向網址同步：點擊筆記卡片即更新為 `/?note=<id>`（保留 `?tag=` 篩選條件），支援瀏覽器「上一頁」返回關閉編輯器、重新整理／貼上直連網址（`/?note=<id>` 與 `/note/<id>`）直接開啟對應筆記。
- **兩階段「封閉式分類表」AI 批次自動分類（Two-Phase Closed-Taxonomy）**：
  - Worker 新增 `POST /api/ai/hashtags/taxonomy` 端點（僅需 **1 次請求**抽樣筆記標題規劃 4～25 個固定高層大分類），並強化 `POST /api/ai/hashtags/batch` 支援 `strictTaxonomy` 嚴格模式與伺服器端白名單強制過濾（強制將輸出對應回鎖定清單並支援滑桿設定每篇 1～5 個分類，嚴禁 AI 自創零散專有名詞或第 N+1 個新標籤）。
  - `BatchAiTagDialog`（`src/components/BatchAiTagDialog.tsx`）改版為「**單頁＋一鍵自動接續（One-Click Auto Pipeline）**」兩階段流程：尚未建立分類時底部主按鈕可直接點「自動分析並批次分類」，背景跑完 Step 1 即於下方彈出確認條（並支援滑桿調整建議分類數 `4～25` 與每篇上限 `1～5`、增刪點擊改名、**一鍵清空全部現有標籤**、**覆蓋重分選項**），確認後一鍵接續 Step 2 嚴格分類，並結合純本地零額度預分類器 `src/lib/local-auto-tag.ts`（`strictOnly` 模式與單元測試）。
  - `SidebarNav` 與 `Index.tsx` 左側邊欄標籤改為依 **筆記數量由多到少排序** 並顯示數量計數，快速區分主要分類與冷門標籤。

### 優化與修復（Changed & Performance）
- **頂部搜尋列新增一鍵清除（`X`）按鈕與 `Esc` 快捷清空**：
  - `TopBar`（`src/components/TopBar.tsx`）於搜尋欄有輸入文字時顯示清晰的 `X` 清除按鈕（並支援按 `Esc` 鍵直接清空搜尋框並維持游標焦點），同時動態調整右內距避免與排序／檢視按鈕重疊，並補充 `topbar.clearSearch` 雙語文案（`src/lib/vault-i18n.ts`）。
- **修復編輯器內巢狀彈窗與浮層被 `NoteEditor` (`z-[52]`) 遮擋與工具列圖示過淺問題**：
  - 修復從記事編輯器底部工具列開啟手動標籤選擇（`NoteLabels`）、筆記資訊（`FileInfo`）、繪圖記事（`DrawingDialog`）、顏色挑選（`PopoverContent`）、分享／複製選單（`DropdownMenuContent`）、提示文字（`TooltipContent`）與確認視窗（`AlertDialog`）時因預設 `z-50` 低於編輯器 `z-[52]` 導致畫面被蓋住無法操作的情況：新增 `DialogContent` 的 `overlayClassName` 屬性並統一調整為 `z-[60]`（巢狀對話框）、`z-[70]`（Popover / Dropdown）、`z-[75]`（Tooltip）與 `z-[80]`（AlertDialog）。
  - 提升全站工具列與所有對話框返回按鈕圖示對比度：將原本在淺色背景過淺的 `text-secondary`（88% 淺灰）全面替換為高對比的 `text-foreground/85`（涵蓋 `NoteEditor`、`InlineNoteCreator`、`UndoRedoButtons`、`NoteLabels`、`FileInfo`、`NoteCard` 選取圓框及全部設定／同步／密碼／說明對話框返回箭頭），並於 `vite.config.ts` 啟用 Workbox `skipWaiting` 與 `clientsClaim`，讓重新載入頁面時能即時切換至最新前端資源。
- **標題與內文視覺區隔及關閉轉場防閃爍優化**：
  - `NoteEditor`、`InlineNoteCreator` 與 `NoteCard`（有標題時）標題列下方加入淡雅分隔線（`border-foreground/[0.06..0.08]`）與微調間距，在亮色、暗色與所有筆記底色下皆能清楚區分標題與內文。
  - 修復 `container-transform.ts`、`NoteEditor.tsx`、`globals.css` 與 `Index.tsx` 關閉記事本時的疊層交叉閃爍與 **雙重閃爍（Double-Close Bounce）** 問題：修正 `handleEditorClose()` 清除網址參數時因 React Router transition 延遲導致 `routeNoteId` 短暫把對話框重開再關閉（`closed → open → closed`）的競態，並以實體幽靈層（`z-51`, `opacity: 1`）承接關閉縮小動畫，確保全程單次平滑收合。
- **本機快取優先 + 5 分鐘自動批次雲端同步（含關閉攔截寫入）與 R2 ETag/304 快取**：
  - `Index.tsx` 將背景自動同步改為 **5 分鐘（`AUTO_SYNC_BATCH_MS = 300_000`）批次合併視窗**：所有讀寫先在本機 `localStorage` 與記憶體快取完成，無異動時 0 次 Cloudflare 請求；有異動則於 5 分鐘後統一合併同步一次，關閉單篇筆記不再立即打 Cloudflare。
  - 若使用者有未同步異動卻準備關閉／重整網頁，`beforeunload` 會彈出離開確認攔截並同步強制觸發寫入，搭配 `visibilitychange`（切背景）與 `pagehide` 自動補送；主動點擊同步、`⌘⇧S`、切換空間或登出亦會立即同步。
  - 新增 `src/lib/pending-writes.ts` 全域寫入追蹤器：確保手動同步、啟動／恢復同步、切換空間（`switchSpace`）與登出（`logout`）都會等待未落盤的本地寫入完成後再進行同步或清理快取，避免上傳或清掉過期狀態。
  - `worker/vault.js` 與 `src/lib/cf-vault.ts` 新增 `ETag` / `If-None-Match` 條件讀取：雲端檔案未變更時回傳 `HTTP 304 Not Modified`，免除重複下載整包 `notes.json` 與解密比對；切換帳號／空間自動清空 ETag 快取。
  - `src/lib/note-storage.ts` 新增 `saveNotesBatch()` 原子批次儲存，修正批次標籤／繪圖失敗回滾與孤兒圖片清理。
- **大量筆記（500+ 篇）快取與點擊／渲染效能優化**：
  - **Web 本地儲存記憶體快取**：`src/lib/note-storage.ts` 新增 `webRawCache` / `webParsedCache` / `parsedNotesCache`，消除每次 `saveNote()` / `loadNotes()` 重複對整包 `localStorage` 執行 `JSON.parse()` 與 `parseNote()`。
  - **HTML 淨化與搜尋快取**：`src/lib/note-html-sanitizer.ts` 加入上限 1,000 筆的 `sanitizeNoteHtml` 快取；`Index.tsx` 加入 `WeakMap` 小寫搜尋字串快取與 `useDeferredValue(searchTerm)`。
  - **消除點擊同步重排與增量掛載**：修復 `useFlipLayout`（`src/hooks/use-flip-layout.ts`）缺少依賴陣列導致每次點擊打開筆記皆重測全頁卡片位置的同步 reflow 問題（且超過 120 張卡片時跳過大量 FLIP 動畫）；`SortableNoteCard` 補上 `React.memo`（搭配 `Index.tsx` 穩定 callback reference 避免閉包過時）；`Index.tsx` 改採每批 60 張卡片漸進式渲染（搭配 `IntersectionObserver` 自動載入與手動按鈕備援）。

---

## 2026-12-20

### 新增（Added）
- **README 宣傳截圖與產品定位更新**：
  - 新增 `docs/screenshots/` 四張高解析度畫面截圖（`workspace-light.png`、`workspace-dark.png`、`login-desktop.png`、`login-mobile.png`），使用範例資料呈現個人筆記亮色模式、家庭共享暗色模式與桌機／手機免密碼登入畫面。
  - 更新 `README.md` 首段以「Google Keep 開源替代品」為主軸，嵌入 `public/og-image.png` 橫幅與畫面預覽區塊。
- **無密碼認證系統（Passkey 為主 + Email OTP 為輔）**：
  - 採用 `@simplewebauthn/server` 與瀏覽器原生 WebAuthn API（搭配 `webauthn-polyfills` 與 WebAuthn Signal API 同步），支援 Conditional UI 自動填入、註冊、命名與刪除 Passkey。
  - 6 位數 Email OTP 驗證登入（SHA-256 加鹽雜湊、10 分鐘有效、單次使用、錯誤次數與寄信冷卻限制），完全移除密碼登入。
  - 三層寄信自動備援（透過 Cloudflare `cloudflare:sockets` STARTTLS SMTP + HTTPS API）：① **AWS SES SMTP（`ap-northeast-1`、`no-reply@aiurl.tw`）** → ② **AWS Mail Manager SMTP（`no-reply@vip.david888.com`）** → ③ **Resend API（`no-reply@vip.david888.com`）**。
- **家庭成員邀請制（Invite-Only）**：
  - 以 Cloudflare **D1**（`888keep-db`）管理帳號、Passkey、OTP、邀請碼與 Session。
  - 透過 `ADMIN_EMAIL` 自動建立首位管理員，管理員可透過 Email 或複製邀請連結邀請家人、撤銷邀請、停用或啟用成員帳號。
- **每人獨立筆記庫 + 家庭緊急共享空間（Cloudflare R2）**：
  - 透過 **R2**（`888keep-vault`）提供雙空間自動同步：`personal`（`users/{userId}/...`，嚴格隔離）與 `family`（`shared/family/...`，受邀家人緊急時可直接查看）。
  - 頂部工具列提供一鍵空間切換與狀態橫幅；切換空間或登出時自動同步並清空本機快取，避免共用裝置資料混雜。
- **登入前與全站繁體中文多語系切換（可擴充架構）**：
  - 登入頁、頂部工具列與帳號設定改採一鍵**切換按鈕（`繁體中文` / `English`）**，不再使用下拉選單，語系註冊表（`src/lib/vault-i18n.ts`）保留後續擴充介面。
  - 補齊主介面完整繁體中文翻譯檔 `src/i18n/web-locales/zh-TW.json`（涵蓋全部 734 個 UI 字串），登入後與 `Settings → 語言` 皆完整支援繁體中文並即時同步切換。
- **鍵盤快捷鍵系統（含 `?` 說明面板）**：
  - 支援 `C` 新增文字筆記、`L` 新增清單、`/` 與 `⌘K`/`Ctrl+K` 搜尋、`⇧S`（`Shift+S`）切換個人/家庭共享（防誤觸）、`A` 開啟 AI 助手、`V` 切換檢視、`⌘⇧S` 立即同步、`⌘,` 設定、`?` 快捷鍵說明、`Esc` 清除/關閉（完整防輸入框、對話框與 IME 組字誤觸）。
- **WebMCP 瀏覽器原生工具整合**：
  - 嚴格 feature-detect `document.modelContext` / `navigator.modelContext`，自動註冊 `888keep_list_notes`、`888keep_search_notes`、`888keep_get_note`、`888keep_list_tags`、`888keep_create_note`、`888keep_ask_ai`。
- **個人 LLM 授權（Bearer API Token + `/api/agent/v1/*` + `/SKILL.md` + `/llms.txt`）**：
  - D1 新增 `api_tokens` 表（僅存 SHA-256 hash，原始 `888k_...` Token 只在建立時顯示一次），支援細緻限定 `read`/`write` 與 `personal`/`family` 空間並隨時撤銷。
  - 提供 `public/llms.txt`、`public/llms-full.txt` 與 `public/SKILL.md`（強制 `text/markdown; charset=utf-8` 與 `Link: </llms.txt>; rel="llms-txt"` 探索標頭），並將其與 `/api/` 加入 PWA `navigateFallbackDenylist`。
- **字體與介面精簡**：
  - 全站字體切換為 **JetBrains Mono**（透過 `@fontsource-variable/jetbrains-mono` 本地打包，搭配繁體中文系統字型 fallback，離線可用）。
  - 設定內語系切換移除無關語系下拉選單，僅保留 **`繁體中文` / `English`** 切換按鈕；並隱藏 888keep 自架版無關的上游 Open Keep 項目（MCP 桌面橋接、回饋、Reddit、Ko-fi 贊助、官方網站、隱私權/條款、版本號 6.5.0 與檢查更新按鈕）。
- **空間切換 UX 改善**：
  - 頂部空間切換由單一按鈕改為直覺的**雙分頁切換器（`個人` / `家庭`）**，並於工具列下方顯示目前所在空間狀態列（明確提示「僅自己可見」或「所有受邀家人皆可查看」與一鍵切換按鈕）。
- **AI / LLM 輔助功能（多節點 Fallback + 動態取得 Models）**：
  - 綁定 **Cloudflare Workers AI**（`env.AI`）並支援任意 **OpenAI 相容 API**，內建 4 層有序 Fallback 鏈（Primary → Fallback 1 → Fallback 2 → Fallback 3，管理員可於後台增刪、排序與測試）。
  - 支援動態取得可用模型清單（`POST /api/ai/models`）。
  - 筆記編輯器新增 **AI 標籤（Hashtag 自動產生）**，一鍵建議並套用標籤。
  - 新增 **AI 筆記問答助手**，嚴格依據目前空間（個人或家庭共享）的筆記內容回答問題並引用筆記標題。
- **自訂網域與部署指南**：
  - 綁定 Cloudflare Custom Domain `keep.david888.com`。
  - 新增 `AI_INSTALL_GUIDELINE.md`，提供未來 LLM / AI Agent 協助使用者安裝與設定本專案的標準作業流程。

### 安全與穩定性強化（Hardening — Impeccable + EGM + Triple Code Review 多輪收斂）
- **SEO / Open Graph / Twitter Card 與預覽圖**：
  - 新增 `public/og-image.png`（1200×630 品牌社群預覽圖），對外宣傳定位統一改採「**Google Keep 開源替代品**」；於 `index.html` 補齊 `lang="zh-Hant"`、描述性 `<title>`、`meta[name="description"]`、`canonical`、`theme-color`（亮/暗色）、完整 `og:*` / `twitter:*`、`JSON-LD WebApplication` 與 `<noscript>` `<h1>` 語意標籤；同步更新 `vite.config.ts` PWA manifest 與 `public/llms.txt`。
- **空間說明列改為左下角低調提示按鈕（釋放主畫面空間）**：
  - 移除常駐於頂部工具列下方的整條空間說明橫幅，比照 Google Keep 維持清爽頂部；改於左下角放置低調圖示按鈕（個人空間為 `Info` 圓鈕、家庭共享為琥珀色 `AlertCircle` 警示膠囊），點擊即可展開 `Popover` 查看空間說明與一鍵切換。
- **左邊欄與全站中文字體／字級統一（Google Keep 清爽風格 + 12pt 最小下限）**：
  - 調整 `tailwind.config.ts` 與 `src/globals.css`：全站可讀文字最小下限統一強制為 **`12pt`（`16px`）**，消除 `11px` / `12px` / `14px` / `16px` / `18px` 混用；開啟抗鋸齒與 `text-rendering: optimizeLegibility`，搭配 `letter-spacing: 0.01em`、`line-height: 1.6` 與繁中系統字型順序，解決中文字糊在一起的問題。
  - 重整 `SidebarNav.tsx` 與 `DesktopSidebar.tsx`：比照 Google Keep 採用無縫同底色左欄、齊左圓角膠囊（`rounded-e-full`）、統一 `16px` / `h-12` / `20px` 圖示，移除突兀的 `⋮⋮` 拖曳把手與「尚無標籤。」佔位文字；清除 `TopBar`、`VaultBanner`、`AccountDialog`、`ApiTokensPanel`、`AiSettingsPanel`、`ShortcutsDialog`、`LlmAssistantDialog` 內所有 `text-[11px]`。
- **UI 對比與無障礙修復**：修正 `--brand` 與 `--secondary` 在亮／暗模式下的對比度（解決登入頁 Passkey 與驗證碼按鈕低對比問題），移除殘留 Emoji（改用 Lucide 圖示），補齊 `TopBar`／選單 `aria-label`、破壞性操作確認對話框（刪除 Passkey 含最後一組警示、撤銷邀請、停用成員、撤銷 API Token、清除 AI 對話），以及 `<title>888keep</title>` 與全站 `tVault` 雙語覆蓋。
- **同步與跨分頁隔離加固**：修正 `clearLocalVaultCache()` 遺漏 `clearTombstones()`、`clearUnrestoredNotes()` 與同步標記；新增 `BroadcastChannel` + `localStorage` 雙軌事前 barrier（含 15s 輪詢／60s 逾時上限、拒絕未來時間戳、掛載即檢查與 `<Index>` 卸載保護），確保切換帳號、登出或切換空間時不會跨空間殘留資料；`putFile` / `deleteFile` 嚴格驗證 `userId` 與 `activeSpace`（不符即回傳 409）。
- **Cloudflare R2 原子保護**：家庭空間加密金鑰檔（`encrypted_master_key*.json`）寫入與刪除及 `notes.json` 刪除皆嚴格限管理員；`DELETE` 強制要求 `If-Match`（缺漏回傳 `428`），並透過 R2 原生 `onlyIf` tombstone 替換（搭配 `If-None-Match: *` 原子覆蓋 tombstone）杜絕 TOCTOU 競態；加強 `notes.json` 與金鑰檔 JSON 結構驗證。
- **認證、寄信與 AI / Agent API 加固**：
  - OTP 請求改採原子 SQL 冷卻預留並於寄信失敗時回滾；先驗證資格再消費 OTP；統一 `/otp/request` 與 `/otp/verify` 之 403 錯誤訊息防止帳號列舉；寄信失敗改回通用訊息；停用成員時同步撤銷所有 `api_tokens` 並保護 `ADMIN_EMAIL`；原子限制 `authenticate`（500）與 `register`（200）WebAuthn challenge 數量；非 localhost 強制 `__Host-` + `Secure` Cookie；D1 補齊 `email_otps` 與 `invites` 到期索引。
  - SMTP STARTTLS 逾時主動關閉 socket 與 reader 避免洩漏，並檢查 `EHLO` / `STARTTLS` / `AUTH LOGIN|PLAIN` 與 CR/LF；Resend API 加上逾時與標頭消毒。
  - Agent API 補齊非 `OPTIONS` CORS 標頭、寫入格式升級至 `formatVersion: 3` 與 `tagChanges: []`、對齊 `note-limits.ts`（1,000 / 20,000）、強制整數 `expiresInDays`、保護 `JSON.parse`、區分 `color` 白名單、節流 `last_used_at` 更新；前端 `ApiTokensPanel` 新增有效期選單、錯誤重試與撤銷確認。
  - AI Gateway 加入 `env.DB` 檢查、統一 `fetchProviderModels` 與逾時預算、`autoModelCache` TTL/容量上限、筆記置頂與更新時間排序、截斷提示與 `<notes_context>` Prompt Injection 邊界。
  - 修正 `SyncDialog` 衝突路由（`cfvault` 不再誤導至 Google Drive）；`WebMCP` 改優先使用 `navigator.modelContext`、對齊欄位限制並僅於 `aiEnabled` 時註冊 `888keep_ask_ai`。
- **SSRF 與 API Key 外洩防護**：`/api/ai/config` 與 `/api/ai/models` 嚴格限制僅管理員可用，實作可信 HTTPS Host 白名單（`KNOWN_LLM_HOSTS` + 環境變數 `ALLOWED_LLM_HOSTS`，僅允許 port 443）、禁止 `redirect` 導向、串流限制 Request Body 實際位元組上限（128 KiB），並脫敏上游錯誤訊息。
- **文件一致性校對**：重整 `CLOUDFLARE.md`、`AI_INSTALL_GUIDELINE.md`、`public/llms.txt`、`public/llms-full.txt` 與 `public/SKILL.md`（修正矛盾說明、25 MiB 上限、URL 編碼範例、完整 API/WebMCP 規格與多語系擴充步驟）。
