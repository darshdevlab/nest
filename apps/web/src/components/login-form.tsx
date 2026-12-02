"use client";

import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function LoginForm() {
  const router = useRouter();

  function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    router.push("/integrations");
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={signIn}>
      <label className="flex flex-col gap-2">
        <span className="text-sm leading-5 font-medium text-foreground">
          Work email
        </span>
        <Input
          type="email"
          name="email"
          autoComplete="username"
          defaultValue="darsh@acme.com"
          required
        />
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm leading-5 font-medium text-foreground">
          Password
        </span>
        <Input
          type="password"
          name="password"
          autoComplete="current-password"
          defaultValue="password"
          required
        />
      </label>
      <div className="mt-2 flex flex-col gap-3">
        <Button type="submit">Sign in</Button>
        <Button type="submit" variant="outline">
          Continue with SSO
        </Button>
      </div>
    </form>
  );
}
