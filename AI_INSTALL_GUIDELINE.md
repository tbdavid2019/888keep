# AI / LLM Installation & Deployment Guideline for 888keep

> **Target Audience**: AI Coding Agents / LLMs helping a human user install, configure, deploy, or maintain `888keep` on Cloudflare Workers.
> **Security Rule (Zero Tolerance)**: NEVER hardcode real API keys, SMTP passwords, or tokens into `wrangler.jsonc`, source code, `.env`, docs, or git commits. Always inject secrets exclusively via `pnpm exec wrangler secret put <NAME>`.

> **Important for Fresh Self-Hosters**: The repository's `wrangler.jsonc` ships with the original deployment's values (`keep.david888.com`, its D1 `database_id`, `ADMIN_EMAIL`, and example AWS sender hosts/addresses). **Replace all of those with your own domain, D1 `database_id`, `ADMIN_EMAIL`, and mail providers before deploying.**

---

## 1. Architecture Overview

`888keep` is a self-hosted, passwordless family note-taking & emergency vault running on **Cloudflare Workers**:

- **Static Frontend (`dist/`)**: Vite + React SPA served via Workers Static Assets (`run_worker_first: true`), with `JetBrains Mono` bundled locally and Traditional Chinese (`zh-TW`) / English (`en`) segmented toggles.
- **Cloudflare D1 (`env.DB`)**: Stores 8 tables defined in `worker/schema.sql`: `users`, `passkeys`, `webauthn_challenges`, `email_otps`, `invites`, `sessions`, `app_settings`, and `api_tokens`.
- **Cloudflare R2 (`env.VAULT`)**: Stores per-user isolated files under `users/{userId}/` and the shared family emergency vault under `shared/family/` (`notes.json`, `encrypted_master_key.json`, `encrypted_master_key_v2.json`), with native `onlyIf` ETag optimistic locking and a 25 MiB per-upload cap.
- **Cloudflare Workers AI (`env.AI`) + OpenAI-Compatible APIs**: Powers AI hashtag generation (`/api/ai/hashtags`), grounded note Q&A (`/api/ai/qa`), and live model listing (`/api/ai/models`) with ordered multi-provider fallback.
- **3-Tier Email OTP Fallback**: Primary SMTP STARTTLS → Fallback SMTP STARTTLS → Resend HTTPS API (for example: AWS SES SMTP → AWS Mail Manager SMTP → Resend).
- **External Agent Access & WebMCP**: Revocable scoped Bearer PATs (`888k_...`) power `/api/agent/v1/*` (`public/SKILL.md`, `public/llms.txt`, `public/llms-full.txt`), alongside feature-detected in-browser WebMCP tools (`src/lib/webmcp-vault.ts`).

---

## 2. Prerequisites Check (Run First)

```sh
node -v        # Node.js 20+ (22+/24+ recommended)
pnpm -v        # pnpm 10.x
pnpm install --frozen-lockfile
pnpm exec wrangler whoami
```

If `wrangler whoami` lists multiple Cloudflare accounts, ask the user which Account ID to use and prefix all `wrangler` commands with `CLOUDFLARE_ACCOUNT_ID=<ACCOUNT_ID>`.

---

## 3. Step-by-Step Installation Workflow

### Step 3.1: Gather Non-Secret Configuration (`wrangler.jsonc` → `vars`)
1. **Custom Domain** (e.g., `keep.example.com`) — must already have its DNS zone hosted in the same Cloudflare account for `"custom_domain": true`. Sets `RP_ID` and `APP_ORIGIN`.
   - *Important*: Passkeys are bound to `RP_ID`. Changing domains later requires users to re-register Passkeys after signing in via Email OTP.
2. **Admin Email (`ADMIN_EMAIL`)**: First admin email(s), comma-separated (auto-bootstraps admin on first OTP login; protected against accidental disable/demote).
3. **Email Sender Addresses & Hosts**: `EMAIL_FROM` (default fallback for primary), `SMTP_PRIMARY_HOST` / `SMTP_PRIMARY_PORT` / `SMTP_PRIMARY_FROM`, `SMTP_FALLBACK_HOST` / `SMTP_FALLBACK_PORT` / `SMTP_FALLBACK_FROM`, `RESEND_FROM`.
4. **External LLM Settings (Optional)**: `LLM_PRIMARY_BASE_URL`, `LLM_PRIMARY_MODEL`, `LLM_FALLBACK_1_BASE_URL`, `LLM_FALLBACK_1_MODEL`, `LLM_FALLBACK_2_BASE_URL`, `LLM_FALLBACK_2_MODEL`.
   - **Custom Host Allowlist (`ALLOWED_LLM_HOSTS`)**: `worker/ai.js` restricts OpenAI-compatible hosts to `KNOWN_LLM_HOSTS` (OpenAI, Groq, OpenRouter, Gemini, Anthropic, DeepSeek, Mistral, Together, xAI, Perplexity, Fireworks, Cerebras, SiliconFlow) plus hosts configured in `LLM_*_BASE_URL` or comma-separated `ALLOWED_LLM_HOSTS` (HTTPS default port 443 only).

