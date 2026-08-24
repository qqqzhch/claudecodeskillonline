import { convertToModelMessages } from "ai";
import { NextRequest } from "next/server";

const MASTRA_BASE_URL = process.env.MASTRA_BASE_URL || "http://localhost:4111";
const DEFAULT_AGENT_ID = process.env.MASTRA_AGENT_ID || "code-supervisor";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { messages, agentId = DEFAULT_AGENT_ID } = body;

  const modelMessages = await convertToModelMessages(messages);

  // Use claude-code direct route for full Claude Code output (including reasoning)
  const url = agentId === "code-supervisor"
    ? `${MASTRA_BASE_URL}/chat/claude-code`
    : `${MASTRA_BASE_URL}/chat/${agentId}`;

  console.log("[Mastra Proxy] Request URL:", url);

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: modelMessages }),
  });

  if (!response.ok) {
    return new Response(
      JSON.stringify({ error: "Mastra request failed", status: response.status }),
      { status: 502, headers: { "Content-Type": "application/json" } }
    );
  }

  // Return SSE stream directly from Mastra
  return new Response(response.body, {
    headers: {
      "Content-Type": "text/event-stream",
      "Transfer-Encoding": "chunked",
    },
  });
}
