import { LoginForm } from "@/components/login-form";
import { NestMark } from "@/components/nest-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { CloudEagleWordmark } from "@/components/wordmark";
import { Card } from "@/components/ui/card";
import { KeyRound, ShieldCheck, Workflow } from "lucide-react";

const points = [
  { icon: Workflow, title: "Eight roles, one run", body: "Orchestrator through Monitor, each step visible as it happens." },
  { icon: ShieldCheck, title: "Checks first, people when it matters", body: "Automatic review unless a gate fails, spend crosses $2.50, or you turn review on." },
  { icon: KeyRound, title: "Tokens stay in the gateway", body: "Customer API keys are encrypted. The model never sees them." },
];

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_0.9fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#0b1b4a] px-12 py-12 text-white lg:flex">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,#2145ff_0,transparent_42%),radial-gradient(circle_at_80%_80%,#7c5cff_0,transparent_36%)] opacity-80" />
        <div className="relative flex items-center gap-3">
          <NestMark size={48} />
          <div>
            <p className="text-xl font-semibold">Nest</p>
            <p className="flex items-center gap-2 text-sm text-white/80">
              by <CloudEagleWordmark height={16} tone="on-dark" />
            </p>
          </div>
        </div>
        <div className="relative flex max-w-xl flex-col gap-6">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight">Connect an API without handing the model the keys.</h2>
          <ul className="flex flex-col gap-4">
            {points.map((point) => (
              <li key={point.title} className="flex gap-3">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/10">
                  <point.icon className="size-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-semibold">{point.title}</span>
                  <span className="text-sm text-white/75">{point.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-white/70">Nest by cloudeagle.ai</p>
      </section>
      <section className="flex flex-col px-6 py-8">
        <div className="flex justify-end">
          <ThemeToggle />
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="flex w-full max-w-[448px] flex-col items-center">
            <span className="lg:hidden">
              <NestMark size={48} />
            </span>
            <h1 className="mt-3 text-center text-2xl leading-8 font-semibold text-foreground lg:hidden">Nest</h1>
            <p className="mt-1 flex items-center justify-center gap-2 lg:hidden">
              <span className="text-sm text-muted-foreground">by</span>
              <CloudEagleWordmark height={18} />
            </p>
            <Card className="mt-8 w-full gap-6 rounded-2xl border border-border bg-card px-6 py-8 shadow-[0_18px_50px_rgba(17,27,49,0.08)] ring-0 sm:px-8 lg:mt-0">
              <div className="flex flex-col gap-2">
                <h2 className="text-2xl leading-8 font-semibold text-foreground">Sign in to Nest</h2>
                <p className="text-base leading-6 text-muted-foreground">Use your CloudEagle work email.</p>
              </div>
              <LoginForm />
            </Card>
            <p className="mt-6 text-center text-xs leading-4 text-muted-foreground">
              Keys stay in the Tool Gateway. Nothing is pushed to GitHub.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
