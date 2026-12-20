# 888keep

888keep 是 [Open Keep](https://github.com/HotshotJacko1/Open-Keep) 的 fork，感謝原作者 HotshotJacko1 做出這個開源、local-first 的筆記 app，並以 AGPL-3.0 授權釋出。本 fork 沿用 AGPL-3.0。

這個 fork 新增了完整的 **Cloudflare Workers 家庭自架版**：
- **無密碼登入**：Passkey（WebAuthn/FIDO2）為主、Email OTP（Resend + AWS SES 雙備援）為輔，登入前支援繁體中文 / English 多語系切換（可擴充）。
- **家庭邀請制與雙空間雲端同步（D1 + R2）**：每位成員擁有獨立的「個人筆記」空間，並可一鍵切換至「家庭緊急共享」筆記庫。
- **AI / LLM 輔助**：支援 OpenAI 相容 API 與 Cloudflare Workers AI、多節點自動 Fallback、動態取得 Models 清單、自動產生 Hashtag 與筆記輔助問答。

相關文件與 Agent Discovery：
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
