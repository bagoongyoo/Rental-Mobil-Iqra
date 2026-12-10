# Satu image berisi website (client/dist) + API (server). Di-build Coolify dari docker-compose.yml.
# Coba build di komputer sendiri: docker compose build   (panduan lengkap: docs/DEPLOY.md)

# ---------- 1. Build website (Vite) ----------
FROM node:24-bookworm-slim AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund && npm cache clean --force
COPY client/ ./
# VITE_API_URL sengaja kosong: website dan API berada di domain yang sama.
RUN npm run build

# ---------- 2. Dependensi server (production saja) + Prisma client ----------
FROM node:24-bookworm-slim AS server
# openssl wajib ada SEBELUM npm ci & prisma generate supaya Prisma memilih engine yang cocok (debian-openssl-3.0.x).
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV PATH=/app/server/node_modules/.bin:$PATH \
    CHECKPOINT_DISABLE=1
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
# --omit=dev membuang nodemon. Prisma CLI tetap terpasang (versi persis dari package-lock.json) karena juga
# peer dependency @prisma/client ("devOptional" di lockfile). CLI dipakai untuk migrate deploy dan seed.
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force \
 && test -x node_modules/.bin/prisma
COPY server/prisma ./prisma
RUN prisma generate
# Buang file yang tidak pernah dibaca saat aplikasi jalan (source map & deklarasi TypeScript), ±65 MB.
RUN find node_modules -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' \) -delete
# Uji cepat: Prisma CLI jalan dan query engine bisa dimuat. Koneksi ke database palsu harus gagal dengan P1001
# (server tidak terjangkau); error lain (mis. engine/openssl tidak cocok) menggagalkan build, bukan production.
RUN prisma --version >/dev/null \
 && node -e "new (require('@prisma/client').PrismaClient)({ datasourceUrl: 'mysql://u:p@127.0.0.1:9/x' }).\$connect().then(() => process.exit(1), (e) => { if (e.errorCode !== 'P1001') console.error(e); process.exit(e.errorCode === 'P1001' ? 0 : 1); })"
COPY server/assets ./assets
COPY server/src ./src

# ---------- 3. Image akhir ----------
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
# PATH berisi node_modules/.bin supaya "prisma" bisa dipanggil langsung (juga dari Terminal Coolify).
ENV NODE_ENV=production \
    PORT=5000 \
    TZ=Asia/Makassar \
    PATH=/app/server/node_modules/.bin:$PATH \
    CHECKPOINT_DISABLE=1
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
# "prisma" dipanggil langsung (bukan npx) supaya tidak pernah mengunduh versi Prisma lain saat container menyala.
CMD ["sh", "-c", "prisma migrate deploy && exec node src/index.js"]
