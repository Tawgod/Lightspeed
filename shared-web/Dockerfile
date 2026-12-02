FROM node:22.16.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node package.json ./
COPY --chown=node:node services/publicBasePath.js services/publicBasePath.js
COPY --chown=node:node shared-web/portal.mjs shared-web/fixture-mount.mjs shared-web/interactive-mount.mjs shared-web/dashboard-presentation.mjs shared-web/route-directory.mjs shared-web/
USER node
CMD ["node","shared-web/portal.mjs"]
