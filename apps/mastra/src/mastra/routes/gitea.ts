// apps/mastra/src/mastra/routes/gitea.ts
import { registerApiRoute } from '@mastra/core/server';
import { giteaService, type GiteaConfig, type CreateRepoOptions } from '../services/gitea';
import { restartClaudeCodeAgent } from '../agents/claude-code-agent';

// GET /custom/gitea/config
export const giteaConfigGetRoute = registerApiRoute('/custom/gitea/config', {
  method: 'GET',
  handler: async (c) => {
    const config = giteaService.getConfig();
    return c.json(config ? { apiUrl: config.apiUrl } : null);
  },
});

// POST /custom/gitea/config
export const giteaConfigPostRoute = registerApiRoute('/custom/gitea/config', {
  method: 'POST',
  handler: async (c) => {
    const body = await c.req.json();
    const config: GiteaConfig = {
      apiUrl: body.apiUrl || 'http://localhost:3000/api/v1',
      token: body.token,
    };

    if (!config.token) {
      return c.json({ error: 'Token is required' }, 400);
    }

    giteaService.setConfig(config);
    return c.json({ success: true });
  },
});

// GET /custom/gitea/repos
export const giteaReposGetRoute = registerApiRoute('/custom/gitea/repos', {
  method: 'GET',
  handler: async (c) => {
    const repos = await giteaService.listRepos();
    return c.json({ repos });
  },
});

// POST /custom/gitea/repos
export const giteaReposPostRoute = registerApiRoute('/custom/gitea/repos', {
  method: 'POST',
  handler: async (c) => {
    const body = await c.req.json();
    const options: CreateRepoOptions = {
      name: body.name,
      description: body.description,
      private: body.private,
    };

    if (!options.name || !giteaService.validateRepoName(options.name)) {
      return c.json({ error: 'Invalid repo name' }, 400);
    }

    const repo = await giteaService.createRepo(options);
    return c.json(repo);
  },
});

// DELETE /custom/gitea/repos/:owner/:repo
export const giteaDeleteRepoRoute = registerApiRoute('/custom/gitea/repos/:owner/:repo', {
  method: 'DELETE',
  handler: async (c) => {
    const { owner, repo } = c.req.param();

    if (!giteaService.validateRepoName(owner) || !giteaService.validateRepoName(repo)) {
      return c.json({ error: 'Invalid owner or repo name' }, 400);
    }

    await giteaService.deleteRepo(owner, repo);
    return c.json({ success: true });
  },
});

// GET /custom/gitea/current
export const giteaCurrentGetRoute = registerApiRoute('/custom/gitea/current', {
  method: 'GET',
  handler: async (c) => {
    const current = await giteaService.getCurrentProject();
    return c.json(current ? { project: current } : { project: null });
  },
});

// POST /custom/gitea/repos/:owner/:repo/switch
export const giteaSwitchRepoRoute = registerApiRoute('/custom/gitea/repos/:owner/:repo/switch', {
  method: 'POST',
  handler: async (c) => {
    console.log('[Switch] Handler called');
    try {
      const { owner, repo } = c.req.param();
      console.log('[Switch] Params:', owner, repo);

      if (!giteaService.validateRepoName(owner) || !giteaService.validateRepoName(repo)) {
        return c.json({ error: 'Invalid owner or repo name' }, 400);
      }

      // 如果项目本地不存在，先克隆
      const wasCloned = await giteaService.ensureProjectLocal(owner, repo);
      console.log('[Switch] Project ensured, wasCloned:', wasCloned);

      // 切换项目
      await giteaService.switchProject(owner, repo);
      console.log('[Switch] Project switched in giteaService');

      // 重启 Claude Code Agent
      await restartClaudeCodeAgent();
      console.log('[Switch] Agent restarted');

      return c.json({
        success: true,
        message: wasCloned ? 'Project cloned and switched' : 'Project switched'
      });
    } catch (error: any) {
      console.error('[Switch] Error:', error);
      return c.json({ error: error.message, stack: error.stack }, 400);
    }
  },
});
