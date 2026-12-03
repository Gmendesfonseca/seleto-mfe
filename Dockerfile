# syntax=docker/dockerfile:1
# Serves the Vite host at /, the Rsbuild remote at /remote/ and the Vite marketplace remote at
# /marketplace-remote/ from one nginx, same origin, and proxies the marketplace and ledger APIs.

FROM node:24.11.0-alpine AS build
RUN npm install -g pnpm@12.23.0
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./
COPY apps/host/package.json apps/host/
COPY apps/ranking/package.json apps/ranking/
COPY apps/marketplace/package.json apps/marketplace/
COPY packages/auth/package.json packages/auth/
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

COPY apps apps
COPY packages packages

# The remote's assets and the host's manifest URL are relative, so the image works on any host or port.
ENV RANKING_PUBLIC_URL=/remote/ \
    VITE_RANKING_ENTRY=/remote/mf-manifest.json \
    MARKETPLACE_PUBLIC_URL=/marketplace-remote/ \
    VITE_MARKETPLACE_ENTRY=/marketplace-remote/mf-manifest.json
RUN pnpm build

FROM nginx:1.27.5-alpine
RUN apk add --no-cache jq
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-seleto-config.sh /docker-entrypoint.d/40-seleto-config.sh
COPY --from=build /repo/apps/host/dist /usr/share/nginx/html
COPY --from=build /repo/apps/ranking/dist /usr/share/nginx/html/remote
COPY --from=build /repo/apps/marketplace/dist /usr/share/nginx/html/marketplace-remote
RUN rm -rf /usr/share/nginx/html/remote/@mf-types* /usr/share/nginx/html/marketplace-remote/@mf-types* && chmod +x /docker-entrypoint.d/40-seleto-config.sh
EXPOSE 80
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD wget -q -O /dev/null http://127.0.0.1/remote/mf-manifest.json || exit 1
