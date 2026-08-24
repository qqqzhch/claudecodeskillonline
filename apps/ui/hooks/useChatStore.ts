"use client";

import { useState, useEffect, useCallback } from "react";

// 消息类型
interface AITextPart {
  type: "text";
  text: string;
}

interface AIReasoningPart {
  type: "reasoning";
  text: string;
}

interface AIDynamicToolPart {
  type: "dynamic-tool";
  toolCallId: string;
  toolName: string;
  input: Record<string, unknown>;
  state: "input-available" | "output-available" | "output-error";
  output?: unknown;
  errorText?: string;
}

export type AIPart = AITextPart | AIReasoningPart | AIDynamicToolPart;

export interface AIMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  parts: AIPart[];
}

const MASTRA_URL = process.env.NEXT_PUBLIC_MASTRA_BASE_URL || "http://localhost:4111";

// ========== 模块级单例状态 ==========
let globalMessages: AIMessage[] = [];
let globalIsRunning = false;
const messageListeners = new Set<(msgs: AIMessage[]) => void>();
const runningListeners = new Set<(running: boolean) => void>();
let abortRef: AbortController | null = null;

function setMessages(msgs: AIMessage[]) {
  console.log('[useChatStore] setMessages called, msgs.length:', msgs.length, 'role:', msgs.map(m => m.role));
  globalMessages = msgs;
  messageListeners.forEach((l) => l(msgs));
}

function setIsRunning(running: boolean) {
  globalIsRunning = running;
  runningListeners.forEach((l) => l(running));
}

// 订阅 Hook（获取全局状态）
export function useChatStore() {
  const [messages, setLocalMessages] = useState<AIMessage[]>(globalMessages);
  const [isRunning, setLocalRunning] = useState(globalIsRunning);

  // 订阅全局状态变化
  useEffect(() => {
    const msgListener = (msgs: AIMessage[]) => {
      console.log('[useChatStore] subscription triggered, msgs.length:', msgs.length);
      setLocalMessages(msgs);
    };
    const runListener = (running: boolean) => {
      console.log('[useChatStore] running state changed:', running);
      setLocalRunning(running);
    };
    messageListeners.add(msgListener);
    runningListeners.add(runListener);
    return () => {
      messageListeners.delete(msgListener);
      runningListeners.delete(runListener);
    };
  }, []);

  const sendMessage = useCallback(async ({
    message,
    threadId,
    signal,
  }: {
    message: string;
    threadId?: string | null;
    signal?: AbortSignal;
  }) => {
    if (!message.trim()) return;

    const userMsg: AIMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: message,
      parts: [{ type: "text", text: message }],
    };

    const assistantMsgId = crypto.randomUUID();
    const assistantMsg: AIMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      parts: [],
    };

    setMessages([...globalMessages, userMsg, assistantMsg]);
    setIsRunning(true);
    console.log('[useChatStore] sendMessage: 消息已添加，开始请求');

    const controller = new AbortController();
    abortRef = controller;

    const combinedSignal = signal
      ? combineAbortSignals(signal, controller.signal)
      : controller.signal;

    try {
      console.log('[useChatStore] sendMessage: 开始 fetch 请求');
      const response = await fetch(`${MASTRA_URL}/custom/claude-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", content: message }],
          threadId: threadId || null,
        }),
        signal: combinedSignal,
      });

      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }

      console.log('[useChatStore] sendMessage: response ok，开始读取 stream');
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulatedText = "";
      let accumulatedReasoning = "";

      const updateMessage = () => {
        console.log('[useChatStore] updateMessage called, accumulatedText length:', accumulatedText.length, 'reasoning length:', accumulatedReasoning.length);
        setMessages(
          globalMessages.map((m) => {
            if (m.id !== assistantMsgId) return m;
            const toolParts = m.parts.filter((p) => p.type === "dynamic-tool");
            const newParts: AIPart[] = [];

            if (accumulatedReasoning) {
              newParts.push({ type: "reasoning", text: accumulatedReasoning });
            }
            newParts.push(...toolParts);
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

      let readCount = 0;
      while (true) {
        const { done, value } = await reader.read();
        readCount++;
        if (done) {
          console.log('[useChatStore] stream done, readCount:', readCount);
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;

          try {
            const data = JSON.parse(line.slice(6));
            console.log('[useChatStore] stream data type:', data.type);

            if (data.type === "text-delta" && typeof data.text === "string") {
              accumulatedText += data.text;
              updateMessage();
            } else if (data.type === "reasoning-delta" && typeof data.text === "string") {
              accumulatedReasoning += data.text;
              updateMessage();
            } else if (data.type === "tool-call" && data.toolCallId) {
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
                state: "output-available",
                output: "Running...",
              };

              setMessages(
                globalMessages.map((m) => {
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
              setMessages(
                globalMessages.map((m) => {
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
          } catch (e) {
            console.warn('[useChatStore] skip malformed JSON:', e);
          }
        }
      }
    } catch (error: any) {
      console.error('[useChatStore] sendMessage error:', error);
      if (error.name === "AbortError") {
        setIsRunning(false);
        abortRef = null;
        return;
      }
      console.error("Claude Code chat error:", error);
      setMessages(
        globalMessages.map((m) =>
          m.id === assistantMsgId
            ? { ...m, content: `Error: ${error.message}`, parts: [] }
            : m
        )
      );
    } finally {
      // 如果是该线程的第一条用户消息，更新会话标题
      if (threadId) {
        const userMessages = globalMessages.filter((m) => m.role === "user");
        if (userMessages.length === 1) {
          const firstMessage = userMessages[0].content;
          const title = firstMessage.slice(0, 30) + (firstMessage.length > 30 ? "..." : "");
          fetch(`${MASTRA_URL}/api/memory/threads/${threadId}?agentId=code-supervisor`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ title }),
          }).catch((err) => console.error("Failed to update thread title:", err));
        }
      }
      setIsRunning(false);
      abortRef = null;
    }
  }, []);

  const cancelRun = useCallback(() => {
    abortRef?.abort();
    abortRef = null;
    setIsRunning(false);
  }, []);

  const loadMessages = useCallback((msgs: AIMessage[]) => {
    console.log('[useChatStore] loadMessages called, msgs.length:', msgs.length);
    setMessages(msgs);
  }, []);

  const clearMessages = useCallback(() => {
    console.log('[useChatStore] clearMessages called');
    setMessages([]);
  }, []);

  return {
    messages,
    isRunning,
    sendMessage,
    cancelRun,
    loadMessages,
    clearMessages,
  };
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