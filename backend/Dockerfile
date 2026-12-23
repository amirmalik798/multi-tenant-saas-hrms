# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Session validation runs during compilation. These build-only placeholders
# are not copied into the runtime image and must never be used at runtime.
ENV SESSION_PASSWORD=build-only-platform-session-secret-not-for-runtime \
    ORGANIZATION_SESSION_PASSWORD=build-only-organization-session-secret-not-for-runtime \
    EMPLOYEE_SESSION_PASSWORD=build-only-employee-session-secret-not-for-runtime \
    RATE_LIMIT_HMAC_SECRET=build-only-rate-limit-secret-not-for-runtime \
    APP_ORIGIN=http://localhost:3001 \
    FRONTEND_URL=http://localhost:3001 \
    PASSWORD_RESET_BASE_URL=http://localhost:3001

RUN npm run build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

RUN mkdir -p .next/cache && chown -R nextjs:nodejs .next

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
