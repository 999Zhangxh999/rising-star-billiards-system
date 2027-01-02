FROM node:22-alpine AS compile
WORKDIR /build
RUN npm install -g pnpm@10.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps/billiard-miniapp/package.json apps/billiard-miniapp/
COPY apps/billiard-web apps/billiard-web
COPY packages/api packages/api
ARG VITE_STORE_MODE=development
RUN pnpm install --frozen-lockfile && VITE_STORE_MODE=$VITE_STORE_MODE pnpm build:web

FROM nginx:alpine
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=compile /build/apps/billiard-web/dist /usr/share/nginx/html
