# syntax=docker/dockerfile:1.7
# The web app. Build from the repository root:
#   docker build -f frontend/Dockerfile -t modaragna/web .
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY . .
RUN --mount=type=secret,id=npm_ca,required=false \
    --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    sh -c '[ -f /run/secrets/npm_ca ] && export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; \
      npm install -g pnpm@10.28.0 --silent && \
      pnpm install --frozen-lockfile --filter "@modaragna/web..." && \
      pnpm --filter "@modaragna/web^..." run build && \
      pnpm --filter @modaragna/web run build'

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/frontend/.next/standalone ./
COPY --from=build --chown=node:node /repo/frontend/.next/static ./frontend/.next/static
COPY --from=build --chown=node:node /repo/frontend/public ./frontend/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "frontend/server.js"]
