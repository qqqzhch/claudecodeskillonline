// apps/ui/app/api/claude-config/read/route.ts
import { NextRequest } from "next/server";
import fs from "fs";
import path from "path";

const DOCKER_COMMAND = process.platform === "win32"
  ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
  : "docker";

const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";

// 不支持预览的文件扩展名
const UNSUPPORTED_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "bmp",
  "mp4", "webm", "mkv", "avi", "mov", "wmv", "flv",
  "mp3", "wav", "flac", "aac", "ogg", "m4a",
  "pdf",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods",
  "zip", "tar", "gz", "rar", "7z", "bz2", "xz",
  "exe", "dll", "so", "dylib", "app", "dmg",
  "db", "sqlite", "mdb", "sql",
  "ttf", "otf", "woff", "woff2", "eot",
  "bin", "dat", "pak",
]);

function getFileType(fullPath: string): { fileType: "text" | "binary"; canPreview: boolean } {
  const ext = fullPath.split(".").pop()?.toLowerCase() || "";
  const canPreview = !UNSUPPORTED_EXTENSIONS.has(ext);
  return { fileType: canPreview ? "text" : "binary", canPreview };
}

function execPromise(command: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    require("child_process").exec(command, (error: Error | null, stdout: string, stderr: string) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });
}

/** 根据平台用正确的引号包裹参数（Win: 双引号, POSIX: 单引号） */
function quoteArg(arg: string): string {
  return process.platform === "win32" ? `"${arg}"` : `'${arg}'`;
}

function buildDockerCmd(cmd: string): string {
  return process.platform === "win32"
    ? `"${DOCKER_COMMAND}" exec ${SANDBOX_CONTAINER} ${cmd}`
    : `${DOCKER_COMMAND} exec ${SANDBOX_CONTAINER} ${cmd}`;
}

/**
 * 将 Docker 容器内的路径转换为宿主机路径
 */
function containerPathToHost(containerPath: string): string {
  const winMatch = containerPath.match(/^\/mnt\/host\/([a-zA-Z])\/(.+)$/);
  if (winMatch) {
    return `${winMatch[1].toUpperCase()}:\\${winMatch[2].replace(/\//g, "\\")}`;
  }
  if (containerPath.startsWith("/mnt/host/")) {
    return containerPath.replace(/^\/mnt\/host/, "");
  }
  return containerPath;
}

/** 在容器内执行 readlink 获取 symlink 目标 */
async function readLinkInContainer(filePath: string): Promise<string> {
  const cmd = process.platform === "win32"
    ? `"${DOCKER_COMMAND}" exec ${SANDBOX_CONTAINER} readlink "${filePath}"`
    : `${DOCKER_COMMAND} exec ${SANDBOX_CONTAINER} readlink '${filePath}'`;

  const { stdout } = await execPromise(cmd);
  return stdout.trim();
}

/**
 * 将容器路径通过 symlink 映射解析为宿主机路径
 *
 * 例如: /home/node/.claude/skills/xxx/SKILL.md
 *        → 发现 skills/xxx 是 symlink → /mnt/host/c/.../xxx
 *        → C:\Users\...\.agents\skills\xxx\SKILL.md
 */
async function resolveToHostPath(containerPath: string): Promise<string | null> {
  // 从最深层开始，逐层向上检查是否为 symlink
  const segments = containerPath.split("/").filter(Boolean);
  for (let i = segments.length; i > 0; i--) {
    const checkPath = "/" + segments.slice(0, i).join("/");
    try {
      const target = await readLinkInContainer(checkPath);
      if (!target) continue;

      const hostBase = containerPathToHost(target);
      const rest = segments.slice(i).join(path.sep);
      const hostFullPath = rest ? path.join(hostBase, rest) : hostBase;

      if (fs.existsSync(hostFullPath)) {
        return hostFullPath;
      }
    } catch {
      // 不是 symlink 或读取失败，继续向上
    }
  }
  return null;
}

