"use client";

import { useEffect, useMemo } from "react";
import { Background, Position, ReactFlow, useReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

export function InfraGraph({
  active,
  moving,
  integration,
  status,
  accent = "#2145ff",
}: {
  active?: string | null;
  moving?: boolean;
  integration?: string | null;
  status?: string | null;
  accent?: string;
}) {
  const nodes = useMemo<Node[]>(() => {
    const paint = (id: string, label: string, x: number, y: number): Node => ({
      id,
      position: { x, y },
      data: { label },
      width: 148,
      height: label.includes("\n") ? 62 : 48,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      style: {
        width: 148,
        height: label.includes("\n") ? 62 : 48,
        border: "1px solid #d7deea",
        borderRadius: 12,
        padding: "8px 10px",
        background: active === id ? "#f4f0ff" : "#ffffff",
        color: "#142033",
        fontSize: 12,
        fontWeight: 600,
        lineHeight: 1.35,
        textAlign: "center",
        whiteSpace: "pre-line",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        outline: active === id ? `3px solid ${accent}` : "none",
      },
    });
    const rows: Node[] = [
      paint("openrouter", "OpenRouter", 0, 0),
      paint("workflow", "Vercel Workflow", 188, 0),
      paint("gateway", "Tool Gateway", 376, 0),
      paint("sandbox", "Sandbox", 564, 0),
      paint("github", "GitHub", 0, 110),
      paint("functions", "Vercel Functions", 188, 110),
      paint("neon", "Neon", 376, 110),
    ];
    if (integration) rows.push(paint("integration", status ? `${integration}\n${status}` : integration, 752, 0));
    return rows;
  }, [active, accent, integration, status]);

  const edges = useMemo<Edge[]>(() => {
    const link = (id: string, source: string, target: string, hot: boolean): Edge => ({
      id,
      source,
      target,
      type: "straight",
      animated: Boolean(moving && hot),
      style: { stroke: moving && hot ? accent : "#9aa6bd", strokeWidth: moving && hot ? 2 : 1.5 },
    });
    const rows = [
      link("e1", "openrouter", "workflow", true),
      link("e2", "workflow", "gateway", true),
      link("e3", "gateway", "sandbox", true),
      link("e4", "github", "functions", false),
      link("e5", "functions", "neon", true),
    ];
    if (integration) rows.push(link("e6", "sandbox", "integration", true));
    return rows;
  }, [accent, integration, moving]);

  const signature = nodes.map((node) => node.id).join(",") + accent + String(moving);
  return (
    <div className="h-full min-h-52 w-full overflow-hidden rounded-2xl border border-border bg-white" data-testid="infra-graph">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={{ padding: 0.18 }}
        minZoom={0.15}
        maxZoom={1.4}
        proOptions={{ hideAttribution: true }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        panOnDrag={false}
        zoomOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        preventScrolling={false}
      >
        <Refit signature={signature} />
        <Background color="#e6e9f3" gap={18} />
      </ReactFlow>
    </div>
  );
}

function Refit({ signature }: { signature: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.18, duration: 0 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitView, signature]);
  return null;
}
