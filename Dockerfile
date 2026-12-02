# Game server image. The build stage bundles the server together with the shared
# simulation; the runtime stage holds only the bundle and its three dependencies.
FROM node:24-slim AS build
WORKDIR /src
COPY . .
RUN npm ci && npm run build -w @getaway/server

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8787 HOST=0.0.0.0 DB_PATH=/data/getaway.db
RUN npm init -y >/dev/null \
 && npm install --omit=dev --no-audit --no-fund fastify@5.12.8 @fastify/cors@11.4.3 @fastify/rate-limit@11.3.0 \
 && mkdir -p /data && chown node:node /data
COPY --from=build /src/apps/server/dist/server.mjs ./server.mjs
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.mjs"]
