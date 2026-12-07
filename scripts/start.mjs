/**
 * 一次启动题库、页面和代理。
 * 在项目根目录执行 npm start，然后打开 http://localhost:8090 。
 * Ctrl+C 会一起停掉这三个进程。
 */
import { spawn } from "node:child_process"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const webPort = 8081
const bankPort = 8092
const proxyPort = Number(process.env.PORT || process.env.WEB_PORT || 8090)
process.env.WEB_PORT = String(proxyPort)

const children = []
let stopping = false
let exitCode = 0

process.on("SIGINT", () => stop(0))
process.on("SIGTERM", () => stop(0))
process.on("SIGHUP", () => stop(0))

const taken = await occupiedPort([bankPort, webPort, proxyPort])
if (taken != null) {
  console.error(`${taken} 端口已经有程序在听。先停掉之前启动的题库、页面或代理，再重新运行。`)
  process.exit(1)
}

console.log("正在启动题库、页面和代理。按 Ctrl+C 会一起停止。")
launch("题库", ["run", "bank", "-w", "@xiaochugao/mobile"])
launch("页面", ["run", "web", "-w", "@xiaochugao/mobile"], { BROWSER: "none" })

const [bankReady, webReady] = await Promise.all([
  waitForPort(bankPort, 20_000),
  waitForPort(webPort, 90_000),
])
if (stopping) {
  // 某个服务已经退出，收尾交给 stop。
} else if (!bankReady || !webReady) {
  console.error(!bankReady ? "题库服务没有在 8092 端口起来。" : "页面服务没有在 8081 端口起来。")
  stop(1)
} else {
  launch("代理", ["run", "web-proxy", "-w", "@xiaochugao/mobile"])
  const proxyReady = await waitForPort(proxyPort, 15_000)
  if (!stopping && !proxyReady) {
    console.error(`代理没有在 ${proxyPort} 端口起来。`)
    stop(1)
  } else if (!stopping) {
    console.log(`已启动。打开 http://localhost:${proxyPort} ，题库接口是 http://localhost:${proxyPort}/api/bank`)
  }
}

function launch(name, args, env = {}) {
  const child = spawn("npm", args, {
    cwd: root,
    detached: true,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  })
  children.push(child)
  prefix(child.stdout, name)
  prefix(child.stderr, name)
  child.on("error", (error) => {
    console.error(`[${name}] ${error.message}`)
    if (!stopping) stop(1)
  })
  child.on("exit", (code, signal) => {
    if (stopping) return
    const why = signal ?? code ?? "unknown"
    console.error(`[${name}] 已退出（${why}），正在停止其他服务。`)
    stop(code && code !== 0 ? code : 1)
  })
}

function prefix(stream, name) {
  if (!stream) return
  let pending = ""
  stream.setEncoding("utf8")
  stream.on("data", (chunk) => {
    pending += chunk
    const lines = pending.split(/\r?\n/)
    pending = lines.pop() ?? ""
    for (const line of lines) {
      if (line.length > 0) process.stdout.write(`[${name}] ${line}\n`)
    }
  })
}

function stop(code) {
  if (stopping) return
  stopping = true
  exitCode = code
  signalChildren("SIGTERM")
  setTimeout(() => {
    signalChildren("SIGKILL")
    process.exit(exitCode)
  }, 1500).unref()
}

function signalChildren(signal) {
  for (const child of children) {
    if (!child.pid) continue
    try {
      process.kill(-child.pid, signal)
    } catch {
      // 进程组已经没了。
    }
  }
}

function occupiedPort(ports) {
  return new Promise((resolve) => {
    let index = 0
    const next = () => {
      if (index >= ports.length) {
        resolve(null)
        return
      }
      const port = ports[index]
      index += 1
      const socket = net.connect({ host: "127.0.0.1", port })
      const finish = (open) => {
        socket.destroy()
        if (open) resolve(port)
        else next()
      }
      socket.once("connect", () => finish(true))
      socket.once("error", () => finish(false))
    }
    next()
  })
}

function waitForPort(port, timeoutMs) {
  const started = Date.now()
  return new Promise((resolve) => {
    const attempt = () => {
      if (stopping) {
        resolve(false)
        return
      }
      const socket = net.connect({ host: "127.0.0.1", port })
      let settled = false
      const finish = (open) => {
        if (settled) return
        settled = true
        socket.destroy()
        if (open) {
          resolve(true)
          return
        }
        if (stopping || Date.now() - started >= timeoutMs) {
          resolve(false)
          return
        }
        setTimeout(attempt, 300)
      }
      socket.once("connect", () => finish(true))
      socket.once("error", () => finish(false))
    }
    attempt()
  })
}
