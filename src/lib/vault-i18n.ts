// Copyright (c) 2026. Licensed under AGPLv3.
// Extensible pre-login & vault UI localization registry.
// To add a new language later (e.g. "ja", "ko", "zh-CN"):
//   1. Append an entry to SUPPORTED_VAULT_LOCALES.
//   2. Add its dictionary object to MESSAGES (missing keys automatically fall back to "en").
//   3. Add the main app translations under src/i18n/web-locales/<code>.json and register in WEB_EXTRA_LANGUAGES.

import { useEffect, useState } from "react";
import { setLanguage, WEB_EXTRA_LANGUAGES } from "@/i18n";
import { isLanguage } from "@/i18n/languages";

export interface VaultLocaleOption {
    code: string;
    label: string;
    /** Short label for compact segmented toggle buttons. */
    shortLabel: string;
    /** Matching app-wide i18next language code. */
    appLanguageCode: string;
}

export const SUPPORTED_VAULT_LOCALES: readonly VaultLocaleOption[] = [
    { code: "zh-TW", label: "繁體中文", shortLabel: "繁中", appLanguageCode: "zh-TW" },
    { code: "en", label: "English", shortLabel: "EN", appLanguageCode: "en" },
    // Future locales can be appended here without touching UI components:
    // { code: "ja", label: "日本語", shortLabel: "JP", appLanguageCode: "ja" },
] as const;

export type VaultLocale = (typeof SUPPORTED_VAULT_LOCALES)[number]["code"];

const STORAGE_KEY = "888keep-locale";
const LOCALE_EVENT = "888keep-locale-changed";

const safeGetStorage = (key: string): string | null => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};

const safeSetStorage = (key: string, value: string): void => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Ignore SecurityError / QuotaExceededError
    }
};

const detectInitialLocale = (): VaultLocale => {
    if (typeof window === "undefined") return "zh-TW";
    const saved = safeGetStorage(STORAGE_KEY) || safeGetStorage("language");
    if (saved && SUPPORTED_VAULT_LOCALES.some((l) => l.code === saved)) {
        return saved;
    }
    const nav = (navigator.language || "").toLowerCase();
    if (nav.startsWith("en")) return "en";
    return "zh-TW";
};

export const getVaultLocale = (): VaultLocale => detectInitialLocale();

export const setVaultLocale = (code: string): void => {
    const match = SUPPORTED_VAULT_LOCALES.find((l) => l.code === code) || SUPPORTED_VAULT_LOCALES[0];
    safeSetStorage(STORAGE_KEY, match.code);
    if (isLanguage(match.appLanguageCode) || match.appLanguageCode in WEB_EXTRA_LANGUAGES) {
        try {
            safeSetStorage("language", match.appLanguageCode);
            void setLanguage(match.appLanguageCode);
        } catch {
            // Ignore if i18n hasn't initialized yet
        }
    }
    window.dispatchEvent(new CustomEvent(LOCALE_EVENT, { detail: match.code }));
};