async function resolvePath(fullPath: string): Promise<{
  kind: "file" | "directory" | "missing";
  resolvedPath: string;
}> {
  // 先尝试容器内 stat
  try {
    const statCmd = buildDockerCmd(`stat -c%F ${quoteArg(fullPath)}`);
    const { stdout } = await execPromise(statCmd);
    const type = stdout.trim();

    if (type === "symbolic link") {
      // symlink → 解析目标
      const linkCmd = buildDockerCmd(`readlink -f ${quoteArg(fullPath)}`);
      const { stdout: linkOut } = await execPromise(linkCmd);
      const resolvedPath = linkOut.trim();
      if (!resolvedPath) return { kind: "missing", resolvedPath: fullPath };

      const targetStatCmd = buildDockerCmd(`stat -c%F ${quoteArg(resolvedPath)}`);
      const { stdout: targetOut } = await execPromise(targetStatCmd);
      const targetType = targetOut.trim();

      if (targetType === "directory") return { kind: "directory", resolvedPath };
      if (targetType.startsWith("regular")) return { kind: "file", resolvedPath };
      return { kind: "missing", resolvedPath: fullPath };
    }

    if (type === "directory") return { kind: "directory", resolvedPath: fullPath };
    if (type.startsWith("regular")) return { kind: "file", resolvedPath: fullPath };
    return { kind: "missing", resolvedPath: fullPath };
  } catch {
    // 容器内 stat 失败 → 尝试通过 host symlink 解析
    const hostPath = await resolveToHostPath(fullPath);
    if (hostPath) {
      try {
        const stats = fs.statSync(hostPath);
        if (stats.isDirectory()) return { kind: "directory", resolvedPath: hostPath };
        return { kind: "file", resolvedPath: hostPath };
      } catch {
        return { kind: "missing", resolvedPath: fullPath };
      }
    }
    return { kind: "missing", resolvedPath: fullPath };
  }
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const filePath = searchParams.get("path");

  if (!filePath) {
    return Response.json({ error: "path is required" }, { status: 400 });
  }

  try {
    // 防止路径遍历攻击
    const safePath = filePath.replace(/\.\./g, "");
    const fullPath = safePath.replace(/\/+/g, "/");

    // 先解析路径，处理 symlink 指向目录的情况
    const { kind, resolvedPath } = await resolvePath(fullPath);

    if (kind === "missing") {
      return Response.json(
        { error: `File not found: ${fullPath}` },
        { status: 404 }
      );
    }

    if (kind === "directory") {
      return Response.json({
        content: "",
        truncated: false,
        fileType: "binary" as const,
        canPreview: false,
        name: safePath.split("/").pop() || "",
        size: 0,
        isSymlinkToDirectory: true,
      });
    }

    // ---- 以下处理常规文件 ----
    const { fileType, canPreview } = getFileType(fullPath);

    if (!canPreview) {
      // 非文本文件：只返回元数据
      let fileSize = 0;

      if (resolvedPath.includes(":\\")) {
        // 宿主机路径
        try {
          const stats = fs.statSync(resolvedPath);
          fileSize = stats.size;
        } catch {
          fileSize = 0;
        }
      } else {
        // 容器路径
        const sizeCmd = buildDockerCmd(`stat -c%s ${quoteArg(resolvedPath)}`);
        try {
          const { stdout: sizeStdout } = await execPromise(sizeCmd);
          fileSize = parseInt(sizeStdout.trim()) || 0;
        } catch {
          fileSize = 0;
        }
      }

      return Response.json({
        content: "",
        truncated: false,
        fileType,
        canPreview: false,
        name: safePath.split("/").pop() || "",
        size: fileSize,
      });
    }

    // 文本文件：读取内容
    const isHostPath = resolvedPath.includes(":\\");
    const lineLimit = 100;
    let content: string;
    let truncated = false;

    if (isHostPath) {
      // 从宿主机读取
      const lines: string[] = [];
      const fileStream = fs.createReadStream(resolvedPath, { encoding: "utf-8", highWaterMark: 65536 });
      let lineCount = 0;

      for await (const chunk of fileStream) {
        const chunkLines = chunk.split("\n");
        for (const cl of chunkLines) {
          if (lineCount >= lineLimit) {
            truncated = true;
            break;
          }
          lines.push(cl);
          lineCount++;
        }
        if (truncated) break;
      }

      content = lines.join("\n");
    } else {
      // 从容器读取
      const readCmd = buildDockerCmd(`head -n ${lineLimit} ${quoteArg(resolvedPath)}`);
      const { stdout, stderr } = await execPromise(readCmd);

      if (stderr && stderr.trim()) {
        return Response.json({ error: stderr }, { status: 400 });
      }

      content = stdout;
      const lineCount = (content.match(/\n/g) || []).length;
      truncated = lineCount >= lineLimit;
    }

    return Response.json({
      content,
      truncated,
      fileType,
      canPreview: true,
      name: safePath.split("/").pop() || "",
      size: content.length,
    });
  } catch (error: any) {
    console.error("[claude-config-read] error:", error?.message);
    return Response.json(
      { error: error?.message || "Failed to read file" },
      { status: 500 }
    );
  }
}
