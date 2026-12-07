/**
 * 浏览器里的 SQLite 需要页面带上跨域隔离响应头。
 * Expo 开发服务器的首页没有这两行响应头，所以这个代理补上，再转到原来的端口。
 */
import http from "node:http"
import net from "node:net"
import { networkInterfaces } from "node:os"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const { handleVisionRequest } = require("./vision-proxy.cjs")

const targetPort = Number(process.env.EXPO_PORT ?? 8081)
const bankPort = Number(process.env.BANK_PORT ?? 8092)
const listenPort = Number(process.env.WEB_PORT ?? 8090)

const server = http.createServer((request, response) => {
  const path = String(request.url ?? "").split("?")[0]
  if (path === "/api/vision") {
    void handleVisionRequest(request, response)
    return
  }
  const upstreamPort = path === "/api/bank" ? bankPort : targetPort
  const proxy = http.request(
    {
      hostname: "127.0.0.1",
      port: upstreamPort,
      path: request.url,
      method: request.method,
      headers: request.headers,
    },
    (upstream) => {
      const headers = { ...upstream.headers }
      headers["cross-origin-embedder-policy"] = "credentialless"
      headers["cross-origin-opener-policy"] = "same-origin"
      response.writeHead(upstream.statusCode ?? 502, headers)
      upstream.pipe(response)
    },
  )
  proxy.on("error", () => {
    response.statusCode = 502
    response.end(path === "/api/bank" ? "题库服务还没准备好" : "开发服务器还没准备好")
  })
  request.pipe(proxy)
})

server.on("upgrade", (request, socket, head) => {
  const upstream = net.connect(targetPort, "127.0.0.1", () => {
    let message = `${request.method} ${request.url} HTTP/1.1\r\n`
    for (const [key, value] of Object.entries(request.headers)) {
      if (value == null) continue
      message += `${key}: ${Array.isArray(value) ? value.join(", ") : value}\r\n`
    }
    upstream.write(`${message}\r\n`)
    if (head.length > 0) upstream.write(head)
    upstream.pipe(socket)
    socket.pipe(upstream)
  })
  upstream.on("error", () => socket.destroy())
  socket.on("error", () => upstream.destroy())
})

function announce() {
  console.log(`在这台电脑打开 http://localhost:${listenPort}`)
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      const family = String(entry.family)
      if (entry.internal) continue
      if (family === "IPv4" || family === "4") {
        console.log(`同一 Wi-Fi 的手机或平板打开 http://${entry.address}:${listenPort}`)
      } else if ((family === "IPv6" || family === "6") && !entry.address.startsWith("fe80:")) {
        console.log(`手机打不开上面的地址时，打开 http://[${entry.address}]:${listenPort}`)
      }
    }
  }
}

server.listen(listenPort, "0.0.0.0", announce)

const v6 = http.createServer((request, response) => {
  server.emit("request", request, response)
})
v6.on("upgrade", (request, socket, head) => {
  server.emit("upgrade", request, socket, head)
})
v6.on("error", (error) => {
  console.log(`IPv6 不可用，接口仍从 0.0.0.0:${listenPort} 提供。${error.message}`)
})
v6.listen({ port: listenPort, host: "::", ipv6Only: true })
