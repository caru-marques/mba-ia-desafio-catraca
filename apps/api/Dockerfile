# ---- base (deps completas) ----
FROM node:20-alpine AS base
WORKDIR /app
COPY package.json ./
RUN npm install

# ---- build ----
FROM base AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ---- test (target usado pelos gates) ----
FROM base AS test
COPY tsconfig.json ./
COPY vitest.config.ts ./
COPY src ./src
COPY scripts ./scripts
COPY migrations ./migrations
COPY test ./test
CMD ["sh", "-c", "node scripts/migrate.js && npm test"]

# ---- runtime (target padrão do build) ----
FROM node:20-alpine AS runtime
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY --from=build /app/dist ./dist
COPY scripts ./scripts
COPY migrations ./migrations
ENV NODE_ENV=production
EXPOSE 3001
CMD ["sh", "-c", "node scripts/migrate.js && node dist/server.js"]
