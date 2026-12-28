# syntax=docker/dockerfile:1
#
# PRMS production image. Build from the repository root:
#   docker build -f server/Dockerfile -t prms .
#
# The image contains the Express API and the compiled React client. The API
# serves the client on the same origin, so no separate web server is required.

# ── 1. Build the React client ────────────────────────────────
FROM node:22-bookworm-slim AS client-build
WORKDIR /build/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
# Demo credentials hint on the sign-in page is a development aid only.
ENV VITE_SHOW_DEMO_HINT=false
RUN npm run build

# ── 2. Install server dependencies ───────────────────────────
# The Prisma CLI (a devDependency) stays in the image because the container
# applies pending migrations on start. Copying the schema before `npm ci` lets
# @prisma/client's postinstall generate the client matching this platform.
FROM node:22-bookworm-slim AS server-deps
WORKDIR /build/server
COPY server/package.json server/package-lock.json ./
COPY server/prisma ./prisma
RUN npm ci --no-audit --no-fund

# ── 3. Runtime ───────────────────────────────────────────────
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=5000
WORKDIR /app/server

COPY --from=server-deps /build/server/node_modules ./node_modules
COPY server/package.json server/package-lock.json ./
COPY server/prisma ./prisma
COPY server/src ./src
COPY server/scripts ./scripts
COPY --from=client-build /build/client/dist /app/client/dist

RUN groupadd --system --gid 1001 prms \
    && useradd --system --uid 1001 --gid prms --create-home prms \
    && chown -R prms:prms /app
USER prms

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Apply pending migrations, then start the API. Seeding is a deliberate manual
# step (see README) so that production containers never create demo accounts
# or demo devices by accident.
CMD ["sh", "-c", "npx prisma migrate deploy && node src/server.js"]
