// Copyright (c) 2026. Licensed under AGPLv3.
// 3-tier Email sender with automatic fallback:
//   1. Primary SMTP STARTTLS   (AWS SES ap-northeast-1, no-reply@aiurl.tw)
//   2. Fallback SMTP STARTTLS  (AWS Mail Manager, no-reply@vip.david888.com)
//   3. Resend HTTPS API        (no-reply@vip.david888.com)
//
// All credentials MUST come from Wrangler secrets (env.*), never hardcoded.

import { connect } from "cloudflare:sockets";
import { isLocalHost } from "./crypto-utils.js";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const SMTP_TIMEOUT_MS = 10000;
const RESEND_TIMEOUT_MS = 10000;

const sanitizeHeaderValue = (value) =>
    String(value ?? "").replace(/[\r\n]+/g, " ").trim();

const rejectCrLf = (value, fieldName) => {
    const str = String(value ?? "");
    if (/[\r\n]/.test(str)) {
        throw new Error(`Invalid control characters in ${fieldName}`);
    }
    return str;
};

const extractBareEmail = (fromHeader) => {
    const clean = sanitizeHeaderValue(fromHeader);
    const match = clean.match(/<([^>]+)>/);
    const addr = (match ? match[1] : clean).trim();
    if (!addr || /[\r\n<>]/.test(addr) || !addr.includes("@")) {
        throw new Error(`Invalid email address: ${addr}`);
    }
    return addr;
};

const utf8ToBase64 = (str) => {
    const bytes = encoder.encode(String(str ?? ""));
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
};

const wrapBase64 = (b64) => (b64.match(/.{1,76}/g) || [""]).join("\r\n");

const encodeMimeHeaderWord = (text) =>
    `=?UTF-8?B?${utf8ToBase64(sanitizeHeaderValue(text))}?=`;

const formatFromHeader = (fromValue) => {
    const clean = sanitizeHeaderValue(fromValue);
    const match = clean.match(/^(.*?)<([^>]+)>$/);
    if (!match) return extractBareEmail(clean);
    const display = match[1].trim().replace(/^"|"$/g, "");
    const addr = extractBareEmail(match[2]);
    if (!display) return addr;
    return /[^\x20-\x7e]/.test(display)
        ? `${encodeMimeHeaderWord(display)} <${addr}>`
        : `"${display.replace(/"/g, "")}" <${addr}>`;
};

const buildMimeMessage = ({ from, to, subject, text, html }) => {
    const boundary = `=_888keep_${crypto.randomUUID().replace(/-/g, "")}`;
    const safeTo = extractBareEmail(to);
    const formattedFrom = formatFromHeader(from);
    const safeSubject = /[^\x20-\x7e]/.test(subject)
        ? encodeMimeHeaderWord(subject)
        : sanitizeHeaderValue(subject);
    const domain = extractBareEmail(from).split("@")[1] || "keep.david888.com";
    const messageId = `<${crypto.randomUUID()}@${domain}>`;
    const date = new Date().toUTCString();

    const headers = [
        `From: ${formattedFrom}`,
        `To: <${safeTo}>`,
        `Subject: ${safeSubject}`,
        `Date: ${date}`,
        `Message-ID: ${messageId}`,
        `MIME-Version: 1.0`,
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ];

    const parts = [
        `--${boundary}`,
        `Content-Type: text/plain; charset="UTF-8"`,
        `Content-Transfer-Encoding: base64`,
        ``,
        wrapBase64(utf8ToBase64(text || "")),
        `--${boundary}`,
        `Content-Type: text/html; charset="UTF-8"`,
        `Content-Transfer-Encoding: base64`,
        ``,
        wrapBase64(utf8ToBase64(html || "")),
        `--${boundary}--`,
    ];

    // RFC 5321 dot-stuffing including offset 0
    const raw = `${headers.join("\r\n")}\r\n\r\n${parts.join("\r\n")}`;
    return raw.replace(/(^|\r\n)\./g, "$1..");
};

/**
 * Minimal RFC 5321 SMTP client over Cloudflare Workers `cloudflare:sockets` with STARTTLS.
 * Closes socket & cancels reader cleanly on timeout so connections never leak.
 */
