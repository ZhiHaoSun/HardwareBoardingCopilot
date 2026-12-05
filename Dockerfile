# Stage 1: Build Vite React + TypeScript frontend
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY index.html tsconfig.json vite.config.ts tailwind.config.js postcss.config.js ./
COPY src ./src
RUN npm run build

# Stage 2: Minimal production runtime serving Express API + static SPA
FROM node:20-alpine AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080

COPY package.json package-lock.json* ./
RUN npm install --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY server ./server

RUN chown -R node:node /app
USER node

EXPOSE 8080
CMD ["node", "server/index.mjs"]
