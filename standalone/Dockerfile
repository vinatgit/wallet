FROM node:24-bookworm-slim AS dependencies
RUN corepack enable && corepack prepare pnpm@10.34.3 --activate
WORKDIR /app
COPY package.json ./
RUN pnpm install --no-frozen-lockfile

FROM node:24-bookworm-slim AS builder
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@10.34.3 --activate
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN mkdir -p data uploads && pnpm build

FROM node:24-bookworm-slim AS runner
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app
RUN groupadd --gid 1000 wallet && useradd --uid 1000 --gid wallet --create-home wallet
COPY --from=builder --chown=wallet:wallet /app/.next/standalone ./
COPY --from=builder --chown=wallet:wallet /app/.next/static ./.next/static
COPY --from=builder --chown=wallet:wallet /app/public ./public
COPY --from=builder --chown=wallet:wallet /app/data/wallet.db ./template-data/wallet.db
COPY --chown=wallet:wallet docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x docker-entrypoint.sh && mkdir -p data uploads && chown -R wallet:wallet data uploads template-data
USER wallet
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
