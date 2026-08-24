#!/bin/bash
# ============================================================
# [Claude Sandbox] Entrypoint — diagnostics on startup
# ============================================================
echo "[Claude Sandbox] ====== Container Startup Diagnostics ======"
echo "[Claude Sandbox] Container        : $(hostname)"
echo "[Claude Sandbox] User             : $(whoami)"
echo "[Claude Sandbox] Workdir          : $(pwd)"
echo "[Claude Sandbox] Shell            : $SHELL"
echo "[Claude Sandbox] Node version     : $(node --version 2>/dev/null || echo 'N/A')"

echo "[Claude Sandbox] ----- Entrypoint & Script -----"
echo "[Claude Sandbox] Entrypoint path  : /entrypoint.sh"

# Verify key files exist
for f in /entrypoint.sh /app/package.json; do
  if [ -f "$f" ]; then
    echo "[Claude Sandbox]   OK   $f ($(ls -lh "$f" | awk '{print $5}'))"
  else
    echo "[Claude Sandbox]   MISS $f — file not found inside container!"
  fi
done

# Check expected mount points
echo "[Claude Sandbox] ----- Mount Points -----"
for mp in /mnt/claude-config /home/node/.claude /workspace/projects /mnt/templates; do
  if [ -d "$mp" ]; then
    echo "[Claude Sandbox]   OK   $mp (mounted)"
  else
    echo "[Claude Sandbox]   MISS $mp — volume not mounted!"
  fi
done

CLAUDE_CONFIG_HOST="${CLAUDE_CONFIG_HOST:-/mnt/claude-config}"
echo "[Claude Sandbox] Config source     : $CLAUDE_CONFIG_HOST"

# Copy read-only config on first start (if not already copied)
if [ ! -f "/home/node/.claude/settings.json" ]; then
    echo "[Claude Sandbox] Copying config from ${CLAUDE_CONFIG_HOST}"
    mkdir -p /home/node/.claude

    if [ -d "$CLAUDE_CONFIG_HOST" ]; then
      # Only copy essential files — skip large dirs like plugins/ cache/ telemetry/
      for item in "$CLAUDE_CONFIG_HOST"/*; do
        name="$(basename "$item")"
        case "$name" in
          plugins|cache|telemetry|backups|sessions|shell-snapshots|tasks|file-history|debug|paste-cache|stats-cache.json|.last-cleanup|.update.lock)
            echo "[Claude Sandbox]   skip  $name/ (large / not needed)"
            ;;
          *)
            cp -rP "$item" /home/node/.claude/ 2>/dev/null
            if [ $? -eq 0 ]; then
              echo "[Claude Sandbox]   copy  $name"
            else
              echo "[Claude Sandbox]   FAIL  $name (see above)"
            fi
            ;;
        esac
      done
      echo "[Claude Sandbox] Config copy complete."
    else
      echo "[Claude Sandbox] WARNING: Config source ${CLAUDE_CONFIG_HOST} is empty or missing."
    fi
fi

# If skills directory is empty, copy from default template
if [ ! -d "/home/node/.claude/skills" ] || [ -z "$(ls -A /home/node/.claude/skills 2>/dev/null)" ]; then
    echo "[Claude Sandbox] Skills directory empty — copying from default template"
    mkdir -p /home/node/.claude/skills
    if [ -d "/mnt/templates/default/skills" ] && [ "$(ls -A /mnt/templates/default/skills 2>/dev/null)" ]; then
        cp -rP /mnt/templates/default/skills/* /home/node/.claude/skills/ 2>/dev/null
        echo "[Claude Sandbox] Default skills template applied."
    else
        echo "[Claude Sandbox] No default template found at /mnt/templates/default/skills"
    fi
fi

# Show final .claude directory contents
echo "[Claude Sandbox] ----- Final Home Config -----"
ls -la /home/node/.claude/ 2>/dev/null || echo "  (empty)"

echo "[Claude Sandbox] ====== Startup Complete ======"
echo "[Claude Sandbox] Ready. Use 'docker exec -i claude-sandbox-sandbox node /app/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js --stdio' to start Claude Code."

# Keep container running
exec sleep infinity
