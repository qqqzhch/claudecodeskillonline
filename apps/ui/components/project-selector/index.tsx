// apps/ui/components/project-selector/index.tsx
"use client";

import React, { useState, useRef, useEffect } from "react";
import { useProjectManager, type Project } from "@/hooks/useProjectManager";
import { useChatStore } from "@/hooks/useChatStore";

export const ProjectSelector: React.FC = () => {
  const {
    projects,
    currentProject,
    isLoading,
    isSwitching,
    loadProjects,
    createProject,
    switchProject,
  } = useProjectManager();

  const { isRunning } = useChatStore();
  const [isOpen, setIsOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectDesc, setNewProjectDesc] = useState("");
  const [error, setError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // 点击外部关闭下拉
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setError(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelect = async (project: Project) => {
    if (isRunning || isSwitching) return;
    setError(null);
    try {
      await switchProject(project);
      setIsOpen(false);
    } catch (err: any) {
      setError(err.message || "切换失败");
    }
  };

  const handleCreate = async () => {
    if (!newProjectName.trim()) return;
    setError(null);
    try {
      await createProject(newProjectName, newProjectDesc);
      setNewProjectName("");
      setNewProjectDesc("");
      setShowCreate(false);
    } catch (err: any) {
      setError(err.message || "创建失败");
    }
  };

  const isDisabled = isRunning || isSwitching;

  return (
    <div className="relative" ref={dropdownRef}>
      {/* 当前项目按钮 - 暗色主题适配 */}
      <button
        onClick={() => {
          if (!isDisabled) {
            setIsOpen(!isOpen);
            setError(null);
          }
        }}
        disabled={isDisabled}
        className={`w-full px-4 py-3 flex items-center gap-3 border-b border-gray-700 transition-all ${
          isDisabled
            ? "bg-gray-800 cursor-not-allowed opacity-60"
            : "hover:bg-gray-700 cursor-pointer"
        } ${currentProject ? "bg-gray-800 border-l-4 border-l-blue-400" : "bg-gray-800/50"}`}
      >
        {/* 项目图标 */}
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold text-sm ${
          currentProject ? "bg-blue-500" : "bg-gray-600"
        }`}>
          {currentProject ? currentProject.name.charAt(0).toUpperCase() : "P"}
        </div>

        <div className="flex-1 min-w-0 text-left">
          {currentProject ? (
            <>
              <div className="font-bold text-base text-white truncate">
                {currentProject.name}
                {isSwitching && (
                  <span className="ml-2 text-xs text-blue-400 font-normal animate-pulse">切换中...</span>
                )}
              </div>
              <div className="text-xs text-gray-400 truncate">{currentProject.fullName}</div>
            </>
          ) : (
            <div className="text-sm text-gray-400 font-medium">请选择项目</div>
          )}
        </div>

        {/* 状态指示器 */}
        {isRunning && (
          <div className="px-2 py-1 bg-orange-500/20 text-orange-400 text-xs rounded-full font-medium border border-orange-500/30">
            对话中
          </div>
        )}

        {/* 展开箭头 */}
        {!isDisabled && (
          <svg
            className={`w-5 h-5 text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        )}
      </button>

      {/* 错误提示 */}
      {error && (
        <div className="px-4 py-2 bg-red-500/10 text-red-400 text-sm border-b border-red-500/30">
          {error}
        </div>
      )}

      {/* 下拉弹窗 - 暗色主题 */}
      {isOpen && (
        <div className="absolute top-full left-0 right-0 z-50 bg-gray-800 border border-gray-700 shadow-2xl rounded-b-lg max-h-96 overflow-y-auto">
          {/* 状态提示 */}
          {isRunning && (
            <div className="px-4 py-3 bg-orange-500/10 text-orange-400 text-xs border-b border-orange-500/30 flex items-center gap-2">
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
              </svg>
              对话中无法切换项目
            </div>
          )}

          {/* 项目列表 */}
          {isLoading ? (
            <div className="px-4 py-6 text-center text-gray-400 text-sm">加载中...</div>
          ) : projects.length === 0 ? (
            <div className="px-4 py-6 text-center text-gray-400 text-sm">暂无项目</div>
          ) : (
            <div className="py-2">
              {projects.map((project) => (
                <button
                  key={project.id}
                  onClick={() => handleSelect(project)}
                  disabled={isDisabled}
                  className={`w-full px-4 py-3 text-left transition-all flex items-center gap-3 ${
                    isDisabled ? "opacity-50 cursor-not-allowed" : "hover:bg-gray-700"
                  } ${
                    currentProject?.id === project.id
                      ? "bg-blue-500/20 border-l-4 border-l-blue-400"
                      : ""
                  }`}
                >
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-xs ${
                    currentProject?.id === project.id ? "bg-blue-500" : "bg-gray-600"
                  }`}>
                    {project.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm text-white truncate">{project.name}</div>
                    <div className="text-xs text-gray-400 truncate">{project.fullName}</div>
                  </div>
                  {currentProject?.id === project.id && (
                    <svg className="w-5 h-5 text-blue-400" fill="currentColor" viewBox="0 0 20 20">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* 新建项目 */}
          {showCreate ? (
            <div className="p-4 border-t border-gray-700 bg-gray-900/50">
              <input
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="项目名称"
                className="w-full px-3 py-2 border border-gray-600 rounded-lg text-sm bg-gray-700 text-white placeholder-gray-400 mb-2 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                autoFocus
              />
              <input
                value={newProjectDesc}
                onChange={(e) => setNewProjectDesc(e.target.value)}
                placeholder="项目描述（可选）"
                className="w-full px-3 py-2 border border-gray-600 rounded-lg text-sm bg-gray-700 text-white placeholder-gray-400 mb-3 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={handleCreate}
                  className="flex-1 px-4 py-2 bg-blue-500 text-white rounded-lg text-sm font-medium hover:bg-blue-600 transition-colors"
                >
                  创建
                </button>
                <button
                  onClick={() => {
                    setShowCreate(false);
                    setNewProjectName("");
                    setNewProjectDesc("");
                  }}
                  className="flex-1 px-4 py-2 bg-gray-600 text-gray-200 rounded-lg text-sm font-medium hover:bg-gray-500 transition-colors"
                >
                  取消
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setShowCreate(true)}
              className="w-full px-4 py-3 text-left text-sm text-blue-400 hover:bg-gray-700 border-t border-gray-700 flex items-center gap-2 font-medium"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              新建项目
            </button>
          )}
        </div>
      )}
    </div>
  );
};
