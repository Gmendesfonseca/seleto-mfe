# syntax=docker/dockerfile:1
# Serves the Vite host at / and the Rsbuild remote at /remote/ from one nginx, same origin.

FROM node:24.11.0-alpine AS build
RUN npm install -g pnpm@12.23.0
WORKDIR /repo

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./
COPY apps/host/package.json apps/host/
COPY apps/ranking/package.json apps/ranking/
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

COPY apps apps

# The remote's assets and the host's manifest URL are relative, so the image works on any host or port.
ENV RANKING_PUBLIC_URL=/remote/ \
    VITE_RANKING_ENTRY=/remote/mf-manifest.json
RUN pnpm build

FROM nginx:1.27.5-alpine
RUN apk add --no-cache jq
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-seleto-config.sh /docker-entrypoint.d/40-seleto-config.sh
COPY --from=build /repo/apps/host/dist /usr/share/nginx/html
COPY --from=build /repo/apps/ranking/dist /usr/share/nginx/html/remote
RUN rm -rf /usr/share/nginx/html/remote/@mf-types* && chmod +x /docker-entrypoint.d/40-seleto-config.sh
EXPOSE 80
HEALTHCHECK --interval=5s --timeout=3s --retries=10 CMD wget -q -O /dev/null http://127.0.0.1/remote/mf-manifest.json || exit 1
