"use client";

import { useMemo } from "react";
import { Background, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

const base = {
  border: "1px solid #d7deea",
  borderRadius: 12,
  padding: 8,
  background: "#ffffff",
  color: "#142033",
  fontSize: 13,
  fontWeight: 600,
  width: 150,
};

export function InfraGraph({
  active,
  moving,
  integration,
}: {
  active?: string | null;
  moving?: boolean;
  integration?: string | null;
}) {
  const nodes = useMemo<Node[]>(() => {
    const paint = (id: string, label: string, x: number, y: number): Node => ({
      id,
      position: { x, y },
      data: { label },
      style: {
        ...base,
        outline: active === id ? "3px solid #0b6b4f" : "none",
        background: active === id ? "#e7f6ef" : "#ffffff",
      },
    });
    const rows: Node[] = [
      paint("functions", "Vercel Functions", 0, 0),
      paint("workflow", "Vercel Workflow", 190, 0),
      paint("neon", "Neon", 380, 0),
      paint("gateway", "Tool Gateway", 95, 110),
      paint("sandbox", "Sandbox", 285, 110),
      paint("openrouter", "OpenRouter", 0, 220),
      paint("github", "GitHub", 190, 220),
    ];
    if (integration) rows.push(paint("integration", integration, 380, 220));
    return rows;
  }, [active, integration]);

  const edges = useMemo<Edge[]>(() => {
    const link = (id: string, source: string, target: string): Edge => ({
      id,
      source,
      target,
      animated: Boolean(moving),
      style: { stroke: "#0b6b4f", strokeWidth: 1.5 },
    });
    const rows = [
      link("e1", "functions", "workflow"),
      link("e2", "workflow", "gateway"),
      link("e3", "gateway", "sandbox"),
      link("e4", "sandbox", "neon"),
      link("e5", "openrouter", "workflow"),
      link("e6", "github", "functions"),
    ];
    if (integration) rows.push(link("e7", "gateway", "integration"));
    return rows;
  }, [integration, moving]);

  return (
    <div className="h-80 overflow-hidden rounded-2xl border border-border bg-white" data-testid="infra-graph">
      <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }} nodesDraggable={false} nodesConnectable={false} panOnDrag={false} zoomOnScroll={false}>
        <Background color="#d7deea" gap={18} />
      </ReactFlow>
    </div>
  );
}
