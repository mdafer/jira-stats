FROM node:26-alpine

WORKDIR /app

# Node 26 images no longer ship yarn: install yarn 1, which the lockfile is written for
RUN npm install -g yarn@1.22.22

COPY server/package.json server/yarn.lock* ./server/
RUN cd server && yarn install --frozen-lockfile

COPY server/ ./server/

RUN mkdir -p server/data server/app-data

ENV NODE_ENV=production

# Use the tsx installed above (npx from /app would not find it and download one on every start)
CMD ["server/node_modules/.bin/tsx", "server/index.ts"]
