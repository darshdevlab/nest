"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Activity, Bell, Bot, ClipboardList, Database, KeyRound, Menu, Plug, Server, X } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "cn";
import { NestMark } from "@/components/nest-mark";
import { ProductTour } from "@/components/product-tour";
import { ProfileMenu } from "@/components/profile-menu";
import { ProfileProvider } from "@/components/profile-context";
import { SimulationProvider } from "@/components/simulation-context";
import { ToastProvider } from "@/components/toast";
import { ThemeToggle } from "@/components/theme-toggle";
import { CloudEagleWordmark } from "@/components/wordmark";
import { ApiError, api } from "@/lib/api";
import { rememberProfile } from "@/lib/session-profile";
import { usePoll } from "@/lib/use-poll";

const nav = [
  { href: "/integrations", label: "Integrations", icon: Plug, tour: "tour-integrations" },
  { href: "/data", label: "Data", icon: Database, tour: "tour-data" },
  { href: "/monitoring", label: "Monitoring", icon: Activity, tour: "tour-monitoring" },
  { href: "/infra", label: "Infra", icon: Server, tour: "tour-infra" },
  { href: "/alerts", label: "Alerts", icon: Bell, tour: "tour-alerts" },
  { href: "/army", label: "Agent Army", icon: Bot, tour: "tour-army" },
  { href: "/audit", label: "Audit & spend", icon: ClipboardList, tour: "tour-audit" },
  { href: "/settings", label: "Settings", icon: KeyRound, tour: "tour-settings" },
] as const;

/** Remembers the last mode so the next page paints in the right colours before the session loads. */
function rememberMode(simulation: boolean) {
  try {
    window.localStorage.setItem("nest-mode", simulation ? "test" : "live");
    document.documentElement.setAttribute("data-nest-mode", simulation ? "test" : "live");
  } catch {
    /* storage can be blocked */
  }
}

export type NavHref = (typeof nav)[number]["href"];

