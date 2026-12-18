# 在 Cloudflare Workers 上自架 888keep

888keep 是 [Open Keep](https://github.com/HotshotJacko1/Open-Keep) 的 fork，感謝原作者 HotshotJacko1。這份文件說明本 fork 新增的部署方式：把官方 self-host 版（原本是 nginx Docker 容器，見 [SELF_HOSTING.md](SELF_HOSTING.md)）改跑在 Cloudflare Workers 上，不需要自己的伺服器。

## 你會得到什麼

- **同一個 web app**，從你自己的網址提供。筆記存在每個瀏覽器裡、加密保存，伺服器只負責發出 app 本身，永遠不存筆記。設了 PIN 的話，同步出去的那份也是加密的。
- **只支援 WebDAV 同步**，例如你自己的 Nextcloud。Google Drive、Dropbox、OneDrive 不提供：它們是透過 Open Keep 官方註冊的 OAuth app 登入，只認官方網址（與 Docker self-host 版相同限制）。
- **不連 Open Keep 的伺服器**：沒有使用量統計、沒有分析、沒有回饋提示、沒有錯誤回報（`VITE_APP_FLAVOR=selfhost` build）。
- **HTTPS 由 Cloudflare 提供**。app 的加密用瀏覽器內建 crypto，需要 HTTPS（或 localhost），Workers 本來就給 HTTPS，不用另外架反向代理。

架構上 Worker 做三件事，比照原本的 nginx 設定：

1. 用 Workers Static Assets 提供 build 出來的 `dist/`，SPA fallback 到 `index.html`，快取與安全標頭比照 nginx（`/assets/` 長快取，`index.html`、`sw.js`、`config.js` 不快取）。
2. `/config.js` 由 Worker 依環境變數即時生成（原本是容器啟動時寫入）。
3. `/webdav/*` 轉發到你設定的 WebDAV 伺服器，讓瀏覽器只看到同一個站，Nextcloud 不需要另外設定 CORS。

## 部署步驟

需要 Node.js 與 pnpm（repo 的 `packageManager` 指定 pnpm 10.34.5），以及一個 Cloudflare 帳號。

```sh
pnpm install --frozen-lockfile
pnpm cf:deploy
```

`cf:deploy` 會先跑 selfhost build（`VITE_APP_FLAVOR=selfhost`，產出 `dist/`），再 `wrangler deploy`。第一次部署 wrangler 會請你登入 Cloudflare 帳號。部署完成後會拿到一個 `https://888keep.<你的子網域>.workers.dev` 網址。

只想 build 不部署：`pnpm cf:build`。本地預覽 Worker（含 `/config.js` 與 `/webdav/` 轉發）：`pnpm cf:dev`，或 build 後跑 `pnpm exec wrangler dev`。

### 綁自訂網域

在 Cloudflare dashboard 的 Workers & Pages → `888keep` → Settings → Domains & Routes 新增自訂網域（網域需已託管在同一個 Cloudflare 帳號），或在 `wrangler.jsonc` 加上 `routes` 設定後重新部署。

注意：筆記綁在瀏覽器的站台網址（origin）上。換網址等於換一個空的筆記庫，要靠 WebDAV 同步、或「匯出全部筆記／匯入」把筆記搬過去。先決定好正式網址再開始用，之後不要隨意更換。

## 環境變數

與 Docker 版相同的三個 `OPENKEEP_*` 變數。寫在 `wrangler.jsonc` 的 `vars` 裡（檔案內有範例註解），或在 dashboard 的 Worker Settings → Variables 設定。注意：寫在 `wrangler.jsonc` 的值每次部署都會覆蓋 dashboard 的設定，二選一即可，不要兩邊都設。

| 變數 | 用途 | 範例 |
|---|---|---|
| `OPENKEEP_WEBDAV_UPSTREAM` | 把本站的 `/webdav/` 轉發到你的 WebDAV 伺服器。只要伺服器位址，可含子路徑；不要加 `/remote.php` 這類尾巴。 | `https://cloud.example.com` |
| `OPENKEEP_WEBDAV_URL` | 連接表單預填的 WebDAV 位址，可以是本站路徑。開啟轉發時預設 `/webdav/`。 | `/webdav/remote.php/dav/files/` |
| `OPENKEEP_WEBDAV_FOLDER` | 連接表單預填的資料夾。預設 `Open Keep`。 | `Notes` |

每個人仍可在表單裡改位址與資料夾，這些只是預填值。

## 連接 Nextcloud

瀏覽器有同源限制（CORS）：`notes.example.com` 的頁面預設不能直接連 `cloud.example.com` 的 Nextcloud。Worker 轉發就是解法：

```jsonc
"vars": {
    "OPENKEEP_WEBDAV_UPSTREAM": "https://cloud.example.com",
    "OPENKEEP_WEBDAV_URL": "/webdav/remote.php/dav/files/"
}
```

部署後在 888keep 裡：Settings → Open Sync Options → **Sync with WebDAV**。

- **WebDAV address**：預填 `https://你的網址/webdav/remote.php/dav/files/`，在後面加上你的 Nextcloud 使用者名與 `/`。Nextcloud 的 Files → Files settings 左下角有顯示正確的 WebDAV 使用者名。
- **Username**：Nextcloud 登入名稱。
- **App password**：在 Nextcloud 的 Personal settings → Security → Devices & sessions 建立一組 app password，不要用主密碼。

Worker 把使用者名與密碼直接透傳給 Nextcloud、不保存。Nextcloud 看到的登入來源都是 Cloudflare 的位址，所以它的防暴力破解會把所有人的失敗登入算在一起。

不用轉發也可以：若你是 Nextcloud 管理員，裝 WebAppPassword app 並把你的 888keep 網址加入允許的 origin，或在 Nextcloud 前面的反向代理設定 CORS（方法與標頭清單見 [SELF_HOSTING.md](SELF_HOSTING.md) 的 Option 2／3），然後在表單填 Nextcloud 自己的 WebDAV 位址即可，此時不用設 `OPENKEEP_WEBDAV_UPSTREAM`。

## 限制與注意事項

- **WebDAV upstream 必須是公開的 HTTPS 網址**。Worker 在 Cloudflare 邊緣執行，連不到你家裡或公司內網的 Nextcloud（`192.168.x.x`、`10.x.x.x` 這類位址不行）。這是與 Docker 版最大的差別：Docker 容器可以放在內網主機上直接連內網 Nextcloud，Worker 不行。Nextcloud 需要有公開網域與有效憑證。
- **請求大小上限**：Cloudflare 對單一請求 body 有大小上限，依方案而定（免費與 Pro 方案為 100 MB）。同步的 `notes.json` 含圖片時若超過上限，PUT 會失敗；Docker 版 nginx 的上限是 512 MB。筆記很多或圖片很多時要注意。
- **筆記綁網域 origin**：如前所述，換網址筆記不會自動跟過去，靠同步或匯出／匯入搬移。
- **伺服器沒有東西要備份**：筆記在瀏覽器與你的 WebDAV 資料夾（`notes.json`、`encrypted_master_key.json`）裡，備份那個資料夾即可，或定期用 Settings → Export All Notes。
- **更新**：拉取新版程式碼後重新 `pnpm cf:deploy`。筆記不在 Worker 裡，重新部署不會遺失。
- **授權（AGPL-3.0）**：本專案採 AGPLv3。如果你修改程式碼並讓其他人透過網路使用你的修改版，必須同時提供他們原始碼。

## 本地測試 WebDAV 轉發

repo 內建一個本地 WebDAV 測試伺服器（帳號 `test`、密碼 `test`、port 8765）：

```sh
pnpm webdav:dev
```

另一個終端機用本地 upstream 啟動 Worker（Worker 只允許 HTTPS upstream，`http://localhost` 是本地測試的例外）：

```sh
pnpm cf:build
pnpm exec wrangler dev --var OPENKEEP_WEBDAV_UPSTREAM:http://localhost:8765 --var OPENKEEP_WEBDAV_URL:/webdav/
```

然後開 wrangler 印出的本地網址，在同步設定填 WebDAV 位址 `http://localhost:8787/webdav/`（port 以 wrangler 實際印出為準）、使用者名與密碼都是 `test`，即可實測同步。
