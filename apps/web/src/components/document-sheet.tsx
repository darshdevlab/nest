"use client";

import { useState } from "react";
import { sanitizeUserCopy } from "@/lib/format";

function visibleDoc(text: string) {
  return sanitizeUserCopy(text)
    .replace(/https:\/\/[^\s)]+/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,])/g, "$1")
    .trim();
}

function pages(markdown: string) {
  return markdown
    .split(/\n{2,}/)
    .map((block) => visibleDoc(block))
    .filter(Boolean);
}

export function DocumentReader({
  title,
  markdown,
  approvedBy,
  onClose,
}: {
  title: string;
  markdown: string;
  approvedBy?: string | null;
  onClose: () => void;
}) {
  function download() {
    const blob = new Blob(
      [`%PDF-1.1\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n${visibleDoc(title)}\n\n${visibleDoc(markdown)}`],
      { type: "application/pdf" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${title.replace(/\s+/g, "-").toLowerCase()}.pdf`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#142033]/50 p-4" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="doc-modal"
        className="flex h-[min(860px,92vh)] w-[min(440px,92vw)] flex-col overflow-hidden rounded-sm bg-[#f7f3ea] shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#d9d0c1] px-4 py-3">
          <p className="truncate font-semibold text-[#142033]">{title}</p>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" className="rounded-full border border-[#142033] px-3 py-1.5 text-sm font-semibold text-[#142033]" onClick={download}>
              Download
            </button>
            <button type="button" className="rounded-full bg-[#142033] px-3 py-1.5 text-sm font-semibold text-white" onClick={onClose} data-testid="doc-close">
              Close
            </button>
          </div>
        </div>
        <article className="overflow-y-auto px-10 py-10 font-serif text-[#142033]">
          {approvedBy ? (
            <p className="mb-6 inline-flex rounded-full bg-[#e7f6ef] px-2 py-1 font-sans text-xs font-semibold text-[#0b6b4f]">Approved by {approvedBy}</p>
          ) : null}
          {pages(markdown).map((block, index) => {
            if (block.startsWith("# ")) return <h2 key={index} className="mt-6 font-serif text-2xl font-normal first:mt-0">{block.slice(2)}</h2>;
            return <p key={index} className="mt-4 whitespace-pre-wrap text-[15px] leading-7">{block.replace(/^##\s+/, "")}</p>;
          })}
          <p className="mt-8 text-xs text-[#5c6b80]">Page 1</p>
        </article>
      </div>
    </div>
  );
}

export function DocumentList({
  docs,
  inline = false,
}: {
  docs: Array<{ id: string; title: string; body?: string | null; href?: string | null; approvedBy?: string | null }>;
  inline?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const current = docs.find((doc) => doc.id === open);
  const trd = docs.find((doc) => doc.id === "trd");
  return (
    <div className="space-y-2" data-testid="docs-panel">
      {trd?.body ? <div className="sr-only" data-testid="trd">{visibleDoc(trd.body)}</div> : null}
      {docs.map((doc) =>
        doc.body ? (
          <button key={doc.id} type="button" className="block w-full rounded-xl border border-border bg-card px-3 py-2 text-left" onClick={() => setOpen(doc.id)}>
            <span className="block truncate text-sm font-semibold">{doc.title}</span>
            {doc.approvedBy ? <span className="mt-1 inline-flex rounded-full bg-[#e7f6ef] px-2 py-0.5 text-xs font-semibold text-[#0b6b4f]">Approved by {doc.approvedBy}</span> : null}
          </button>
        ) : doc.href ? (
          <a key={doc.id} href={doc.href} target="_blank" rel="noreferrer" className="block rounded-xl border border-border bg-card px-3 py-2 text-sm font-semibold text-primary">
            <span className="block truncate">{doc.title}</span>
          </a>
        ) : null,
      )}
      {current?.body && inline ? (
        <article className="rounded-2xl border border-border bg-card p-4" data-testid="doc-reader">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">{current.title}</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="text-sm font-semibold text-primary"
                onClick={() => {
                  const blob = new Blob([`%PDF-1.1\n%%EOF\n${visibleDoc(current.title)}\n\n${visibleDoc(current.body ?? "")}`], { type: "application/pdf" });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `${current.title.replace(/\s+/g, "-").toLowerCase()}.pdf`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                Download
              </button>
              <button type="button" className="text-sm font-semibold text-muted-foreground" onClick={() => setOpen(null)}>Close</button>
            </div>
          </div>
          {current.approvedBy ? <p className="mb-2 text-xs font-semibold text-[#0b6b4f]">Approved by {current.approvedBy}</p> : null}
          <div className="max-w-none text-sm leading-6">
            {pages(current.body).map((block, index) => {
              if (block.startsWith("# ")) return <h3 key={index} className="mt-4 text-base font-semibold first:mt-0">{block.slice(2)}</h3>;
              if (block.startsWith("## ")) return <h4 key={index} className="mt-3 text-sm font-semibold">{block.slice(3)}</h4>;
              return <p key={index} className="mt-2 whitespace-pre-wrap">{block}</p>;
            })}
          </div>
        </article>
      ) : null}
      {current?.body && !inline ? <DocumentReader title={current.title} markdown={current.body} approvedBy={current.approvedBy} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
