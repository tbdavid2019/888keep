# 888keep — Google Keep 開源替代品

<p align="center">
  <img src="public/og-image.png" alt="888keep — Google Keep 開源替代品" width="100%" />
</p>

像 Google Keep 一樣清爽好用的私人與家庭共享筆記，資料掌握在自己手上。

線上體驗：**[https://keep.david888.com](https://keep.david888.com)**

888keep 是 [Open Keep](https://github.com/HotshotJacko1/Open-Keep) 的 fork（感謝原作者 HotshotJacko1，沿用 AGPL-3.0 授權），在原本 local-first 筆記體驗之外，新增了可自架在 Cloudflare 上的完整功能：

- **Google Keep 風格介面**：無縫左欄、彩色卡片、待辦清單、置頂與標籤分類，搭配 JetBrains Mono + 最佳化繁中字體（最小 `12pt` / `16px`），亮暗色主題皆舒適好讀。
- **一鍵免密碼登入**：支援 Passkey（Face ID / 指紋 / 裝置鎖定）為主、Email 6 位數驗證碼為輔，登入前即可一鍵切換「繁體中文 / English」。
- **個人 / 家庭共享一秒切換**：每位受邀家人擁有彼此隔離的「個人筆記」，也能一鍵切換至「家庭共享」空間，重要資訊需要時大家都能立即找到。
- **AI 整理筆記與個人 LLM 授權**：內建多節點自動備援 AI（支援 OpenAI 相容 API 與 Cloudflare Workers AI），可自動產生 Hashtag 與輔助問答，並提供 WebMCP、Bearer API Token、`/SKILL.md` 與 `/llms.txt`。

## 畫面預覽

### 亮色模式（個人筆記）
![888keep 亮色模式個人筆記介面](docs/screenshots/workspace-light.png)

### 暗色模式（家庭共享）
![888keep 暗色模式家庭共享介面](docs/screenshots/workspace-dark.png)

### 免密碼登入（桌機版 & 手機版）
<p align="center">
  <img src="docs/screenshots/login-desktop.png" alt="888keep 桌機版免密碼登入畫面" width="64%" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/login-mobile.png" alt="888keep 手機版免密碼登入畫面" width="26%" />
</p>

## 相關文件與 Agent Discovery
- **[AI_INSTALL_GUIDELINE.md](AI_INSTALL_GUIDELINE.md)**：給未來 LLM / AI Agent 協助使用者安裝、設定 Secret 與部署的標準指南
- **[public/SKILL.md](public/SKILL.md)**：授權個人 LLM 操作讀取 888keep 的 Skill 指南（WebMCP + Bearer API Token）
- **[public/llms.txt](public/llms.txt)** / **[public/llms-full.txt](public/llms-full.txt)**：llmstxt.org 標準索引與完整 API 規格
- **[CHANGELOG.md](CHANGELOG.md)**：以日期為主的專案變更紀錄
- **[CLOUDFLARE.md](CLOUDFLARE.md)**：Cloudflare Workers 部署、環境變數與 Secrets 說明

以下為原專案 README，內容未刪改。

---

# Welcome to Open Keep

**[Changelog](public/CHANGELOG.md)**

## Download

- **Windows:** download [`OpenKeep-windows-x64-setup.exe`](https://github.com/HotshotJacko1/Open-Keep/releases/latest/download/OpenKeep-windows-x64-setup.exe) (always the latest version) and run it. It installs for your user only, with no admin rights needed, and updates itself. The installer isn't code-signed yet, so Windows SmartScreen may say "Windows protected your PC": choose **More info**, then **Run anyway**. A Microsoft Store version is coming.
- **Linux:** an AppImage, `.deb` (Ubuntu, Debian, Mint) or `.rpm` (Fedora), 64-bit Intel/AMD. See [Install on Linux](#install-on-linux).
- **Android:** [Google Play](https://play.google.com/store/apps/details?id=com.jackbarkerapps.openkeep), [F-Droid](https://f-droid.org/packages/com.jackbarkerapps.openkeep/) (no Google Drive sync), or the APKs on the [releases page](https://github.com/HotshotJacko1/Open-Keep/releases/latest) (`-android-full` has Google Drive sync; `-fdroid` has no Google Play Services).
- **iPhone and iPad:** [App Store](https://apps.apple.com/gb/app/open-keep/id6775857379).
- **Web:** [app.openkeep.net](https://app.openkeep.net), or [host it yourself](SELF_HOSTING.md).

### Install on Linux

Ubuntu, Debian, Linux Mint and other `.deb` systems:

```bash
wget https://github.com/HotshotJacko1/Open-Keep/releases/latest/download/OpenKeep-linux-amd64.deb
sudo apt install ./OpenKeep-linux-amd64.deb
```

Fedora:

```bash
sudo dnf install https://github.com/HotshotJacko1/Open-Keep/releases/latest/download/OpenKeep-linux-x86_64.rpm
```

Any other distribution: the AppImage needs no install. Download [`OpenKeep-linux-x86_64.AppImage`](https://github.com/HotshotJacko1/Open-Keep/releases/latest/download/OpenKeep-linux-x86_64.AppImage), make it executable and run it:

```bash
chmod +x OpenKeep-linux-x86_64.AppImage
./OpenKeep-linux-x86_64.AppImage
```

The app checks for new versions itself and updates in place (the `.deb` and `.rpm` ask for your password to install them). It keeps its encryption key in your desktop's keyring (GNOME Keyring or KDE Wallet); without one, it asks for your PIN each time it starts. On GNOME without a tray extension, closing the window minimises it instead of hiding it to the tray.

## Features
Open source notes app with exporting, cloud sync, app lock, & encryption.

Open Keep is a simple, privacy-focused note-taking app designed for users who want full control over their data. No Google dependency, no personal data collection - just your notes, stored how and where you choose.

Write notes using clean and powerful Markdown (.md), protect sensitive content with passcode protection/biometrics, and keep everything in sync across your devices using your preferred cloud storage provider.

Key Features:

- DeGoogled – No reliance on Google services
- Cloud sync (Dropbox, Google Drive, OneDrive, WebDAV such as Nextcloud)
- Self-hostable web app – see [SELF_HOSTING.md](SELF_HOSTING.md)
- Markdown Support (.md) – Write and edit notes in a standard, portable format
- Password Protection – Secure your notes with passcode/biometrics
- Import & Export Notes – Easily move your data in or out at any time
- Encrypted – 256-bit AES encryption, which is an industry standard (often referred to as military-grade encryption).

Open Keep is ideal for users who value privacy, data ownership, and open formats - whether you’re taking quick notes, writing documentation, or managing personal knowledge.

Your notes. Your storage. Your control.

## Privacy

- 256-bit AES encryption
- No personal data collection, no logins
- I cannot see your notes
- Notes can be kept locally on device, or optionally synced to the cloud.
- Supabase anonymous auth is used purely to 1) count how many users are using the app, and 2) to ask users for feedback occasionally. The self-hosted version doesn't use it.

## Licence

This project is licensed under the GNU Affero General Public License v3.0 (AGPLv3) - see the [LICENSE](LICENSE) file for details.
