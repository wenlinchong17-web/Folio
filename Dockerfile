# 题库、页面和代理跑在同一个容器里。
# 对外只开放代理端口。题库接口是 /api/bank，由代理转到容器内的 127.0.0.1:8092。
FROM node:22-bookworm

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/application/package.json packages/application/package.json
COPY packages/domain/package.json packages/domain/package.json

RUN npm ci

COPY . .

ENV BROWSER=none
ENV EXPO_NO_TELEMETRY=1
ENV WEB_PORT=8090

EXPOSE 8090

CMD ["npm", "start"]
