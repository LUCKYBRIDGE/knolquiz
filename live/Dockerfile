FROM node:22.23.4-bookworm-slim
WORKDIR /app
RUN mkdir -p /data && chown node:node /data && chmod 700 /data
COPY live/package*.json ./live/
RUN npm ci --prefix live --omit=dev --no-audit --no-fund --ignore-scripts
COPY --chown=node:node live/*.mjs ./live/
COPY public/quiz/core ./public/quiz/core
COPY public/quiz/data ./public/quiz/data
COPY public/together/types.js ./public/together/types.js
ENV NODE_ENV=production HOST=0.0.0.0 PORT=5189 QUIZ_DATA_DIR=/data QUIZ_PRIVATE_API=1 QUIZ_AUTH=story
USER node
CMD ["node","live/server.mjs"]
