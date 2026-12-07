/**
 * 账号字段的形状和检查。
 *
 * 这里不保存密码，也不查这个账号是否已经有人注册。
 * 用户名是老师看到的称呼，账号是用来登录的。
 */

export interface AccountDraft {
  username: string
  account: string
  password: string
}

export interface AccountIssue {
  path: "username" | "account" | "password" | "phone"
  message: string
}

const ACCOUNT_PATTERN = /^[A-Za-z0-9_]{4,32}$/
const PHONE_PATTERN = /^1\d{10}$/

export function accountIssues(draft: AccountDraft): AccountIssue[] {
  const issues: AccountIssue[] = []
  const username = draft.username.trim()
  const account = draft.account.trim()
  const password = draft.password

  if (!username) issues.push({ path: "username", message: "请填写用户名" })
  else if (username.length > 20) issues.push({ path: "username", message: "用户名不超过 20 个字" })

  if (!ACCOUNT_PATTERN.test(account)) {
    issues.push({ path: "account", message: "账号用 4 到 32 位字母、数字或下划线" })
  }

  if (password.length < 6 || password.length > 64) {
    issues.push({ path: "password", message: "密码用 6 到 64 位" })
  }

  return issues
}

export function phoneIssue(phone: string): AccountIssue | null {
  if (!PHONE_PATTERN.test(phone.trim())) return { path: "phone", message: "请填写 11 位手机号" }
  return null
}

/** 登录时比较账号不区分大小写，保存前收成小写。 */
export function normalizeAccount(account: string): string {
  return account.trim().toLowerCase()
}
