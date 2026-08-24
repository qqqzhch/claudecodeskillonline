// apps/ui/components/file-explorer/TreeNode.tsx
"use client";

import { FC } from "react";
import { ChevronRightIcon, FolderIcon, FileIcon, FolderOpenIcon } from "lucide-react";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import type { TreeNode as TreeNodeType } from "./types";

interface TreeNodeProps {
  node: TreeNodeType;
  depth: number;
  expandedPaths: Set<string>;
  selectedFile: string | null;
  onToggle: (path: string, node: TreeNodeType) => void;
  onSelectFile: (node: TreeNodeType) => void;
}

export const TreeNode: FC<TreeNodeProps> = ({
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
        className={`w-full text-left text-sm px-2 py-1 rounded flex items-center gap-1 transition-colors ${
          selectedFile === node.entry.path
            ? "bg-blue-600 text-white"
            : "hover:bg-gray-700 text-gray-300"
        }`}
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
        onClick={() => onSelectFile(node)}
      >
        <span className="size-4" />
        <FileIcon className="size-4 text-gray-400" />
        <span className="truncate flex-1">{node.entry.name}</span>
      </button>
    );
  }

  return (
    <Collapsible open={isExpanded} onOpenChange={(open) => onToggle(node.entry.path, node)}>
      <div>
        <CollapsibleTrigger asChild>
          <button
            className={`w-full text-left text-sm px-2 py-1 rounded flex items-center gap-1 transition-colors ${
              selectedFile === node.entry.path
                ? "bg-blue-600 text-white"
                : "hover:bg-gray-700 text-gray-300"
            }`}
            style={{ paddingLeft: `${depth * 16 + 8}px` }}
          >
            <ChevronRightIcon
              className={`size-4 transition-transform ${isExpanded ? "rotate-90" : ""}`}
            />
            {isExpanded ? (
              <FolderOpenIcon className="size-4 text-yellow-400" />
            ) : (
              <FolderIcon className="size-4 text-yellow-400" />
            )}
            <span className="truncate flex-1">{node.entry.name}</span>
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          {node.children.map((child) => (
            <TreeNode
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
