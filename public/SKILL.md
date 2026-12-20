---
name: 888keep-notes
description: Read, search, summarize, and manage authorized personal or family emergency notes in 888keep (https://keep.david888.com) using WebMCP in-browser tools or a scoped Bearer API Token.
---

# 888keep Skill (Authorized Personal LLM Guide)

> **Security Rule**: Never ask for passwords, Passkeys, or Email OTP codes. Authenticate only via in-browser **WebMCP** or a user-issued, scoped **Personal Access Token (`888k_...`)**. Never log, commit, or echo raw tokens.

## 1. Choose Connection Mode

1. **In-Browser WebMCP (Zero Token Needed)**
   When running inside a WebMCP-enabled browser (`navigator.modelContext` preferred, or `document.modelContext`) signed in to `https://keep.david888.com`, call these tools scoped to the active space:
   - `888keep_list_notes({ tag?: string, limit?: number })` — read-only, max 100 (default 30), sorted by `updatedAt DESC`
   - `888keep_search_notes({ query: string })` — read-only keyword search
   - `888keep_get_note({ id: string })` — read-only single note (excludes raw base64 image blobs)
   - `888keep_list_tags({})` — read-only tag list
   - `888keep_create_note({ title?: string, content?: string, tags?: string[], type?: "text"|"list" })` — writes to active space & triggers auto-sync
   - `888keep_ask_ai({ question: string })` — read-only grounded Q&A (registered only when `aiEnabled` is true)

2. **External REST API (Bearer API Token)**
   Ask the user to generate a scoped token in **888keep → Account & Security (Shield icon) → API Tokens**:
   - Use least privilege: `read` for lookups/summaries; add `write` only when creating/editing/deleting.
   - Choose `personal`, `family`, or both (default query param `space=personal` if omitted).
   - Store the token in `KEEP_API_TOKEN` (never hardcode).
   - Base URL: `https://keep.david888.com/api/agent/v1`

## 2. Quick API Recipes

### Check Authorized Scope & Spaces
```bash
curl -sS https://keep.david888.com/api/agent/v1/me \
  -H "Authorization: Bearer $KEEP_API_TOKEN"
```

### Search Family Emergency Notes (URL-encode non-ASCII queries)
```bash
# Example: "保險" encoded as %E4%BF%9D%E9%9A%AA
curl -sS "https://keep.david888.com/api/agent/v1/notes?space=family&q=%E4%BF%9D%E9%9A%AA" \
  -H "Authorization: Bearer $KEEP_API_TOKEN"
```

### Get a Single Note & List Tags
```bash
curl -sS "https://keep.david888.com/api/agent/v1/notes/<NOTE_ID>?space=personal" \
  -H "Authorization: Bearer $KEEP_API_TOKEN"

curl -sS "https://keep.david888.com/api/agent/v1/tags?space=personal" \
  -H "Authorization: Bearer $KEEP_API_TOKEN"
```

### Create a Note (requires `write` scope)
```bash
curl -sS -X POST https://keep.david888.com/api/agent/v1/notes \
  -H "Authorization: Bearer $KEEP_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"space":"personal","title":"Meeting Summary","content":"- Action item 1","tags":["Work"],"color":"default","isPinned":false}'
```

### Update a Note (requires `write` scope)
```bash
curl -sS -X PATCH https://keep.david888.com/api/agent/v1/notes/<NOTE_ID> \
  -H "Authorization: Bearer $KEEP_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"space":"personal","tags":["Work","Done"]}'
```

### Soft-Delete a Note to Bin (requires `write` scope)
```bash
curl -sS -X DELETE "https://keep.david888.com/api/agent/v1/notes/<NOTE_ID>?space=personal" \
  -H "Authorization: Bearer $KEEP_API_TOKEN"
```

## 3. Limits & Error Handling

- Body cap: **128 KiB** (`413`). `title`: max 1,000 chars; `content`: max 20,000 chars; `tags`: max 20 × 40 chars.
- Allowed `color` values: `default`, `coral`, `peach`, `sand`, `mint`, `sage`, `fog`, `storm`, `dusk`, `blossom`, `clay`, `chalk`.
- `401`: invalid, expired, or revoked token.
- `403`: missing `write` scope or unauthorized space.
- `409`: inspect the `error` message:
  - Contains `E2EE (PIN)`: the user enabled client-side PIN encryption on that space, so server-side Agent API cannot read/write it.
  - Contains `deleted note`: cannot `PATCH` a note inside Bin.
  - Contains `Concurrent modification`: safe to retry once.

## 4. Behavioral Rules

- Always confirm whether the user wants `personal` or `family` before writing.
- Never copy `personal` notes into `family` unless explicitly instructed.
- Always cite note titles; if a fact is missing from the notes, state that clearly instead of guessing.

## 5. Discovery Links

- Index: `https://keep.david888.com/llms.txt`
- Full API Docs: `https://keep.david888.com/llms-full.txt`
- Changelog: `https://keep.david888.com/CHANGELOG.md`
