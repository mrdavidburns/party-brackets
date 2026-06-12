# Install dependencies (better-sqlite3 ships prebuilt binaries, so no toolchain needed)
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Generate the Prisma client and build the standalone Next.js server
FROM node:22-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

# Minimal runtime image
FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV DATABASE_URL="file:/data/party-brackets.db"

# Prisma CLI (+ dotenv, imported by prisma.config.ts) for `migrate deploy` at startup
RUN npm install --no-save prisma@^7.8.0 dotenv@^17.4.2 \
    && npm cache clean --force

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY docker-entrypoint.sh ./docker-entrypoint.sh

RUN mkdir -p /data && chown -R node:node /data /app \
    && chmod +x ./docker-entrypoint.sh

USER node
VOLUME /data
EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
