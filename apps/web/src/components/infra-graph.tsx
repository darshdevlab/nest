"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Background, Position, ReactFlow, useReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

const LABELS = [
  ["openrouter", "OpenRouter"],
  ["workflow", "Vercel Workflow"],
  ["gateway", "Tool Gateway"],
  ["sandbox", "Sandbox"],
  ["github", "GitHub"],
  ["functions", "Vercel Functions"],
  ["neon", "Neon"],
] as const;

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
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const measure = () => setWidth(Math.max(240, node.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const columns = width >= 720 ? 4 : 2;
  const gap = 12;
  const nodeWidth = Math.max(120, Math.floor((width - gap * (columns + 1)) / columns));
  const nodes = useMemo<Node[]>(() => {
    const rows: Array<[string, string]> = LABELS.map(([id, label]) => [id, label]);
    if (integration) rows.push(["integration", status ? `${integration}\n${status}` : integration]);
    return rows.map(([id, label], index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const lines = label.split("\n").reduce((count, line) => count + Math.max(1, Math.ceil(line.length / 16)), 0);
      const height = Math.max(52, 16 + lines * 18);
      return {
        id,
        position: { x: column * (nodeWidth + gap), y: row * (height + gap) },
        data: { label },
        width: nodeWidth,
        height,
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        style: {
          width: nodeWidth,
          height,
          border: "1px solid #d7deea",
          borderRadius: 12,
          padding: "8px 10px",
          background: active === id ? "#f4f0ff" : "#ffffff",
          color: "#142033",
          fontSize: 13,
          fontWeight: 600,
          lineHeight: 1.3,
          textAlign: "center",
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          outline: active === id ? `3px solid ${accent}` : "none",
        },
      };
    });
  }, [accent, active, columns, gap, integration, nodeWidth, status]);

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

  const signature = `${nodes.map((node) => node.id).join(",")}:${width}:${accent}:${String(moving)}`;
  return (
    <div ref={frame} className="h-full min-h-52 w-full overflow-hidden rounded-[12px] border border-border bg-white" data-testid="infra-graph">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        fitView
        fitViewOptions={{ padding: 0.08 }}
        minZoom={0.4}
        maxZoom={1.2}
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
      void fitView({ padding: 0.08, duration: 0 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitView, signature]);
  return null;
}