const sendViaSmtpStartTls = async ({ host, port, user, pass, from, to, subject, text, html, label, ehloHost }) => {
    const portNum = Number(port) || 587;
    const safeUser = rejectCrLf(user, "SMTP username");
    const safePass = rejectCrLf(pass, "SMTP password");
    const envelopeFrom = extractBareEmail(from);
    const envelopeTo = extractBareEmail(to);
    const mimeBody = buildMimeMessage({ from, to: envelopeTo, subject, text, html });

    let activeSocket = null;
    let activeReader = null;
    let activeWriter = null;
    let aborted = false;

    const closeResources = async () => {
        try {
            await activeReader?.cancel();
        } catch {
            // Ignore
        }
        try {
            activeReader?.releaseLock();
        } catch {
            // Ignore
        }
        try {
            activeWriter?.releaseLock();
        } catch {
            // Ignore
        }
        try {
            await activeSocket?.close();
        } catch {
            // Ignore
        }
    };

    const run = async () => {
        activeSocket = connect({ hostname: host, port: portNum }, { secureTransport: "starttls" });
        activeReader = activeSocket.readable.getReader();
        activeWriter = activeSocket.writable.getWriter();
        let buffer = "";

        const readResponse = async () => {
            while (true) {
                if (aborted) throw new Error(`${label} aborted`);
                const lines = buffer.split("\r\n");
                for (let i = 0; i < lines.length - 1; i++) {
                    const line = lines[i];
                    if (/^\d{3} /.test(line)) {
                        const fullReply = lines.slice(0, i + 1).join("\n");
                        buffer = lines.slice(i + 1).join("\r\n");
                        return { code: Number(line.slice(0, 3)), text: fullReply };
                    }
                }
                const { value, done } = await activeReader.read();
                if (done) {
                    throw new Error(`SMTP connection closed unexpectedly (${buffer.trim()})`);
                }
                buffer += decoder.decode(value, { stream: true });
                if (buffer.length > 65536) {
                    throw new Error("SMTP response exceeded buffer limit");
                }
            }
        };

        const sendLine = async (line) => {
            if (aborted) throw new Error(`${label} aborted`);
            await activeWriter.write(encoder.encode(`${line}\r\n`));
        };

        const expect = (res, expectedCodes, step) => {
            if (!expectedCodes.includes(res.code)) {
                throw new Error(`${label} failed at ${step}: SMTP ${res.code} ${res.text.replace(/\s+/g, " ").slice(0, 200)}`);
            }
            return res;
        };

        try {
            expect(await readResponse(), [220], "greeting");

            await sendLine(`EHLO ${ehloHost}`);
            const ehlo1 = expect(await readResponse(), [250], "EHLO");
            if (!/\bSTARTTLS\b/i.test(ehlo1.text)) {
                throw new Error(`${label} server did not advertise STARTTLS`);
            }

            await sendLine("STARTTLS");
            expect(await readResponse(), [220], "STARTTLS");

            activeReader.releaseLock();
            activeWriter.releaseLock();
            buffer = "";

            activeSocket = activeSocket.startTls();
            activeReader = activeSocket.readable.getReader();
            activeWriter = activeSocket.writable.getWriter();

            await sendLine(`EHLO ${ehloHost}`);
            const ehlo2 = expect(await readResponse(), [250], "EHLO after STARTTLS");
            const supportsLogin = /\bAUTH\b[^\n]*\bLOGIN\b/i.test(ehlo2.text);
            const supportsPlain = /\bAUTH\b[^\n]*\bPLAIN\b/i.test(ehlo2.text);

            if (supportsLogin || !supportsPlain) {
                await sendLine("AUTH LOGIN");
                expect(await readResponse(), [334], "AUTH LOGIN");
                await sendLine(utf8ToBase64(safeUser));
                expect(await readResponse(), [334], "AUTH username");
                await sendLine(utf8ToBase64(safePass));
                expect(await readResponse(), [235], "AUTH password");
            } else {
                const plainToken = utf8ToBase64(`\0${safeUser}\0${safePass}`);
                await sendLine(`AUTH PLAIN ${plainToken}`);
                expect(await readResponse(), [235], "AUTH PLAIN");
            }

            await sendLine(`MAIL FROM:<${envelopeFrom}>`);
            expect(await readResponse(), [250], "MAIL FROM");

            await sendLine(`RCPT TO:<${envelopeTo}>`);
            expect(await readResponse(), [250, 251], "RCPT TO");

            await sendLine("DATA");
            expect(await readResponse(), [354], "DATA");

            await activeWriter.write(encoder.encode(`${mimeBody}\r\n.\r\n`));
            expect(await readResponse(), [250], "DATA body");

            await sendLine("QUIT").catch(() => {});
            return { provider: label };
        } finally {
            await closeResources();
        }
    };

    let timer;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
            aborted = true;
            void closeResources();
            reject(new Error(`${label} timed out after ${Math.round(SMTP_TIMEOUT_MS / 1000)}s`));
        }, SMTP_TIMEOUT_MS);
    });
    const runPromise = run();
    // Prevent unhandled rejection if timeoutPromise wins first
    runPromise.catch(() => {});
    try {
        return await Promise.race([runPromise, timeoutPromise]);
    } finally {
        clearTimeout(timer);
    }
};

