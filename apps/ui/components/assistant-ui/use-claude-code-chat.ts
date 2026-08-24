"use client";

import { useState, useRef, useCallback } from "react";

interface AITextPart {
  type: "text";
  text: string;
}

interface AIReasoningPart {
  type: "reasoning";
  text: string;
}

// Use "dynamic-tool" type — this is what toAssistantUIMessage knows how to convert
interface AIDynamicToolPart {
  type: "dynamic-tool";
  toolCallId: string;
  toolName: string;
  input: Record<string, unknown>;
  state: "input-available" | "output-available" | "output-error";
  output?: unknown;
  errorText?: string;
}

type AIPart = AITextPart | AIReasoningPart | AIDynamicToolPart;

interface AIMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  parts: AIPart[];
}

interface SendMessageParams {
  message: string;
  mode?: "stream";
  signal?: AbortSignal;
  threadId?: string;
}

interface UseClaudeCodeChatResult {
  messages: AIMessage[];
  sendMessage: (params: SendMessageParams) => Promise<void>;
  cancelRun: () => void;
  isRunning: boolean;
}

const BASE_URL =
  process.env.NEXT_PUBLIC_MASTRA_BASE_URL || "http://localhost:4111";

export function useClaudeCodeChat(threadId?: string | null): UseClaudeCodeChatResult {
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const sendMessage = useCallback(
    async ({ message: text, mode: _mode, signal, threadId: paramThreadId }: SendMessageParams) => {
      if (!text.trim()) return;

      const userMsg: AIMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: text,
        parts: [{ type: "text", text }],
      };

      const assistantMsgId = crypto.randomUUID();
      const assistantMsg: AIMessage = {
        id: assistantMsgId,
        role: "assistant",
        content: "",
        parts: [],
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsRunning(true);

      const controller = new AbortController();
      abortRef.current = controller;

      const combinedSignal = signal
        ? combineAbortSignals(signal, controller.signal)
        : controller.signal;

      try {
        const response = await fetch(`${BASE_URL}/custom/claude-code`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: [{ role: "user", content: text }],
            threadId: paramThreadId ?? threadId ?? null,
          }),
          signal: combinedSignal,
        });

        if (!response.ok) {
          throw new Error(`Server error: ${response.status}`);
        }

        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let accumulatedText = "";
        let accumulatedReasoning = "";

        // Helper: rebuild parts array maintaining order: reasoning → tools → text
        const updateMessage = () => {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantMsgId) return m;
              // Keep existing tool parts (they have state we need to preserve)
              const toolParts = m.parts.filter((p) => p.type === "dynamic-tool");
              const newParts: AIPart[] = [];

              // 1. Reasoning (if any)
              if (accumulatedReasoning) {
                newParts.push({ type: "reasoning", text: accumulatedReasoning });
              }

              // 2. Tool calls (preserve their current state)
              newParts.push(...toolParts);

              // 3. Text (if any)
              if (accumulatedText) {
                newParts.push({ type: "text", text: accumulatedText });
              }

              return {
                ...m,
                content: accumulatedText,
                parts: newParts,
              };
            })
          );
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;

            try {
              const data = JSON.parse(line.slice(6));

              if (data.type === "text-delta" && typeof data.text === "string") {
                accumulatedText += data.text;
                updateMessage();
              } else if (data.type === "reasoning-delta" && typeof data.text === "string") {
                accumulatedReasoning += data.text;
                updateMessage();
              } else if (data.type === "tool-call" && data.toolCallId) {
                // Parse argsText to get input object
                let input: Record<string, unknown> = {};
                if (data.argsText) {
                  try {
                    input = JSON.parse(data.argsText);
                  } catch {
                    input = { _raw: data.argsText };
                  }
                }

                const toolPart: AIDynamicToolPart = {
                  type: "dynamic-tool",
                  toolCallId: data.toolCallId,
                  toolName: data.toolName || "tool",
                  input,
                  state: "output-available",  // tools already executed server-side, no approval needed
                  output: "Running...",
                };

                // Add the tool part and rebuild
                setMessages((prev) =>
                  prev.map((m) => {
                    if (m.id !== assistantMsgId) return m;
                    const toolParts = m.parts.filter((p) => p.type === "dynamic-tool");
                    const reasoningPart = accumulatedReasoning
                      ? [{ type: "reasoning" as const, text: accumulatedReasoning }]
                      : [];
                    const textPart = accumulatedText
                      ? [{ type: "text" as const, text: accumulatedText }]
                      : [];
                    return {
                      ...m,
                      content: accumulatedText,
                      parts: [...reasoningPart, ...toolParts, toolPart, ...textPart],
                    };
                  })
                );
              } else if (data.type === "tool-result" && data.toolCallId) {
                // Update the matching tool part with result
                setMessages((prev) =>
                  prev.map((m) => {
                    if (m.id !== assistantMsgId) return m;
                    return {
                      ...m,
                      parts: m.parts.map((p) => {
                        if (p.type === "dynamic-tool" && p.toolCallId === data.toolCallId) {
                          return {
                            ...p,
                            state: "output-available" as const,
                            output: data.result || "",
                          };
                        }
                        return p;
                      }),
                    };
                  })
                );
              }
            } catch {
              // skip malformed JSON
            }
          }
        }
      } catch (error: any) {
        if (error.name === "AbortError") {
          setIsRunning(false);
          abortRef.current = null;
          return;
        }
        console.error("Claude Code chat error:", error);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, content: `Error: ${error.message}`, parts: [] }
              : m
          )
        );
      } finally {
        setIsRunning(false);
        abortRef.current = null;
      }
    },
    []
  );

  const cancelRun = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsRunning(false);
  }, []);

  return { messages, sendMessage, cancelRun, isRunning };
}

function combineAbortSignals(a: AbortSignal, b: AbortSignal): AbortSignal {
  if (a.aborted) return a;
  if (b.aborted) return b;

  const controller = new AbortController();
  const onAbort = () => controller.abort();

  a.addEventListener("abort", onAbort, { once: true });
  b.addEventListener("abort", onAbort, { once: true });

  return controller.signal;
}
