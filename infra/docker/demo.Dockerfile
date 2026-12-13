# syntax=docker/dockerfile:1.7
# Demo image: every service in one container behind one port (tools/all-in-one).
# For small hosts such as Render's free plan. Production uses service.Dockerfile and Compose.
#   docker build -f infra/docker/demo.Dockerfile -t modaragna/demo .
FROM node:22-bookworm-slim
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NODE_ENV=production
WORKDIR /repo
COPY . .
RUN --mount=type=secret,id=npm_ca,required=false \
    sh -c '[ -f /run/secrets/npm_ca ] && export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; \
      npm install -g pnpm@10.28.0 --silent && \
      pnpm install --frozen-lockfile --prod=false --filter "@modaragna/all-in-one..." --filter modaragna && \
      pnpm --filter @modaragna/contracts --filter @modaragna/service-kit run build && \
      pnpm store prune' && chown -R node:node /repo
USER node
WORKDIR /repo/tools/all-in-one
ENV RECORDINGS_DIR=/tmp/recordings
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||10000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "src/main.ts"]
