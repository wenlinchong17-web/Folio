import { defineConfig } from "vitest/config"

// 领域包的测试配置。这里没有浏览器，也没有数据库，只运行纯计算的测试。
export default defineConfig({
  test: {
    // 测试文件和源码放在一起，文件名以 .test.ts 结尾。
    include: ["src/**/*.test.ts"],
  },
})
