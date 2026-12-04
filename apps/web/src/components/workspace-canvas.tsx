"use client";

import { useEffect, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Maximize2, MoreHorizontal } from "lucide-react";

type Tab = "architecture" | "documents" | "github" | "infra" | "keys";

interface LayoutState {
  chatLeft: boolean;
  minimized: boolean;
  chatWidth: number;
  tab: Tab;
}

const STORAGE_KEY = "nest-workspace-canvas";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "architecture", label: "Architecture" },
  { id: "documents", label: "Documents" },
  { id: "github", label: "GitHub" },
  { id: "infra", label: "Infra" },
  { id: "keys", label: "Keys" },
];

function readLayout(): LayoutState {
  const fallback: LayoutState = { chatLeft: true, minimized: false, chatWidth: 420, tab: "architecture" };
  if (typeof window === "undefined") return fallback;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "") as Partial<LayoutState>;
    const tab = TABS.some((item) => item.id === parsed.tab) ? (parsed.tab as Tab) : fallback.tab;
    const width = Number(parsed.chatWidth);
    return {
      chatLeft: parsed.chatLeft !== false,
      minimized: parsed.minimized === true,
      chatWidth: Number.isFinite(width) ? Math.min(720, Math.max(280, width)) : fallback.chatWidth,
      tab,
    };
  } catch {
    return fallback;
  }
}

