/**
 * 连接这台电脑上的题库文件。
 *
 * 界面仍调用原来的题目用例和图片方法。这些调用送到本机服务，由那一个文件保存。
 * 浏览器里以前存过的题目，第一次打开时并进这个文件。
 */
import { Platform } from "react-native"
import type { PaperDraft, PaperUseCases } from "@xiaochugao/application/papers"
import { createQuestionUseCases, type QuestionDetail, type QuestionUseCases } from "@xiaochugao/application/questions"
import type { AccountUseCases, StoredAccount } from "@xiaochugao/application/accounts"
import type { SqliteQuestionBank } from "@xiaochugao/application/sqlite"
import { normalizeQuestion, type QuestionDraft } from "@xiaochugao/domain"
import { readDeviceValue, writeDeviceValue } from "./deviceStore.js"
import { openQuestionBank, QUESTION_BANK_FILE } from "./openQuestionBank.js"
import * as SQLite from "expo-sqlite"

const MERGED_KEY = "xiaochugao.mergedToFile"
const SERVER_KEY = "xiaochugao.serverOrigin"

/** 手机还没有填写电脑地址。界面据此显示连接页，而不是普通错误。 */
export class ServerAddressNeeded extends Error {
  constructor() {
    super("请先填写电脑上的题库地址")
    this.name = "ServerAddressNeeded"
  }
}

export interface LibraryPlace {
  file: string
  shareUrl: string
}

/** 界面读写图片时用到的两个方法。题目本身走题目用例。 */
export interface BankFiles {
  readImage(id: string): Promise<string | null>
  addImage(id: string, body?: string): Promise<void>
}

export interface SharedLibrary {
  library: LibraryPlace
  questions: QuestionUseCases
  papers: PaperUseCases
  accounts: AccountUseCases
  bank: BankFiles
}

/** 手机记下电脑地址。地址可以带或不带末尾的 /api/bank。 */
export async function rememberServer(address: string): Promise<void> {
  const next = normalizeOrigin(address)
  await writeDeviceValue(SERVER_KEY, next)
  origin = next
}

export async function forgetServer(): Promise<void> {
  origin = ""
  await writeDeviceValue(SERVER_KEY, null)
}

export async function openSharedBank(): Promise<SharedLibrary> {
  origin = await resolveOrigin()
  const library = await request<LibraryPlace>("GET")
  if (Platform.OS === "web") await mergeBrowserBank()
  return {
    library,
    questions: remoteQuestions(),
    papers: remotePapers(),
    accounts: remoteAccounts(),
    bank: {
      readImage: (id) => call<string | null>("images.read", id),
      addImage: async (id, body) => {
        await call("images.add", id, body ?? "")
      },
    },
  }
}

function remoteQuestions(): QuestionUseCases {
  return {
    list: (request) => call("questions.list", request),
    get: (id) => call("questions.get", id),
    normalize(draft: QuestionDraft) {
      return normalizeQuestion(draft)
    },
    create: (draft) => call("questions.create", draft),
    update: (id, draft, basedOnUpdatedAt) => call("questions.update", id, draft, basedOnUpdatedAt),
    copy: (id) => call("questions.copy", id),
    remove: (id) => call("questions.remove", id),
  }
}

function remotePapers(): PaperUseCases {
  return {
    list: () => call("papers.list"),
    get: (id) => call("papers.get", id),
    save: (draft: PaperDraft) => call("papers.save", draft),
    remove: async (id) => {
      await call("papers.remove", id)
    },
  }
}

function remoteAccounts(): AccountUseCases {
  return {
    register: (input) => call("accounts.register", input),
    login: (input) => call("accounts.login", input),
    bindPhone: (id, phone) => call("accounts.bindPhone", id, phone),
    resetPassword: (input) => call("accounts.resetPassword", input),
    current: (id) => call("accounts.current", id),
  }
}

/** 把这个浏览器里的旧题库交到电脑上的文件。交过一次就不再读浏览器里的库。 */
async function mergeBrowserBank(): Promise<void> {
  if (await readDeviceValue(MERGED_KEY) === "1") return
  const local = await readBrowserBank()
  for (const batch of local.questions) {
    await call("merge", { questions: [batch.question], images: batch.images, users: [] })
  }
  if (local.users.length > 0) await call("merge", { questions: [], images: [], users: local.users })
  await writeDeviceValue(MERGED_KEY, "1")
}

async function readBrowserBank(): Promise<{
  questions: { question: QuestionDetail; images: { id: string; body: string }[] }[]
  users: StoredAccount[]
}> {
  let bank: SqliteQuestionBank
  try {
    bank = await openQuestionBank()
  } catch {
    return { questions: [], users: [] }
  }
  const questions = createQuestionUseCases(bank)
  const batches: { question: QuestionDetail; images: { id: string; body: string }[] }[] = []
  const pageSize = 50
  let offset = 0
  let total = Number.POSITIVE_INFINITY
  while (offset < total) {
    const page = await questions.list({ offset, limit: pageSize })
    total = page.total
    for (const item of page.items) {
      const result = await questions.get(item.id)
      if (!result.ok) continue
      const images: { id: string; body: string }[] = []
      for (const id of [...result.value.imageIds, ...result.value.answerImageIds]) {
        const body = await bank.readImage(id)
        if (body != null) images.push({ id, body })
      }
      batches.push({ question: result.value, images })
    }
    offset += page.items.length
    if (page.items.length === 0) break
  }
  return { questions: batches, users: await readUsers() }
}

async function readUsers(): Promise<StoredAccount[]> {
  // 账号存在同一张库里。用例没有「列出全部账号」，这里直接读表，只在搬迁时用一次。
  try {
    const db = await SQLite.openDatabaseAsync(QUESTION_BANK_FILE)
    const rows = await db.getAllAsync<{
      id: string
      username: string
      account: string
      password_hash: string
      phone: string | null
    }>("SELECT id, username, account, password_hash, phone FROM users")
    return rows.map((row) => ({
      id: row.id,
      username: row.username,
      account: row.account,
      passwordHash: row.password_hash,
      phone: row.phone,
    }))
  } catch {
    return []
  }
}

let origin = ""

async function resolveOrigin(): Promise<string> {
  if (Platform.OS === "web") return ""
  const saved = await readDeviceValue(SERVER_KEY)
  if (!saved) throw new ServerAddressNeeded()
  return saved
}

function normalizeOrigin(address: string): string {
  const trimmed = address.trim().replace(/\/+$/, "").replace(/\/api\/bank$/, "")
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) {
    throw new Error("地址要以 http:// 开头，例如 http://10.63.183.165:8090")
  }
  return trimmed
}

async function request<T>(method: "GET"): Promise<T> {
  const response = await bankFetch({ method })
  return readResponse<T>(response)
}

function call<T>(op: string, ...args: unknown[]): Promise<T> {
  return bankFetch({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ op, args }),
  }).then(readResponse<T>)
}

function bankFetch(init: RequestInit): Promise<Response> {
  return fetch(`${origin}/api/bank`, init).catch(() => {
    throw new Error("连不上这台电脑。请确认地址，以及电脑上的题库已经打开。")
  })
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null
    throw new Error(body?.message ?? "这台电脑上的题库还没打开")
  }
  const body = await response.json() as { value: T }
  return body.value
}
