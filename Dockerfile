# GuruTrack Backend Container (Pure Node.js 22 — zero Python/OpenCV bloat)
# Build from the repository root so `shared/` and `server/` are both included:
#   docker build -t gurutrack-backend .
#   docker run -p 5000:5000 --env-file server/.env gurutrack-backend
#
# The React frontend (`client/`) remains independently deployable on Vercel.

FROM node:22-bookworm-slim AS runtime

ENV DEBIAN_FRONTEND=noninteractive \
    PDF_SANS_FONT_PATH=/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf \
    PDF_SANS_FONT_BOLD_PATH=/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf \
    PDF_UNICODE_FONT_PATH=/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf \
    PDF_UNICODE_FONT_BOLD_PATH=/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf

# Open-source Latin + Marathi/Devanagari fonts for vector PDF rendering
RUN apt-get update && apt-get install -y --no-install-recommends \
      fonts-liberation \
      fonts-noto-core \
      ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./package.json
COPY shared ./shared
COPY server/package.json server/package-lock.json* ./server/

RUN npm --prefix server install --omit=dev --no-audit --no-fund

COPY server/src ./server/src

RUN chown -R node:node /app
USER node

WORKDIR /app/server
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/index.js"]
