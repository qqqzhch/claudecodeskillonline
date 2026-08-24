import { NextResponse } from "next/server";

const DOCKER_COMMAND = process.platform === "win32"
  ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
  : "docker";

const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";

interface Skill {
  id: string;
  description: string;
}

function parseFrontmatter(content: string): { name?: string; description?: string } {
  // Normalize CRLF → LF (host files may have Windows line endings)
  const normalized = content.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};

  const frontmatter = match[1];

  // name: always on the same line
  const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);

  // description: supports quoted inline, unquoted inline, and YAML block scalar (|)
  let description: string | undefined;
  const descMatch = frontmatter.match(/^description:\s*(?:\|)?\s*(?:["'](.+?)["'])?\s*$/m);
  if (descMatch?.[1]) {
    // Quoted on same line: description: "text" or description: 'text'
    description = descMatch[1];
  } else if (descMatch && !descMatch[1]) {
    // Block scalar: description is the following indented lines
    const descLines: string[] = [];
    const lines = frontmatter.split("\n");
    const descIndex = lines.findIndex((l) => l.startsWith("description:"));
    if (descIndex !== -1) {
      for (let i = descIndex + 1; i < lines.length; i++) {
        if (lines[i].startsWith("  ") || lines[i].startsWith("\t") || lines[i].trim() === "") {
          descLines.push(lines[i].trim());
        } else {
          break;
        }
      }
    }
    if (descLines.length > 0) {
      description = descLines.join(" ");
    }
  } else {
    // Unquoted on same line: description: text
    const unquoted = frontmatter.match(/^description:\s+(.+)$/m);
    description = unquoted?.[1]?.trim();
  }

  return {
    name: nameMatch?.[1]?.trim(),
    description,
  };
}

function execPromise(command: string): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    require("child_process").exec(command, (error: Error | null, stdout: string, stderr: string) => {
      if (error) reject(error);
      else resolve({ stdout, stderr });
    });
  });
}

/** 根据平台用正确的引号包裹参数 */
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

/**
 * 在容器内执行 readlink 获取 symlink 目标
 */
async function readLinkInContainer(filePath: string): Promise<string> {
  const cmd = process.platform === "win32"
    ? `"${DOCKER_COMMAND}" exec ${SANDBOX_CONTAINER} readlink "${filePath}"`
    : `${DOCKER_COMMAND} exec ${SANDBOX_CONTAINER} readlink '${filePath}'`;

  const { stdout } = await execPromise(cmd);
  return stdout.trim();
}

/**
 * 从宿主机读取 SKILL.md 内容（用于容器内 broken symlink 指向的目录）
 */
function readSkillMdFromHost(hostDir: string): string | null {
  const fs = require("fs");
  const path = require("path");
  const skillPath = path.join(hostDir, "SKILL.md");
  try {
    if (fs.existsSync(skillPath)) {
      return fs.readFileSync(skillPath, "utf-8");
    }
  } catch {
    // ignore
  }
  return null;
}

export async function GET() {
  try {
    const skillsPath = "/home/node/.claude/skills";

    // 1. 列出容器内 skills 目录
    const lsCmd = buildDockerCmd(`ls -1 ${quoteArg(skillsPath)}`);
    let { stdout } = await execPromise(lsCmd);
    const entries = stdout.trim().split("\n").filter(Boolean);

    const skills: Skill[] = [];

    for (const entry of entries) {
      const entryPath = `${skillsPath}/${entry}`;
      const skillMdPath = `${entryPath}/SKILL.md`;

      let content: string | null = null;

      // 检查 entry 是否为 symlink（容器内 broken 的 symlink）
      try {
        const linkTarget = await readLinkInContainer(entryPath);
        if (linkTarget) {
          // 是 symlink → 尝试从宿主机读取 SKILL.md
          const hostPath = containerPathToHost(linkTarget);
          content = readSkillMdFromHost(hostPath);
        }
      } catch {
        // 不是 symlink
      }

      // 如果不是 symlink 或宿主机读取失败，尝试容器内读取
      if (content === null) {
        try {
          const catCmd = buildDockerCmd(`cat ${quoteArg(skillMdPath)}`);
          const result = await execPromise(catCmd);
          content = result.stdout;
        } catch {
          // 无法读取，跳过
          continue;
        }
      }

      if (content === null) continue;

      const { name, description } = parseFrontmatter(content);
      if (name && description) {
        skills.push({ id: name, description });
      }
    }

    return NextResponse.json({
      skills: skills.sort((a, b) => a.id.localeCompare(b.id)),
    });
  } catch (error) {
    console.error("[skills-api] error:", error);
    return NextResponse.json({ error: "Failed to load skills" }, { status: 500 });
  }
}
