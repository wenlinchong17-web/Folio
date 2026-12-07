/**
 * 账号用例。
 *
 * 界面调用 register、login、bindPhone、resetPassword。
 * 这一份检查字段、核对密码，再交给账号存储。它不画页面，也不写 SQL。
 */

import { accountIssues, normalizeAccount, phoneIssue } from "@xiaochugao/domain"
import type { AccountIssue } from "@xiaochugao/domain"
import type { PasswordHasher } from "./passwordHash.js"

export interface AccountProfile {
  id: string
  username: string
  account: string
  phone: string | null
}

export interface StoredAccount extends AccountProfile {
  passwordHash: string
}

export interface AccountStore {
  findByAccount(account: string): Promise<StoredAccount | null>
  findById(id: string): Promise<StoredAccount | null>
  insert(account: StoredAccount): Promise<"duplicate" | null>
  updatePhone(id: string, phone: string): Promise<boolean>
  updatePassword(id: string, passwordHash: string): Promise<boolean>
}

export interface AccountIds {
  userId(): string
}

export interface AccountFailure {
  code: "VALIDATION" | "ACCOUNT_TAKEN" | "INVALID_LOGIN" | "PHONE_MISMATCH"
  message: string
  issues: AccountIssue[]
}

export type AccountResult<T> =
  | { ok: true; value: T }
  | { ok: false; failure: AccountFailure }

export interface AccountUseCases {
  register(input: { username: string; account: string; password: string }): Promise<AccountResult<AccountProfile>>
  login(input: { account: string; password: string }): Promise<AccountResult<AccountProfile>>
  bindPhone(id: string, phone: string): Promise<AccountResult<AccountProfile>>
  /** 用账号和已绑定的手机号设置新密码。手机号对不上时不说明是哪一项错了。 */
  resetPassword(input: { account: string; phone: string; password: string }): Promise<AccountResult<AccountProfile>>
  current(id: string): Promise<AccountProfile | null>
}

export function createAccountUseCases(deps: {
  store: AccountStore
  hasher: PasswordHasher
  ids: AccountIds
}): AccountUseCases {
  return {
    async register(input) {
      const issues = accountIssues(input)
      if (issues.length > 0) return invalid(issues)
      const account = normalizeAccount(input.account)
      const existing = await deps.store.findByAccount(account)
      if (existing) return taken()
      const stored: StoredAccount = {
        id: deps.ids.userId(),
        username: input.username.trim(),
        account,
        passwordHash: await deps.hasher.hash(input.password),
        phone: null,
      }
      const duplicate = await deps.store.insert(stored)
      if (duplicate) return taken()
      return ok(profile(stored))
    },

    async login(input) {
      const account = normalizeAccount(input.account)
      const stored = account ? await deps.store.findByAccount(account) : null
      if (!stored || !(await deps.hasher.verify(input.password, stored.passwordHash))) {
        return failure("INVALID_LOGIN", "账号或密码不正确")
      }
      return ok(profile(stored))
    },

    async bindPhone(id, phone) {
      const issue = phoneIssue(phone)
      if (issue) return invalid([issue])
      const stored = await deps.store.findById(id)
      if (!stored) return failure("INVALID_LOGIN", "请重新登录")
      const nextPhone = phone.trim()
      const updated = await deps.store.updatePhone(id, nextPhone)
      if (!updated) return failure("INVALID_LOGIN", "请重新登录")
      return ok({ ...profile(stored), phone: nextPhone })
    },

    async resetPassword(input) {
      const phone = phoneIssue(input.phone)
      const password = accountIssues({ username: "用户", account: "user01", password: input.password })
        .filter((item) => item.path === "password")
      const issues = [...(phone ? [phone] : []), ...password]
      if (issues.length > 0) return invalid(issues)
      const stored = await deps.store.findByAccount(normalizeAccount(input.account))
      if (!stored || stored.phone !== input.phone.trim()) {
        return failure("PHONE_MISMATCH", "账号和手机号对不上")
      }
      const updated = await deps.store.updatePassword(stored.id, await deps.hasher.hash(input.password))
      if (!updated) return failure("PHONE_MISMATCH", "账号和手机号对不上")
      return ok(profile(stored))
    },

    async current(id) {
      const stored = await deps.store.findById(id)
      return stored ? profile(stored) : null
    },
  }
}

function profile(account: StoredAccount): AccountProfile {
  return { id: account.id, username: account.username, account: account.account, phone: account.phone }
}

function ok(value: AccountProfile): AccountResult<AccountProfile> {
  return { ok: true, value }
}

function invalid(issues: AccountIssue[]): AccountResult<never> {
  return failure("VALIDATION", issues[0]?.message ?? "请检查填写的内容", issues)
}

function taken(): AccountResult<never> {
  return failure("ACCOUNT_TAKEN", "这个账号已经注册")
}

function failure(code: AccountFailure["code"], message: string, issues: AccountIssue[] = []): AccountResult<never> {
  return { ok: false, failure: { code, message, issues } }
}
