"use client";

import { useState, type ReactNode } from "react";
import { sanitizeUserCopy } from "@/lib/format";

function visibleDoc(text: string) {
  return sanitizeUserCopy(text)
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,])/g, "$1")
    .trim();
}

function SourceUrl({ href }: { href: string }) {
  return (
    <p className="mb-3 text-sm leading-6 text-muted-foreground">
      <span className="font-semibold text-foreground">Source URL: </span>
      <a href={href} target="_blank" rel="noreferrer" className="break-all font-medium text-primary">
        {href}
      </a>
    </p>
  );
}

function FormattedMarkdown({ text }: { text: string }) {
  const lines = visibleDoc(text).split("\n");
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  function flush(key: string) {
    if (!list.length) return;
    const items = list;
    list = [];
    blocks.push(
      <ul key={key} className="list-disc pl-5 text-sm leading-6 text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>,
    );
  }
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line) {
      flush(`gap-${index}`);
      return;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush(`head-${index}`);
      const body = heading[2] ?? "";
      const Tag = heading[1]!.length === 1 ? "h2" : "h3";
      blocks.push(
        <Tag key={index} className={Tag === "h2" ? "text-lg font-semibold text-foreground" : "text-sm font-semibold text-foreground"}>
          {body}
        </Tag>,
      );
      return;
    }
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      list.push(bullet[1] ?? "");
      return;
    }
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      list.push(numbered[1] ?? "");
      return;
    }
    flush(`p-${index}`);
    blocks.push(
      <p key={index} className="text-sm leading-6 text-muted-foreground">
        {line.replace(/`([^`]+)`/g, "$1")}
      </p>,
    );
  });
  flush("end");
  return <div className="flex flex-col gap-2">{blocks}</div>;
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
        <article className="overflow-y-auto px-10 py-10 text-[#142033]">
          {approvedBy ? (
            <p className="mb-6 inline-flex rounded-full bg-[#e7f6ef] px-2 py-1 font-sans text-xs font-semibold text-[#0b6b4f]">Approved by {approvedBy}</p>
          ) : null}
          <FormattedMarkdown text={markdown} />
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
    <div className="space-y-3" data-testid="docs-panel">
      {trd?.body ? <div className="sr-only" data-testid="trd">{visibleDoc(trd.body)}</div> : null}
      {inline
        ? docs.map((doc) =>
            doc.body ? (
              <article key={doc.id} className="rounded-2xl border border-border bg-card p-4" data-testid="doc-reader">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">{doc.title}</h2>
                  {doc.approvedBy ? <span className="inline-flex rounded-full bg-[#e7f6ef] px-2 py-0.5 text-xs font-semibold text-[#0b6b4f]">Approved by {doc.approvedBy}</span> : null}
                </div>
                {doc.href ? <SourceUrl href={doc.href} /> : null}
                <FormattedMarkdown text={doc.body} />
              </article>
            ) : doc.href ? (
              <article key={doc.id} className="rounded-2xl border border-border bg-card p-4" data-testid="doc-reader">
                <h2 className="mb-3 text-base font-semibold">{doc.title}</h2>
                <SourceUrl href={doc.href} />
              </article>
            ) : null,
          )
        : docs.map((doc) =>
            doc.body ? (
              <button key={doc.id} type="button" className="block w-full rounded-xl border border-border bg-card px-3 py-2 text-left" onClick={() => setOpen(doc.id)}>
                <span className="block truncate text-sm font-semibold">{doc.title}</span>
                {doc.approvedBy ? <span className="mt-1 inline-flex rounded-full bg-[#e7f6ef] px-2 py-0.5 text-xs font-semibold text-[#0b6b4f]">Approved by {doc.approvedBy}</span> : null}
              </button>
            ) : doc.href ? (
              <article key={doc.id} className="rounded-xl border border-border bg-card px-3 py-2">
                <span className="block truncate text-sm font-semibold">{doc.title}</span>
                <SourceUrl href={doc.href} />
              </article>
            ) : null,
          )}
      {current?.body && !inline ? <DocumentReader title={current.title} markdown={current.body} approvedBy={current.approvedBy} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
