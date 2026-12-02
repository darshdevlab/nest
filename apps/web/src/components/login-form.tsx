"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: data.get("email"),
          password: data.get("password"),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        setError(body.message ?? "Email or password is wrong.");
        return;
      }
      const session = await fetch("/api/session", { credentials: "include" });
      if (!session.ok) {
        setError("Sign-in did not complete. Try again.");
        return;
      }
      router.push("/integrations");
      router.refresh();
    } catch {
      setError("Sign-in could not reach Nest. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={signIn}>
      <label className="flex flex-col gap-2">
        <span className="text-sm leading-5 font-medium text-foreground">Work email</span>
        <Input type="email" name="email" autoComplete="username" required />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm leading-5 font-medium text-foreground">Password</span>
        <Input type="password" name="password" autoComplete="current-password" minLength={8} required />
      </label>
      {error ? (
        <p className="text-sm leading-5 text-error-text" role="alert" data-testid="sign-in-error">
          {error}
        </p>
      ) : null}
      <div className="mt-2 flex flex-col">
        <Button type="submit" disabled={pending} aria-busy={pending} data-testid="sign-in">
          {pending ? "Signing in" : "Sign in"}
        </Button>
      </div>
    </form>
  );
}
