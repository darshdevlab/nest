const agents: Record<string, { name: string; src: string }> = {
  orchestrator: { name: "Orchestrator", src: "/agents/orchestrator.webp" },
  "doc-reader": { name: "Doc Reader", src: "/agents/doc-reader.webp" },
  architect: { name: "Architect", src: "/agents/architect.webp" },
  developer: { name: "Developer", src: "/agents/developer.webp" },
  tester: { name: "Tester", src: "/agents/tester.webp" },
  qa: { name: "QA", src: "/agents/qa.webp" },
  devops: { name: "DevOps", src: "/agents/devops.webp" },
  monitor: { name: "Monitor", src: "/agents/monitor.webp" },
};

export function AgentPortrait({ agentId, size }: { agentId: string; size: "card" | "step" }) {
  const agent = agents[agentId];
  if (!agent) {
    return size === "step" ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" /> : null;
  }
  const px = size === "step" ? 28 : 40;
  return (
    <img
      src={agent.src}
      alt={`${agent.name} agent`}
      width={px}
      height={px}
      className={
        size === "step"
          ? "size-7 shrink-0 rounded-full object-cover"
          : "size-10 shrink-0 rounded-full object-cover"
      }
    />
  );
}
