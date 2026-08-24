// apps/ui/components/claude-config-explorer/index.tsx
"use client";

import { useState, useEffect, useCallback } from "react";
import { ChevronRightIcon, FileIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogTitle, DialogClose } from "@/components/ui/dialog";

interface ConfigFile {
  name: string;
  type: "file" | "directory" | "symlink";
  size: number;
  modified: string;
  path: string;
}

interface TreeNode {
  entry: ConfigFile;
  children: TreeNode[];
  loaded: boolean;
}

interface PreviewResponse {
  content: string;
  truncated: boolean;
  fileType: "text" | "binary";
  canPreview: boolean;
  name: string;
  size: number;
  isSymlinkToDirectory?: boolean;
}

/** 只保留 CLAUDE*.md 文件 + skills/ 目录 */
function filterRootNodes(nodes: TreeNode[]): TreeNode[] {
  return nodes.filter((n) => {
    if (n.entry.type === "directory" && n.entry.name === "skills") return true;
    if (n.entry.type === "file" && /^CLAUDE.*\.md$/i.test(n.entry.name)) return true;
    return false;
  });
}

interface TreeNodeCompProps {
  node: TreeNode;
  depth: number;
  expandedPaths: Set<string>;
  selectedFile: string | null;
  onToggle: (path: string, node: TreeNode) => void;
  onSelectFile: (node: TreeNode) => void;
}

