import { describe, expect, it } from "vitest"
import { createAccountUseCases, type AccountStore, type StoredAccount } from "./accountUseCases.js"
import type { PasswordHasher } from "./passwordHash.js"

const hasher: PasswordHasher = {
  async hash(password) {
    return `test:${password}`
  },
  async verify(password, passwordHash) {
    return passwordHash === `test:${password}`
  },
}

describe("账号用例", () => {
  it("注册后可以用账号密码登录，用户名保留", async () => {
    const accounts = createAccountUseCases({ store: memoryAccounts(), hasher, ids: sequence() })
    const registered = await accounts.register({ username: "王老师", account: "Wang_01", password: "secret1" })
    expect(registered.ok).toBe(true)
    if (!registered.ok) return
    expect(registered.value.account).toBe("wang_01")
    expect(registered.value.phone).toBeNull()

    const loggedIn = await accounts.login({ account: "wang_01", password: "secret1" })
    expect(loggedIn.ok && loggedIn.value.username).toBe("王老师")
    const wrong = await accounts.login({ account: "wang_01", password: "nope" })
    expect(wrong.ok).toBe(false)
  })

  it("同一个账号不能注册两次", async () => {
    const accounts = createAccountUseCases({ store: memoryAccounts(), hasher, ids: sequence() })
    await accounts.register({ username: "王老师", account: "wang", password: "secret1" })
    const again = await accounts.register({ username: "李老师", account: "WANG", password: "secret2" })
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.failure.code).toBe("ACCOUNT_TAKEN")
  })

  it("绑定手机号后，可以用账号和手机号重置密码", async () => {
    const accounts = createAccountUseCases({ store: memoryAccounts(), hasher, ids: sequence() })
    const registered = await accounts.register({ username: "王老师", account: "wang", password: "secret1" })
    if (!registered.ok) throw new Error("注册失败")
    const bound = await accounts.bindPhone(registered.value.id, "13800138000")
    expect(bound.ok && bound.value.phone).toBe("13800138000")

    const reset = await accounts.resetPassword({ account: "wang", phone: "13800138000", password: "newpass" })
    expect(reset.ok).toBe(true)
    const oldPassword = await accounts.login({ account: "wang", password: "secret1" })
    const newPassword = await accounts.login({ account: "wang", password: "newpass" })
    expect(oldPassword.ok).toBe(false)
    expect(newPassword.ok).toBe(true)
  })

  it("没绑定手机号，或手机号不对，不能重置", async () => {
    const accounts = createAccountUseCases({ store: memoryAccounts(), hasher, ids: sequence() })
    await accounts.register({ username: "王老师", account: "wang", password: "secret1" })
    const missing = await accounts.resetPassword({ account: "wang", phone: "13800138000", password: "newpass" })
    const wrong = await accounts.resetPassword({ account: "nobody", phone: "13800138000", password: "newpass" })
    expect(missing.ok).toBe(false)
    expect(wrong.ok).toBe(false)
  })
})

function memoryAccounts(): AccountStore {
  const rows = new Map<string, StoredAccount>()
  return {
    async findByAccount(account) {
      return [...rows.values()].find((item) => item.account === account) ?? null
    },
    async findById(id) {
      return rows.get(id) ?? null
    },
    async insert(account) {
      if ([...rows.values()].some((item) => item.account === account.account)) return "duplicate"
      rows.set(account.id, account)
      return null
    },
    async updatePhone(id, phone) {
      const current = rows.get(id)
      if (!current) return false
      rows.set(id, { ...current, phone })
      return true
    },
    async updatePassword(id, passwordHash) {
      const current = rows.get(id)
      if (!current) return false
      rows.set(id, { ...current, passwordHash })
      return true
    },
  }
}

function sequence(): { userId(): string } {
  let next = 0
  return {
    userId() {
      next += 1
      return `user_${next}`
    },
  }
}
