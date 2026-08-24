# Sandbox Container

沙盒容器，用于隔离运行 Claude Code Agent。

## 构建镜像

```bash
docker build -f docker/sandbox/Dockerfile -t claude-sandbox-sandbox ./docker/sandbox
```

## 用途

参考 `apps/mastra/src/mastra/agents/claude-code-agent.ts`：

- AcpAgent 通过 `docker exec` 在容器内以 stdio 模式启动 Claude Code
- 容器名默认取环境变量 `SANDBOX_CONTAINER_NAME`，回退为 `claude-sandbox-sandbox`
- 容器的 ACP 入口：`/app/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js`
- 工作目录映射至容器内的 `/workspace/projects`