const zhTW = {
    // Common
    "common.confirm": "確定",
    "common.cancel": "取消",
    "common.close": "關閉",
    "common.copy": "複製",
    "common.copied": "已複製",
    "common.delete": "刪除",
    "common.save": "儲存",
    "common.never": "尚未紀錄",
    "common.openInNewTab": "（將於新分頁開啟）",

    // AuthGate (Pre-login)
    "auth.language": "語言",
    "auth.title": "登入 888keep",
    "auth.subtitle": "僅限受邀家庭成員使用。支援 Passkey（Face ID / 指紋 / 裝置鎖定）與 Email 驗證碼。",
    "auth.inviteNotice": "您正在透過家庭邀請連結登入，請收取 Email 驗證碼啟用帳號。",
    "auth.passkeyButton": "使用 Passkey 登入",
    "auth.orEmailOtp": "或使用 Email 驗證碼",
    "auth.emailLabel": "Email 信箱",
    "auth.sendOtp": "寄送 6 位數登入驗證碼",
    "auth.otpLabel": "6 位數 Email 驗證碼",
    "auth.verifyAndSignIn": "驗證並登入",
    "auth.changeEmail": "更換信箱",
    "auth.resendOtp": "重新寄送驗證碼",
    "auth.resendCooldown": "{{sec}} 秒後可重寄",
    "auth.footerNote": "本系統不設密碼。首次以 Email 驗證碼登入後，可建立 Passkey 享受快速安全的生物辨識登入。若未收到驗證信，請檢查垃圾信件匣，或聯繫管理員確認受邀狀態。",
    "auth.errEnterEmail": "請先輸入您的 Email。",
    "auth.errOtpSend": "無法寄送驗證碼。",
    "auth.errNetwork": "網路連線異常，請稍後再試。",
    "auth.errOtpFormat": "請輸入完整的 6 位數數字驗證碼。",
    "auth.errOtpVerify": "驗證失敗，請確認驗證碼是否正確。",
    "auth.errPasskey": "Passkey 登入失敗，請改用 Email 驗證碼。",
    "auth.otpSentNotice": "已寄出 6 位數驗證碼至 {{email}}（10 分鐘內有效，若未收到請查看垃圾信件匣）。",

    // Sync messages
    "sync.familyDone": "家庭共享筆記已同步！",
    "sync.personalDone": "個人筆記已同步！",
    "sync.failed": "{{label}} 同步失敗。",
    "sync.noPermission": "沒有權限存取此空間。",
    "sync.sessionExpired": "登入狀態已過期，請重新登入以同步您的筆記。",
    "sync.busySwitch": "目前正在同步中，請稍候片刻再切換空間。",
    "sync.conflictSwitch": "目前空間有同步衝突待解決，請先完成同步再切換空間。",
    "sync.abortedSwitch": "目前空間尚未完成同步，為避免資料遺失已取消切換。請稍後重試。",
    "sync.switchedPullFailed": "已切換空間，但從雲端載入筆記時發生問題，請手動點擊同步重試。",
    "sync.switchedFamily": "已切換至「家庭緊急共享」筆記庫",
    "sync.switchedPersonal": "已切換至「個人筆記」",
    "sync.switchError": "切換空間失敗，請重試。",
    "sync.busyLogout": "目前正在同步中，請等待同步完成後再登出。",
    "sync.abortedLogout": "本機仍有尚未同步至雲端的變更，已中止登出以避免資料遺失。請先完成同步後再登出。",
    "sync.abortedLogoutNetwork": "無法確認雲端同步狀態，已中止登出以避免遺失未同步筆記。",
    "sync.loggedOut": "已安全登出並清除本機快取。",
    "sync.cloudConnectedTitle": "已連線至 888keep 雲端筆記庫",
    "sync.cloudConnectedDesc": "筆記自動同步至 Cloudflare 雲端空間。切換「個人」與「家庭共享」可使用上方分頁。",
    "sync.syncNow": "立即同步",

    // Spaces & TopBar
    "space.personal": "個人筆記",
    "space.personalShort": "個人",
    "space.personalTip": "切換至個人筆記（僅自己可見）",
    "space.personalBannerDesc": "目前為「個人筆記」空間，僅您本人可見",
    "space.switchToFamily": "切到家庭共享",
    "space.family": "家庭共享",
    "space.familyShort": "家庭",
    "space.familyTip": "切換至家庭緊急共享（所有受邀家人皆可看）",
    "space.familyBannerTitle": "家庭緊急共享筆記庫",
    "space.familyBannerDesc": "所有受邀家人登入後皆可查看與編輯此空間",
    "space.switchToPersonal": "切回個人筆記",
    "space.switchTooltip": "切換個人筆記與家庭緊急共享筆記庫",
    "promo.passkeyText": "建議為此裝置建立 Passkey（Face ID / 指紋），下次免收驗證碼即可登入。請勿在公用或共用電腦啟用。",
    "promo.passkeyBtn": "立即建立 Passkey",
    "promo.passkeySuccess": "Passkey 建立成功！下次開啟即可一鍵登入。",
    "promo.dismiss": "暫時隱藏提示",
    "topbar.search": "搜尋筆記",
    "topbar.sort": "排序筆記",
    "topbar.toggleView": "切換列表或網格檢視",
    "topbar.settings": "開啟設定",
    "topbar.accountMenu": "開啟帳號與安全選單",
    "topbar.openMenu": "開啟側邊選單",
    "topbar.toggleSidebar": "展開或收合側邊欄",

    // Account & Security Dialog
    "account.title": "帳號與安全管理",
    "account.roleAdmin": "管理員",
    "account.roleMember": "家庭成員",
    "account.passkeysTab": "我的 Passkey",
    "account.tokensTab": "API Token",
    "account.familyTab": "家庭成員與邀請",
    "account.aiTab": "AI / LLM 設定",
    "account.logout": "登出並清除本機快取",
    "account.menuPasskey": "Passkey 與帳號設定",
    "account.menuTokens": "API Token / LLM 授權",
    "account.menuFamily": "邀請家庭成員",
    "account.menuAi": "AI 模型與 Fallback 設定",
    "account.menuShortcuts": "鍵盤快捷鍵 (?)",
    "account.displayName": "顯示名稱",
    "account.saveName": "儲存名稱",
    "account.nameSaved": "顯示名稱已更新。",
    "account.nameSaveFailed": "更新失敗。",
    "account.passkeysHeading": "已綁定的 Passkey ({{count}})",
    "account.addPasskey": "新增這台裝置",
    "account.noPasskeys": "尚未綁定 Passkey。新增後即可使用 Face ID / Touch ID / 指紋快速登入，免收 Email 驗證碼。",
    "account.passkeyAdded": "已為此裝置建立 Passkey！",
    "account.passkeyAddFailed": "新增 Passkey 失敗。",
    "account.passkeyRename": "重新命名 Passkey",
    "account.passkeyRenamed": "Passkey 名稱已更新。",
    "account.passkeyRenameFailed": "更新名稱失敗。",
    "account.passkeyDelete": "刪除 Passkey",
    "account.passkeyDeleted": "已刪除 Passkey。",
    "account.passkeyDeleteFailed": "刪除失敗。",
    "account.passkeyDeleteConfirmTitle": "確定刪除此 Passkey？",
    "account.passkeyDeleteConfirmDesc": "刪除「{{name}}」後，此裝置將無法再使用該生物辨識憑證登入。",
    "account.passkeyDeleteLastWarn": "這是您最後一組 Passkey。刪除後，下次登入必須使用 Email 驗證碼。",
    "account.passkeyMeta": "建立：{{registered}} · 上次使用：{{lastUsed}}",
    "account.familyLoadFailed": "無法載入成員清單。",
    "account.inviteHeading": "邀請家庭成員",
    "account.inviteDesc": "只有受邀的 Email 才能登入並查看「家庭緊急共享」筆記庫。對方仍保有自己獨立的個人筆記空間。",
    "account.inviteEmailPlaceholder": "家人 Email 信箱",
    "account.inviteNamePlaceholder": "稱呼 / 姓名（選填）",
    "account.inviteAdminCheckbox": "賦予管理員權限（可邀請他人與停用帳號）",
    "account.inviteSubmit": "建立邀請並寄信",
    "account.inviteCreated": "已建立邀請！",
    "account.inviteEmailWarning": "邀請已建立，但寄信失敗。請直接複製下方邀請連結傳給家人。",
    "account.inviteCreateFailed": "建立邀請失敗。",
    "account.inviteLinkReady": "邀請連結已建立（請立即複製傳給家人）：",
    "account.pendingInvites": "待接受的邀請 ({{count}})",
    "account.revokeInvite": "撤銷邀請",
    "account.revokeInviteTitle": "確定撤銷此邀請？",
    "account.revokeInviteDesc": "撤銷後，{{email}} 的邀請連結將立即失效。",
    "account.inviteRevoked": "已撤銷邀請。",
    "account.revokeFailed": "撤銷失敗。",
    "account.membersHeading": "家庭成員 ({{count}})",
    "account.memberDisabled": "已停用",
    "account.memberMeta": "Passkey: {{passkeys}} · 上次登入: {{lastLogin}}",
    "account.disableMember": "停用",
    "account.enableMember": "重新啟用",
    "account.disableMemberTitle": "確定停用此成員？",
    "account.disableMemberDesc": "停用 {{email}} 後，將立即登出其所有工作階段並撤銷其 API Token。",
    "account.memberUpdated": "已更新成員狀態。",
    "account.memberUpdateFailed": "操作失敗。",
    "account.you": "您",

    // API Tokens Panel
    "tokens.loadFailed": "無法載入 API Token 清單，請稍後重試。",
    "tokens.retry": "重試",
    "tokens.nameLabel": "Token 名稱",
    "tokens.namePlaceholder": "例如：個人助理 / Claude / Codex",
    "tokens.nameRequired": "請輸入 Token 名稱",
    "tokens.spacesLabel": "授權空間（至少選一個）",
    "tokens.spacePersonal": "個人筆記",
    "tokens.spaceFamily": "家庭共享",
    "tokens.spaceFamilyWarn": "提醒：開放「家庭共享」會讓外部 AI 讀取所有家人的緊急筆記內容。",
    "tokens.scopesLabel": "操作權限（預設皆包含讀取）",
    "tokens.allowWrite": "允許新增 / 修改 / 刪除（未勾選則為唯讀）",
    "tokens.e2eeNote": "若該空間已啟用 PIN 端對端加密（E2EE），外部 API Token 將會回傳 HTTP 409 無法伺服器端讀取。",
    "tokens.expiryLabel": "有效期限",
    "tokens.expiry30": "30 天",
    "tokens.expiry90": "90 天（建議）",
    "tokens.expiry365": "1 年",
    "tokens.expiryNever": "永不過期",
    "tokens.createBtn": "建立 API Token",
    "tokens.createdToast": "已建立 API Token，請立即複製保存！",
    "tokens.createFailed": "建立失敗",
    "tokens.onceBanner": "此 Token 只會顯示這一次，關閉後無法再查看明文：",
    "tokens.activeHeading": "已授權的 Token ({{count}})",
    "tokens.empty": "尚未建立任何 API Token。",
    "tokens.scopeRead": "讀取",
    "tokens.scopeReadWrite": "讀寫/刪除",
    "tokens.metaCreated": "建立：{{date}}",
    "tokens.metaLastUsed": "上次使用：{{date}}",
    "tokens.metaExpires": "到期：{{date}}",
    "tokens.metaNeverExpires": "無期限",
    "tokens.revoke": "撤銷 Token",
    "tokens.revokeTitle": "確定撤銷此 Token？",
    "tokens.revokeDesc": "撤銷「{{name}}」後，使用該 Token 的外部 AI / 工具將立即失去存取權限。",
    "tokens.revokedToast": "已撤銷 Token",
    "tokens.revokeFailed": "撤銷失敗",
    "tokens.docsHint": "把以下任一文件網址貼給你的個人 LLM，它就能自動學會如何操作 888keep API：",

    // Shortcuts Dialog
    "shortcuts.title": "鍵盤快捷鍵",
    "shortcuts.groupNav": "瀏覽與檢視",
    "shortcuts.groupCreate": "新增與 AI",
    "shortcuts.groupVault": "空間與系統",
    "shortcuts.or": "或",
    "shortcuts.newNote": "新增文字筆記",
    "shortcuts.newList": "新增清單筆記",
    "shortcuts.newDrawing": "新增繪圖記事",
    "shortcuts.search": "聚焦搜尋欄",
    "shortcuts.switchSpace": "切換個人 / 家庭共享空間",
    "shortcuts.askAi": "開啟 AI 筆記助手",
    "shortcuts.toggleView": "切換網格 / 列表檢視",
    "shortcuts.syncNow": "立即同步雲端筆記庫",
    "shortcuts.settings": "開啟設定",
    "shortcuts.help": "顯示快捷鍵說明",
    "shortcuts.closeDialog": "關閉編輯視窗或對話框",

    // AI Assistant & Hashtags
    "ai.assistantTitle": "AI 筆記助手",
    "ai.assistantDesc": "根據目前空間（{{space}}）的筆記內容進行問答與資訊檢索。",
    "ai.askPlaceholder": "輸入問題，例如：醫療保險單號是什麼？緊急聯絡人有哪些？",
    "ai.send": "發送",
    "ai.thinking": "AI 思考中...",
    "ai.generateTags": "AI 標籤",
    "ai.generatingTags": "產生中...",
    "ai.tagsAdded": "已加入 AI 建議標籤：{{tags}}",
    "ai.tagsFailed": "無法產生標籤。",
    "ai.quickEmergency": "整理目前空間的重要與緊急資訊",
    "ai.quickSummary": "幫我摘要最近的重要筆記",
    "ai.providerBadge": "模型：{{provider}} · {{model}}",
    "ai.fallbackNote": "（已自動切換備援 {{count}} 次）",
    "ai.truncatedNote": "（注意：因長度限制，另有 {{count}} 則較舊筆記未納入本次查詢）",
    "ai.noNotes": "目前空間還沒有筆記，請先建立幾則筆記再提問。",
    "ai.clearChat": "清除對話",
    "ai.clearChatConfirmTitle": "確定清除本次對話紀錄？",
    "ai.clearChatConfirmDesc": "清除後將開始全新的問答視窗，不會影響您的筆記內容。",
    "ai.configTitle": "LLM 供應商與 Fallback 順序",
    "ai.configDesc": "由上而下依序呼叫，前一個失敗或逾時將自動切換至下一個備援模型（支援 OpenAI 相容 API 與 Cloudflare Workers AI）。",
    "ai.fetchModels": "取得模型清單",
    "ai.saveConfig": "儲存 LLM 設定",
    "ai.addProvider": "新增備援節點",
    "ai.saved": "已儲存 LLM 設定！",
    "ai.configured": "已設定",
    "ai.notConfigured": "未設定金鑰",
    "ai.cfReady": "Workers AI 可用",
    "ai.cfMissing": "未啟用 Workers AI",
    "ai.moveUp": "上移",
    "ai.moveDown": "下移",
    "ai.removeProvider": "移除節點",
    "ai.loadConfigFailed": "無法載入 LLM 設定。",
    "ai.saveConfigFailed": "儲存失敗。",
    "ai.modelsLoaded": "已取得 {{count}} 個可用模型！",
    "ai.modelsFailed": "取得模型清單失敗。",

    // Drawing Canvas
    "drawing.newNote": "新增繪圖記事",
    "drawing.newImage": "新增圖片記事",
    "drawing.addDrawing": "新增繪圖",
    "drawing.fabLabel": "繪圖",
    "drawing.title": "繪圖記事",
    "drawing.description": "在畫布上繪製手寫筆記或草圖，儲存後將以圖片附件加入筆記。",
    "drawing.pen": "畫筆",
    "drawing.highlighter": "螢光筆",
    "drawing.eraser": "橡皮擦",
    "drawing.undo": "復原",
    "drawing.redo": "重做",
    "drawing.clear": "清除畫布",
    "drawing.exportPng": "匯出 PNG",
    "drawing.save": "完成並加入筆記",
    "drawing.saving": "儲存中...",
    "drawing.cancel": "取消",
    "drawing.paperStyle": "背景格線",
    "drawing.paperBlank": "空白",
    "drawing.paperGrid": "方格",
    "drawing.paperDots": "點陣",
    "drawing.paperRuled": "橫線",
    "drawing.sizeFine": "細",
    "drawing.sizeMedium": "中",
    "drawing.sizeThick": "粗",
    "drawing.sizeBold": "特粗",
    "drawing.colorLabel": "畫筆顏色：{{color}}",
    "drawing.colorBlack": "墨黑",
    "drawing.colorGray": "石板灰",
    "drawing.colorRed": "紅",
    "drawing.colorOrange": "橘",
    "drawing.colorYellow": "黃",
    "drawing.colorGreen": "綠",
    "drawing.colorTeal": "青綠",
    "drawing.colorBlue": "藍",
    "drawing.colorPurple": "紫",
    "drawing.colorPink": "粉紅",
    "drawing.discardTitle": "放棄未儲存的繪圖？",
    "drawing.discardDesc": "目前畫布上有尚未儲存的筆畫，關閉後將會遺失。",
    "drawing.keepDrawing": "繼續繪圖",
    "drawing.discard": "放棄",
    "drawing.maxImages": "每則筆記最多僅能附加 {{count}} 張圖片",
    "drawing.saveFailed": "無法儲存繪圖，請重試。",
    "notes.loadMore": "載入更多筆記（還有 {{count}} 篇）",
    "notes.notFound": "找不到該筆記事，可能已被刪除或位於另一個空間。",
    "batchTag.menu": "AI 批次標籤",
    "batchTag.title": "AI 批次自動標籤",
    "batchTag.desc": "自動分析多篇筆記內容並套用一致的標籤，不必一篇篇手動點選。可隨時停止，已處理的筆記會即時儲存。",
    "batchTag.scopeSelected": "已選取的 {{count}} 篇筆記",
    "batchTag.scopeUntagged": "僅尚未有任何標籤的筆記（{{count}} 篇）",
    "batchTag.scopeAll": "目前清單全部非空白筆記（{{count}} 篇）",
    "batchTag.mergeExisting": "保留既有標籤，只追加新標籤",
    "batchTag.emptyScope": "目前條件下沒有需要處理的非空白筆記。",
    "batchTag.start": "開始自動標籤（{{count}} 篇）",
    "batchTag.stop": "停止",
    "batchTag.stopping": "正在停止...",
    "batchTag.progress": "進度：{{done}} / {{total}} 篇",
    "batchTag.stats": "成功 {{tagged}} · 略過 {{skipped}} · 失敗 {{failed}}",
    "batchTag.done": "批次標籤完成！共更新 {{tagged}} 篇筆記。",
    "batchTag.stopped": "已停止批次處理，前 {{tagged}} 篇的標籤已儲存。",
    "batchTag.recentHeader": "最新套用結果",
    "batchTag.untitled": "（無標題筆記）",
    "batchTag.quotaEstimate": "預計發送約 {{requests}} 次 AI 請求（每批最多 10 篇、僅截取前 350 字、批間冷卻 1.5 秒，遇限流立即停止）。",
    "batchTag.localPass": "先跑本地免費預分類（0 AI 額度）",
    "batchTag.localDone": "本地零額度預分類完成！已免費標記 {{tagged}} 篇，剩餘 {{remaining}} 篇未標記。",
    "batchTag.localNone": "目前範圍沒有符合本地關鍵字／既有標籤的新筆記。",
    "batchTag.rateLimitStop": "偵測到 AI 速率或額度上限（HTTP 429），已立即停止以免浪費額度。已標記的筆記均已保存，可稍後再續標。",
    "batchTag.partialDone": "已為 {{tagged}} 篇筆記儲存標籤，另有 {{failed}} 篇失敗或未完成，可稍後針對剩餘筆記重試。",
    "batchTag.saveFailed": "無法將標籤寫入本地儲存（請檢查裝置儲存空間），已停止批次作業。",
} as const;

