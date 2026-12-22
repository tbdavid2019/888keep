// Copyright (c) 2026. Licensed under AGPLv3.
import { useEffect } from "react";
import { ThemeProvider } from "@/context/theme-provider";
import { LEGAL_DOCS, type LegalDocId } from "@/lib/legal";
import LegalDocument from "@/components/LegalDocument";

/**
 * Public privacy policy and terms of use pages (/privacy and /terms).
 */
const Legal = ({ docId }: { docId: LegalDocId }) => {
  const doc = LEGAL_DOCS[docId];
  const other = LEGAL_DOCS[docId === "privacy" ? "terms" : "privacy"];

  useEffect(() => {
    document.title = `${doc.title} – 888keep`;
  }, [doc.title]);

  return (
    <ThemeProvider defaultTheme="system" storageKey="vite-ui-theme">
      <div dir="ltr" lang="en" className="h-[100dvh] overflow-y-auto bg-background text-text-primary px-5 py-10">
        <div className="mx-auto max-w-2xl">
          <LegalDocument doc={doc} />
          <p className="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <a className="text-brand underline" href={`/${other.id}`}>{other.title}</a>
            <a className="text-brand underline" href="https://keep.david888.com/">keep.david888.com</a>
            <a className="text-brand underline" href="/">Open 888keep</a>
          </p>
        </div>
      </div>
    </ThemeProvider>
  );
};

export default Legal;
