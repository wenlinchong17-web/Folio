const path = require("path")
const { getDefaultConfig } = require("expo/metro-config")
const { handleVisionRequest } = require("./scripts/vision-proxy.cjs")

// 应用在 apps/mobile，领域包和用例在仓库根的 packages 里。打包时要能看到它们。
const projectRoot = __dirname
const workspaceRoot = path.resolve(projectRoot, "../..")
const config = getDefaultConfig(projectRoot)

config.watchFolders = [workspaceRoot]
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
]

// 浏览器里的 SQLite 用 WebAssembly。打包器要把 .wasm 当成资源，并允许页面使用共享内存。
if (!config.resolver.assetExts.includes("wasm")) {
  config.resolver.assetExts.push("wasm")
}
const enhanceMiddleware = config.server.enhanceMiddleware
config.server.enhanceMiddleware = (middleware, metroServer) => {
  const enhanced = enhanceMiddleware ? enhanceMiddleware(middleware, metroServer) : middleware
  return (request, response, next) => {
    response.setHeader("Cross-Origin-Embedder-Policy", "credentialless")
    response.setHeader("Cross-Origin-Opener-Policy", "same-origin")
    if (String(request.url ?? "").split("?")[0] === "/api/vision") {
      void handleVisionRequest(request, response)
      return
    }
    return enhanced(request, response, next)
  }
}

// 领域包和用例按 TypeScript 的习惯写成 import "./文件.js"，源文件其实是 .ts。
// 打包器先按去掉 .js 后的 .ts、.tsx 查找。
const sourceExtensions = [".tsx", ".ts", ".jsx", ".js"]
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith(".") && moduleName.endsWith(".js")) {
    const withoutExtension = moduleName.slice(0, -3)
    for (const extension of sourceExtensions) {
      try {
        return context.resolveRequest(context, withoutExtension + extension, platform)
      } catch {
        // 这个扩展名不存在，试下一个。
      }
    }
  }
  return context.resolveRequest(context, moduleName, platform)
}

module.exports = config
