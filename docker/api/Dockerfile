FROM node:20-alpine AS builder
WORKDIR /workspace

# Vendored @lemon/* packages (built dist) copied from sibling repos by scripts/prepare-vendor.ps1
COPY vendor ./vendor
COPY docker/api/rewrite-deps.cjs ./rewrite-deps.cjs

COPY apps/api/package.json ./apps/api/package.json
RUN node rewrite-deps.cjs apps/api/package.json

WORKDIR /workspace/apps/api
RUN npm install --no-audit --no-fund --no-package-lock --install-links

COPY apps/api/tsconfig.json apps/api/tsconfig.build.json ./
COPY apps/api/src ./src
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /workspace/apps/api/dist ./dist
COPY --from=builder /workspace/apps/api/node_modules ./node_modules
COPY --from=builder /workspace/apps/api/package.json ./package.json
COPY apps/api/data ./data

EXPOSE 3040
CMD ["node", "dist/main.js"]
