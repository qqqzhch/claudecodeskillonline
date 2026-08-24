// apps/ui/app/api/claude-config/route.ts
import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const DOCKER_COMMAND = process.platform === "win32"
  ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
  : "docker";

const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";

interface ConfigFile {
  name: string;
  type: "file" | "directory" | "symlink";
  size: number;
  modified: string;
  path: string;
}

interface ConfigTreeNode {
  entry: ConfigFile;
  children: ConfigTreeNode[];
  loaded: boolean;
}

function parseLsOutput(output: string, parentPath: string): ConfigFile[] {
  const lines = output.trim().split("\n");
  const files: ConfigFile[] = [];

  for (const line of lines) {
    if (!line || line.startsWith("total")) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 9) continue;

    const typeChar = parts[0][0];

    // Find the name - it ends before "->" for symlinks, or is parts[8] for regular files
    let name: string;
    const arrowIndex = parts.indexOf("->");
    if (arrowIndex !== -1) {
      // Symlink: name is before "->"
      name = parts.slice(8, arrowIndex).join(" ");
    } else {
      // Regular file or directory
      name = parts.slice(8).join(" ");
    }

    if (name === "." || name === "..") continue;

    const filePath = `${parentPath}/${name}`;

    files.push({
      name,
      type: typeChar === "d" ? "directory" : typeChar === "l" ? "symlink" : "file",
      size: typeChar === "d" ? 0 : parseInt(parts[4]) || 0,
      modified: `${parts[5]} ${parts[6]} ${parts[7]}`,
      path: filePath,
    });
  }

  return files;
}

/**
 * 将 Docker 容器内的路径转换为宿主机路径
 *
 * 常见映射：
 *   /mnt/host/c/...  →  C:\... (Docker Desktop Windows)
 *   /mnt/host/...    →  /...    (通用 fallback)
 */
function containerPathToHost(containerPath: string): string {
  // Docker Desktop Windows: /mnt/host/c/xxx → C:\xxx
  const winMatch = containerPath.match(/^\/mnt\/host\/([a-zA-Z])\/(.+)$/);
  if (winMatch) {
    return `${winMatch[1].toUpperCase()}:\\${winMatch[2].replace(/\//g, "\\")}`;
  }
  // Generic Linux: /mnt/host/xxx → /xxx
  if (containerPath.startsWith("/mnt/host/")) {
    return containerPath.replace(/^\/mnt\/host/, "");
  }
  return containerPath;
}

/** 检查 symlink 指向的宿主机路径是否为目录 */
function isSymlinkTargetDirectory(containerTarget: string): boolean {
  try {
    const hostPath = containerPathToHost(containerTarget);
    return fs.statSync(hostPath).isDirectory();
  } catch {
    return false;
  }
}

/** 在容器内执行 readlink 获取 symlink 目标 */
async function readLinkInContainer(filePath: string): Promise<string> {
  const cmd = process.platform === "win32"
    ? `"${DOCKER_COMMAND}" exec ${SANDBOX_CONTAINER} readlink "${filePath}"`
    : `${DOCKER_COMMAND} exec ${SANDBOX_CONTAINER} readlink '${filePath}'`;

  const { stdout } = await execPromise(cmd);
  return stdout.trim();
}

/** 在容器内执行 ls 列出目录 */
async function listContainerDirectory(targetPath: string): Promise<ConfigFile[]> {
  const dockerCmd = process.platform === "win32" ? `"${DOCKER_COMMAND}"` : DOCKER_COMMAND;
  const command = `${dockerCmd} exec ${SANDBOX_CONTAINER} ls -la --group-directories-first ${targetPath}`;
  const { stdout } = await execPromise(command);
  return parseLsOutput(stdout, targetPath);
}

/** 从宿主机读取目录内容（用于容器内 broken symlink 指向的目录） */
function listHostDirectory(hostPath: string, containerBasePath: string): ConfigFile[] {
  const entries = fs.readdirSync(hostPath, { withFileTypes: true });
  const files: ConfigFile[] = [];

  for (const entry of entries) {
    if (entry.name === "." || entry.name === "..") continue;

    let type: ConfigFile["type"];
    let size = 0;

    if (entry.isDirectory()) {
      type = "directory";
    } else if (entry.isSymbolicLink()) {
      type = "symlink";
    } else {
      type = "file";
    }

    try {
      const stats = fs.statSync(path.join(hostPath, entry.name));
      size = type !== "directory" ? stats.size : 0;
    } catch {
      size = 0;
    }

    files.push({
      name: entry.name,
      type,
      size,
      modified: "",
      path: `${containerBasePath}/${entry.name}`,
    });
  }

  return files;
}

/** 对结果中的 symlink 条目，检查宿主机上是否指向目录 */
async function resolveSymlinksInResult(files: ConfigFile[]): Promise<ConfigFile[]> {
  return Promise.all(
    files.map(async (f) => {
      if (f.type !== "symlink") return f;
      try {
        const linkTarget = await readLinkInContainer(f.path);
        if (linkTarget && isSymlinkTargetDirectory(linkTarget)) {
          return { ...f, type: "directory" as const };
        }
      } catch {
        // readlink 失败则保持 symlink 类型
      }
      return f;
    })
  );
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const targetPath = searchParams.get("path") || "/home/node/.claude";

    let files: ConfigFile[];

    // 检查请求路径自身是否为 symlink（特别是容器内 broken 的）
    let linkTarget: string | null = null;
    try {
      linkTarget = await readLinkInContainer(targetPath);
    } catch {
      // readlink 失败 → 不是 symlink，走容器 ls
    }

    if (linkTarget) {
      // 是 symlink → 尝试从宿主机读取
      const hostPath = containerPathToHost(linkTarget);

      if (hostPath && fs.existsSync(hostPath) && fs.statSync(hostPath).isDirectory()) {
        files = listHostDirectory(hostPath, targetPath);
      } else {
        // symlink 指向的不是宿主机目录 → 尝试容器 ls（可能会失败）
        files = await listContainerDirectory(targetPath);
      }
    } else {
      // 不是 symlink，正常走容器 ls
      files = await listContainerDirectory(targetPath);
    }

    // 对结果中的 symlink 条目解析类型
    const resolved = await resolveSymlinksInResult(files);

    const tree: ConfigTreeNode[] = resolved.map((f) => ({
      entry: f,
      children: [],
      loaded: false,
    }));

    return NextResponse.json({ tree });
  } catch (error) {
    console.error("Failed to load .claude config:", error);
    return NextResponse.json({ error: "Failed to load config" }, { status: 500 });
  }
}

function execPromise(command: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    require("child_process").exec(command, (error: Error | null, stdout: string, stderr: string) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });
}
