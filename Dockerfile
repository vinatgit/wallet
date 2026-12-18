# ---- Install dependencies ----
FROM node:24-bookworm-slim AS deps
RUN corepack enable && corepack prepare pnpm@10.34.10 --activate
# Electron is only for the desktop app; skip downloading its binary here.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --no-frozen-lockfile

# ---- Tools: runs the Payload CLI (migrations, type generation) ----
# Used via `docker compose run --rm tools ...`; ./src is mounted over /app/src
# so generated files land in your project folder.
FROM deps AS tools
COPY . .
CMD ["pnpm", "payload", "--help"]

# ---- Build the Next.js standalone server ----
FROM deps AS builder
ENV NODE_ENV=production
# Build-time placeholder only. The real secret comes from .env at runtime.
ENV PAYLOAD_SECRET=build-time-placeholder
ENV DATABASE_URI=file:/tmp/build.db
COPY . .
RUN mkdir -p public && pnpm build

# ---- Runtime image ----
FROM node:24-bookworm-slim AS runner
ENV NODE_ENV=production
ENV PORT=3000
# Docker sets HOSTNAME to the container ID; Next's server must listen on all interfaces.
ENV HOSTNAME=0.0.0.0
WORKDIR /app
# The node image already has a non-root 'node' user (UID/GID 1000).
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh && mkdir -p data uploads && chown -R node:node data uploads
USER node
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
