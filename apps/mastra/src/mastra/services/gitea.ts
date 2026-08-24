// apps/mastra/src/mastra/services/gitea.ts
import { exec } from 'child_process';
import { promisify } from 'util';
import { readFile, writeFile } from 'fs/promises';
import { join } from 'path';

const execAsync = promisify(exec);

// 沙盒容器配置
const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";
const workDir = "/workspace/projects";

// 项目配置文件的容器内路径
const PROJECT_CONFIG_FILE = "/tmp/current_project";

const dockerCommand = process.platform === "win32"
  ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
  : "docker";

const dockerEnv = process.platform === "win32"
  ? { ...process.env, MSYS_NO_PATHCONV: "1" }
  : process.env;

async function execInSandbox(command: string): Promise<string> {
  // Windows: docker 路径包含空格，需要引号
  const dockerCmd = process.platform === "win32" ? `"${dockerCommand}"` : dockerCommand;
  const { stdout, stderr } = await execAsync(
    `${dockerCmd} exec ${SANDBOX_CONTAINER} ${command}`,
    { env: dockerEnv }
  );
  if (stderr) {
    console.log(`[GiteaService] stderr: ${stderr}`);
  }
  return stdout;
}

const GITEA_API_URL = process.env.GITEA_API_URL || 'http://localhost:3000/api/v1';
const GITEA_API_TOKEN = process.env.GITEA_API_TOKEN || '';

export interface GiteaConfig {
  apiUrl: string;
  token: string;
}

export interface GiteaRepo {
  id: number;
  name: string;
  full_name: string;
  clone_url: string;
  html_url: string;
  owner: {
    login: string;
  };
}

export interface CreateRepoOptions {
  name: string;
  description?: string;
  private?: boolean;
  auto_init?: boolean;
  default_branch?: string;
}

export interface ProjectInfo {
  owner: string;
  repo: string;
  path: string;
}

class GiteaService {
  private token: string | null = null;
  private apiUrl: string;

  constructor() {
    this.apiUrl = GITEA_API_URL;
    if (GITEA_API_TOKEN) {
      this.token = GITEA_API_TOKEN;
      console.log('[GiteaService] Initialized with GITEA_API_TOKEN from environment');
    }
  }

  setConfig(config: GiteaConfig) {
    this.token = config.token;
    this.apiUrl = config.apiUrl;
  }

  getConfig(): GiteaConfig | null {
    return this.token ? { apiUrl: this.apiUrl, token: this.token } : null;
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    if (!this.token) {
      throw new Error('Gitea API Token not configured');
    }

    const url = `${this.apiUrl}${path}`;
    const response = await fetch(url, {
      ...options,
      headers: {
        'Authorization': `token ${this.token}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      throw new Error(`Gitea API error: ${response.status} ${response.statusText}`);
    }

    return response.json();
  }

  /**
   * 列出当前用户的所有仓库
   */
  async listRepos(): Promise<GiteaRepo[]> {
    return this.request<GiteaRepo[]>('/user/repos');
  }

  /**
   * 创建仓库
   */
  async createRepo(options: CreateRepoOptions): Promise<GiteaRepo> {
    return this.request<GiteaRepo>('/user/repos', {
      method: 'POST',
      body: JSON.stringify({
        name: options.name,
        description: options.description || '',
        private: options.private ?? false,
        auto_init: options.auto_init ?? true,
        default_branch: options.default_branch,
      }),
    });
  }

  /**
   * 删除仓库
   */
  async deleteRepo(owner: string, repo: string): Promise<void> {
    if (!this.validateRepoName(owner) || !this.validateRepoName(repo)) {
      throw new Error('Invalid owner or repo name');
    }
    await this.request(`/repos/${owner}/${repo}`, { method: 'DELETE' });
  }

  /**
   * 获取仓库详情
   */
  async getRepo(owner: string, repo: string): Promise<GiteaRepo> {
    if (!this.validateRepoName(owner) || !this.validateRepoName(repo)) {
      throw new Error('Invalid owner or repo name');
    }
    return this.request<GiteaRepo>(`/repos/${owner}/${repo}`);
  }

  /**
   * 获取当前项目路径
   */
  async getCurrentProject(): Promise<ProjectInfo | null> {
    try {
      const content = await execInSandbox(`cat ${PROJECT_CONFIG_FILE}`);
      console.log('[GiteaService] getCurrentProject content:', JSON.stringify(content));
      const trimmed = content.trim();
      if (!trimmed) return null;

      const [owner, repo] = trimmed.split('/');
      if (!owner || !repo) return null;

      return {
        owner,
        repo,
        path: `${workDir}/${owner}/${repo}`,
      };
    } catch (error) {
      console.log('[GiteaService] getCurrentProject error:', error);
      return null;
    }
  }

  /**
   * 保存当前项目路径
   */
  async setCurrentProject(owner: string, repo: string): Promise<void> {
    const configPath = PROJECT_CONFIG_FILE;
    // 使用 printf 避免引号问题
    await execInSandbox(`sh -c "printf '%s' '${owner}/${repo}' > ${configPath}"`);
    console.log(`[GiteaService] Saved current project: ${owner}/${repo}`);
  }

  /**
   * 获取项目完整路径
   */
  getProjectPath(owner: string, repo: string): string {
    return `${workDir}/${owner}/${repo}`;
  }

  /**
   * 确保项目本地存在，如不存在则克隆
   */
  async ensureProjectLocal(owner: string, repo: string): Promise<boolean> {
    if (!this.validateRepoName(owner) || !this.validateRepoName(repo)) {
      throw new Error('Invalid owner or repo name');
    }

    const targetDir = `${workDir}/${owner}/${repo}`;

    try {
      const result = await execInSandbox(`test -d ${targetDir}/.git && echo "exists"`);
      if (result.includes('exists')) {
        console.log(`[GiteaService] Project already exists: ${targetDir}`);
        return false;
      }
    } catch {
      // 目录不存在，需要克隆
    }

    const repoInfo = await this.getRepo(owner, repo);
    const cloneUrlWithToken = this.token
      ? repoInfo.clone_url.replace(/^(\w+:\/\/)/, `$1${this.token}@`)
      : repoInfo.clone_url;

    try {
      const parentDir = targetDir.substring(0, targetDir.lastIndexOf('/'));
      const shellCmd = `mkdir -p ${parentDir} && git clone ${cloneUrlWithToken} ${targetDir}`;
      await execInSandbox(`sh -c ${JSON.stringify(shellCmd)}`);
      console.log(`[GiteaService] Cloned repo to: ${targetDir}`);
      return true;
    } catch (error) {
      throw new Error(`Failed to clone repo: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 切换项目
   * 1. 确保项目本地存在
   * 2. 更新配置文件
   */
  async switchProject(owner: string, repo: string): Promise<void> {
    if (!this.validateRepoName(owner) || !this.validateRepoName(repo)) {
      throw new Error('Invalid owner or repo name');
    }

    // 确保项目本地存在
    await this.ensureProjectLocal(owner, repo);

    // 保存当前项目配置
    await this.setCurrentProject(owner, repo);

    console.log(`[GiteaService] Switched project to: ${owner}/${repo}`);
  }

  /**
   * 验证仓库名是否符合规范
   */
  validateRepoName(name: string): boolean {
    return /^[a-zA-Z0-9_-]+$/.test(name);
  }
}

export const giteaService = new GiteaService();
