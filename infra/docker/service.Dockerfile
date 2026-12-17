# syntax=docker/dockerfile:1.7
# One image recipe for every backend service. Build with:
#   docker build -f infra/docker/service.Dockerfile --build-arg SERVICE=user-service -t modaragna/user-service .
# Behind a TLS-inspecting proxy, pass its CA as a build secret:  --secret id=npm_ca,src=/path/to/ca.crt

ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
WORKDIR /repo

FROM base AS build
ARG SERVICE
RUN test -n "$SERVICE" || (echo "Set --build-arg SERVICE=<folder under services/>" && exit 1)
COPY . .
RUN --mount=type=secret,id=npm_ca,required=false \
    --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    sh -c '[ -f /run/secrets/npm_ca ] && export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; \
      npm install -g pnpm@10.28.0 --silent && \
      pnpm install --frozen-lockfile --filter "{./services/${SERVICE}}..." && \
      pnpm --filter "{./services/${SERVICE}}..." run build && \
      pnpm --filter "./services/${SERVICE}" deploy --legacy --prod /out && \
      for pkg in /out/node_modules/@modaragna/*; do \
        name=$(basename "$pkg"); rm -rf "$pkg/dist" "$pkg/src"; cp -r "packages/$name/dist" "$pkg/dist"; \
      done'

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||0)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]

# The full workspace, used for one-off jobs such as the demo seed.
FROM base AS tools
COPY . .
RUN --mount=type=secret,id=npm_ca,required=false \
    --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    sh -c '[ -f /run/secrets/npm_ca ] && export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; \
      npm install -g pnpm@10.28.0 --silent && \
      pnpm install --frozen-lockfile --filter "@modaragna/seed..." && \
      pnpm --filter "@modaragna/seed^..." run build'
ENTRYPOINT ["pnpm", "--filter", "@modaragna/seed", "run", "seed", "--"]
