FROM node:22-slim
WORKDIR /app

# ============================================================
# [diagnostic] Print build context info
# ============================================================
RUN echo "[Dockerfile] Building claude-sandbox-sandbox from $(pwd)" && \
    echo "[Dockerfile] WORKDIR = /app" && \
    echo "[Dockerfile] Entrypoint = /entrypoint.sh"

# Install system dependencies (git for cloning repos)
RUN apt-get update -qq && apt-get install -y -qq git 2>&1 && \
    echo "[Dockerfile] Git installed: $(git --version)" && \
    rm -rf /var/lib/apt/lists/*

# Set npm registry to Taobao mirror
RUN npm config set registry https://registry.npmmirror.com

# Install Claude Agent SDK (automatically includes Claude binary for Linux)
RUN npm install @agentclientprotocol/claude-agent-acp

# Copy startup script with diagnostic check
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh && \
    echo "[Dockerfile] Verified /entrypoint.sh:" && \
    ls -la /entrypoint.sh

USER node
RUN echo "[Dockerfile] Image build complete. Container will start /entrypoint.sh on launch."
ENTRYPOINT ["/entrypoint.sh"]
