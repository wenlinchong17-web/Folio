/**
 * 这台电脑上的题库服务。
 *
 * 题目、图片和账号都写进一个 SQLite 文件。浏览器、手机和平板连的是这一份，不再各存各的。
 * 界面把操作发给这里，事务在这一进程里完成。
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { mkdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { networkInterfaces } from "node:os"
import { homedir } from "node:os"
import { join } from "node:path"
import { createAccountUseCases } from "@xiaochugao/application/accounts"
import type { StoredAccount } from "@xiaochugao/application/accounts"
import { passwordHasher } from "@xiaochugao/application/passwords"
import { createPaperUseCases } from "@xiaochugao/application/papers"
import { createQuestionUseCases } from "@xiaochugao/application/questions"
import type { StoredQuestion } from "@xiaochugao/application/store"
import { createSqliteQuestionBank, type SqlDatabase, type SqlValue } from "@xiaochugao/application/sqlite"

const directory = join(homedir(), "Documents", "小初高题库")
const file = join(directory, "bank.sqlite")
const port = Number(process.env.BANK_PORT ?? 8092)
const webPort = Number(process.env.WEB_PORT ?? 8090)

mkdirSync(directory, { recursive: true })
const sqlite = new DatabaseSync(file)
sqlite.exec("PRAGMA journal_mode = WAL;")
const bank = await createSqliteQuestionBank(nodeDatabase(sqlite))
const questions = createQuestionUseCases(bank)
const papers = createPaperUseCases({
  db: nodeDatabase(sqlite),
  questions,
  ids: { paperId: () => `paper_${crypto.randomUUID()}` },
})
const accounts = createAccountUseCases({
  store: bank.accounts,
  hasher: passwordHasher,
  ids: { userId: () => `user_${crypto.randomUUID()}` },
})

const library = {
  file,
  shareUrl: shareUrl(webPort),
}

let tail: Promise<void> = Promise.resolve()

const server = createServer((request, response) => {
  const path = (request.url ?? "").split("?")[0]
  if (path !== "/api/bank") {
    respond(response, 404, { message: "没有这个地址" })
    return
  }
  if (request.method === "GET") {
    respond(response, 200, { value: library })
    return
  }
  if (request.method !== "POST") {
    respond(response, 405, { message: "请用 POST" })
    return
  }
  void exclusive(async () => {
    const body = await readJson(request)
    const op = typeof body.op === "string" ? body.op : ""
    const args = Array.isArray(body.args) ? body.args : []
    const value = await dispatch(op, args)
    respond(response, 200, { value })
  }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "题库没有完成这次操作"
    respond(response, 400, { message })
  })
})

server.listen(port, "127.0.0.1", () => {
  console.log(`题库文件 ${file}`)
  console.log(`同一 Wi-Fi 打开 ${library.shareUrl}`)
})

async function dispatch(op: string, args: unknown[]): Promise<unknown> {
  switch (op) {
    case "questions.list":
      return questions.list(asRecord(args[0]))
    case "questions.get":
      return questions.get(asString(args[0]))
    case "questions.create":
      return questions.create(asRecord(args[0]))
    case "questions.update":
      return questions.update(asString(args[0]), asRecord(args[1]), asString(args[2]))
    case "questions.copy":
      return questions.copy(asString(args[0]))
    case "questions.remove":
      return questions.remove(asString(args[0]))
    case "papers.list":
      return papers.list()
    case "papers.get":
      return papers.get(asString(args[0]))
    case "papers.save":
      return papers.save(asPaperDraft(args[0]))
    case "papers.remove":
      await papers.remove(asString(args[0]))
      return null
    case "images.read":
      return bank.readImage(asString(args[0]))
    case "images.add":
      await bank.addImage(asString(args[0]), typeof args[1] === "string" ? args[1] : "")
      return null
    case "accounts.register":
      return accounts.register(asAccountDraft(args[0]))
    case "accounts.login":
      return accounts.login({ account: textField(args[0], "account"), password: textField(args[0], "password") })
    case "accounts.bindPhone":
      return accounts.bindPhone(asString(args[0]), asString(args[1]))
    case "accounts.resetPassword":
      return accounts.resetPassword({
        account: textField(args[0], "account"),
        phone: textField(args[0], "phone"),
        password: textField(args[0], "password"),
      })
    case "accounts.current":
      return accounts.current(asString(args[0]))
    case "merge":
      return mergeLocal(args[0])
    default:
      throw new Error("不认识的操作")
  }
}

/** 把某个浏览器里已经保存的题目、图片和账号并进这个文件。已有的同名内容保留。 */
async function mergeLocal(input: unknown): Promise<{ imported: number }> {
  const body = asRecord(input)
  const images = Array.isArray(body.images) ? body.images : []
  const users = Array.isArray(body.users) ? body.users : []
  const storedQuestions = Array.isArray(body.questions) ? body.questions : []
  for (const image of images) {
    const row = asRecord(image)
    const id = asString(row.id)
    if (!id) continue
    if (await bank.imageRecord(id)) continue
    await bank.addImage(id, typeof row.body === "string" ? row.body : "")
  }
  for (const user of users) {
    const row = asRecord(user)
    const stored = toStoredAccount(row)
    if (!stored) continue
    await bank.accounts.insert(stored)
  }
  let imported = 0
  for (const item of storedQuestions) {
    const question = toStoredQuestion(item)
    if (!question) continue
    const existing = await bank.store.findById(question.id)
    if (existing?.stem === question.stem) continue
    if (existing) question.id = bank.ids.questionId()
    question.imageIds = Array.isArray(question.imageIds) ? question.imageIds : []
    question.answerImageIds = Array.isArray(question.answerImageIds) ? question.answerImageIds : []
    question.knowledgePoints = Array.isArray(question.knowledgePoints) ? question.knowledgePoints : []
    question.tags = Array.isArray(question.tags) ? question.tags : []
    question.options = Array.isArray(question.options) ? question.options : []
    question.analysis = typeof question.analysis === "string" ? question.analysis : ""
    const rejected = await bank.store.insert(question)
    if (rejected) continue
    const imageIds = [...question.imageIds, ...question.answerImageIds]
    if (imageIds.length > 0) {
      try {
        await bank.images.attach(imageIds, question.id)
      } catch {
        // 图片已经挂在别的题上时，题干仍然保存。
      }
    }
    imported += 1
  }
  return { imported }
}

