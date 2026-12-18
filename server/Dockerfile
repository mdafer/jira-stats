FROM node:24-alpine

WORKDIR /app

COPY server/package.json server/yarn.lock* ./server/
RUN cd server && yarn install --frozen-lockfile

COPY server/ ./server/

RUN mkdir -p server/data server/app-data

ENV NODE_ENV=production

# Use the tsx installed above (npx from /app would not find it and download one on every start)
CMD ["server/node_modules/.bin/tsx", "server/index.ts"]
