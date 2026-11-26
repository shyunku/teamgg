# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS builder

WORKDIR /app
# Keep in sync with "packageManager" in package.json.
RUN npm install -g pnpm@12.3.4
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
COPY test ./test
RUN pnpm run build \
    && pnpm prune --prod

FROM node:24-bookworm-slim AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=7720 \
    WORK_DIR=/app/.work \
    ROFL_CACHE_DIR=/app/.rofl-cache

WORKDIR /app
COPY --from=builder /app/package.json /app/pnpm-lock.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist/src ./dist/src
RUN install -d -o node -g node /app/.work /app/.rofl-cache

USER node
VOLUME ["/app/.rofl-cache"]
EXPOSE 7720

CMD ["node", "dist/src/server.js"]
