// apps/ui/components/file-explorer/index.tsx
"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useProjectManager } from "@/hooks/useProjectManager";
import { PROJECT_FILES_CHANGED } from "@/lib/events";
import { TreeNode } from "./TreeNode";
import type { FileEntry, TreeNode as TreeNodeType } from "./types";
import { Dialog, DialogContent, DialogTitle, DialogClose } from "@/components/ui/dialog";

const formatSize = (bytes: number) => {
  if (bytes === 0) return "";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
};

interface PreviewResponse {
  content: string;
  truncated: boolean;
  fileType: "text" | "binary";
  canPreview: boolean;
  name: string;
  size: number;
}

export function FileExplorer() {
  const { currentProject } = useProjectManager();
  const [tree, setTree] = useState<TreeNodeType[]>([]);
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(new Set());
  const currentPathRef = useRef("");
  const expandedPathsRef = useRef<Set<string>>(new Set());

  // 加载单个目录内容，返回 TreeNode[]
  const loadDirectory = useCallback(async (path: string): Promise<TreeNodeType[]> => {
    const res = await fetch(`/api/files?path=${encodeURIComponent(path)}`);
    if (!res.ok) throw new Error("Failed to load files");
    const data = await res.json();
    return (data.files as FileEntry[]).map((f: FileEntry) => ({
      entry: f,
      children: [],
      loaded: false,
    }));
  }, []);

  // 初始化加载项目根目录
  const initTree = useCallback(async () => {
    if (!currentProject) return;
    const projectPath = `${currentProject.owner}/${currentProject.name}`;
    currentPathRef.current = projectPath;
    setLoading(true);
    try {
      const children = await loadDirectory(projectPath);
      setTree(children);
      // 默认展开根目录
      const rootExpanded = new Set([projectPath]);
      setExpandedPaths(rootExpanded);
      expandedPathsRef.current = rootExpanded;
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [currentProject, loadDirectory]);

  // 监听文件变化事件 + 可见性变化
  useEffect(() => {
    if (!currentProject) {
      setTree([]);
      setExpandedPaths(new Set());
      expandedPathsRef.current = new Set();
      currentPathRef.current = "";
      return;
    }

    const onFilesChanged = () => {
      initTree();
    };
    window.addEventListener(PROJECT_FILES_CHANGED, onFilesChanged);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && currentPathRef.current) {
        // 刷新当前展开的路径
        const refreshPaths = Array.from(expandedPathsRef.current);
        refreshPaths.forEach(async (path) => {
          try {
            const children = await loadDirectory(path);
            setTree((prev) => updateNodeChildren(prev, path, children));
          } catch {
            // ignore
          }
        });
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    initTree();

    return () => {
      window.removeEventListener(PROJECT_FILES_CHANGED, onFilesChanged);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [currentProject, loadDirectory, initTree]);

  // 递归更新节点的 children
  const updateNodeChildren = (
    nodes: TreeNodeType[],
    targetPath: string,
    children: TreeNodeType[]
  ): TreeNodeType[] => {
    return nodes.map((node) => {
      if (node.entry.path === targetPath) {
        return { ...node, children, loaded: true };
      }
      if (node.children.length > 0) {
        return { ...node, children: updateNodeChildren(node.children, targetPath, children) };
      }
      return node;
    });
  };

  // 展开/折叠处理
  const handleToggle = useCallback(
    async (path: string, node: TreeNodeType) => {
      if (expandedPathsRef.current.has(path)) {
        // 折叠
        const next = new Set(expandedPathsRef.current);
        next.delete(path);
        expandedPathsRef.current = next;
        setExpandedPaths(next);
      } else {
        // 展开
        if (!node.loaded) {
          setLoadingPaths((prev) => new Set(prev).add(path));
          try {
            const children = await loadDirectory(path);
            setTree((prev) => updateNodeChildren(prev, path, children));
          } catch (err) {
            console.error("Failed to load directory:", err);
          } finally {
            setLoadingPaths((prev) => {
              const next = new Set(prev);
              next.delete(path);
              return next;
            });
          }
        }
        const next = new Set(expandedPathsRef.current);
        next.add(path);
        expandedPathsRef.current = next;
        setExpandedPaths(next);
      }
    },
    [loadDirectory]
  );

  // 选择文件
  const handleSelectFile = useCallback(async (node: TreeNodeType) => {
    if (node.entry.type === "directory") {
      return; // 目录不选中
    }
    setSelectedFile(node.entry.path);
    try {
      const res = await fetch(`/api/files/read?path=${encodeURIComponent(node.entry.path)}`);
      if (!res.ok) throw new Error("Failed to read file");
      const data: PreviewResponse = await res.json();

      if (!data.canPreview) {
        setFileContent(null); // 表示非文本文件
      } else {
        setFileContent(data.content);
      }
    } catch (err) {
      setFileContent(err instanceof Error ? err.message : "Failed to load");
    }
  }, []);

  // 刷新按钮
  const handleRefresh = () => {
    initTree();
  };

  return (
    <div className="flex h-full flex-col border-l bg-gray-900 border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-3 py-2 bg-gray-800 border-gray-700">
        <span className="text-sm font-semibold text-gray-200">📁 文件</span>
        <div className="flex items-center gap-2">
          {loading && <span className="text-xs text-blue-400 animate-pulse">加载中</span>}
          <button
            onClick={handleRefresh}
            className="text-xs text-gray-400 hover:text-gray-200"
            title="刷新"
          >
            ↻
          </button>
        </div>
      </div>

      {/* Error */}
      {error && <div className="p-2 text-xs text-red-400 bg-red-900/30">{error}</div>}

      {/* Tree */}
      <div className="flex-1 overflow-auto p-1">
        {!currentProject && (
          <div className="p-4 text-center text-sm text-gray-500">
            请先在左侧选择项目
          </div>
        )}
        {currentProject && tree.length === 0 && !loading && !error && (
          <div className="p-4 text-center text-sm text-gray-500">空目录</div>
        )}
        <div className="space-y-0.5">
          {tree.map((node) => (
            <TreeNode
              key={node.entry.path}
              node={node}
              depth={0}
              expandedPaths={expandedPaths}
              selectedFile={selectedFile}
              onToggle={handleToggle}
              onSelectFile={handleSelectFile}
            />
          ))}
        </div>
      </div>

      {/* File Preview Dialog */}
      <Dialog
        open={selectedFile !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedFile(null);
            setFileContent(null);
          }
        }}
      >
        <DialogContent
          className="sm:max-w-3xl max-h-[85vh] flex flex-col bg-gray-900 border-gray-700 text-gray-200"
          showCloseButton={false}
        >
          {/* Title bar */}
          <div className="flex items-center justify-between shrink-0">
            <DialogTitle className="text-sm font-medium truncate text-gray-200">
              {selectedFile ?? ""}
            </DialogTitle>
            <DialogClose className="text-gray-400 hover:text-gray-200 transition-colors shrink-0">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </DialogClose>
          </div>

          {/* Preview content */}
          <div className="flex-1 overflow-auto rounded border border-gray-700 bg-gray-950 min-h-0">
            {fileContent === null ? (
              <div className="h-48 flex items-center justify-center text-gray-500">
                <div className="text-center">
                  <div className="text-2xl mb-2">⛔</div>
                  <div className="text-sm">不支持预览</div>
                </div>
              </div>
            ) : (
              <pre className="p-4 text-xs whitespace-pre-wrap text-green-400 font-mono leading-relaxed">
                {fileContent}
              </pre>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
