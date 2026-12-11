# Two stages: install dependencies in one, copy only what runs into the other.
# The final image has no npm cache, no tests and no dev tooling.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS run
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY migrations ./migrations
COPY scripts ./scripts
COPY mcp-server ./mcp-server
USER node
EXPOSE 3000
# Migrations run at boot (src/db.js open()), so a deploy is a push and nothing else.
CMD ["node", "src/server.js"]
