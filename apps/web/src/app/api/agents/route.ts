import { ROSTER, authorizeToolCall, runAgentTurn } from "@nest/agents";
import type { AgentId } from "@nest/agents";
import { NextResponse } from "next/server";

const ids = new Set(ROSTER.map((agent) => agent.id));

export function GET() {
  return NextResponse.json({
    stub: true,
    note: "Roster only. This route does not call a model.",
    agents: ROSTER,
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    agentId?: string;
    input?: string;
    tool?: string;
  } | null;

  const agentId = body?.agentId;
  if (!agentId || !ids.has(agentId as AgentId)) {
    return NextResponse.json(
      { error: "agentId must be one of the eight roster ids." },
      { status: 400 },
    );
  }

  if (body?.tool) {
    return NextResponse.json(
      authorizeToolCall({
        agentId: agentId as AgentId,
        tool: body.tool,
        args: {},
      }),
    );
  }

  return NextResponse.json(
    runAgentTurn({
      agentId: agentId as AgentId,
      input: body?.input ?? "",
    }),
  );
}
