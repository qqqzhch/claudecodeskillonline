import { NextRequest } from "next/server";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";
const PROJECTS_PATH = "/workspace/projects";

// 不支持预览的文件扩展名
const UNSUPPORTED_EXTENSIONS = new Set([
  // 图片
  "png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "bmp",
  // 视频
  "mp4", "webm", "mkv", "avi", "mov", "wmv", "flv",
  // 音频
  "mp3", "wav", "flac", "aac", "ogg", "m4a",
  // PDF
  "pdf",
  // Office
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods",
  // 压缩
  "zip", "tar", "gz", "rar", "7z", "bz2", "xz",
  // 可执行
  "exe", "dll", "so", "dylib", "app", "dmg",
  // 数据库
  "db", "sqlite", "mdb", "sql",
  // 字体
  "ttf", "otf", "woff", "woff2", "eot",
  // 其他二进制
  "bin", "dat", "pak",
]);

function getFileType(path: string): { fileType: "text" | "binary"; canPreview: boolean } {
  const ext = path.split(".").pop()?.toLowerCase() || "";
  const canPreview = !UNSUPPORTED_EXTENSIONS.has(ext);
  return { fileType: canPreview ? "text" : "binary", canPreview };
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const filePath = searchParams.get("path");

  if (!filePath) {
    return Response.json({ error: "path is required" }, { status: 400 });
  }

  try {
    const safePath = filePath.replace(/\.\./g, "").replace(/^\//, "");
    const fullPath = `${PROJECTS_PATH}/${safePath}`.replace(/\/+/g, "/");

    // 获取文件扩展名判断类型
    const { fileType, canPreview } = getFileType(fullPath);

    if (!canPreview) {
      // 非文本文件：返回元数据，不读取内容
      // 获取实际文件大小
      let fileSize = 0;
      const sizeCmd = process.platform === "win32"
        ? `docker exec ${SANDBOX_CONTAINER} stat -c%s "${fullPath}"`
        : `docker exec ${SANDBOX_CONTAINER} stat -c%s '${fullPath}'`;
      try {
        const { stdout: sizeStdout } = await execAsync(sizeCmd, {
          env: { ...process.env, MSYS_NO_PATHCONV: "1" },
        });
        fileSize = parseInt(sizeStdout.trim()) || 0;
      } catch {
        fileSize = 0;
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

    // 文本文件：限制100行
    const lineLimit = 100;
    const cmd = process.platform === "win32"
      ? `docker exec ${SANDBOX_CONTAINER} head -n ${lineLimit} "${fullPath}"`
      : `docker exec ${SANDBOX_CONTAINER} head -n ${lineLimit} '${fullPath}'`;

    const { stdout, stderr } = await execAsync(cmd, {
      env: { ...process.env, MSYS_NO_PATHCONV: "1" },
    });

    if (stderr && stderr.trim()) {
      return Response.json({ error: stderr }, { status: 400 });
    }

    // 判断是否截断（通过统计换行符数量）
    const lineCount = (stdout.match(/\n/g) || []).length;
    const truncated = lineCount >= 100;

    return Response.json({
      content: stdout,
      truncated,
      fileType,
      canPreview: true,
      name: safePath.split("/").pop() || "",
      size: stdout.length,
    });
  } catch (error: any) {
    console.error("[file-read] error:", error?.message);
    return Response.json(
      { error: error?.message || "Failed to read file" },
      { status: 500 }
    );
  }
}
