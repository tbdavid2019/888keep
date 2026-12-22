# 888keep — Open-Source Google Keep Alternative | Google Keep 開源替代品

[English](#english) | [繁體中文](#繁體中文)

<p align="center">
  <img src="public/og-image.png" alt="888keep — Open-Source Google Keep Alternative" width="100%" />
</p>

Live Demo / 線上體驗：**[https://keep.david888.com](https://keep.david888.com)** · Powered by **[david888.com](https://david888.com)**

---

<a id="english"></a>

## English

**888keep** is a clean, fast, privacy-first personal & family-shared note workspace built in the spirit of Google Keep—fully self-hostable on **Cloudflare Workers + D1 + R2** so your notes stay under your own control.

### Key Features
- **Google Keep-Style Workspace**: Seamless sidebar, color-coded note cards, interactive checklists, pinning, archiving, custom drag-and-drop ordering, Keep-style freehand drawing notes (`perfect-freehand`), and URL deep-linking (`/?note=<id>`). Built with **JetBrains Mono** + optimized Traditional Chinese typography (`16px` / `12pt` minimum readable floor) in both light and dark themes.
- **Passwordless Authentication**: Primary sign-in with **Passkeys** (WebAuthn / FIDO2 with Conditional UI & Signal API sync) and secondary 6-digit **Email OTP** (3-tier SMTP/HTTPS failover via AWS SES, Mail Manager, and Resend). Invite-only family member management backed by Cloudflare **D1**.
- **Isolated Personal & Family Shared R2 Vaults**: One-click switching between each member's strictly isolated `personal` space (`users/{userId}/...`) and the shared `family` emergency vault (`shared/family/...`), powered by **IndexedDB** dual-space local storage, lazy R2 image blob fetching, and **16-shard incremental sync** (`5,000+` notes scale smoothly).
- **AI Auto-Tagging & Grounded Q&A**: Multi-provider LLM gateway with automatic 4-layer fallback (Cloudflare Workers AI + OpenAI-compatible APIs), single-note AI hashtags, **Two-Phase Closed-Taxonomy AI Batch Tagging** (Step 1 category convergence + Step 2 strict classification + local zero-quota pre-matcher), and grounded note Q&A citing note titles.
- **Personal LLM Access & Automation**: Scoped, revocable Bearer API tokens (`888k_...`, rotatable with grace period) for `/api/agent/v1/*`, `/SKILL.md`, `/llms.txt`, `/llms-full.txt`, and native **WebMCP** browser tools.
- **Bilingual Experience**: Instant one-click **English / 繁體中文** switching across the login gate, workspace, settings, shortcuts (`?`), and documentation.

### Screenshots

#### Light Mode (Personal Vault)
![888keep Light Mode Personal Vault](docs/screenshots/workspace-light.png)

#### Dark Mode (Family Shared Vault)
![888keep Dark Mode Family Shared Vault](docs/screenshots/workspace-dark.png)

#### Passwordless Sign-In (Desktop & Mobile)
<p align="center">
  <img src="docs/screenshots/login-desktop.png" alt="888keep Desktop Passwordless Login" width="64%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/login-mobile.png" alt="888keep Mobile Passwordless Login" width="26%" />
</p>

### Documentation & Agent Discovery
- **[AI_INSTALL_GUIDELINE.md](AI_INSTALL_GUIDELINE.md)**: Standard setup & secret-configuration guide for LLM / AI Agents assisting deployment.
- **[CLOUDFLARE.md](CLOUDFLARE.md)**: Cloudflare Workers, D1, R2, environment variables, and Secrets reference.
- **[CHANGELOG.md](CHANGELOG.md)**: Bilingual (`English` + `繁體中文`) date-based release history.
- **[public/SKILL.md](public/SKILL.md)**: Skill specification for personal LLM access (WebMCP + Bearer API Token).
- **[public/llms.txt](public/llms.txt)** / **[public/llms-full.txt](public/llms-full.txt)**: `llmstxt.org` index and full API specification.

### Quick Start (Cloudflare Workers)
```bash
pnpm install
pnpm test
pnpm cf:build
pnpm cf:deploy
```
See [CLOUDFLARE.md](CLOUDFLARE.md) and [AI_INSTALL_GUIDELINE.md](AI_INSTALL_GUIDELINE.md) for D1 migrations, R2 bucket binding, `ADMIN_EMAIL`, and optional AI/SMTP secrets.

<a id="privacy"></a>

### Privacy & Security
- End-to-end client-side AES-256 encryption option for cloud notes and R2 image blobs.
- Invite-only access control enforced on Cloudflare Workers + D1; API tokens stored strictly as SHA-256 hashes.
- No third-party ad trackers or external telemetry lock-in.

### License & Attribution
Licensed under the **GNU Affero General Public License v3.0 (AGPLv3)** — see [LICENSE](LICENSE).
888keep is forked from and extends the AGPLv3-licensed Open Keep codebase with gratitude to the original contributors.

---

<a id="繁體中文"></a>

## 繁體中文

**888keep** 是一個清爽、快速、隱私優先的私人與家庭共享筆記空間，承襲 Google Keep 的直覺體驗，並可完整自架於 **Cloudflare Workers + D1 + R2**，讓所有筆記與附件完全掌握在自己手上。

### 核心特色
- **Google Keep 風格介面**：無縫左側邊欄、彩色筆記卡片、互動待辦清單、置頂、封存、拖曳自訂排序、Keep 風格手寫繪圖筆記（`perfect-freehand`）與筆記直連網址（`/?note=<id>`）；內建 **JetBrains Mono** 與最佳化繁中字型（全站可讀文字最小下限 `16px` / `12pt`），亮暗色主題皆舒適好讀。
- **一鍵免密碼登入**：以 **Passkey**（WebAuthn / FIDO2，支援 Conditional UI 與 Signal API 同步）為主、6 位數 **Email 驗證碼**為輔（三層寄信備援：AWS SES SMTP → Mail Manager SMTP → Resend API），並由 Cloudflare **D1** 管理受邀家庭成員。
- **個人 / 家庭共享 R2 雙空間隔離與高效同步**：一秒切換彼此嚴格隔離的「個人空間」（`users/{userId}/...`）與「家庭共享緊急空間」（`shared/family/...`）；Web 端升級 **IndexedDB** 雙空間分庫、雲端圖片獨立 R2 物件按需懶載入，以及 **16 分片增量同步**（可順暢擴展至 `5,000+` 篇筆記）。
- **AI 自動分類與筆記問答**：內建 4 層自動備援 AI 閘道（Cloudflare Workers AI + OpenAI 相容 API），支援單篇 AI Hashtag、**兩階段封閉式分類表 AI 批次自動標籤**（Step 1 歸納主分類＋Step 2 嚴格分類＋零額度本地關鍵字預分類＋完成即刻同步雲端），以及嚴格引用筆記內容的 AI 問答助手。
- **個人 LLM 授權與自動化**：可建立、輪換與撤銷具備細緻權限（`read`/`write`、`personal`/`family`）的 Bearer API Token（`888k_...`），支援 `/api/agent/v1/*`、`/SKILL.md`、`/llms.txt`、`/llms-full.txt` 與瀏覽器原生 **WebMCP** 工具。
- **雙語介面體驗**：登入頁、工作區、設定、快捷鍵說明（`?`）與技術文件皆支援 **English / 繁體中文** 無縫切換與並行閱讀。

### 畫面預覽

#### 亮色模式（個人筆記）
![888keep 亮色模式個人筆記介面](docs/screenshots/workspace-light.png)

#### 暗色模式（家庭共享）
![888keep 暗色模式家庭共享介面](docs/screenshots/workspace-dark.png)

#### 免密碼登入（桌機版 & 手機版）
<p align="center">
  <img src="docs/screenshots/login-desktop.png" alt="888keep 桌機版免密碼登入畫面" width="64%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/login-mobile.png" alt="888keep 手機版免密碼登入畫面" width="26%" />
</p>

### 相關文件與 Agent Discovery
- **[AI_INSTALL_GUIDELINE.md](AI_INSTALL_GUIDELINE.md)**：給 LLM / AI Agent 協助使用者安裝、設定 Secret 與部署的標準指南。
- **[CLOUDFLARE.md](CLOUDFLARE.md)**：Cloudflare Workers、D1、R2、環境變數與 Secrets 完整說明。
- **[CHANGELOG.md](CHANGELOG.md)**：雙語（`English` + `繁體中文`）以日期為主軸的專案變更紀錄。
- **[public/SKILL.md](public/SKILL.md)**：授權個人 LLM 操作讀取 888keep 的 Skill 指南（WebMCP + Bearer API Token）。
- **[public/llms.txt](public/llms.txt)** / **[public/llms-full.txt](public/llms-full.txt)**：`llmstxt.org` 標準索引與完整 API 規格。

### 快速部署（Cloudflare Workers）
```bash
pnpm install
pnpm test
pnpm cf:build
pnpm cf:deploy
```
關於 D1 資料庫初始化、R2 儲存桶綁定、`ADMIN_EMAIL` 與選用 AI / 寄信 Secrets 設定，請參閱 [CLOUDFLARE.md](CLOUDFLARE.md) 與 [AI_INSTALL_GUIDELINE.md](AI_INSTALL_GUIDELINE.md)。

### 隱私與安全
- 支援筆記內容與雲端 R2 圖片附件之用戶端 AES-256 端對端加密。
- 受邀制權限控制由 Cloudflare Workers + D1 強制把關；API Token 僅保存 SHA-256 雜湊值。
- 無第三方廣告追蹤器，資料完全存放於您自己的基礎設施。

### 授權與致謝
本專案採用 **GNU Affero General Public License v3.0 (AGPLv3)** 授權條款，詳見 [LICENSE](LICENSE)。
888keep 基於 AGPLv3 授權之 Open Keep 專案分支強化開發，謹向原專案貢獻者致謝。
