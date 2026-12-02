FROM node:22.16.0-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --chown=node:node package.json ./
COPY --chown=node:node services/publicBasePath.js services/publicBasePath.js
COPY --chown=node:node shared-web/portal.mjs shared-web/fixture-mount.mjs shared-web/interactive-mount.mjs shared-web/
COPY --chown=node:node shared-web/preview-entry.mjs shared-web/preview-entry.mjs
COPY --chown=node:node shared-web/fixtures/timeclock/ shared-web/fixtures/timeclock/
USER node
CMD ["node","shared-web/preview-entry.mjs"]
