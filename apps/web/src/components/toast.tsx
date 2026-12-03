"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

const ToastContext = createContext<(message: string) => void>(() => undefined);

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<string | null>(null);

  function push(text: string) {
    setMessage(text);
    window.setTimeout(() => setMessage((current) => (current === text ? null : current)), 2600);
  }

  return (
    <ToastContext.Provider value={push}>
      {children}
      {message ? (
        <div
          role="status"
          data-testid="toast"
          className="fixed right-4 bottom-24 z-50 max-w-sm rounded-xl bg-foreground px-4 py-3 text-sm text-background shadow-lg"
        >
          {message}
        </div>
      ) : null}
    </ToastContext.Provider>
  );
}