export type VaultMessageKey = keyof typeof zhTW;

const en: Record<VaultMessageKey, string> = {
    // Common
    "common.confirm": "Confirm",
    "common.cancel": "Cancel",
    "common.close": "Close",
    "common.copy": "Copy",
    "common.copied": "Copied",
    "common.delete": "Delete",
    "common.save": "Save",
    "common.never": "Never",
    "common.openInNewTab": "(opens in new tab)",

    // AuthGate (Pre-login)
    "auth.language": "Language",
    "auth.title": "Sign in to 888keep",
    "auth.subtitle": "Invite-only family vault. Sign in passwordlessly with a Passkey (Face ID / Touch ID / device lock) or Email code.",
    "auth.inviteNotice": "You are signing in via a family invite link. Request an Email code to activate your account.",
    "auth.passkeyButton": "Sign in with Passkey",
    "auth.orEmailOtp": "or use an Email code",
    "auth.emailLabel": "Email address",
    "auth.sendOtp": "Send 6-digit login code",
    "auth.otpLabel": "6-digit Email code",
    "auth.verifyAndSignIn": "Verify & Sign in",
    "auth.changeEmail": "Change email",
    "auth.resendOtp": "Resend code",
    "auth.resendCooldown": "Resend in {{sec}}s",
    "auth.footerNote": "No passwords needed. After your first Email code sign-in, register a Passkey for instant biometric sign-in. If no email arrives, check your spam folder or ask the admin to confirm your invite.",
    "auth.errEnterEmail": "Please enter your email address.",
    "auth.errOtpSend": "Could not send verification code.",
    "auth.errNetwork": "Network error. Please try again.",
    "auth.errOtpFormat": "Please enter the full 6-digit numeric code.",
    "auth.errOtpVerify": "Verification failed. Please check the code.",
    "auth.errPasskey": "Passkey sign-in failed. Please use an Email code instead.",
    "auth.otpSentNotice": "Sent a 6-digit verification code to {{email}} (valid for 10 minutes; check spam if needed).",

    // Sync messages
    "sync.familyDone": "Family Shared vault synced!",
    "sync.personalDone": "Personal notes synced!",
    "sync.failed": "{{label}} sync failed.",
    "sync.noPermission": "You do not have permission to access this space.",
    "sync.sessionExpired": "Session expired. Please sign in again to sync your notes.",
    "sync.busySwitch": "Sync is in progress. Please wait a moment before switching spaces.",
    "sync.conflictSwitch": "Resolve the sync conflict in this space before switching.",
    "sync.abortedSwitch": "Could not finish syncing this space. Switch canceled to prevent data loss.",
    "sync.switchedPullFailed": "Space switched, but failed to load cloud notes. Click Sync to retry.",
    "sync.switchedFamily": "Switched to Family Shared Vault",
    "sync.switchedPersonal": "Switched to Personal Notes",
    "sync.switchError": "Failed to switch space. Please try again.",
    "sync.busyLogout": "Sync is in progress. Please wait before signing out.",
    "sync.abortedLogout": "Unsynced changes remain locally. Sign-out canceled to prevent data loss.",
    "sync.abortedLogoutNetwork": "Could not verify cloud sync status. Sign-out canceled to protect unsynced notes.",
    "sync.loggedOut": "Signed out safely and cleared local cache.",
    "sync.cloudConnectedTitle": "Connected to 888keep Cloud Vault",
    "sync.cloudConnectedDesc": "Notes sync automatically to your Cloudflare vault. Switch between Personal and Family Shared in the top bar.",
    "sync.syncNow": "Sync now",

    // Spaces & TopBar
    "space.personal": "Personal",
    "space.personalShort": "Personal",
    "space.personalTip": "Switch to Personal Vault (only visible to you)",
    "space.personalBannerDesc": "You are in your Personal Vault — visible only to you",
    "space.switchToFamily": "Open Family Shared",
    "space.family": "Family Shared",
    "space.familyShort": "Family",
    "space.familyTip": "Switch to Family Shared Vault (visible to all invited family members)",
    "space.familyBannerTitle": "Family Emergency Shared Vault",
    "space.familyBannerDesc": "All invited family members can view and edit notes in this space.",
    "space.switchToPersonal": "Back to Personal",
    "space.switchTooltip": "Switch between Personal Vault and Family Shared Vault",
    "promo.passkeyText": "Register a Passkey (Face ID / Touch ID) on this device so you can sign in without waiting for Email codes. Skip on shared/public computers.",
    "promo.passkeyBtn": "Create Passkey",
    "promo.passkeySuccess": "Passkey created! You can now sign in with one tap.",
    "promo.dismiss": "Dismiss banner",
    "topbar.search": "Search notes",
    "topbar.sort": "Sort notes",
    "topbar.toggleView": "Toggle list or grid view",
    "topbar.settings": "Open settings",
    "topbar.accountMenu": "Open account & security menu",
    "topbar.openMenu": "Open menu",
    "topbar.toggleSidebar": "Toggle sidebar",

    // Account & Security Dialog
    "account.title": "Account & Security",
    "account.roleAdmin": "Admin",
    "account.roleMember": "Member",
    "account.passkeysTab": "My Passkeys",
    "account.tokensTab": "API Tokens",
    "account.familyTab": "Family & Invites",
    "account.aiTab": "AI / LLM Settings",
    "account.logout": "Sign out & clear local cache",
    "account.menuPasskey": "Passkeys & Account",
    "account.menuTokens": "API Tokens / LLM Access",
    "account.menuFamily": "Invite Family Members",
    "account.menuAi": "AI Models & Fallbacks",
    "account.menuShortcuts": "Keyboard shortcuts (?)",
    "account.displayName": "Display name",
    "account.saveName": "Save name",
    "account.nameSaved": "Display name updated.",
    "account.nameSaveFailed": "Failed to update name.",
    "account.passkeysHeading": "Registered Passkeys ({{count}})",
    "account.addPasskey": "Add this device",
    "account.noPasskeys": "No Passkeys registered yet. Add one to sign in with Face ID / Touch ID without Email codes.",
    "account.passkeyAdded": "Passkey created for this device!",
    "account.passkeyAddFailed": "Failed to create Passkey.",
    "account.passkeyRename": "Rename Passkey",
    "account.passkeyRenamed": "Passkey renamed.",
    "account.passkeyRenameFailed": "Failed to rename Passkey.",
    "account.passkeyDelete": "Delete Passkey",
    "account.passkeyDeleted": "Passkey deleted.",
    "account.passkeyDeleteFailed": "Failed to delete Passkey.",
    "account.passkeyDeleteConfirmTitle": "Delete this Passkey?",
    "account.passkeyDeleteConfirmDesc": "After deleting \"{{name}}\", this device can no longer sign in with it.",
    "account.passkeyDeleteLastWarn": "This is your last Passkey. Next time you sign in, you will need an Email code.",
    "account.passkeyMeta": "Added: {{registered}} · Last used: {{lastUsed}}",
    "account.familyLoadFailed": "Could not load member list.",
    "account.inviteHeading": "Invite Family Member",
    "account.inviteDesc": "Only invited emails can sign in and access the Family Emergency Shared Vault. Each member also gets their own Personal Vault.",
    "account.inviteEmailPlaceholder": "Relative's email address",
    "account.inviteNamePlaceholder": "Name / nickname (optional)",
    "account.inviteAdminCheckbox": "Grant admin role (can invite and disable members)",
    "account.inviteSubmit": "Create invite & send email",
    "account.inviteCreated": "Invite created!",
    "account.inviteEmailWarning": "Invite created, but the email failed to send. Copy the invite link below to share manually.",
    "account.inviteCreateFailed": "Failed to create invite.",
    "account.inviteLinkReady": "Invite link ready (copy and share with your family member):",
    "account.pendingInvites": "Pending Invites ({{count}})",
    "account.revokeInvite": "Revoke invite",
    "account.revokeInviteTitle": "Revoke this invite?",
    "account.revokeInviteDesc": "The invite link for {{email}} will stop working immediately.",
    "account.inviteRevoked": "Invite revoked.",
    "account.revokeFailed": "Failed to revoke invite.",
    "account.membersHeading": "Family Members ({{count}})",
    "account.memberDisabled": "Disabled",
    "account.memberMeta": "Passkeys: {{passkeys}} · Last login: {{lastLogin}}",
    "account.disableMember": "Disable",
    "account.enableMember": "Re-enable",
    "account.disableMemberTitle": "Disable this member?",
    "account.disableMemberDesc": "Disabling {{email}} signs out all sessions and revokes their API tokens immediately.",
    "account.memberUpdated": "Member status updated.",
    "account.memberUpdateFailed": "Action failed.",
    "account.you": "You",

    // API Tokens Panel
    "tokens.loadFailed": "Could not load API tokens. Please try again.",
    "tokens.retry": "Retry",
    "tokens.nameLabel": "Token name",
    "tokens.namePlaceholder": "e.g. Personal Assistant / Claude / Codex",
    "tokens.nameRequired": "Please enter a token name",
    "tokens.spacesLabel": "Authorized spaces (pick at least one)",
    "tokens.spacePersonal": "Personal",
    "tokens.spaceFamily": "Family Shared",
    "tokens.spaceFamilyWarn": "Warning: Granting Family Shared lets this external AI read every family member's emergency notes.",
    "tokens.scopesLabel": "Permissions (read-only access is always included)",
    "tokens.allowWrite": "Allow create, edit & delete (leave unchecked for read-only)",
    "tokens.e2eeNote": "If a space has client-side PIN encryption (E2EE) enabled, API requests return HTTP 409.",
    "tokens.expiryLabel": "Expiration",
    "tokens.expiry30": "30 days",
    "tokens.expiry90": "90 days (recommended)",
    "tokens.expiry365": "1 year",
    "tokens.expiryNever": "Never expires",
    "tokens.createBtn": "Create API Token",
    "tokens.createdToast": "API token created. Copy it now!",
    "tokens.createFailed": "Failed to create token",
    "tokens.onceBanner": "Shown ONCE — save this token now before leaving:",
    "tokens.activeHeading": "Active Tokens ({{count}})",
    "tokens.empty": "No API tokens yet.",
    "tokens.scopeRead": "Read",
    "tokens.scopeReadWrite": "Read / Write / Delete",
    "tokens.metaCreated": "Created: {{date}}",
    "tokens.metaLastUsed": "Last used: {{date}}",
    "tokens.metaExpires": "Expires: {{date}}",
    "tokens.metaNeverExpires": "No expiry",
    "tokens.revoke": "Revoke token",
    "tokens.revokeTitle": "Revoke this token?",
    "tokens.revokeDesc": "Revoking \"{{name}}\" will immediately disconnect any external AI or script using it.",
    "tokens.revokedToast": "Token revoked",
    "tokens.revokeFailed": "Failed to revoke token",
    "tokens.docsHint": "Share any of these docs with your personal LLM so it learns the 888keep API:",

    // Shortcuts Dialog
    "shortcuts.title": "Keyboard Shortcuts",
    "shortcuts.groupNav": "Navigation & View",
    "shortcuts.groupCreate": "Create & AI",
    "shortcuts.groupVault": "Vault & System",
    "shortcuts.or": "or",
    "shortcuts.newNote": "New text note",
    "shortcuts.newList": "New checklist note",
    "shortcuts.newDrawing": "New drawing note",
    "shortcuts.search": "Focus search bar",
    "shortcuts.switchSpace": "Switch Personal / Family space",
    "shortcuts.askAi": "Open AI Note Assistant",
    "shortcuts.toggleView": "Toggle grid / list view",
    "shortcuts.syncNow": "Sync cloud vault now",
    "shortcuts.settings": "Open settings",
    "shortcuts.help": "Show shortcuts dialog",
    "shortcuts.closeDialog": "Close editor or dialog",

    // AI Assistant & Hashtags
    "ai.assistantTitle": "AI Note Assistant",
    "ai.assistantDesc": "Ask questions grounded in your current space ({{space}}).",
    "ai.askPlaceholder": "Ask anything, e.g. Where are our insurance policy numbers or emergency contacts?",
    "ai.send": "Send",
    "ai.thinking": "Thinking...",
    "ai.generateTags": "AI Tags",
    "ai.generatingTags": "Tagging...",
    "ai.tagsAdded": "Added AI tags: {{tags}}",
    "ai.tagsFailed": "Could not generate tags.",
    "ai.quickEmergency": "Summarize key emergency & important details",
    "ai.quickSummary": "Summarize my recent notes",
    "ai.providerBadge": "Model: {{provider}} · {{model}}",
    "ai.fallbackNote": " ({{count}} fallback switch)",
    "ai.truncatedNote": " (Note: {{count}} older notes were omitted due to length limits)",
    "ai.noNotes": "No notes in this space yet. Add a few notes first.",
    "ai.clearChat": "Clear conversation",
    "ai.clearChatConfirmTitle": "Clear this conversation?",
    "ai.clearChatConfirmDesc": "Starts a fresh chat thread without affecting your notes.",
    "ai.configTitle": "LLM Providers & Fallback Chain",
    "ai.configDesc": "Executed in priority order. If a provider fails or times out, it automatically falls back to the next enabled model (OpenAI-compatible APIs + Cloudflare Workers AI).",
    "ai.fetchModels": "Fetch Models",
    "ai.saveConfig": "Save LLM Settings",
    "ai.addProvider": "Add Fallback Provider",
    "ai.saved": "LLM settings saved!",
    "ai.configured": "Configured",
    "ai.notConfigured": "Key missing",
    "ai.cfReady": "Workers AI ready",
    "ai.cfMissing": "Workers AI unbound",
    "ai.moveUp": "Move up",
    "ai.moveDown": "Move down",
    "ai.removeProvider": "Remove provider",
    "ai.loadConfigFailed": "Failed to load LLM settings.",
    "ai.saveConfigFailed": "Failed to save settings.",
    "ai.modelsLoaded": "Loaded {{count}} models!",
    "ai.modelsFailed": "Failed to fetch models.",

    // Drawing Canvas
    "drawing.newNote": "New note with drawing",
    "drawing.newImage": "New note with image",
    "drawing.addDrawing": "Add drawing",
    "drawing.fabLabel": "Drawing",
    "drawing.title": "Drawing",
    "drawing.description": "Sketch or handwrite on the canvas. Saving attaches the drawing as an image in your note.",
    "drawing.pen": "Pen",
    "drawing.highlighter": "Highlighter",
    "drawing.eraser": "Eraser",
    "drawing.undo": "Undo",
    "drawing.redo": "Redo",
    "drawing.clear": "Clear canvas",
    "drawing.exportPng": "Export PNG",
    "drawing.save": "Done",
    "drawing.saving": "Saving...",
    "drawing.cancel": "Cancel",
    "drawing.paperStyle": "Paper style",
    "drawing.paperBlank": "Blank",
    "drawing.paperGrid": "Grid",
    "drawing.paperDots": "Dots",
    "drawing.paperRuled": "Ruled",
    "drawing.sizeFine": "Fine",
    "drawing.sizeMedium": "Medium",
    "drawing.sizeThick": "Thick",
    "drawing.sizeBold": "Extra bold",
    "drawing.colorLabel": "Brush color: {{color}}",
    "drawing.colorBlack": "Black",
    "drawing.colorGray": "Slate",
    "drawing.colorRed": "Red",
    "drawing.colorOrange": "Orange",
    "drawing.colorYellow": "Yellow",
    "drawing.colorGreen": "Green",
    "drawing.colorTeal": "Teal",
    "drawing.colorBlue": "Blue",
    "drawing.colorPurple": "Purple",
    "drawing.colorPink": "Pink",
    "drawing.discardTitle": "Discard unsaved drawing?",
    "drawing.discardDesc": "You have unsaved strokes on the canvas. Closing now will discard them.",
    "drawing.keepDrawing": "Keep drawing",
    "drawing.discard": "Discard",
    "drawing.maxImages": "Maximum {{count}} images per note",
    "drawing.saveFailed": "Could not save drawing. Please try again.",
    "notes.loadMore": "Load more notes ({{count}} remaining)",
    "notes.notFound": "Note not found — it may have been deleted or lives in another space.",
    "batchTag.menu": "Batch AI Tags",
    "batchTag.title": "Batch AI Auto-Tagging",
    "batchTag.desc": "Automatically categorize and tag many notes at once without opening them one by one. You can stop anytime; completed notes are saved immediately.",
    "batchTag.scopeSelected": "Selected {{count}} notes",
    "batchTag.scopeUntagged": "Untagged notes only ({{count}} notes)",
    "batchTag.scopeAll": "All non-empty notes in current view ({{count}} notes)",
    "batchTag.mergeExisting": "Keep existing labels and append new ones",
    "batchTag.emptyScope": "No non-empty notes match the selected scope.",
    "batchTag.start": "Start Auto-Tagging ({{count}})",
    "batchTag.stop": "Stop",
    "batchTag.stopping": "Stopping...",
    "batchTag.progress": "Progress: {{done}} / {{total}} notes",
    "batchTag.stats": "Tagged {{tagged}} · Skipped {{skipped}} · Failed {{failed}}",
    "batchTag.done": "Batch tagging finished! Updated {{tagged}} notes.",
    "batchTag.stopped": "Stopped. Saved tags for {{tagged}} notes.",
    "batchTag.recentHeader": "Recently tagged",
    "batchTag.untitled": "(Untitled note)",
    "batchTag.quotaEstimate": "Estimated ~{{requests}} AI requests (up to 10 notes/req, first 350 chars only, 1.5s cooldown, auto-stops on rate limits).",
    "batchTag.localPass": "Run local zero-quota pass first (0 AI calls)",
    "batchTag.localDone": "Local zero-quota pass done! Tagged {{tagged}} notes for free ({{remaining}} still untagged).",
    "batchTag.localNone": "No additional notes matched local keywords or existing labels.",
    "batchTag.rateLimitStop": "Rate limit or quota reached (HTTP 429). Stopped immediately to protect your quota; completed notes are saved.",
    "batchTag.partialDone": "Saved tags for {{tagged}} notes; {{failed}} failed or remain incomplete. You can retry the rest.",
    "batchTag.saveFailed": "Could not save tagged notes to local storage. Batch operation stopped.",
};

