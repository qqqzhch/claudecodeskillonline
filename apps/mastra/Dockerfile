FROM node:22-slim AS builder
WORKDIR /app
RUN npm install -g pnpm && pnpm config set registry https://registry.npmmirror.com
COPY package.json pnpm-lock.yaml ./
COPY apps/mastra/package.json ./apps/mastra/
RUN pnpm install --frozen-lockfile --registry https://registry.npmmirror.com
COPY . .
RUN pnpm --filter -codeagent build

FROM node:22-slim
WORKDIR /app
RUN npm install -g pnpm && pnpm config set registry https://registry.npmmirror.com
COPY --from=builder /app/apps/mastra/.mastra ./apps/mastra/.mastra
COPY --from=builder /app/apps/mastra/package.json ./apps/mastra/
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/pnpm-lock.yaml ./
EXPOSE 4111
CMD ["node", "apps/mastra/.mastra/output/index.mjs"]
