FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@10.33.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/ apps/web/
COPY packages/models packages/models
COPY packages/react packages/react
COPY LICENSE llms.txt ./
COPY scripts/integration-assets.mjs scripts/
COPY docs/ docs/
COPY examples/ examples/
RUN pnpm install --frozen-lockfile
RUN pnpm build

FROM node:22-bookworm-slim
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/apps/web
COPY --from=build --chown=node:node /app/ /app/
RUN mkdir -p /home/node/.takeflow/jobs && chown -R node:node /home/node/.takeflow
USER node
EXPOSE 8300
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "8300"]
