FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --chown=node:node src/code-runner.js src/code-modules.js src/common.js ./src/
COPY --chown=node:node node-host/ ./node-host/
USER node
ENV NODE_ENV=production PORT=7860
EXPOSE 7860
CMD ["node","--max-old-space-size=64","node-host/server.mjs"]
