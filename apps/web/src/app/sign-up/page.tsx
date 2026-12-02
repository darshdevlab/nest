"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { NestMark } from "@/components/nest-mark";
import { CloudEagleWordmark } from "@/components/wordmark";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export default function SignUpPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    const response = await fetch("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: data.get("name"),
        email: data.get("email"),
        password: data.get("password"),
      }),
    });
    setPending(false);
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string };
      setError(body.message ?? body.error ?? "Could not create the account.");
      return;
    }
    router.push("/integrations");
  }

  return (
    <main className="flex flex-1 items-center justify-center bg-background px-6 py-16">
      <div className="flex w-full max-w-[448px] flex-col items-center">
        <NestMark size={48} />
        <h1 className="mt-3 text-center text-2xl leading-8 font-semibold text-foreground">Nest</h1>
        <p className="mt-1 flex items-center justify-center gap-2">
          <span className="text-sm leading-5 text-muted-foreground">by</span>
          <CloudEagleWordmark height={18} />
        </p>
        <Card className="mt-8 w-full gap-6 rounded-[12px] border border-border px-6 py-8 shadow-[0_1px_2px_#14142B14] ring-0 sm:px-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-2xl leading-8 font-semibold text-foreground">Create your account</h2>
            <p className="text-base leading-6 text-muted-foreground">Use your work email. Nothing is seeded.</p>
          </div>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <label className="flex flex-col gap-2">
              <span className="text-sm font-medium text-foreground">Name</span>
              <Input name="name" autoComplete="name" required />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-sm font-medium text-foreground">Work email</span>
              <Input type="email" name="email" autoComplete="username" required />
            </label>
            <label className="flex flex-col gap-2">
              <span className="text-sm font-medium text-foreground">Password</span>
              <Input type="password" name="password" autoComplete="new-password" minLength={8} required />
            </label>
            {error ? (
              <p className="text-sm text-error-text" role="alert">
                {error}
              </p>
            ) : null}
            <Button type="submit" disabled={pending} data-testid="sign-up">
              Create account
            </Button>
          </form>
          <p className="text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/" className="font-semibold text-primary">
              Sign in
            </Link>
          </p>
        </Card>
      </div>
    </main>
  );
}
