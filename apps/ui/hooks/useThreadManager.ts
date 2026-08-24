"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useChatStore, type AIMessage, type AIPart } from "./useChatStore";
import { useRouter, useSearchParams } from "next/navigation";
import { emitProjectFilesChanged } from "@/lib/events";
import { useProjectManager } from "./useProjectManager";

export interface Thread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  metadata?: Record<string, unknown>;
}

const BASE_URL = (process.env.NEXT_PUBLIC_MASTRA_BASE_URL || "http://localhost:4111") + "/api";

// 会话管理 Hook（包含聊天消息管理）
export function useThreadManager() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentProject } = useProjectManager();
  const [threads, setThreads] = useState<Thread[]>([]);
  const [currentThreadId, setCurrentThreadId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const {
    messages,
    isRunning,
    sendMessage,
    cancelRun,
    loadMessages,
    clearMessages,
  } = useChatStore();

  // 加载会话列表（按项目过滤）
  const loadThreads = useCallback(async () => {
    if (!currentProject) {
      setThreads([]);
      return;
    }
    const projectPath = `${currentProject.owner}/${currentProject.name}`;
    const params = new URLSearchParams({
      agentId: "code-supervisor",
      metadata: JSON.stringify({ projectPath }),
    });
    try {
      const res = await fetch(`${BASE_URL}/memory/threads?${params}`);
      const data = await res.json();
      if (data.threads) {
        setThreads(data.threads);
      }
    } catch (err) {
      console.error("Failed to load threads:", err);
    }
  }, [currentProject]);

  // 项目变化时重新加载会话列表，并清空当前会话状态
  const prevProjectRef = useRef<typeof currentProject>(null);
  useEffect(() => {
    // 首次有项目时（自动选中第一个）
    if (currentProject && !prevProjectRef.current) {
      prevProjectRef.current = currentProject;
      // 从 URL 恢复 threadId
      const threadIdFromUrl = searchParams.get("threadId");
      if (threadIdFromUrl) {
        setCurrentThreadId(threadIdFromUrl);
        loadThreadMessages(threadIdFromUrl);
      }
      loadThreads();
      return;
    }
    // 项目切换
    if (currentProject && prevProjectRef.current && currentProject !== prevProjectRef.current) {
      prevProjectRef.current = currentProject;
      setCurrentThreadId(null);
      clearMessages();
      router.push("/");
      loadThreads();
      return;
    }
    // 项目被取消选中
    if (!currentProject && prevProjectRef.current) {
      prevProjectRef.current = null;
      setCurrentThreadId(null);
      clearMessages();
      setThreads([]);
      router.push("/");
    }
  }, [currentProject, loadThreads, clearMessages, router, searchParams]);

  // 加载会话消息
  const loadThreadMessages = useCallback(async (threadId: string) => {
    // 如果正在发送消息，不覆盖（避免与 sendMessage 竞态）
    if (isRunning) {
      console.log('[useThreadManager] Skip loading messages - send in progress');
      return;
    }
    try {
      const res = await fetch(`${BASE_URL}/memory/threads/${threadId}/messages?agentId=code-supervisor`);
      const data = await res.json();

      const uiMessages: AIMessage[] = (data.messages || [])
        .filter((m: any) => m.role === "user" || m.role === "assistant")
        .map((m: any) => {
          let text = "";
          let parts: AIPart[] = [];

          if (typeof m.content === "string") {
            text = m.content;
            parts = [{ type: "text", text }];
          } else if (m.content) {
            const contentParts = m.content.parts || [];
            parts = contentParts.map((p: any) => ({
              type: p.type || "text",
              text: p.text || "",
            }));
            text = m.content.content || m.content.text || "";
            if (!text && contentParts.length > 0) {
              text = contentParts.map((p: any) => p.text).filter(Boolean).join("");
            }
          }

          return {
            id: m.id || crypto.randomUUID(),
            role: m.role,
            content: text,
            parts: parts.length > 0 ? parts : [{ type: "text", text }],
          };
        });

      loadMessages(uiMessages);
    } catch (err) {
      console.error("Failed to load messages:", err);
      loadMessages([]);
    }
  }, [loadMessages, isRunning]);

  // 选择会话
  const selectThread = useCallback(async (threadId: string) => {
    if (threadId === currentThreadId) return;

    setIsLoading(true);
    setCurrentThreadId(threadId);

    // 如果正在发送消息，不要清空消息（避免与 sendMessage 竞态）
    if (!isRunning) {
      clearMessages();
      router.push(`?threadId=${threadId}`);
      await loadThreadMessages(threadId);
    } else {
      router.push(`?threadId=${threadId}`);
    }
    setIsLoading(false);
  }, [currentThreadId, router, loadThreadMessages, clearMessages, isRunning]);

  // 创建会话（带项目 metadata）
  const createThread = useCallback(async (title?: string) => {
    if (!currentProject) return null;
    const projectPath = `${currentProject.owner}/${currentProject.name}`;
    const threadTitle = title || `Chat ${new Date().toLocaleString()}`;
    try {
      const res = await fetch(`${BASE_URL}/memory/threads?agentId=code-supervisor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: threadTitle,
          resourceId: "user-1",
          metadata: { projectPath },
        }),
      });
      const data = await res.json();

      if (data.id) {
        await loadThreads();
        await selectThread(data.id);
        router.push(`?threadId=${data.id}`);
        return data.id;
      }
    } catch (err) {
      console.error("Failed to create thread:", err);
    }
    return null;
  }, [currentProject, loadThreads, selectThread, router]);

  // 删除会话
  const deleteThread = useCallback(async (threadId: string) => {
    try {
      await fetch(`${BASE_URL}/memory/threads/${threadId}?agentId=code-supervisor`, {
        method: "DELETE",
      });

      await loadThreads();

      if (currentThreadId === threadId) {
        const remaining = threads.filter((t) => t.id !== threadId);
        if (remaining.length > 0) {
          selectThread(remaining[0].id);
        } else {
          setCurrentThreadId(null);
          clearMessages();
          router.push("/");
        }
      }
    } catch (err) {
      console.error("Failed to delete thread:", err);
    }
  }, [currentThreadId, threads, loadThreads, selectThread, clearMessages, router]);

  // 发送消息（使用当前会话）
  const handleSendMessage = useCallback(
    async (message: string, signal?: AbortSignal) => {
      if (!currentProject) return;
      let threadId = currentThreadId;
      if (!threadId) {
        const title = message.slice(0, 30) + (message.length > 30 ? "..." : "");
        threadId = await createThread(title);
        if (!threadId) return;
      }

      await sendMessage({
        message,
        threadId,
        signal,
      });

      emitProjectFilesChanged();
    },
    [currentProject, currentThreadId, createThread, sendMessage]
  );

  return {
    threads,
    currentThreadId,
    messages,
    isLoading,
    isRunning,
    selectThread,
    createThread,
    deleteThread,
    sendMessage: handleSendMessage,
    cancelRun,
    reloadThreads: loadThreads,
  };
}