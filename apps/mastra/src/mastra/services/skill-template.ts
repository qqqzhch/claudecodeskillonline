// apps/mastra/src/mastra/services/skill-template.ts
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

const SANDBOX_CONTAINER = process.env.SANDBOX_CONTAINER_NAME || "claude-sandbox-sandbox";
const SKILLS_DIR = "/home/node/.claude/skills";
const TEMPLATES_DIR = "/mnt/templates";

const dockerCommand = process.platform === "win32"
  ? "C:/Program Files/Docker/Docker/resources/bin/docker.exe"
  : "docker";

const dockerEnv = process.platform === "win32"
  ? { ...process.env, MSYS_NO_PATHCONV: "1" }
  : process.env;

function shCmd(command: string): string {
  const dockerCmd = process.platform === "win32" ? `"${dockerCommand}"` : dockerCommand;
  return `${dockerCmd} exec ${SANDBOX_CONTAINER} sh -c ${JSON.stringify(command)}`;
}

class SkillTemplateService {
  /**
   * 切换 skill 模板（清空后替换）
   */
  async switchSkillTemplate(name: string): Promise<string[]> {
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(name)) {
      throw new Error(`Invalid template name: "${name}"`);
    }
    const templateDir = `${TEMPLATES_DIR}/${name}`;

    // 1. 验证模板目录存在
    try {
      await execAsync(shCmd(`test -d ${templateDir}/skills`), { env: dockerEnv });
    } catch {
      throw new Error(`Template "${name}" does not exist or missing skills/ directory`);
    }

    // 2. 清空当前 skills
    await execAsync(shCmd(`rm -rf ${SKILLS_DIR}/*`), { env: dockerEnv });

    // 3. 复制模板 skills
    await execAsync(
      shCmd(`cp -rP ${templateDir}/skills/* ${SKILLS_DIR}/`),
      { env: dockerEnv },
    );

    // 4. 如有 settings.json，复制它
    try {
      await execAsync(shCmd(`test -f ${templateDir}/settings.json`), { env: dockerEnv });
      await execAsync(
        shCmd(`cp ${templateDir}/settings.json /home/node/.claude/settings.json`),
        { env: dockerEnv },
      );
    } catch {
      // 没有 settings.json 是可选的，忽略
    }

    // 5. 重启 Claude Code ACP 进程（强制重新加载 skill）
    try {
      await execAsync(shCmd(`pkill -f 'claude-agent-acp' 2>/dev/null`), { env: dockerEnv });
    } catch {
      // ACP 进程可能未运行，忽略
    }

    // 6. 列出新 skills
    const { stdout } = await execAsync(
      shCmd(`ls -1 ${SKILLS_DIR}`),
      { env: dockerEnv },
    );

    return stdout.trim().split("\n").filter(Boolean);
  }

  /**
   * 列出可用模板名称
   */
  async listTemplates(): Promise<string[]> {
    try {
      const { stdout } = await execAsync(
        shCmd(`ls -1 ${TEMPLATES_DIR}`),
        { env: dockerEnv },
      );
      return stdout.trim().split("\n").filter(Boolean);
    } catch {
      return [];
    }
  }
}

export const skillTemplateService = new SkillTemplateService();
