FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NODE_OPTIONS=--disable-warning=ExperimentalWarning
RUN npm run build
ENV NODE_ENV=production
ENV PORT=3457
ENV DATABASE_PATH=/data/app.db
ENV SCHEDULER_INTERVAL_MS=15000
RUN mkdir -p /data
VOLUME /data
EXPOSE 3457
CMD ["npm", "start"]
