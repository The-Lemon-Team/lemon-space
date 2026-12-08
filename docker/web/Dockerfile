FROM node:20-alpine AS builder
WORKDIR /workspace

COPY vendor ./vendor
COPY docker/web/rewrite-deps.cjs ./rewrite-deps.cjs

COPY apps/web/package.json ./apps/web/package.json
RUN node rewrite-deps.cjs apps/web/package.json

WORKDIR /workspace/apps/web
RUN npm install --no-audit --no-fund --no-package-lock --install-links

COPY apps/web ./
RUN npm run build

FROM nginx:1.27-alpine
COPY docker/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /workspace/apps/web/dist/lemon-space-web/browser /usr/share/nginx/html
EXPOSE 80
