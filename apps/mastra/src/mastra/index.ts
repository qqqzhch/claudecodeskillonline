
import { Mastra } from '@mastra/core/mastra';
import { PinoLogger } from '@mastra/loggers';
import { LibSQLStore } from '@mastra/libsql';
import { DuckDBStore } from "@mastra/duckdb";
import { MastraCompositeStore } from '@mastra/core/storage';
import { Observability, MastraStorageExporter, MastraPlatformExporter, SensitiveDataFilter } from '@mastra/observability';
import { chatRoute } from "@mastra/ai-sdk";
import { claudeCodeDirectRoute } from './routes/claude-code-direct';
import { giteaConfigGetRoute, giteaConfigPostRoute, giteaReposGetRoute, giteaReposPostRoute, giteaDeleteRepoRoute, giteaSwitchRepoRoute, giteaCurrentGetRoute } from './routes/gitea';
import { skillTemplateSwitchRoute, skillTemplateListRoute } from './routes/skill-template';
import { weatherWorkflow } from './workflows/weather-workflow';
import { weatherAgent } from './agents/weather-agent';
import { codeSupervisor } from './agents/claude-code-agent';
import { toolCallAppropriatenessScorer, completenessScorer, translationScorer } from './scorers/weather-scorer';

export const mastra = new Mastra({
  workflows: { weatherWorkflow },
  agents: { codeSupervisor },
  scorers: { toolCallAppropriatenessScorer, completenessScorer, translationScorer },
  storage: new MastraCompositeStore({
    id: 'composite-storage',
    default: new LibSQLStore({
      id: "mastra-storage",
      url: "file:./mastra.db",
    }),
    domains: {
      observability: await new DuckDBStore().getStore('observability'),
    }
  }),
  logger: new PinoLogger({
    name: 'Mastra',
    level: 'info',
  }),
  server: {
    apiRoutes: [
      chatRoute({
        path: "/chat/:agentId",
        sendReasoning: true,
      }),
      claudeCodeDirectRoute,
      giteaConfigGetRoute,
      giteaConfigPostRoute,
      giteaReposGetRoute,
      giteaReposPostRoute,
      giteaDeleteRepoRoute,
      giteaSwitchRepoRoute,
      giteaCurrentGetRoute,
      skillTemplateSwitchRoute,
      skillTemplateListRoute,
    ],
  },
  observability: new Observability({
    configs: {
      default: {
        serviceName: 'mastra',
        exporters: [
          new MastraStorageExporter(), // Persists observability events to Mastra Storage
          new MastraPlatformExporter(), // Sends observability events to Mastra Platform (if MASTRA_PLATFORM_ACCESS_TOKEN is set)
        ],
        spanOutputProcessors: [
          new SensitiveDataFilter(), // Redacts sensitive data like passwords, tokens, keys
        ],
      },
    },
  }),
});
