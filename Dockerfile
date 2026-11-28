# syntax=docker/dockerfile:1
# Eén image met de spelserver én de gebouwde web-app. Gebruikt door Railway (zie railway.json),
# maar draait ook op elke andere container-host:  docker build -t eiland . && docker run -p 8080:8080 eiland

# Basisimage instelbaar voor als Docker Hub een rate limit geeft, bijv.:
#   docker build --build-arg NODE_IMAGE=mirror.gcr.io/library/node:22-alpine .
ARG NODE_IMAGE=node:22-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app
# Eerst alleen de package-bestanden, zodat `npm ci` gecachet wordt zolang de afhankelijkheden niet wijzigen.
COPY package.json package-lock.json ./
COPY packages/engine/package.json packages/engine/
COPY packages/protocol/package.json packages/protocol/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/engine/package.json ./packages/engine/
COPY --from=build /app/packages/engine/dist ./packages/engine/dist
COPY --from=build /app/packages/protocol/package.json ./packages/protocol/
COPY --from=build /app/packages/protocol/dist ./packages/protocol/dist
COPY --from=build /app/apps/server/package.json ./apps/server/
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/web/package.json ./apps/web/
COPY --from=build /app/apps/web/dist ./apps/web/dist
USER node
# Railway geeft de poort via $PORT; lokaal is 8080 de standaard.
EXPOSE 8080
CMD ["node", "apps/server/dist/index.js"]
