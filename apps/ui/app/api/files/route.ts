import { NextRequest } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";
const PROJECTS_PATH = "/workspace/projects";

interface FileEntry {
  name: string;
  type: "file" | "directory" | "symlink";
  size: number;
  modified: string;
  path: string;
}

function parseLsOutput(output: string, basePath: string): FileEntry[] {
  const lines = output.trim().split("\n");
  const files: FileEntry[] = [];

  for (const line of lines) {
    if (!line || line.startsWith("total")) continue;

    const parts = line.split(/\s+/);
    if (parts.length < 8) continue;

    const typeChar = parts[0][0];
    const type: "file" | "directory" | "symlink" =
      typeChar === "d" ? "directory" : typeChar === "l" ? "symlink" : "file";

    const size = parseInt(parts[4], 10) || 0;
    const month = parts[5];
    const day = parts[6];
    const timeOrYear = parts[7];
    const modified = `${month} ${day} ${timeOrYear}`;

    let name = parts.slice(8).join(" ");
    if (type === "symlink") {
      const arrowIndex = name.indexOf(" -> ");
      if (arrowIndex > -1) {
        name = name.substring(0, arrowIndex);
      }
    }

    const path = `${basePath}/${name}`.replace(/\/+/g, "/");
    files.push({ name, type, size, modified, path });
  }

  return files;
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const path = searchParams.get("path") || "";

  try {
    const safePath = path.replace(/\.\./g, "").replace(/^\//, "");
    const fullPath = `${PROJECTS_PATH}/${safePath}`.replace(/\/+/g, "/");

    const cmd =
      process.platform === "win32"
        ? `docker exec ${SANDBOX_CONTAINER} ls -la --group-directories-first "${fullPath}"`
        : `docker exec ${SANDBOX_CONTAINER} ls -la --group-directories-first '${fullPath}'`;

    const { stdout, stderr } = await execAsync(cmd, {
      env: { ...process.env, MSYS_NO_PATHCONV: "1" },
    });

    if (stderr && !stdout) {
      return Response.json({ error: stderr }, { status: 400 });
    }

    const files = parseLsOutput(stdout, `/${safePath}`.replace(/\/+$/, ""));
    const parentPath =
      safePath.includes("/") ? "/" + safePath.split("/").slice(0, -1).join("/") : null;

    return Response.json({
      path: `/${safePath}`.replace(/\/+$/, ""),
      parentPath,
      files,
    });
  } catch (error: any) {
    console.error("[file-browser] error:", error?.message);
    return Response.json(
      { error: error?.message || "Failed to list files" },
      { status: 500 }
    );
  }
}
