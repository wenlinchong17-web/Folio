import { describe, expect, it } from "vitest"
import { accountIssues, normalizeAccount, phoneIssue } from "./index.js"

describe("账号检查", () => {
  it("接受用户名、账号和足够长的密码", () => {
    expect(accountIssues({ username: "王老师", account: "wang_01", password: "secret1" })).toEqual([])
  })

  it("账号太短或带空格时不能通过", () => {
    expect(accountIssues({ username: "王老师", account: "ab", password: "secret1" }).map((item) => item.path)).toEqual(["account"])
    expect(accountIssues({ username: "王老师", account: "wang 01", password: "secret1" }).map((item) => item.path)).toEqual(["account"])
  })

  it("密码太短时不能通过", () => {
    expect(accountIssues({ username: "王老师", account: "wang", password: "123" }).map((item) => item.path)).toEqual(["password"])
  })

  it("手机号必须是 11 位", () => {
    expect(phoneIssue("13800138000")).toBeNull()
    expect(phoneIssue("1380013800")?.path).toBe("phone")
  })

  it("账号收成小写", () => {
    expect(normalizeAccount(" Wang_01 ")).toBe("wang_01")
  })
})