export function WorkspaceCanvas({
  chat,
  architecture,
  documents,
  github,
  infra,
  keys,
}: {
  chat: ReactNode;
  architecture: ReactNode;
  documents: ReactNode;
  github: ReactNode;
  infra: ReactNode;
  keys: ReactNode;
}) {
  const [layout, setLayout] = useState<LayoutState>({ chatLeft: true, minimized: false, chatWidth: 420, tab: "architecture" });
  const [menu, setMenu] = useState(false);
  const [mobile, setMobile] = useState<"chat" | Tab>("chat");
  const [sheet, setSheet] = useState(false);
  const [ready, setReady] = useState(false);
  const [desktop, setDesktop] = useState<boolean | null>(null);

  useEffect(() => {
    setLayout(readLayout());
    const media = window.matchMedia("(min-width: 1024px)");
    const apply = () => setDesktop(media.matches);
    apply();
    media.addEventListener("change", apply);
    setReady(true);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  }, [layout, ready]);

  function update(patch: Partial<LayoutState>) {
    setLayout((current) => ({ ...current, ...patch }));
    setMenu(false);
  }

  function onDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (layout.minimized) return;
    const startX = event.clientX;
    const startWidth = layout.chatWidth;
    const direction = layout.chatLeft ? 1 : -1;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    function move(next: PointerEvent) {
      const width = Math.min(720, Math.max(280, startWidth + (next.clientX - startX) * direction));
      setLayout((current) => ({ ...current, chatWidth: width }));
    }
    function up() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  const panels: Record<Tab, ReactNode> = { architecture, documents, github, infra, keys };
  const chatPane = (
    <div
      className={`flex min-h-0 min-w-0 flex-col ${layout.minimized ? "flex-1" : ""}`}
      style={layout.minimized ? undefined : { width: layout.chatWidth }}
      data-testid="chat-column"
    >
      {chat}
    </div>
  );
  const canvas = (
    <section className={`flex min-h-0 flex-col border-border bg-card ${layout.minimized ? "w-14 shrink-0" : "min-w-0 flex-1"} ${layout.chatLeft ? "border-l" : "border-r"}`} data-testid="workspace-canvas">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <div className={`flex min-w-0 flex-wrap gap-1 ${layout.minimized ? "" : "flex-1"}`} role="tablist" aria-label="Work canvas">
          {layout.minimized
            ? null
            : TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={layout.tab === item.id}
                  data-testid={`canvas-tab-${item.id}`}
                  className={`h-8 shrink-0 rounded-lg px-3 text-sm font-semibold ${layout.tab === item.id ? "bg-tint text-primary" : "text-muted-foreground"}`}
                  onClick={() => update({ tab: item.id })}
                >
                  {item.label}
                </button>
              ))}
        </div>
        {layout.minimized ? (
          <button
            type="button"
            aria-label="Show canvas"
            title="Show canvas"
            data-testid="canvas-restore"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-tint"
            onClick={() => update({ minimized: false })}
          >
            <Maximize2 className="size-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="relative">
            <button
              type="button"
              aria-label="Canvas actions"
              aria-expanded={menu}
              data-testid="canvas-menu"
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-tint"
              onClick={() => setMenu((open) => !open)}
            >
              <MoreHorizontal className="size-4" aria-hidden="true" />
            </button>
            {menu ? (
              <div className="absolute right-0 z-20 mt-1 w-44 rounded-xl border border-border bg-card p-1 shadow-lg">
                <button type="button" data-testid="canvas-minimize" className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-tint" onClick={() => { setMenu(false); update({ minimized: true }); }}>
                  Minimize
                </button>
                <button type="button" data-testid="canvas-swap" className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-tint" onClick={() => { setMenu(false); update({ chatLeft: !layout.chatLeft }); }}>
                  Swap sides
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
      {layout.minimized ? null : (
        <div className="nest-scroll min-h-0 flex-1 overflow-y-auto p-4" data-testid="canvas-body">
          {TABS.map((item) => (
            <div key={item.id} className={layout.tab === item.id ? "block" : "hidden"}>
              {panels[item.id]}
            </div>
          ))}
        </div>
      )}
    </section>
  );

  if (desktop === null) return <div className="min-h-0 flex-1" />;

  return (
    <>
      {desktop ? <div className="flex min-h-0 flex-1" data-testid="workspace-desktop">
        {layout.chatLeft ? chatPane : canvas}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize chat"
          data-testid="canvas-divider"
          className="w-1.5 shrink-0 cursor-col-resize bg-border hover:bg-primary"
          onPointerDown={onDrag}
        />
        {layout.chatLeft ? canvas : chatPane}
      </div> : null}
      {!desktop ? <div className="flex min-h-0 flex-1 flex-col" data-testid="workspace-mobile">
        {mobile === "chat" ? (
          <div className="flex min-h-0 flex-1 flex-col" data-testid="mobile-chat">{chat}</div>
        ) : (
          <div className="nest-scroll min-h-0 flex-1 overflow-y-auto p-3" data-testid="mobile-panel">{panels[mobile]}</div>
        )}
        {sheet ? (
          <div className="border-t border-border bg-card px-2 py-2 shadow-[0_-8px_24px_rgba(0,0,0,0.08)]" data-testid="mobile-canvas-sheet">
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Preview">
              {TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`mobile-tab-${item.id}`}
                  className={`h-8 shrink-0 rounded-lg px-3 text-sm font-semibold ${mobile === item.id ? "bg-tint text-primary" : "text-muted-foreground"}`}
                  onClick={() => setMobile(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="flex gap-1 border-t border-border bg-card px-2 py-2" role="tablist" aria-label="Workspace" data-testid="mobile-canvas-tabs">
          <button
            type="button"
            className={`h-8 flex-1 rounded-lg px-3 text-sm font-semibold ${mobile === "chat" && !sheet ? "bg-tint text-primary" : "text-muted-foreground"}`}
            onClick={() => {
              setMobile("chat");
              setSheet(false);
            }}
          >
            Chat
          </button>
          <button
            type="button"
            data-testid="mobile-preview"
            className={`h-8 flex-1 rounded-lg px-3 text-sm font-semibold ${sheet ? "bg-tint text-primary" : "text-muted-foreground"}`}
            onClick={() => {
              setSheet(true);
              setMobile((current) => (current === "chat" ? "architecture" : current));
            }}
          >
            Preview
          </button>
        </div>
      </div> : null}
    </>
  );
}
