# Builds the website and the API server into one small image. See docs/SELF-HOSTING.md.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# these are baked into the website when it is built (see .env.example)
ARG VITE_DEMO=1
ARG VITE_LAUNCH_FREE=
ARG VITE_SUBSCRIPTIONS_START=
ENV VITE_DEMO=$VITE_DEMO VITE_LAUNCH_FREE=$VITE_LAUNCH_FREE VITE_SUBSCRIPTIONS_START=$VITE_SUBSCRIPTIONS_START
RUN npm run build && npm run build:server

FROM node:22-slim
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/build-server ./build-server
COPY db ./db
COPY scripts/apply-schema.mjs scripts/launch.mjs scripts/report.mjs scripts/export-emails.mjs scripts/moderate.mjs ./scripts/
USER node
EXPOSE 3000
CMD ["node", "build-server/server/index.js"]
