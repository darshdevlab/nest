"use client";

import { useEffect, useRef, useState } from "react";
import { AgentPortrait } from "@/components/agent-portrait";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export interface ChatMessage {
  id: string;
  role: "user" | "agent";
  agent: string | null;
  body: string;
  simulated: boolean;
}

const names: Record<string, string> = {
  orchestrator: "Orchestrator",
  "doc-reader": "Doc Reader",
  architect: "Architect",
  developer: "Developer",
  tester: "Tester",
  qa: "QA",
  devops: "DevOps",
  monitor: "Monitor",
};

export function RunChat({
  messages,
  state,
  onSend,
  onDecide,
}: {
  messages: ChatMessage[];
  state: string;
  onSend: (text: string) => Promise<void>;
  onDecide: (gate: "G1" | "G2", decision: "approve" | "reject") => void;
}) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState(false);
  const thread = useRef<HTMLDivElement>(null);
  const gate = state === "G1" || state === "G2" ? state : null;

  useEffect(() => {
    const node = thread.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  async function submit() {
    const value = text.trim();
    if (!value || pending) return;
    setPending(true);
    setText("");
    try {
      await onSend(value);
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="gap-3 rounded-[12px] border border-border px-4 py-4 ring-0 lg:sticky lg:top-4" data-testid="run-chat">
      <h3 className="text-base font-semibold">Run chat</h3>
      <div ref={thread} className="flex max-h-[480px] flex-col gap-3 overflow-y-auto">
        {messages.length === 0 ? <p className="text-sm text-muted-foreground">The Orchestrator will post here.</p> : null}
        {messages.map((message) => (
          <div
            key={message.id}
            data-testid="chat-message"
            className={message.role === "user" ? "flex justify-end" : "flex items-start gap-2"}
          >
            {message.role === "agent" ? <AgentPortrait agentId={message.agent ?? ""} size="step" /> : null}
            <div
              className={
                message.role === "user"
                  ? "max-w-[85%] rounded-xl bg-primary px-3 py-2 text-sm text-primary-foreground"
                  : "max-w-[85%] rounded-xl bg-tint px-3 py-2 text-sm text-foreground"
              }
            >
              {message.role === "agent" ? (
                <p className="mb-1 text-xs font-semibold text-muted-foreground">
                  {names[message.agent ?? ""] ?? "Agent"}
                  {message.simulated ? <span className="ml-2 font-medium text-amber-700 dark:text-amber-200">Simulated</span> : null}
                </p>
              ) : null}
              <p>{message.body}</p>
            </div>
          </div>
        ))}
      </div>
      {gate ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" data-testid="chat-approve" onClick={() => onDecide(gate, "approve")}>
            Approve
          </Button>
          <Button type="button" variant="outline" data-testid="chat-reject" onClick={() => onDecide(gate, "reject")}>
            Reject
          </Button>
        </div>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <input
          data-testid="chat-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Ask the Orchestrator, or request a change"
          className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-sm text-foreground"
        />
        <Button type="submit" data-testid="chat-send" disabled={pending || text.trim().length === 0}>
          Send
        </Button>
      </form>
    </Card>
  );
}
