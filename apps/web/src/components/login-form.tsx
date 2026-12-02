"use client";

import Link from "next/link";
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
    const response = await fetch("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: data.get("email"),
        password: data.get("password"),
      }),
    });
    setPending(false);
    if (!response.ok) {
      setError("Email or password is wrong.");
      return;
    }
    router.push("/integrations");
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
        <p className="text-sm leading-5 text-error-text" role="alert">
          {error}
        </p>
      ) : null}
      <div className="mt-2 flex flex-col gap-3">
        <Button type="submit" disabled={pending} data-testid="sign-in">
          Sign in
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setError("SSO is not configured.")}
        >
          Continue with SSO
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        No account yet?{" "}
        <Link href="/sign-up" className="font-semibold text-primary">
          Create one
        </Link>
      </p>
    </form>
  );
}
