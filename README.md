# Codeagent

Claude Code Agent 平台，基于 Mastra + Next.js 构建。

## 功能特性

- **Agent 编排**：通过 ACP（Agent Client Protocol）集成 Claude Code，将代码编写与修改任务委派给子代理
- **聊天 UI**：基于 assistant-ui 的 Next.js 前端，支持流式输出、推理过程展示、工具调用可视化
- **项目管理**：集成 Gitea，支持仓库创建、删除、克隆与项目切换
- **Docker 沙箱**：Claude Code 在隔离的 Docker 容器中运行，宿主配置只读挂载

## 项目结构

```
codeagent/
├── apps/
│   ├── mastra/              # Mastra 后端
│   └── ui/                  # Next.js 前端
├── docker/
│   └── sandbox/             # Claude Code 沙箱
├── workspace/               # 工作目录
│   └── projects/            # 用户项目代码
└── docs/                    # 技术文档
```

## 本地开发

### 前置条件

- [Node.js 22+](https://nodejs.org/)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- pnpm

### 配置环境变量

```bash
# 复制环境变量模板并填写
cp .env.example .env.local
cp apps/mastra/.env.example apps/mastra/.env.local
cp apps/ui/.env.example apps/ui/.env.local
```

### 启动沙箱（Claude Code Docker 容器）

```bash
# 1. 复制环境变量文件
cp .env.docker.example .env.docker

# 2. 编辑 .env.docker，设置你的路径
# CLAUDE_CONFIG_HOST=C:/Users/你的用户名/.claude
# CLAUDE_WORKSPACE_HOST=你的项目路径/workspace

# 3. 构建并启动沙箱
docker-compose -f docker-compose.sandbox.yml up -d

# 4. 查看日志
docker logs -f claude-sandbox-sandbox

# 5. 进入容器调试
docker exec -it claude-sandbox-sandbox bash

# 6. 停止沙箱
docker-compose -f docker-compose.sandbox.yml down
```

### 常用命令

```bash
# 重新构建镜像（代码变更后）
docker-compose -f docker-compose.sandbox.yml build --no-cache

# 查看容器状态
docker ps | grep claude

# 查看容器内进程
docker top claude-sandbox-sandbox

# 清理并重建
docker-compose -f docker-compose.sandbox.yml down -v
docker-compose -f docker-compose.sandbox.yml up -d
```

### 启动完整开发环境

```bash
# 同时启动 Mastra + UI（本地开发）
pnpm dev

# 或分别启动
pnpm dev:mastra  # 只启动后端
pnpm dev:ui      # 只启动前端
```

## 环境变量说明

| 变量 | 说明 | 位置 |
|------|------|------|
| `CLAUDE_CONFIG_HOST` | Claude Code 宿主配置目录（沙箱挂载） | 根 `.env` |
| `CLAUDE_WORKSPACE_HOST` | 工作目录（沙箱挂载） | 根 `.env` |
| `GITEA_API_URL` | Gitea API 地址 | 根 / `apps/mastra` |
| `GITEA_API_TOKEN` | Gitea API Token（**必填**） | 根 / `apps/mastra` |
| `POSTGRES_PASSWORD` | PostgreSQL 密码 | 根 `.env`（生产） |
| `DATABASE_URL` | 数据库连接串（可选，默认文件数据库） | 根 / `apps/mastra` |
| `DEEPSEEK_API_KEY` | DeepSeek API Key | `apps/mastra` |
| `OPENAI_API_KEY` | OpenAI API Key（可选） | `apps/mastra` |
| `ANTHROPIC_API_KEY` | Anthropic API Key（可选） | `apps/mastra` |
| `MASTRA_BASE_URL` | Mastra 服务地址 | 根 / `apps/ui` |
| `MASTRA_API_URL` | Mastra API 地址 | `apps/ui` |
| `NEXT_PUBLIC_MASTRA_BASE_URL` | 前端访问的 Mastra 地址 | 根 / `apps/ui` |
| `MASTRA_AGENT_ID` | 默认 Agent ID | 根 / `apps/ui` |
| `SANDBOX_CONTAINER_NAME` | 沙箱容器名（默认 `claude-sandbox-sandbox`） | 根 / `apps/mastra` |

## 许可证

[MIT](LICENSE)
