FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=optional
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
RUN useradd --create-home --uid 10001 ours
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional && npm cache clean --force
COPY --from=build --chown=ours:ours /app/dist ./dist
COPY --chown=ours:ours server ./server
COPY --chown=ours:ours scripts ./scripts
RUN mkdir -p /app/uploads /app/data && chown -R ours:ours /app
USER ours
EXPOSE 3000
CMD ["node", "server/index.js"]
