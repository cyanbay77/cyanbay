# Cyan Bay API image
FROM node:22-slim AS build
WORKDIR /app
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
COPY package*.json prisma.config.ts ./
COPY prisma ./prisma
# Build-time placeholder only. Render injects the real Neon URL when the container starts.
ENV DATABASE_URL="postgresql://cyanbay:cyanbay@127.0.0.1:5432/cyanbay"
RUN npm ci
COPY tsconfig.json nest-cli.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
# uploaded photos: mount a volume here, or they are lost with the container
ENV UPLOAD_DIR=/app/uploads
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY package.json prisma.config.ts ./
EXPOSE 3000
# apply database migrations, then start
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/main.js"]
