"use client";

import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
} from "@assistant-ui/react";
import { toAssistantUIMessage } from "@mastra/react";
import { useRef, useMemo, useCallback, useEffect, Suspense, useState } from "react";
import { Thread } from "@/components/assistant-ui/thread";
import { FileExplorer } from "@/components/file-explorer";
import { ClaudeConfigExplorer } from "@/components/claude-config-explorer";
import { ThreadList } from "@/components/thread-list";
import { ProjectSelector } from "@/components/project-selector";
import { useThreadManager } from "@/hooks/useThreadManager";

const ChatRuntimeProvider = ({ children }: { children: React.ReactNode }) => {
  const abortControllerRef = useRef<AbortController | null>(null);

  const {
    messages,
    isRunning,
    sendMessage,
    cancelRun,
  } = useThreadManager();

  const onNew = useCallback(async (message: AppendMessage) => {
    if (message.content[0]?.type !== "text") {
      throw new Error("Only text messages are supported");
    }

    const input = message.content[0].text;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await sendMessage(input, controller.signal);
    } catch (error: any) {
      console.error("Chat error:", error);
      if (error.name !== "AbortError") {
        throw error;
      }
    } finally {
      abortControllerRef.current = null;
    }
  }, [sendMessage]);

  const onCancel = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      cancelRun?.();
    }
  }, [cancelRun]);

  const messagesForRuntime = useMemo(
    () => messages.map((m) => toAssistantUIMessage(m as any)),
    [messages]
  );

  const runtime = useExternalStoreRuntime({
    isRunning,
    messages: messagesForRuntime,
    convertMessage: (x) => x,
    onNew,
    onCancel,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
};

export const Assistant = () => {
  const [rightPanelTab, setRightPanelTab] = useState<"files" | "config">("files");

  return (
    <Suspense fallback={<div className="flex h-dvh items-center justify-center">Loading...</div>}>
      <ChatRuntimeProvider>
        <div className="flex h-dvh">
          <div className="w-64 flex-shrink-0 flex flex-col">
            <ProjectSelector />
            <div className="flex-1">
              <ThreadList />
            </div>
          </div>
          <div className="flex-1">
            <Thread />
          </div>
          <div className="w-80 flex-shrink-0 flex flex-col">
            {/* Tab 切换 */}
            <div className="flex border-b bg-gray-800 border-gray-700">
              <button
                onClick={() => setRightPanelTab("files")}
                className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                  rightPanelTab === "files"
                    ? "text-blue-400 border-b-2 border-blue-400 bg-gray-900"
                    : "text-gray-400 hover:text-gray-200 hover:bg-gray-700"
                }`}
              >
                📁 文件
              </button>
              <button
                onClick={() => setRightPanelTab("config")}
                className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                  rightPanelTab === "config"
                    ? "text-blue-400 border-b-2 border-blue-400 bg-gray-900"
                    : "text-gray-400 hover:text-gray-200 hover:bg-gray-700"
                }`}
              >
                ⚙️ 配置
              </button>
            </div>
            {/* 面板内容 */}
            <div className="flex-1">
              {rightPanelTab === "files" ? <FileExplorer /> : <ClaudeConfigExplorer />}
            </div>
          </div>
        </div>
      </ChatRuntimeProvider>
    </Suspense>
  );
};
