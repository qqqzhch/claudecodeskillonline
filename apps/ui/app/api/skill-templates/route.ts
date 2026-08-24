// apps/ui/app/api/skill-templates/route.ts
import { NextResponse } from "next/server";

const MASTRA_API = process.env.MASTRA_API_URL || "http://localhost:4111";

export async function GET() {
  try {
    const res = await fetch(`${MASTRA_API}/custom/skill-template/list`);
    if (!res.ok) return NextResponse.json({ templates: [] });
    const data = await res.json();
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ templates: [] });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const res = await fetch(`${MASTRA_API}/custom/skill-template/switch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    return NextResponse.json(data, { status: res.ok ? 200 : 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to switch template" },
      { status: 500 },
    );
  }
}
