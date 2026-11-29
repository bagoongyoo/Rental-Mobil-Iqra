# Satu image berisi website (client/dist) + API (server). Dipakai docker-compose.yml.
# Build: docker compose build   (panduan lengkap: docs/DEPLOY.md)

# ---------- 1. Build website (Vite) ----------
FROM node:24-bookworm-slim AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY client/ ./
# VITE_API_URL sengaja kosong: website dan API berada di domain yang sama.
RUN npm run build

# ---------- 2. Dependensi server + Prisma client ----------
FROM node:24-bookworm-slim AS server
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
# Prisma CLI (devDependency) ikut dipasang karena dipakai untuk "migrate deploy" saat container menyala.
RUN npm ci --no-audit --no-fund
COPY server/prisma ./prisma
RUN npx prisma generate
COPY server/src ./src

# ---------- 3. Image akhir ----------
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=5000 \
    TZ=Asia/Makassar
WORKDIR /app
COPY --from=server /app/server ./server
COPY --from=client /app/client/dist ./client/dist
# Folder foto (KTP/SIM, foto mobil, foto kondisi) dipasang sebagai volume, harus bisa ditulis user "node".
RUN mkdir -p /app/server/storage && chown -R node:node /app/server/storage
USER node
WORKDIR /app/server
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
# Terapkan migrasi database yang belum jalan, lalu nyalakan server.
CMD ["sh", "-c", "npx prisma migrate deploy && exec node src/index.js"]