const sendViaResend = async (env, { to, subject, html, text }) => {
    const apiKey = env.RESEND_API_KEY;
    const from = sanitizeHeaderValue(env.RESEND_FROM || "888keep <no-reply@vip.david888.com>");
    const safeTo = extractBareEmail(to);
    const safeSubject = sanitizeHeaderValue(subject);

    const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [safeTo], subject: safeSubject, html, text }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });

    if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(`Resend failed (${res.status}): ${errBody.slice(0, 300)}`);
    }
    return { provider: "resend" };
};

const resolveEhloHost = (env, url) => {
    const raw = (env.RP_ID || url.hostname || "").trim();
    const cleaned = raw.replace(/[^a-zA-Z0-9.-]/g, "");
    if (!cleaned || !cleaned.includes(".")) return "keep.david888.com";
    return cleaned;
};

/**
 * Send email through the 3-tier fallback chain:
 *   1. AWS SES SMTP STARTTLS (no-reply@aiurl.tw)
 *   2. AWS Mail Manager SMTP STARTTLS (no-reply@vip.david888.com)
 *   3. Resend HTTPS API (no-reply@vip.david888.com)
 */
export const sendEmail = async (env, url, message) => {
    const ehloHost = resolveEhloHost(env, url);
    const errors = [];

    // 1. Primary SMTP (AWS SES ap-northeast-1, no-reply@aiurl.tw)
    if (env.SMTP_PRIMARY_HOST && env.SMTP_PRIMARY_USER && env.SMTP_PRIMARY_PASS) {
        try {
            return await sendViaSmtpStartTls({
                host: env.SMTP_PRIMARY_HOST.trim(),
                port: env.SMTP_PRIMARY_PORT || 587,
                user: env.SMTP_PRIMARY_USER,
                pass: env.SMTP_PRIMARY_PASS,
                from: (env.SMTP_PRIMARY_FROM || env.EMAIL_FROM || "888keep <no-reply@aiurl.tw>").trim(),
                label: "aws-ses-smtp-primary",
                ehloHost,
                ...message,
            });
        } catch (err) {
            console.error("Email provider #1 (SMTP primary) failed, trying fallback #2:", err);
            errors.push("aws-ses-smtp-primary");
        }
    }

    // 2. Fallback SMTP (AWS Mail Manager, no-reply@vip.david888.com)
    if (env.SMTP_FALLBACK_HOST && env.SMTP_FALLBACK_USER && env.SMTP_FALLBACK_PASS) {
        try {
            return await sendViaSmtpStartTls({
                host: env.SMTP_FALLBACK_HOST.trim(),
                port: env.SMTP_FALLBACK_PORT || 587,
                user: env.SMTP_FALLBACK_USER,
                pass: env.SMTP_FALLBACK_PASS,
                from: (env.SMTP_FALLBACK_FROM || "888keep <no-reply@vip.david888.com>").trim(),
                label: "aws-mail-manager-smtp",
                ehloHost,
                ...message,
            });
        } catch (err) {
            console.error("Email provider #2 (SMTP fallback) failed, trying fallback #3 (Resend):", err);
            errors.push("aws-mail-manager-smtp");
        }
    }

    // 3. Fallback Resend HTTPS API (no-reply@vip.david888.com)
    if (env.RESEND_API_KEY) {
        try {
            return await sendViaResend(env, message);
        } catch (err) {
            console.error("Email provider #3 (Resend) failed:", err);
            errors.push("resend");
        }
    }

    // Local development fallback when no email provider secrets are set
    if (isLocalHost(url.hostname) && errors.length === 0) {
        console.log(`[888keep DEV EMAIL] To: ${message.to} | Subject: ${message.subject}\n${message.text}`);
        return { provider: "dev-console" };
    }

    if (errors.length === 0) {
        throw new Error("尚未設定寄信服務金鑰（SMTP 或 RESEND_API_KEY）。請聯絡管理員設定。");
    }
    throw new Error(`寄信服務暫時無法使用（已嘗試 ${errors.length} 個通道），請稍後再試。`);
};

