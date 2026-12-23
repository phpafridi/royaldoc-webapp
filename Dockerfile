# Royal Doctor platform: Next.js (API + management app) + Socket.IO on one long-running Node process.
FROM node:22-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npx next build
ENV NODE_ENV=production
EXPOSE 3000
# Apply pending migrations, then start Next.js + Socket.IO.
CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx server.ts"]
