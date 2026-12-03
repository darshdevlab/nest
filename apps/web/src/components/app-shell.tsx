"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, Bell, Bot, ClipboardList, Database, FlaskConical, KeyRound, Plug, Server } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "cn";
import { NestMark } from "@/components/nest-mark";
import { ProductTour } from "@/components/product-tour";
import { ProfileMenu } from "@/components/profile-menu";
import { SimulationProvider } from "@/components/simulation-context";
import { ToastProvider } from "@/components/toast";
import { ThemeToggle } from "@/components/theme-toggle";
import { CloudEagleWordmark } from "@/components/wordmark";
import { ApiError, api } from "@/lib/api";

const nav = [
  { href: "/integrations", label: "Integrations", icon: Plug, tour: "integrations" },
  { href: "/data", label: "Data", icon: Database, tour: "" },
  { href: "/monitoring", label: "Monitoring", icon: Activity, tour: "" },
  { href: "/infra", label: "Infra", icon: Server, tour: "" },
  { href: "/alerts", label: "Alerts", icon: Bell, tour: "" },
  { href: "/army", label: "Agent Army", icon: Bot, tour: "army-nav" },
  { href: "/audit", label: "Audit & spend", icon: ClipboardList, tour: "audit-nav" },
  { href: "/settings", label: "Settings", icon: KeyRound, tour: "settings-nav" },
] as const;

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
  const [simulation, setSimulation] = useState(false);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let timer = 0;
    const refreshAlerts = () => {
      api<Array<{ read?: boolean }>>("/api/alerts")
        .then((rows) => setUnread(rows.filter((row) => row.read === false).length))
        .catch(() => setUnread(0));
    };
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
        setOrganization(session.organization);
        setRole(session.role);
        setLlm(session.llm);
        setTourCompleted(session.tourCompleted);
        setSimulation(session.simulation);
        setReady(true);
        refreshAlerts();
        timer = window.setInterval(refreshAlerts, 2000);
      })
      .catch((reason: Error) => {
        if (reason instanceof ApiError && reason.status === 401) window.location.replace("/");
      });
    return () => window.clearInterval(timer);
  }, []);

  async function updateSimulation(enabled: boolean) {
    const previous = simulation;
    setSimulation(enabled);
    try {
      const body = await api<{ enabled: boolean }>("/api/account/simulation", {
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
      setSimulation(body.enabled);
    } catch {
      setSimulation(previous);
    }
  }

  const initials = name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <SimulationProvider value={{ ready, simulation, llm, setSimulation: updateSimulation }}>
    <ToastProvider>
    <div className="flex min-h-screen">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar pb-52 text-sidebar-foreground md:flex">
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
        <nav className="flex flex-col gap-1 px-4 pt-4" aria-label="Primary">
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
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-card/80 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-3">
            <span className="md:hidden">
              <NestMark size={32} />
            </span>
            <h1 className="text-lg leading-6 font-semibold text-foreground">{title}</h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden max-w-48 truncate text-sm leading-5 font-medium text-muted-foreground sm:inline">
              {email}
            </span>
            {simulation ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs leading-4 font-semibold text-foreground" data-testid="test-mode-pill">
                <FlaskConical className="size-3.5 text-primary" aria-hidden="true" />
                Test mode
              </span>
            ) : null}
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
            <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs leading-4 font-semibold text-white">
              {initials || "·"}
            </span>
          </div>
        </header>
        <nav className="flex gap-2 overflow-x-auto border-b border-border bg-card px-4 py-2 md:hidden" aria-label="Primary mobile">
          {nav.map((item) => {
            const isActive = item.href === active;
            return (
              <Link
                key={item.href}
                href={item.href}
                data-tour={item.tour || undefined}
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
        <motion.div
          className={bleed ? "flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden" : "w-full min-w-0 overflow-x-hidden px-4 pt-6 pb-52 md:px-8 md:pt-8 md:pb-16"}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28 }}
        >
          {children}
        </motion.div>
      </div>
      <div className="fixed bottom-0 left-0 z-20 w-full border-t border-border bg-sidebar px-4 py-3 md:w-64 md:border-r md:border-sidebar-border">
        {organization ? (
          <p className="truncate px-2 pb-2 text-xs leading-4 text-muted-foreground" data-testid="workspace">
            {organization} · {role}
          </p>
        ) : null}
        <ProfileMenu name={name} email={email} />
      </div>
      <ProductTour ready={ready} completed={tourCompleted} />
    </div>
    </ToastProvider>
    </SimulationProvider>
  );
}
