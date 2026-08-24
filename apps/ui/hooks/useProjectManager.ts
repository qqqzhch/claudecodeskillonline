// apps/ui/hooks/useProjectManager.ts
"use client";

import { useState, useEffect, useCallback, useRef } from "react";

export interface Project {
  id: number;
  name: string;
  fullName: string;
  cloneUrl: string;
  path: string;
  owner: string;
}

const BASE_URL = (process.env.NEXT_PUBLIC_MASTRA_BASE_URL || "http://localhost:4111") + "/custom";

// ========== 模块级单例状态 ==========
let globalProjects: Project[] = [];
let globalCurrentProject: Project | null = null;
let globalIsLoading = false;
let globalIsSwitching = false;
const projectsListeners = new Set<(p: Project[]) => void>();
const currentProjectListeners = new Set<(p: Project | null) => void>();
const loadingListeners = new Set<(l: boolean) => void>();
const switchingListeners = new Set<(s: boolean) => void>();

let autoSelected = false; // 仅在初始加载时自动选中
let initialized = false;

function setProjects(p: Project[]) {
  globalProjects = p;
  projectsListeners.forEach((l) => l(p));
}

function setCurrentProject(p: Project | null) {
  globalCurrentProject = p;
  currentProjectListeners.forEach((l) => l(p));
}

function setIsLoading(l: boolean) {
  globalIsLoading = l;
  loadingListeners.forEach((cb) => cb(l));
}

function setIsSwitching(s: boolean) {
  globalIsSwitching = s;
  switchingListeners.forEach((cb) => cb(s));
}

async function switchProjectTo(project: Project) {
  setIsSwitching(true);
  try {
    const res = await fetch(`${BASE_URL}/gitea/repos/${project.owner}/${project.name}/switch`, {
      method: "POST",
    });
    const data = await res.json();
    if (data.success) {
      setCurrentProject(project);
    } else {
      throw new Error(data.error || 'Failed to switch project');
    }
  } finally {
    setIsSwitching(false);
  }
}

async function loadProjectsInternal() {
  setIsLoading(true);
  try {
    const res = await fetch(`${BASE_URL}/gitea/repos`);
    if (!res.ok) {
      console.error("Failed to load projects:", res.status);
      return;
    }
    const data = await res.json();
    const repos = (data.repos || []).map((r: any) => ({
      id: r.id,
      name: r.name,
      fullName: r.full_name,
      cloneUrl: r.clone_url,
      path: `/workspace/projects/${r.owner.login}/${r.name}`,
      owner: r.owner.login,
    }));
    setProjects(repos);

    // 初始加载时自动选中第一个项目
    if (repos.length > 0 && !globalCurrentProject && !autoSelected) {
      autoSelected = true;
      await switchProjectTo(repos[0]);
    }
  } catch (err) {
    console.error("Failed to load projects:", err);
  } finally {
    setIsLoading(false);
  }
}

export function useProjectManager() {
  const [projects, setLocalProjects] = useState<Project[]>(globalProjects);
  const [currentProject, setLocalCurrentProject] = useState<Project | null>(globalCurrentProject);
  const [isLoading, setLocalLoading] = useState(globalIsLoading);
  const [isSwitching, setLocalSwitching] = useState(globalIsSwitching);

  // 订阅全局状态变化
  useEffect(() => {
    const pListener = (p: Project[]) => setLocalProjects(p);
    const cListener = (p: Project | null) => setLocalCurrentProject(p);
    const lListener = (l: boolean) => setLocalLoading(l);
    const sListener = (s: boolean) => setLocalSwitching(s);
    projectsListeners.add(pListener);
    currentProjectListeners.add(cListener);
    loadingListeners.add(lListener);
    switchingListeners.add(sListener);
    return () => {
      projectsListeners.delete(pListener);
      currentProjectListeners.delete(cListener);
      loadingListeners.delete(lListener);
      switchingListeners.delete(sListener);
    };
  }, []);

  // 初始化：只执行一次
  useEffect(() => {
    if (initialized) return;
    initialized = true;
    loadProjectsInternal();
  }, []);

  const loadProjects = useCallback(async () => {
    await loadProjectsInternal();
  }, []);

  const createProject = useCallback(async (
    name: string,
    description?: string,
    isPrivate?: boolean
  ): Promise<Project> => {
    const res = await fetch(`${BASE_URL}/gitea/repos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, description, private: isPrivate }),
    });
    if (!res.ok) throw new Error('Failed to create project');
    const data = await res.json();
    await loadProjectsInternal();
    return {
      id: data.id,
      name: data.name,
      fullName: data.full_name,
      cloneUrl: data.clone_url,
      path: `/workspace/projects/${data.owner.login}/${data.name}`,
      owner: data.owner.login,
    };
  }, []);

  const deleteProject = useCallback(async (owner: string, repo: string) => {
    const res = await fetch(`${BASE_URL}/gitea/repos/${owner}/${repo}`, {
      method: "DELETE",
    });
    if (!res.ok) throw new Error('Failed to delete project');
    await loadProjectsInternal();
    if (globalCurrentProject?.owner === owner && globalCurrentProject?.name === repo) {
      setCurrentProject(null);
    }
  }, []);

  const switchProject = useCallback(async (project: Project) => {
    await switchProjectTo(project);
  }, []);

  return {
    projects,
    currentProject,
    isLoading,
    isSwitching,
    loadProjects,
    createProject,
    deleteProject,
    switchProject,
  };
}