const MESSAGES: Record<string, Partial<Record<VaultMessageKey, string>>> = {
    "zh-TW": zhTW,
    en,
};

export const vt = (key: VaultMessageKey, vars?: Record<string, string | number>, locale?: string): string => {
    const loc = locale || getVaultLocale();
    const dict = MESSAGES[loc] || MESSAGES.en;
    let template = dict[key] ?? MESSAGES.en[key] ?? key;
    if (vars) {
        for (const [k, v] of Object.entries(vars)) {
            template = template.replace(new RegExp(`\\{\\{${k}\\}\\}`, "g"), String(v));
        }
    }
    return template;
};

export const useVaultLocale = () => {
    const [locale, setLocaleState] = useState<VaultLocale>(getVaultLocale);

    useEffect(() => {
        const handler = (e: Event) => {
            const next = (e as CustomEvent<string>).detail || getVaultLocale();
            setLocaleState(next);
        };
        window.addEventListener(LOCALE_EVENT, handler);
        return () => window.removeEventListener(LOCALE_EVENT, handler);
    }, []);

    const tVault = (key: VaultMessageKey, vars?: Record<string, string | number>) =>
        vt(key, vars, locale);

    return {
        locale,
        setLocale: setVaultLocale,
        tVault,
        locales: SUPPORTED_VAULT_LOCALES,
    };
};
