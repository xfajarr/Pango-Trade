FROM node:24-alpine

RUN corepack enable && corepack prepare pnpm@10.33.2 --activate
WORKDIR /app

COPY --chown=node:node package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY --chown=node:node app/package.json app/package.json
COPY --chown=node:node apps/api/package.json apps/api/package.json
COPY --chown=node:node packages/sdk/package.json packages/sdk/package.json
COPY --chown=node:node apps/worker/package.json apps/worker/package.json

RUN chown node:node /app
USER node
RUN pnpm --filter @pango/api... install --frozen-lockfile

COPY --chown=node:node packages/sdk/tsconfig.json packages/sdk/tsconfig.json
COPY --chown=node:node packages/sdk/src packages/sdk/src
RUN pnpm --filter @pango/sdk build

COPY --chown=node:node apps/api/tsconfig.json apps/api/tsconfig.json
COPY --chown=node:node apps/api/drizzle.config.ts apps/api/drizzle.config.ts
COPY --chown=node:node apps/api/drizzle apps/api/drizzle
COPY --chown=node:node apps/api/src apps/api/src
COPY --chown=node:node apps/api/scripts apps/api/scripts

RUN pnpm --filter @pango/api build
CMD ["node", "apps/api/dist/index.js"]
