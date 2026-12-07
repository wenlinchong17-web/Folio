import { defineConfig } from "vitest/config"

// 应用层的测试不打开数据库文件，只使用内存里的题库。
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
  },
})
