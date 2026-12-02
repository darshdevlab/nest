import type { ReactNode } from "react";
import Link from "next/link";
import {
  Bell,
  Bot,
  CirclePlus,
  ClipboardList,
  Plug,
  Server,
} from "lucide-react";
import { cn } from "cn";
import { NestMark } from "@/components/nest-mark";
import { CloudEagleWordmark } from "@/components/wordmark";

const nav = [
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/new", label: "New integration", icon: CirclePlus },
  { href: "/infra", label: "Existing infra", icon: Server },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/army", label: "Agent Army", icon: Bot },
  { href: "/audit", label: "Audit & spend", icon: ClipboardList },
] as const;

export type NavHref = (typeof nav)[number]["href"];

export function AppShell({
  title,
  active,
  children,
}: {
  title: string;
  active: NavHref;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-background">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-white md:flex">
        <div className="flex h-20 items-center gap-2 border-b border-border px-6">
          <NestMark size={32} />
          <div className="flex min-w-0 flex-col">
            <span className="text-base leading-6 font-semibold text-foreground">
              Nest
            </span>
            <span className="flex items-center gap-2">
              <span className="text-xs leading-4 text-muted-foreground">by</span>
              <CloudEagleWordmark height={14} />
            </span>
          </div>
        </div>

        <nav className="flex flex-col gap-1 px-4 pt-4" aria-label="Primary">
          {nav.map((item) => {
            const Icon = item.icon;
            const isActive = item.href === active;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-lg px-3 text-sm leading-5 font-medium",
                  isActive
                    ? "bg-tint text-primary"
                    : "text-muted-foreground hover:bg-tint/60 hover:text-foreground",
                )}
              >
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto border-t border-border px-6 py-4">
          <p className="text-sm leading-5 font-medium text-foreground">
            Acme Corp
          </p>
          <p className="text-xs leading-4 text-muted-foreground">
            1 org · 1 user
          </p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-white px-4 md:px-8">
          <div className="flex items-center gap-3">
            <span className="md:hidden">
              <NestMark size={32} />
            </span>
            <h1 className="text-lg leading-6 font-semibold text-foreground">
              {title}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-sm leading-5 font-medium text-muted-foreground sm:inline">
              Acme Corp
            </span>
            <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs leading-4 font-semibold text-white">
              DD
            </span>
          </div>
        </header>
        <nav className="flex gap-2 overflow-x-auto border-b border-border bg-white px-4 py-2 md:hidden" aria-label="Primary mobile">
          {nav.map((item) => {
            const isActive = item.href === active;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "shrink-0 rounded-lg px-3 py-2 text-sm font-medium",
                  isActive ? "bg-tint text-primary" : "text-muted-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="w-full px-4 pt-6 pb-10 md:px-8 md:pt-8">{children}</div>
      </div>
    </div>
  );
}
