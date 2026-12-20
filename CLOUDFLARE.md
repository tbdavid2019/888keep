# 在 Cloudflare Workers 上自架 888keep

888keep 是 [Open Keep](https://github.com/HotshotJacko1/Open-Keep) 的 fork，專為「無密碼、邀請制、個人與家庭緊急共享」打造的 Cloudflare Workers 筆記庫。

> 完整給 AI / LLM 與自動化部署的步驟指引，請見 [AI_INSTALL_GUIDELINE.md](AI_INSTALL_GUIDELINE.md)。

## 架構說明

888keep 在 Cloudflare Workers 上整合以下服務：

1. **Workers Static Assets (`dist/`)**：SPA 靜態資源（含 `JetBrains Mono`、`zh-TW` / `en` 雙語系、`llms.txt`、`llms-full.txt`、`SKILL.md`）。
2. **Cloudflare D1 (`env.DB`)**：儲存 8 張資料表（`users`、`passkeys`、`webauthn_challenges`、`email_otps`、`invites`、`sessions`、`app_settings`、`api_tokens`），詳見 `worker/schema.sql`。
3. **Cloudflare R2 (`env.VAULT`)**：儲存雲端筆記庫（雙空間嚴格隔離）：
   - `personal`：`users/{userId}/notes.json`（及選填的 `encrypted_master_key*.json`）
   - `family`：`shared/family/notes.json`（所有受邀家人皆可查看與編輯）
   - 使用 R2 原生 `onlyIf` ETag 樂觀鎖與固定 `application/json; charset=utf-8` 回應，單檔上傳上限 **25 MiB**。
4. **Cloudflare Workers AI (`env.AI`) + OpenAI 相容 LLM Fallback**：支援標籤建議（`/api/ai/hashtags`）、筆記問答（`/api/ai/qa`）與動態模型查詢（`/api/ai/models`）。
5. **3 層寄信 Fallback**（需 `compatibility_flags: ["nodejs_compat"]`）：主 SMTP STARTTLS → 備援 SMTP STARTTLS → Resend HTTPS API。
6. **Agent REST API & WebMCP**：提供可撤銷、限定空間與讀寫權限的 Bearer API Token（`888k_...`）存取 `/api/agent/v1/*`，並於支援 `navigator.modelContext` 的瀏覽器自動註冊 WebMCP 工具。
7. **`/webdav/*` 轉發（選填）**：若綁定 `env.DB`，`/webdav/*` 亦受登入 Session 保護（未登入回傳 `401`）。

## 全新部署步驟

需要 Node.js 20+、pnpm 10.x，以及一個 Cloudflare 帳號（若自訂網域使用 `"custom_domain": true`，該網域 DNS 需託管於同一 Cloudflare 帳號）。

> **重要**：repo 內 `wrangler.jsonc` 目前包含原部署者的設定（`keep.david888.com`、`database_id`、`ADMIN_EMAIL` 與寄件主機範例）。全新自架前請先替換成你自己的值！

```sh
pnpm install --frozen-lockfile

# 1. 建立 D1 與 R2（若尚未建立）
pnpm exec wrangler d1 list
pnpm exec wrangler r2 bucket list
pnpm exec wrangler d1 create 888keep-db
pnpm exec wrangler r2 bucket create 888keep-vault

# 2. 將 D1 database_id 與你的網域 / ADMIN_EMAIL 填入 wrangler.jsonc
# 3. 初始化 D1 schema
pnpm exec wrangler d1 execute 888keep-db --remote --yes --file=worker/schema.sql

# 4. 注入密鑰（僅真實憑證使用 wrangler secret put）
pnpm exec wrangler secret put SMTP_PRIMARY_USER
pnpm exec wrangler secret put SMTP_PRIMARY_PASS
pnpm exec wrangler secret put SMTP_FALLBACK_USER
pnpm exec wrangler secret put SMTP_FALLBACK_PASS
pnpm exec wrangler secret put RESEND_API_KEY
# 選填：外部 LLM API Key（Cloudflare Workers AI 免金鑰已可直接運作）
pnpm exec wrangler secret put LLM_PRIMARY_API_KEY
pnpm exec wrangler secret put LLM_FALLBACK_1_API_KEY
pnpm exec wrangler secret put LLM_FALLBACK_2_API_KEY
pnpm exec wrangler secret put OPENAI_API_KEY

# 5. 建置、驗證並部署
pnpm typecheck && pnpm test && pnpm cf:deploy
```

## 環境變數說明（寫在 `wrangler.jsonc` 的 `vars`，非密鑰）

| 變數 | 用途 |
|---|---|
| `RP_NAME` / `RP_ID` / `APP_ORIGIN` | WebAuthn Passkey 顯示名稱、網域（RP ID）與完整 Origin。**換網域會導致舊 Passkey 無法使用，須用 Email 驗證碼重新登入綁定。** |
| `ADMIN_EMAIL` | 首位管理員 Email（支援逗號分隔多位，自動賦予並保護管理員身分）。 |
| `EMAIL_FROM` | 主要寄件人預設值。 |
| `SMTP_PRIMARY_HOST` / `SMTP_PRIMARY_PORT` / `SMTP_PRIMARY_FROM` | 第 1 順位 SMTP STARTTLS 主通道設定。 |
| `SMTP_FALLBACK_HOST` / `SMTP_FALLBACK_PORT` / `SMTP_FALLBACK_FROM` | 第 2 順位 SMTP STARTTLS 備援通道設定。 |
| `RESEND_FROM` | 第 3 順位 Resend HTTPS API 寄件人設定。 |
| `LLM_PRIMARY_*` / `LLM_FALLBACK_1_*` / `LLM_FALLBACK_2_*` | 外部 OpenAI 相容 LLM 的 `BASE_URL` 與 `MODEL`（也可在登入後於右上角「盾牌圖示 → AI / LLM 設定」調整）。 |
| `ALLOWED_LLM_HOSTS` | 選填，逗號分隔允許的額外 HTTPS LLM 網域白名單（僅限 port 443）。 |
| `OPENKEEP_WEBDAV_UPSTREAM` / `URL` / `FOLDER` | 選填，轉發 `/webdav/*` 至公開 HTTPS WebDAV 伺服器（於「設定 → 同步 → Sync with WebDAV」使用）。 |

## 注意事項

- **上傳上限**：`/api/vault/*` 單檔限制 **25 MiB**；`/api/agent/v1/*` 與 `/api/ai/*` JSON body 限制 **128 KiB**。
- **資料備份**：使用者與設定在 D1 (`888keep-db`)，筆記庫在 R2 (`888keep-vault`)。重新部署 Worker 不會遺失資料；建議亦定期於「設定 → 匯出全部筆記」留存離線備份。
- **Passkey 與共用裝置**：切勿在公用或醫院共用電腦建立 Passkey；離開共用裝置請務必執行「登出並清除本機快取」。
- **授權（AGPL-3.0）**：修改並對外提供網路服務時須依 AGPLv3 提供原始碼。
