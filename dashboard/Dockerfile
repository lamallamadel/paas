FROM node:22-alpine AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --only=production

FROM base AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN sed -i "s/hostname *= *.*/hostname = \"0.0.0.0\"/" .next/standalone/server.js

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache bash python3 py3-pip kubectl \
    && python3 -m pip install --break-system-packages --no-cache-dir pyyaml jsonschema \
    && addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/scripts ./scripts
USER root
RUN chmod +x /app/scripts/start-dashboard.sh
USER nextjs
EXPOSE 3000
ENV PORT=3000
CMD ["bash", "./scripts/start-dashboard.sh"]