export function AppShell({
  title,
  active,
  bleed = false,
  children,
}: {
  title: string;
  active: NavHref;
  bleed?: boolean;
  children: ReactNode;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [organization, setOrganization] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [llm, setLlm] = useState<"mock" | "openrouter" | null>(null);
  const [ready, setReady] = useState(false);
  const [tourCompleted, setTourCompleted] = useState(true);
  const [simulation, setSimulation] = useState(true);
  const [revision, setRevision] = useState(0);
  const [switching, setSwitching] = useState(false);
  const [unread, setUnread] = useState(0);
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();

  usePoll(async () => {
    try {
      const body = await api<{ count: number }>("/api/alerts/unread-count");
      setUnread(body.count);
      return body.count;
    } catch {
      setUnread(0);
      return 0;
    }
  }, 30_000, { enabled: ready });

  useEffect(() => {
    api<{
      name: string;
      email: string;
      organization: string | null;
      role: string | null;
      llm: "mock" | "openrouter";
      tourCompleted: boolean;
      simulation: boolean;
    }>("/api/session")
      .then((session) => {
        setName(session.name);
        setEmail(session.email);
        rememberProfile(session);
        setOrganization(session.organization);
        setRole(session.role);
        setLlm(session.llm);
        setTourCompleted(session.tourCompleted);
        setSimulation(session.simulation);
        rememberMode(session.simulation);
        setReady(true);
      })
      .catch((reason: Error) => {
        if (reason instanceof ApiError && reason.status === 401) window.location.replace("/");
      });
  }, []);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawer(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  async function updateSimulation(enabled: boolean) {
    const previous = simulation;
    setSwitching(true);
    setSimulation(enabled);
    try {
      const body = await api<{ enabled: boolean }>("/api/account/simulation", {
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
      setSimulation(body.enabled);
      rememberMode(body.enabled);
      setRevision((value) => value + 1);
      if (/^\/integrations\/[^/]+/.test(pathname)) window.location.assign("/integrations");
      api<{ count: number }>("/api/alerts/unread-count")
        .then((body) => setUnread(body.count))
        .catch(() => setUnread(0));
    } catch {
      setSimulation(previous);
    } finally {
      setSwitching(false);
    }
  }

  return (
    <SimulationProvider value={{ ready, simulation, revision, switching, llm, setSimulation: updateSimulation }}>
    <ProfileProvider name={name} email={email}>
    <ToastProvider>
    <div data-mode={!ready ? "boot" : simulation ? "test" : "live"} className="flex h-dvh overflow-hidden border-t-[3px] border-primary">
      {drawer ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-[#142033]/40" onClick={() => setDrawer(false)} />
          <aside className="relative flex h-dvh w-72 max-w-[85vw] flex-col bg-sidebar text-sidebar-foreground" data-testid="nav-drawer">
            <div className="flex h-16 items-center justify-between px-4">
              <span className="flex items-center gap-2 text-base font-semibold"><NestMark size={32} />Nest</span>
              <button type="button" aria-label="Close menu" onClick={() => setDrawer(false)} className="flex size-8 items-center justify-center rounded-lg">
                <X className="size-5" aria-hidden="true" />
              </button>
            </div>
            <nav className="nest-scroll flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3" aria-label="Primary">
              {nav.map((item) => {
                const Icon = item.icon;
                const isActive = item.href === active;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setDrawer(false)}
                    aria-current={isActive ? "page" : undefined}
                    className={cn("flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium", isActive ? "bg-tint text-primary" : "text-muted-foreground hover:bg-tint/70 hover:text-foreground")}
                  >
                    <Icon className="size-5 shrink-0" aria-hidden="true" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-border p-3">
              <ProfileMenu name={name} email={email} organization={organization} role={role} ready={ready && Boolean(name)} />
            </div>
          </aside>
        </div>
      ) : null}
      <aside className={cn("hidden h-dvh w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex", ready && simulation && "shadow-[inset_3px_0_0_var(--primary)]")}>
        <div className="flex h-20 items-center gap-2 border-b border-border px-6">
          <NestMark size={32} />
          <div className="flex min-w-0 flex-col">
            <span className="text-base leading-6 font-semibold text-foreground">Nest</span>
            <span className="flex items-center gap-2">
              <span className="text-xs leading-4 text-muted-foreground">by</span>
              <CloudEagleWordmark height={14} />
            </span>
          </div>
        </div>
        <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-4 py-4" aria-label="Primary">
          {nav.map((item) => {
            const Icon = item.icon;
            const isActive = item.href === active;
            return (
                <Link
                key={item.href}
                href={item.href}
                data-tour={item.tour || undefined}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex h-10 items-center gap-2 rounded-lg px-3 text-sm leading-5 font-medium",
                  isActive ? "bg-tint text-primary" : "text-muted-foreground hover:bg-tint/70 hover:text-foreground",
                )}
              >
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="shrink-0 border-t border-border p-3">
          <ProfileMenu name={name} email={email} organization={organization} role={role} ready={ready && Boolean(name)} />
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-card/80 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <button type="button" className="flex size-8 items-center justify-center rounded-lg lg:hidden" aria-label="Open menu" data-testid="nav-menu" onClick={() => setDrawer(true)}>
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <span className="lg:hidden">
              <NestMark size={32} />
            </span>
            <h1 className="text-lg leading-6 font-semibold text-foreground">{title}</h1>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/alerts"
              data-testid="notification-bell"
              aria-label={unread > 0 ? `${unread} unread alerts` : "Alerts"}
              className="relative flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-tint hover:text-foreground"
            >
              <Bell className="size-5" aria-hidden="true" />
              {unread > 0 ? (
                <span data-testid="notification-count" className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold text-white">
                  {unread}
                </span>
              ) : null}
            </Link>
            <ThemeToggle />
          </div>
        </header>
        <motion.main id="main"
          className={bleed ? "nest-scroll flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden" : "nest-scroll min-h-0 w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-6 pb-8 md:px-8 md:pt-8"}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28 }}
        >
          {children}
        </motion.main>
      </div>
      <ProductTour ready={ready} completed={tourCompleted} />
    </div>
    </ToastProvider>
    </ProfileProvider>
    </SimulationProvider>
  );
}