const ConfigTreeNode: React.FC<TreeNodeCompProps> = ({
  node,
  depth,
  expandedPaths,
  selectedFile,
  onToggle,
  onSelectFile,
}) => {
  const isExpanded = expandedPaths.has(node.entry.path);
  const isDirectory = node.entry.type === "directory";

  if (!isDirectory) {
    return (
      <button
        className={`w-full text-left text-sm px-2 py-1 rounded flex items-center gap-2 transition-colors ${
          selectedFile === node.entry.path
            ? "bg-blue-600 text-white"
            : "hover:bg-gray-700 text-gray-300"
        }`}
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
        onClick={() => onSelectFile(node)}
      >
        <span className="size-4 shrink-0" />
        <FileIcon className="size-4 shrink-0 text-gray-400" />
        <span className="truncate flex-1">{node.entry.name}</span>
        {node.entry.size > 0 && (
          <span className="text-xs text-gray-500 shrink-0">
            {(node.entry.size / 1024).toFixed(1)}KB
          </span>
        )}
      </button>
    );
  }

  return (
    <Collapsible open={isExpanded} onOpenChange={(open) => onToggle(node.entry.path, node)}>
      <div>
        <CollapsibleTrigger asChild>
          <button
            className="w-full text-left text-sm px-2 py-1 rounded flex items-center gap-1 transition-colors hover:bg-gray-700 text-gray-300"
            style={{ paddingLeft: `${depth * 16 + 8}px` }}
          >
            <ChevronRightIcon
              className={`size-4 shrink-0 transition-transform ${isExpanded ? "rotate-90" : ""}`}
            />
            {isExpanded ? (
              <FolderOpenIcon className="size-4 shrink-0 text-yellow-400" />
            ) : (
              <FolderIcon className="size-4 shrink-0 text-yellow-400" />
            )}
            <span className="truncate flex-1">{node.entry.name}</span>
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {node.children.map((child) => (
            <ConfigTreeNode
              key={child.entry.path}
              node={child}
              depth={depth + 1}
              expandedPaths={expandedPaths}
              selectedFile={selectedFile}
              onToggle={onToggle}
              onSelectFile={onSelectFile}
            />
          ))}
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
};

export function ClaudeConfigExplorer() {
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<string | null>(null);
  const [fileInfo, setFileInfo] = useState<{
    canPreview: boolean;
    truncated: boolean;
    name: string;
    isSymlinkToDirectory?: boolean;
  } | null>(null);

  // 模板切换
  const [templates, setTemplates] = useState<string[]>([]);
  const [currentTemplate, setCurrentTemplate] = useState<string>("default");
  const [switching, setSwitching] = useState(false);

  const loadDirectory = useCallback(async (path: string): Promise<TreeNode[]> => {
    const res = await fetch(`/api/claude-config?path=${encodeURIComponent(path)}`);
    if (!res.ok) throw new Error("Failed to load directory");
    const data = await res.json();
    return data.tree || [];
  }, []);

  const initTree = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/claude-config");
      if (!res.ok) throw new Error("Failed to load config");
      const data = await res.json();
      const filtered = filterRootNodes(data.tree || []);
      setTree(filtered);

      // 默认展开 skills 目录
      if (filtered.some((n) => n.entry.name === "skills")) {
        setExpandedPaths(new Set(["/home/node/.claude/skills"]));
        // 预加载 skills 子目录
        try {
          const skillsChildren = await loadDirectory("/home/node/.claude/skills");
          setTree((prev) =>
            prev.map((n) =>
              n.entry.name === "skills"
                ? { ...n, children: skillsChildren, loaded: true }
                : n,
            ),
          );
        } catch {
          // ignore
        }
      }

      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, [loadDirectory]);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await fetch("/api/skill-templates");
      const data = await res.json();
      if (data.templates) {
        setTemplates(data.templates);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    initTree();
    loadTemplates();
  }, [initTree, loadTemplates]);

  const updateNodeChildren = (
    nodes: TreeNode[],
    targetPath: string,
    children: TreeNode[],
  ): TreeNode[] => {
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

  const handleToggle = useCallback(
    async (path: string, node: TreeNode) => {
      if (expandedPaths.has(path)) {
        setExpandedPaths((prev) => {
          const next = new Set(prev);
          next.delete(path);
          return next;
        });
      } else {
        if (!node.loaded) {
          try {
            const children = await loadDirectory(path);
            setTree((prev) => updateNodeChildren(prev, path, children));
          } catch (err) {
            console.error("Failed to load directory:", err);
          }
        }
        setExpandedPaths((prev) => new Set(prev).add(path));
      }
    },
    [expandedPaths, loadDirectory],
  );

  const handleSwitchTemplate = useCallback(
    async (templateName: string) => {
      setSwitching(true);
      try {
        const res = await fetch("/api/skill-templates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ templateName }),
        });
        const data = await res.json();
        if (data.success) {
          setCurrentTemplate(templateName);
          initTree();
        } else {
          console.error("Switch template failed:", data.error);
        }
      } catch (err) {
        console.error("Switch template error:", err);
      } finally {
        setSwitching(false);
      }
    },
    [initTree],
  );

  const handleSelectFile = useCallback(async (node: TreeNode) => {
    if (node.entry.type === "directory") return;
    setSelectedFile(node.entry.path);
    setFileContent(null);
    setFileInfo(null);

    try {
      const res = await fetch(
        `/api/claude-config/read?path=${encodeURIComponent(node.entry.path)}`,
      );
      if (!res.ok) throw new Error("Failed to read file");
      const data: PreviewResponse = await res.json();

      setFileInfo({
        canPreview: data.canPreview,
        truncated: data.truncated,
        name: data.name,
        isSymlinkToDirectory: data.isSymlinkToDirectory,
      });

      setFileContent(data.canPreview ? data.content : null);
    } catch (err) {
      setFileContent(err instanceof Error ? err.message : "Failed to load");
      setFileInfo({
        canPreview: true,
        truncated: false,
        name: node.entry.name,
      });
    }
  }, []);

  return (
    <div className="flex h-full flex-col border-l bg-gray-900 border-gray-700">
      {/* Header */}
      <div className="flex items-center justify-between border-b px-3 py-2 bg-gray-800 border-gray-700">
        <span className="text-sm font-semibold text-gray-200">⚙️ 配置</span>
        <div className="flex items-center gap-2">
          {loading && <span className="text-xs text-blue-400 animate-pulse">加载中</span>}
          <button
            onClick={initTree}
            className="text-xs text-gray-400 hover:text-gray-200"
            title="刷新"
          >
            ↻
          </button>
        </div>
      </div>

      {/* Template switch */}
      <div className="flex items-center gap-2 border-b px-3 py-1.5 bg-gray-800/50 border-gray-700">
        <span className="text-xs text-gray-400 whitespace-nowrap">模板:</span>
        <select
          value={currentTemplate}
          onChange={(e) => handleSwitchTemplate(e.target.value)}
          disabled={switching || templates.length === 0}
          className="flex-1 text-xs bg-gray-700 text-gray-200 rounded px-1.5 py-1 border border-gray-600 outline-none focus:border-blue-500 disabled:opacity-50"
        >
          {templates.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        {switching && (
          <span className="text-xs text-blue-400 animate-pulse">切换中...</span>
        )}
      </div>

      {/* Error */}
      {error && <div className="p-2 text-xs text-red-400 bg-red-900/30">{error}</div>}

      {/* Tree */}
      <div className="flex-1 overflow-auto p-1">
        {tree.length === 0 && !loading && !error && (
          <div className="p-4 text-center text-sm text-gray-500">无配置文件</div>
        )}
        <div className="space-y-0.5">
          {tree.map((node) => (
            <ConfigTreeNode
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
            setFileInfo(null);
          }
        }}
      >
        <DialogContent
          className="sm:max-w-3xl max-h-[85vh] flex flex-col bg-gray-900 border-gray-700 text-gray-200"
          showCloseButton={false}
        >
          <div className="flex items-center justify-between shrink-0">
            <DialogTitle className="text-sm font-medium truncate text-gray-200">
              {selectedFile ?? ""}
            </DialogTitle>
            <div className="flex items-center gap-2 shrink-0">
              {fileInfo?.truncated && (
                <span className="text-xs text-yellow-400">截断 100 行</span>
              )}
              <DialogClose className="text-gray-400 hover:text-gray-200 transition-colors">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </DialogClose>
            </div>
          </div>
          <div className="flex-1 overflow-auto rounded border border-gray-700 bg-gray-950 min-h-0">
            {fileContent === null && fileInfo?.canPreview === false ? (
              <div className="h-48 flex items-center justify-center text-gray-500">
                <div className="text-center">
                  {fileInfo?.isSymlinkToDirectory ? (
                    <>
                      <div className="text-2xl mb-2">🔗</div>
                      <div className="text-sm">指向目录的软连接</div>
                    </>
                  ) : (
                    <>
                      <div className="text-2xl mb-2">⛔</div>
                      <div className="text-sm">不支持预览</div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <pre className="p-4 text-xs whitespace-pre-wrap text-green-400 font-mono leading-relaxed">
                {fileContent ?? "加载中..."}
              </pre>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
