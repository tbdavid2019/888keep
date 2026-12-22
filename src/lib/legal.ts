// Copyright (c) 2026. Licensed under AGPLv3.
// Privacy policy and terms of use for 888keep.

export const LEGAL_CONTACT = "https://keep.david888.com";
export const LEGAL_SITE = "https://keep.david888.com";

export type LegalDocId = "privacy" | "terms";

export interface LegalSection {
  title: string;
  /** Paragraphs. A paragraph starting "Label: " shows the label in bold. */
  body: string[];
}

export interface LegalDoc {
  id: LegalDocId;
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
}

export const PRIVACY_POLICY: LegalDoc = {
  id: "privacy",
  title: "Privacy Policy",
  updated: "22 December 2026",
  intro:
    "888keep is an open-source, self-hostable note-taking workspace for personal and family-shared notes. This policy explains what data 888keep handles on your device and in your self-hosted Cloudflare Workers / D1 / R2 deployment.",
  sections: [
    {
      title: "The short version",
      body: [
        "Your notes stay on your device or in your own cloud vault. You can enable a PIN / encryption password to encrypt notes and image attachments client-side with AES-256 before they leave your browser. 888keep shows no ads and never sells your data.",
      ],
    },
    {
      title: "Your notes & attachments",
      body: [
        "Web app: notes and cached images are stored locally in IndexedDB on your device, isolated between your Personal and Family Shared spaces.",
        "Cloudflare R2 vault: when cloud sync is active, encrypted or plain note shards and image blobs are stored in your own Cloudflare R2 bucket.",
        "Optional client-side encryption: when encryption is enabled, note contents and image blobs are encrypted in the browser with AES-256 before upload.",
      ],
    },
    {
      title: "Authentication & invites",
      body: [
        "888keep uses passwordless Passkey (WebAuthn / FIDO2) and 6-digit Email OTP verification backed by your Cloudflare D1 database.",
        "Personal API tokens created for LLM / agent access are stored solely as SHA-256 hashes in D1 and can be rotated or revoked at any time.",
      ],
    },
    {
      title: "AI features",
      body: [
        "AI hashtagging and note Q&A are optional. When invoked, only the selected note text or question context is sent to the LLM provider configured by your deployment administrator.",
      ],
    },
    {
      title: "Changes",
      body: [
        `The latest version of this policy is served at ${LEGAL_SITE}/privacy.`,
      ],
    },
  ],
};

export const TERMS_OF_USE: LegalDoc = {
  id: "terms",
  title: "Terms of Use",
  updated: "22 December 2026",
  intro:
    `These terms govern your use of 888keep (${LEGAL_SITE}). By accessing or using 888keep, you agree to these terms.`,
  sections: [
    {
      title: "What 888keep is",
      body: [
        "888keep is an open-source note-taking workspace for personal notes, checklists, drawings, images, labels, and invite-only family vaults.",
      ],
    },
    {
      title: "Your devices, keys, and backups",
      body: [
        "You are responsible for keeping your Passkeys, encryption password/PIN, and backups safe. If you enable client-side encryption and forget your encryption password, encrypted cloud data cannot be recovered.",
      ],
    },
    {
      title: "Your content",
      body: [
        "You own everything you create or store in 888keep.",
      ],
    },
    {
      title: "Open source licence",
      body: [
        "888keep is licensed under the GNU Affero General Public License v3.0 (AGPL-3.0).",
      ],
    },
    {
      title: "Liability",
      body: [
        "888keep is provided \"as is\", without warranty, as set out in the AGPL-3.0 licence.",
      ],
    },
  ],
};

export const LEGAL_DOCS: Record<LegalDocId, LegalDoc> = {
  privacy: PRIVACY_POLICY,
  terms: TERMS_OF_USE,
};

/** The public page for a path such as "/privacy" or "/terms/", or null for any other path. */
export const legalDocForPath = (pathname: string): LegalDocId | null => {
  const path = pathname.replace(/\/+$/, "");
  return path === "/privacy" || path === "/terms" ? (path.slice(1) as LegalDocId) : null;
};
