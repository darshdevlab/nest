import { integrationSummary, integrations } from "@/lib/integrations";
import { NextResponse } from "next/server";

export function GET() {
  return NextResponse.json({
    stub: true,
    summary: integrationSummary,
    integrations,
  });
}
