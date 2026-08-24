// apps/ui/components/project-selector/ProjectItem.tsx
"use client";

import React from "react";
import type { Project } from "@/hooks/useProjectManager";

interface ProjectItemProps {
  project: Project;
  isActive: boolean;
  onSelect: (project: Project) => void;
  onDelete?: (project: Project) => void;
}

export const ProjectItem: React.FC<ProjectItemProps> = ({
  project,
  isActive,
  onSelect,
  onDelete,
}) => {
  return (
    <div
      className={`flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-gray-100 ${
        isActive ? "bg-blue-50 border-l-2 border-blue-500" : ""
      }`}
      onClick={() => onSelect(project)}
    >
      <div className="flex-1 min-w-0">
        <div className="font-medium text-sm truncate">{project.name}</div>
        <div className="text-xs text-gray-500 truncate">{project.fullName}</div>
      </div>
      {onDelete && (
        <button
          className="ml-2 p-1 text-gray-400 hover:text-red-500"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(project);
          }}
          title="删除项目"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
};