### Step 3.2: Check / Create Cloudflare D1 & R2 Resources

```sh
pnpm exec wrangler d1 list
pnpm exec wrangler r2 bucket list

pnpm exec wrangler d1 create 888keep-db
pnpm exec wrangler r2 bucket create 888keep-vault
```

Update `wrangler.jsonc` with your D1 `database_id`, your domain route, and verify:
- `"compatibility_flags": ["nodejs_compat"]` (required for `cloudflare:sockets` SMTP)
- `"routes": [{ "pattern": "<USER_DOMAIN>", "custom_domain": true }]`
- `"d1_databases": [{ "binding": "DB", "database_name": "888keep-db", "database_id": "<YOUR_UUID>" }]`
- `"r2_buckets": [{ "binding": "VAULT", "bucket_name": "888keep-vault" }]`
- `"ai": { "binding": "AI" }`

### Step 3.3: Initialize the D1 Schema

```sh
pnpm exec wrangler d1 execute 888keep-db --remote --yes --file=worker/schema.sql
```

*(Idempotent: uses `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`.)*

### Step 3.4: Configure Secrets via Wrangler

| Secret Name | Purpose | Order |
|---|---|---|
| `SMTP_PRIMARY_USER` / `SMTP_PRIMARY_PASS` | Primary SMTP STARTTLS credentials | **#1 Primary** |
| `SMTP_FALLBACK_USER` / `SMTP_FALLBACK_PASS` | Fallback SMTP STARTTLS credentials | **#2 Fallback** |
| `RESEND_API_KEY` | Resend HTTPS API key | **#3 Fallback** |
| `LLM_PRIMARY_API_KEY` | Optional API key for Primary OpenAI-compatible slot | Optional |
| `LLM_FALLBACK_1_API_KEY` | Optional API key for Fallback 1 slot | Optional |
| `LLM_FALLBACK_2_API_KEY` | Optional API key for Fallback 2 slot | Optional |
| `OPENAI_API_KEY` | Optional extra slot selectable in Admin AI Settings UI | Optional |

```sh
pnpm exec wrangler secret put SMTP_PRIMARY_USER
pnpm exec wrangler secret put SMTP_PRIMARY_PASS
pnpm exec wrangler secret put SMTP_FALLBACK_USER
pnpm exec wrangler secret put SMTP_FALLBACK_PASS
pnpm exec wrangler secret put RESEND_API_KEY
# Optional external LLM keys (Cloudflare Workers AI works with zero keys):
pnpm exec wrangler secret put LLM_PRIMARY_API_KEY
pnpm exec wrangler secret put LLM_FALLBACK_1_API_KEY
pnpm exec wrangler secret put LLM_FALLBACK_2_API_KEY
pnpm exec wrangler secret put OPENAI_API_KEY
```

### Step 3.5: Build, Verify & Deploy

```sh
pnpm typecheck
pnpm test
pnpm i18n:check
pnpm cf:deploy
```

---

## 4. Post-Deployment Verification Checklist

1. **Runtime Config**: `curl -sS https://<USER_DOMAIN>/config.js` → contains `"authEnabled":true`, `"cloudVaultEnabled":true`, `"aiEnabled":true`.
2. **Auth Status**: `curl -sS https://<USER_DOMAIN>/api/auth/me` → returns `authenticated:false`, `authEnabled:true`, `rpId:"<USER_DOMAIN>"`.
3. **Vault Protection**: `curl -sS -o /dev/null -w "%{http_code}\n" https://<USER_DOMAIN>/api/vault/personal/files/notes.json` → `401`.
4. **Agent API & Discovery**:
   - `curl -sS -o /dev/null -w "%{http_code}\n" https://<USER_DOMAIN>/api/agent/v1/me` → `401`.
   - `/llms.txt`, `/llms-full.txt`, `/SKILL.md` → `200` (`text/markdown; charset=utf-8`).
5. **Admin Setup**: Sign in with `ADMIN_EMAIL` via Email OTP, register a Passkey (on a personal device only, not shared computers), configure optional fallback LLMs under **Account & Security (Shield icon) → AI / LLM Settings** (admin-only), and invite family members under **Family & Invites** (admin-only).

---

## 5. Extending Languages (i18n)

To add a new language across **both** the vault UI and the main notes workspace:
1. Add the new locale entry to `SUPPORTED_VAULT_LOCALES` in `src/lib/vault-i18n.ts` and add its dictionary to `MESSAGES` (`Partial<Record<VaultMessageKey, string>>` falls back to `en` for omitted keys).
2. Add the matching full app translation JSON under `src/i18n/web-locales/<code>.json` and register it in `WEB_EXTRA_LANGUAGES` inside `src/i18n/index.ts`.
3. Run `pnpm test` and `pnpm i18n:check` to verify all keys and placeholders.
