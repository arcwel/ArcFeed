# =============================================================================
# ArcFeed Production Multi-Stage Dockerfile (Google Cloud Run & Self-Hosted)
# Serves the pre-built React PWA + Express REST/MCP server on PORT (default 8080).
# Firebase client config is injected dynamically at runtime via /api/config.
# =============================================================================

# --- Stage 1: Build the React PWA bundle ---
FROM node:22-slim AS builder

WORKDIR /app

# The lockfile pins every version so builds are repeatable.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY shared ./shared
COPY arcfeed-agent-skills ./arcfeed-agent-skills
COPY src ./src

RUN npm run build

# --- Stage 2: Minimal production runtime ---
FROM node:22-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
ENV ARCFEED_DATA_DIR=/app/.arcfeed-data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY server.ts ./
COPY server ./server
COPY shared ./shared
COPY arcfeed-agent-skills ./arcfeed-agent-skills

RUN mkdir -p /app/.arcfeed-data && chown -R node:node /app

USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.ts"]
