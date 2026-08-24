// apps/mastra/src/mastra/routes/skill-template.ts
import { registerApiRoute } from '@mastra/core/server';
import { skillTemplateService } from '../services/skill-template';

// POST /custom/skill-template/switch
// Body: { templateName: "superpowers" }
export const skillTemplateSwitchRoute = registerApiRoute('/custom/skill-template/switch', {
  method: 'POST',
  handler: async (c) => {
    const body = await c.req.json();
    const templateName = body.templateName;

    if (!templateName || typeof templateName !== 'string') {
      return c.json({ error: 'templateName is required' }, 400);
    }

    // 防止路径穿越
    if (templateName.includes('/') || templateName.includes('..')) {
      return c.json({ error: 'Invalid template name' }, 400);
    }

    try {
      const skills = await skillTemplateService.switchSkillTemplate(templateName);
      return c.json({ success: true, skills });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ error: message }, 500);
    }
  },
});

// GET /custom/skill-template/list
export const skillTemplateListRoute = registerApiRoute('/custom/skill-template/list', {
  method: 'GET',
  handler: async (c) => {
    try {
      const templates = await skillTemplateService.listTemplates();
      return c.json({ templates });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return c.json({ error: message }, 500);
    }
  },
});
