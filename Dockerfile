# ── Build ────────────────────────────────────────────────────────────────
FROM oven/bun:1 AS build
WORKDIR /app

# Valores públicos del cliente OAuth. Se pueden sobreescribir con build args
# en Coolify; los de por defecto son los de producción.
ARG PUBLIC_VERIFICASO_URL=https://verificaso.aedm.org.es
ARG PUBLIC_SITE_URL=https://gestiona-mercadillo.aedm.org.es
ARG PUBLIC_OAUTH_CLIENT_ID=gestion-mercadillo
ARG PUBLIC_OAUTH_SCOPES="identity profile.name profile.username"
ENV PUBLIC_VERIFICASO_URL=$PUBLIC_VERIFICASO_URL \
    PUBLIC_SITE_URL=$PUBLIC_SITE_URL \
    PUBLIC_OAUTH_CLIENT_ID=$PUBLIC_OAUTH_CLIENT_ID \
    PUBLIC_OAUTH_SCOPES=$PUBLIC_OAUTH_SCOPES

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

# ── Runtime ──────────────────────────────────────────────────────────────
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4321 \
    DATABASE_PATH=/data/mercadillo.db

COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 4321

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4321/api/health >/dev/null || exit 1

CMD ["node", "dist/server/entry.mjs"]
