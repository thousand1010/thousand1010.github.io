FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3002
WORKDIR /app
COPY package.json ./
COPY api-service/ ./api-service/
COPY site/sdk.js site/calculator.js site/api.js ./site/
COPY site/vendor/ ./site/vendor/
USER node
EXPOSE 3002
CMD ["node", "api-service/server.js"]
