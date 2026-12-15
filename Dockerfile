# syntax=docker/dockerfile:1
# Docker target (ADR-001). Multi-arch friendly: `docker buildx build --platform linux/amd64,linux/arm64 .`

# ---- build: install exactly the lockfile (scripts disabled by .npmrc), then bundle web + server
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/core/package.json packages/core/
COPY packages/ui/package.json packages/ui/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY . .
RUN npm run build

# ---- runtime: no node_modules needed, the server bundle is self-contained
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=8097 \
    STATIC_DIR=/app/public
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/server/dist ./server
COPY --from=build --chown=node:node /app/apps/web/dist ./public
USER node
EXPOSE 8097
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server/node.mjs"]
