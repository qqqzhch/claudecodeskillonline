import type { Thread } from '@/hooks/useThreadManager';

interface ThreadItemProps {
  thread: Thread;
  isActive: boolean;
  onSelect: () => void;
  onDelete: () => void;
}

export function ThreadItem({ thread, isActive, onSelect, onDelete }: ThreadItemProps) {
  return (
    <div
      className={`group flex items-center gap-2 px-3 py-2 text-sm cursor-pointer rounded-lg transition-colors ${
        isActive
          ? 'bg-blue-600 text-white'
          : 'hover:bg-gray-700 text-gray-300'
      }`}
    >
      <button
        onClick={onSelect}
        className="flex-1 truncate text-left"
      >
        {thread.title}
      </button>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onDelete();
        }}
        className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-400 transition-opacity"
        title="删除会话"
      >
        ✕
      </button>
    </div>
  );
}
