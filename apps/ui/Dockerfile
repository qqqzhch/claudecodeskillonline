FROM node:22-slim AS builder
WORKDIR /app
ARG NEXT_PUBLIC_MASTRA_BASE_URL
ENV NEXT_PUBLIC_MASTRA_BASE_URL=$NEXT_PUBLIC_MASTRA_BASE_URL
RUN npm install -g pnpm && pnpm config set registry https://registry.npmmirror.com
COPY package.json pnpm-lock.yaml ./
COPY apps/ui/package.json ./apps/ui/
RUN pnpm install --frozen-lockfile --registry https://registry.npmmirror.com
COPY . .
RUN pnpm --filter codeagentUI build

FROM node:22-slim
WORKDIR /app
RUN npm install -g pnpm && pnpm config set registry https://registry.npmmirror.com
COPY --from=builder /app/apps/ui/.next ./apps/ui/.next
COPY --from=builder /app/apps/ui/package.json ./apps/ui/
COPY --from=builder /app/apps/ui/public ./apps/ui/public
COPY --from=builder /app/apps/ui/next.config.* ./apps/ui/
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/pnpm-lock.yaml ./
EXPOSE 3000
CMD ["pnpm", "--filter", "codeagentUI", "start"]
