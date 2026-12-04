"use client";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "cn";

export function IntegrateNewButton({ className }: { className?: string }) {
  return (
    <button
      type="button"
      data-testid="integrate-new"
      className={cn(buttonVariants(), className)}
      onClick={() => {
        window.location.assign(`/new?fresh=${Date.now()}`);
      }}
    >
      Integrate new
    </button>
  );
}