const escapeHtml = (value) =>
    String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

const wrapEmailHtml = (title, innerHtml, maxWidth = 480) => `
  <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: ${maxWidth}px; margin: 0 auto; padding: 24px; color: #1f2937;">
    <h2 style="margin: 0 0 12px; font-size: 20px;">${escapeHtml(title)}</h2>
    ${innerHtml}
  </div>
`;

export const sendOtpEmail = async (env, url, { to, code }) => {
    const safeCode = escapeHtml(code);
    const subject = `888keep 登入驗證碼：${code}`;
    const text = [
        `您的 888keep 一次性驗證碼為：${code}`,
        ``,
        `此驗證碼將在 10 分鐘後失效，僅可使用一次。`,
        `登入後建議建立 Passkey（Face ID / 指紋），下次即可一鍵登入。`,
        ``,
        `如果這不是您本人的操作，請直接忽略此信件。`,
    ].join("\n");

    const html = wrapEmailHtml(
        "888keep 登入驗證碼",
        `
        <p style="margin: 0 0 16px; line-height: 1.6;">請在登入頁面輸入以下 6 位數驗證碼：</p>
        <div style="font-size: 32px; font-weight: 700; letter-spacing: 8px; padding: 16px 20px; background: #f3f4f6; border-radius: 12px; text-align: center; font-family: ui-monospace, SFMono-Regular, monospace; margin-bottom: 16px;">
          ${safeCode}
        </div>
        <p style="margin: 0 0 8px; font-size: 14px; color: #4b5563;">此驗證碼 10 分鐘內有效，僅能使用一次。登入後建議綁定 Passkey（Face ID / 指紋），日後即可無需收信直接登入。</p>
        <p style="margin: 16px 0 0; font-size: 12px; color: #9ca3af;">若您未曾請求此驗證碼，請直接忽略這封信。</p>`,
        480,
    );

    return sendEmail(env, url, { to, subject, text, html });
};

export const sendInviteEmail = async (env, url, { to, inviteUrl, inviterName }) => {
    const rawInviter = (inviterName || "888keep 管理員").trim();
    const safeInviterHtml = escapeHtml(rawInviter);
    const safeUrlHtml = escapeHtml(inviteUrl);
    const subject = `${rawInviter} 邀請您加入 888keep 家庭筆記庫`;
    const text = [
        `${rawInviter} 邀請您加入 888keep。`,
        ``,
        `請點擊以下連結並使用此 Email 收取驗證碼登入（建議登入後建立 Passkey）：`,
        inviteUrl,
        ``,
        `登入後您將擁有「個人筆記」空間，並可隨時切換查看「家庭緊急共享」筆記庫。`,
        `此邀請連結有效期限為 30 天。`,
    ].join("\n");

    const html = wrapEmailHtml(
        "您已受邀加入 888keep",
        `
        <p style="margin: 0 0 16px; line-height: 1.6;"><strong>${safeInviterHtml}</strong> 邀請您加入 888keep 家庭筆記系統。</p>
        <p style="margin: 0 0 20px; line-height: 1.6;">登入後您將擁有專屬的<strong>個人筆記</strong>，也可以隨時切換查看<strong>家庭緊急共享</strong>筆記庫。</p>
        <a href="${safeUrlHtml}" style="display: inline-block; padding: 12px 24px; background: #111827; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">接受邀請並登入</a>
        <p style="margin: 20px 0 0; font-size: 13px; color: #6b7280; word-break: break-all;">若按鈕無法點擊，請複製此連結至瀏覽器開啟：<br/>${safeUrlHtml}</p>
        <p style="margin: 12px 0 0; font-size: 12px; color: #9ca3af;">此邀請連結有效期限為 30 天。</p>`,
        520,
    );

    return sendEmail(env, url, { to, subject, text, html });
};
