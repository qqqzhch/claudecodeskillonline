import path from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { exec } from "child_process";
import { promisify } from "util";
import { AcpAgent } from "@mastra/acp";
import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { LibSQLStore } from "@mastra/libsql";

const require = createRequire(import.meta.url);
const execAsync = promisify(exec);

// Sandboxed mode: Claude Code runs inside Docker container
const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";
const ACP_ENTRY_IN_CONTAINER = "/app/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js";

// 默认工作目录和配置路径
const DEFAULT_WORKDIR = "/workspace/projects";
const PROJECT_CONFIG_FILE = "/tmp/current_project";

const dockerCommand = process.platform === "win32"
  ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
  : "docker";

const dockerEnv = process.platform === "win32" ? { ...process.env, MSYS_NO_PATHCONV: "1" } : process.env;

/**
 * 在沙盒容器内执行命令
 */
async function execInSandbox(command: string): Promise<string> {
  // Windows: docker 路径包含空格，需要引号
  const dockerCmd = process.platform === "win32" ? `"${dockerCommand}"` : dockerCommand;
  const { stdout, stderr } = await execAsync(
    `${dockerCmd} exec ${SANDBOX_CONTAINER} ${command}`,
    { env: dockerEnv }
  );
  if (stderr && !stderr.includes('warning')) {
    console.log(`[ClaudeCodeAgent] stderr: ${stderr}`);
  }
  return stdout;
}

/**
 * 获取当前项目的工作目录
 */
async function getCurrentWorkDir(): Promise<string> {
  try {
    // Windows: 需要用 sh -c 包装命令，避免 /tmp 路径被错误转换
    const cmd = process.platform === "win32"
      ? `sh -c "cat ${PROJECT_CONFIG_FILE} 2>/dev/null"`
      : `cat ${PROJECT_CONFIG_FILE} 2>/dev/null`;
    const content = await execInSandbox(cmd);
    const trimmed = content.trim();
    if (trimmed) {
      const [owner, repo] = trimmed.split('/');
      if (owner && repo) {
        const projectPath = `${DEFAULT_WORKDIR}/${owner}/${repo}`;
        console.log(`[ClaudeCodeAgent] Found current project: ${projectPath}`);
        return projectPath;
      }
    }
  } catch (error) {
    console.log('[ClaudeCodeAgent] No config found, using default:', error);
  }
  return DEFAULT_WORKDIR;
}

// 同步获取工作目录（用于 agent 初始化）
function getSyncWorkDir(): string {
  return (global as any).__CLAUDE_CODE_WORKDIR__ || DEFAULT_WORKDIR;
}

/**
 * 更新 Agent 的工作目录
 */
export async function updateAgentWorkDir(): Promise<string> {
  const workDir = await getCurrentWorkDir();
  (global as any).__CLAUDE_CODE_WORKDIR__ = workDir;
  console.log(`[ClaudeCodeAgent] Updated work dir to: ${workDir}`);
  return workDir;
}

export async function restartClaudeCodeAgent(): Promise<void> {
  // 1. 先更新工作目录配置
  await updateAgentWorkDir();

  // 2. 强制终止容器内的 Claude Code 进程
  try {
    await execAsync(
      `${dockerCommand} exec ${SANDBOX_CONTAINER} pkill -f "claude-agent-acp" || true`,
      { env: dockerEnv }
    );
    console.log('[ClaudeCodeAgent] Terminated existing Claude Code process');
  } catch (error) {
    console.log('[ClaudeCodeAgent] No running process to terminate');
  }

  // 3. 短暂等待进程退出
  await new Promise(resolve => setTimeout(resolve, 500));

  console.log('[ClaudeCodeAgent] Restart complete - new session will use updated project');
}

// Memory storage
const memoryStorage = new LibSQLStore({
  id: "codeagent-memory",
  url: process.env.LIBSQL_URL || "file:./mastra.db",
});

const codeSupervisorMemory = new Memory({
  id: "code-supervisor-memory",
  storage: memoryStorage,
  options: {
    lastMessages: 20,
    generateTitle: true,
    observationalMemory: {
      model: "deepseek/deepseek-v4-flash",
    },
  },
});

// 获取初始工作目录
const initialWorkDir = getSyncWorkDir();

export const claudeCodeAgent = new AcpAgent({
  id: "claude-code-agent",
  name: "Claude Code Agent",
  description: "Claude Code 子代理，负责在工作目录下读写代码文件（沙箱模式）",
  command: dockerCommand,
  args: [
    "exec",
    "-i",
    "-w", initialWorkDir,
    SANDBOX_CONTAINER,
    "node",
    ACP_ENTRY_IN_CONTAINER,
    "--stdio"
  ],
  cwd: process.cwd(),
  env: dockerEnv,
  session: {
    cwd: initialWorkDir,
  },
});

// 动态获取工作目录用于 instructions
function getDynamicWorkDir(): string {
  return (global as any).__CLAUDE_CODE_WORKDIR__ || DEFAULT_WORKDIR;
}

export const codeSupervisor = new Agent({
  id: "code-supervisor",
  name: "Code Supervisor",
  instructions: () => `你是一个代码管理助手。将所有代码编写和修改任务委派给 claude-code-agent 子代理。
    工作目录为: ${getDynamicWorkDir()}
    所有代码操作都在工作目录下完成。`,
  model: {
    providerId: "deepseek",
    modelId: "deepseek-v4-flash",
    apiKey: process.env.DEEPSEEK_API_KEY || "",
  },
  memory: codeSupervisorMemory,
  agents: {
    claudeCodeAgent,
  },
});
