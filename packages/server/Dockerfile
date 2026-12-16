FROM node:22-alpine
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core ./packages/core
COPY packages/server ./packages/server
RUN pnpm install --filter @relay-space/server... --frozen-lockfile || pnpm install --filter @relay-space/server...
RUN pnpm --filter @relay-space/core build && pnpm --filter @relay-space/server build
EXPOSE 7878
ENV PORT=7878
ENV KITE_HOST=0.0.0.0
CMD ["node", "packages/server/dist/index.js"]
