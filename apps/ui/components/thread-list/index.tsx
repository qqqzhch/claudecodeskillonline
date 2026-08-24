"use client";

import { useThreadManager } from '@/hooks/useThreadManager';
import { useProjectManager } from '@/hooks/useProjectManager';
import { ThreadItem } from './ThreadItem';
import { EmptyState } from './EmptyState';

export function ThreadList() {
  const { currentProject } = useProjectManager();
  const {
    threads,
    currentThreadId,
    createThread,
    selectThread,
    deleteThread,
  } = useThreadManager();

  const handleCreate = async () => {
    if (!currentProject) return;
    await createThread();
  };

  const handleDelete = async (threadId: string) => {
    if (confirm('确定删除该会话？')) {
      await deleteThread(threadId);
    }
  };

  const isDisabled = !currentProject;

  return (
    <div className="flex h-full flex-col border-r bg-gray-900 border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-3 py-2 bg-gray-800 border-gray-700">
        <span className="text-sm font-semibold text-gray-200">
          💬 会话
          {currentProject && (
            <span className="ml-2 text-xs text-gray-400 font-normal">
              / {currentProject.name}
            </span>
          )}
        </span>
        <button
          onClick={handleCreate}
          disabled={isDisabled}
          className="text-xs px-2 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 disabled:cursor-not-allowed"
          title={isDisabled ? '请先选择项目' : '新建会话'}
        >
          + 新建
        </button>
      </div>

      {/* Thread List */}
      <div className="flex-1 overflow-auto p-2">
        {!currentProject && (
          <div className="p-4 text-center text-sm text-gray-500">
            请先在左侧选择项目
          </div>
        )}
        {currentProject && threads.length === 0 && (
          <div className="p-4 text-center text-sm text-gray-500">
            <div className="mb-2">该项目暂无会话</div>
            <button
              onClick={handleCreate}
              className="text-xs px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white"
            >
              创建第一个会话
            </button>
          </div>
        )}
        {currentProject && threads.length > 0 && (
          <div className="space-y-1">
            {threads.map((thread) => (
              <ThreadItem
                key={thread.id}
                thread={thread}
                isActive={thread.id === currentThreadId}
                onSelect={() => selectThread(thread.id)}
                onDelete={() => handleDelete(thread.id)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}