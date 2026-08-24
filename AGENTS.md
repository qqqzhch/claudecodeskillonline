# AGENTS.md

## CRITICAL: Load skills first

按以下优先级加载 skill：
1. **mastra** - 所有 Mastra 相关工作前必须加载
2. **assistant-ui** - UI 相关工作前必须加载

## Rules

### Mastra (apps/mastra)

- Register all agents, tools, workflows, and scorers in `apps/mastra/src/mastra/index.ts`
- Use `pnpm dev:mastra` from **root** to start Mastra dev server
- Use `pnpm build` from **root** to build Mastra

### UI (apps/ui)

- UI 项目使用 Next.js + assistant-ui
- 使用 `pnpm dev:ui` 从 **root** 启动 UI 开发服务器

### 通用

- **根目录** `pnpm dev` 同时启动 UI 和 Mastra
- 根目录 `package.json` 使用 `pnpm --filter` 调度子项目

## Available Skills

- **mastra**: Mastra 框架相关
- **assistant-ui**: Next.js UI 框架相关
- 其他: cloud, copilots, markdown, observability, primitives, react-mcp, runtime, setup, streaming, thread-list, tools, update

## Resources

- [Mastra Documentation](https://mastra.ai/llms.txt)
- [Skills Discovery](https://mastra.ai/.well-known/skills/index.json)