function toStoredAccount(row: Record<string, unknown>): StoredAccount | null {
  const id = asString(row.id)
  const username = asString(row.username)
  const account = asString(row.account)
  const passwordHash = asString(row.passwordHash)
  if (!id || !username || !account || !passwordHash) return null
  return { id, username, account, passwordHash, phone: asString(row.phone) || null }
}

function toStoredQuestion(input: unknown): StoredQuestion | null {
  const row = asRecord(input)
  if (!asString(row.id) || !asString(row.stem) || !asString(row.type)) return null
  return row as unknown as StoredQuestion
}

function asAccountDraft(input: unknown): { username: string; account: string; password: string } {
  return {
    username: textField(input, "username"),
    account: textField(input, "account"),
    password: textField(input, "password"),
  }
}

function textField(input: unknown, key: string): string {
  const value = asRecord(input)[key]
  return typeof value === "string" ? value : ""
}

function asPaperDraft(input: unknown): { id?: string; title: string; grouping: "按题型" | "不分组"; questionIds: string[] } {
  const row = asRecord(input)
  const grouping = row.grouping === "不分组" ? "不分组" : "按题型"
  const questionIds = Array.isArray(row.questionIds) ? row.questionIds.filter((item): item is string => typeof item === "string") : []
  const id = asString(row.id)
  return { id: id || undefined, title: asString(row.title), grouping, questionIds }
}

function asRecord(input: unknown): Record<string, unknown> {
  if (input && typeof input === "object" && !Array.isArray(input)) return input as Record<string, unknown>
  return {}
}

function asString(input: unknown): string {
  return typeof input === "string" ? input : ""
}

function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const run = tail.then(work, work)
  tail = run.then(() => undefined, () => undefined)
  return run
}

function readJson(request: IncomingMessage): Promise<{ op?: unknown; args?: unknown }> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > 64 * 1024 * 1024) {
        reject(new Error("上传内容过大"))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on("end", () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as { op?: unknown; args?: unknown })
      } catch {
        reject(new Error("请求内容不是 JSON"))
      }
    })
    request.on("error", reject)
  })
}

function respond(response: ServerResponse, status: number, body: unknown) {
  if (response.writableEnded) return
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" })
  response.end(JSON.stringify(body))
}

function shareUrl(publicPort: number): string {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries ?? []) {
      const family = String(entry.family)
      if (entry.internal || (family !== "IPv4" && family !== "4")) continue
      return `http://${entry.address}:${publicPort}`
    }
  }
  return `http://localhost:${publicPort}`
}

function nodeDatabase(db: DatabaseSync): SqlDatabase {
  return {
    async exec(sql) {
      db.exec(sql)
    },
    async run(sql, params: SqlValue[] = []) {
      const result = db.prepare(sql).run(...params)
      return { changes: Number(result.changes) }
    },
    async get<T extends object>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).get(...params) as T | undefined
    },
    async all<T extends object>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[]
    },
  }
}
