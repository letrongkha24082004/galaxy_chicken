# syntax=docker/dockerfile:1.7

ARG NODE_IMAGE=node:22-bookworm-slim
ARG NGINX_IMAGE=nginx:1.28-alpine

FROM ${NODE_IMAGE} AS manifests
WORKDIR /srv/app

COPY package.json package-lock.json ./
COPY apps/user-api/package.json ./apps/user-api/package.json
COPY apps/admin-api/package.json ./apps/admin-api/package.json
COPY apps/user-web/package.json ./apps/user-web/package.json
COPY apps/admin-web/package.json ./apps/admin-web/package.json

FROM manifests AS user-api-dependencies
# Production always uses tedious. Ignoring install scripts prevents the unused
# msnodesqlv8 native addon from compiling inside the Linux runtime image.
RUN npm ci \
      --omit=dev \
      --ignore-scripts \
      --workspace=@galaxy-chicken/user-api \
      --include-workspace-root=false \
    && npm cache clean --force

FROM user-api-dependencies AS user-api
ENV NODE_ENV=production \
    PORT=5000

COPY --chown=node:node apps/user-api ./apps/user-api
RUN mkdir -p \
      ./apps/user-api/uploads/images \
      ./apps/user-api/uploads/videos \
      ./apps/user-api/uploads/files \
      ./apps/user-api/uploads/stories \
    && chown -R node:node ./apps/user-api/uploads

WORKDIR /srv/app/apps/user-api
USER node
EXPOSE 5000
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:5000/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "src/server.js"]

FROM manifests AS admin-api-dependencies
RUN npm ci \
      --omit=dev \
      --ignore-scripts \
      --workspace=@galaxy-chicken/admin-api \
      --include-workspace-root=false \
    && npm cache clean --force

FROM admin-api-dependencies AS admin-api
ENV NODE_ENV=production \
    PORT=5001

COPY --chown=node:node apps/admin-api ./apps/admin-api
# Admin media authorization reads the user upload directory. Compose mounts the
# same volume read-only at this path.
RUN mkdir -p ./apps/user-api/uploads \
    && chown -R node:node ./apps/user-api

WORKDIR /srv/app/apps/admin-api
USER node
EXPOSE 5001
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:5001/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "src/server.js"]

FROM user-api-dependencies AS migration
ENV NODE_ENV=production

COPY --chown=node:node apps/user-api ./apps/user-api
COPY --chown=node:node scripts/migrate-database.mjs scripts/migration-utils.mjs ./scripts/
COPY --chown=node:node database/migrations ./database/migrations

WORKDIR /srv/app
USER node
ENTRYPOINT ["node", "scripts/migrate-database.mjs"]

FROM manifests AS web-build
ARG VITE_API_BASE_URL=/api
ARG VITE_ADMIN_API_BASE_URL=/api
ARG VITE_GOOGLE_MAPS_API_KEY=
ARG VITE_TURN_URL=
ARG VITE_TURN_USERNAME=
ARG VITE_TURN_CREDENTIAL=

ENV VITE_API_BASE_URL=${VITE_API_BASE_URL} \
    VITE_ADMIN_API_BASE_URL=${VITE_ADMIN_API_BASE_URL} \
    VITE_GOOGLE_MAPS_API_KEY=${VITE_GOOGLE_MAPS_API_KEY} \
    VITE_TURN_URL=${VITE_TURN_URL} \
    VITE_TURN_USERNAME=${VITE_TURN_USERNAME} \
    VITE_TURN_CREDENTIAL=${VITE_TURN_CREDENTIAL}

RUN npm ci \
      --workspace=@galaxy-chicken/user-web \
      --workspace=@galaxy-chicken/admin-web \
      --include-workspace-root=false \
    && npm cache clean --force

COPY apps/user-web ./apps/user-web
COPY apps/admin-web ./apps/admin-web
RUN npm run build --workspace=@galaxy-chicken/user-web \
    && npm run build --workspace=@galaxy-chicken/admin-web

FROM ${NGINX_IMAGE} AS edge
RUN rm -f /etc/nginx/conf.d/default.conf \
    && mkdir -p /etc/nginx/includes

COPY deploy/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY deploy/nginx/proxy-common.conf /etc/nginx/includes/proxy-common.conf
COPY --from=web-build /srv/app/apps/user-web/dist /usr/share/nginx/html/user
COPY --from=web-build /srv/app/apps/admin-web/dist /usr/share/nginx/html/admin

EXPOSE 8080
STOPSIGNAL SIGQUIT
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=4 \
  CMD wget -qO- http://127.0.0.1:8080/edge-health >/dev/null || exit 1

