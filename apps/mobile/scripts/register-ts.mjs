/**
 * 让 Node 直接运行题库服务的 TypeScript。
 * 包内写的是 ./account.js 这种地址，实际文件是 .ts。这里在加载前把对得上的 .js 改去 .ts。
 */
import { registerHooks } from "node:module"

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith(".") && specifier.endsWith(".js")) {
      try {
        return nextResolve(`${specifier.slice(0, -3)}.ts`, context)
      } catch {
        // 旁边没有 .ts，仍按原来的 .js 加载。
      }
    }
    return nextResolve(specifier, context)
  },
})
