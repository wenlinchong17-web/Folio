/**
 * SQLite 题库。
 *
 * 它实现和内存题库相同的依赖：题目存储、图片、试卷来源、标识、时间和一次写入的提交。
 * 用例不用改。换的是数据放在哪：这里是一张张表，而不是 Map。
 *
 * 这一份不绑定某一台设备的数据库。它只调用下面的 SqlDatabase。
 * 电脑上的测试用 Node 自带的 SQLite 实现这个接口。iPad 以后用自己的 SQLite 驱动实现同一份接口。
 *
 * 它调用领域包的 scoreToHalfUnits 和 scoreFromHalfUnits。
 * 3 分在表里记成 6，2.5 分记成 5。读出来再换回老师看到的数字。
 * 它不调用 validateQuestion。不合规则的题目由用例在写入前拒绝。
 */

import { scoreFromHalfUnits, scoreToHalfUnits } from "@xiaochugao/domain"
import type { Answer, Option } from "@xiaochugao/domain"
import type { QuestionImages, QuestionLinks, QuestionUseCaseDeps } from "./questionUseCases.js"
import type { AccountStore, StoredAccount } from "./accountUseCases.js"
import type { QuestionListItem, QuestionQuery, QuestionStore, StoredQuestion } from "./questionStore.js"

/** 绑定到 SQL 语句里的值。问号的位置和数组顺序一致，题目文字不会拼进 SQL。 */
export type SqlValue = string | number | null

/**
 * 一条数据库连接。
 * exec 执行没有返回行的语句，例如建表和开始事务。
 * run 执行插入、修改、删除，并告知改了几行。
 * get 读取一行，没有时返回 undefined。all 读取多行。
 */
export interface SqlDatabase {
  exec(sql: string): Promise<void>
  run(sql: string, params?: SqlValue[]): Promise<{ changes: number }>
  get<T extends object>(sql: string, params?: SqlValue[]): Promise<T | undefined>
  all<T extends object>(sql: string, params?: SqlValue[]): Promise<T[]>
}

/**
 * 第一次打开数据库时执行。
 * 已有这些表时不会重建，所以老师已经保存的题目还在。
 */
export const QUESTION_BANK_SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  stage TEXT NOT NULL,
  subject TEXT NOT NULL,
  grade TEXT,
  chapter TEXT,
  type TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  score_half INTEGER NOT NULL,
  stem TEXT NOT NULL,
  analysis TEXT NOT NULL,
  options_json TEXT NOT NULL,
  answer_json TEXT NOT NULL,
  image_ids_json TEXT NOT NULL,
  answer_image_ids_json TEXT NOT NULL DEFAULT '[]',
  body TEXT NOT NULL DEFAULT '文字',
  search_text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS question_knowledge (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  point TEXT NOT NULL,
  PRIMARY KEY (question_id, position)
);

CREATE TABLE IF NOT EXISTS question_tags (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  tag TEXT NOT NULL,
  PRIMARY KEY (question_id, position)
);

CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  owner_id TEXT,
  body TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_sources (
  item_id TEXT PRIMARY KEY,
  question_id TEXT REFERENCES questions(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS questions_by_updated ON questions(updated_at, id);
CREATE INDEX IF NOT EXISTS questions_by_score ON questions(score_half, id);
CREATE INDEX IF NOT EXISTS question_knowledge_by_point ON question_knowledge(point, question_id);
CREATE INDEX IF NOT EXISTS question_tags_by_tag ON question_tags(tag, question_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  account TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  phone TEXT
);

CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  grouping TEXT NOT NULL,
  stage TEXT,
  subject TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS paper_questions (
  paper_id TEXT NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  question_id TEXT NOT NULL,
  PRIMARY KEY (paper_id, position)
);
`

/** SQLite 题库比用例依赖多出来的方法，给测试和试调用使用。它们都是异步的。 */
export interface SqliteQuestionBank extends QuestionUseCaseDeps {
  accounts: AccountStore
  /** 放进一张还没有所有者的图片。body 目前存在表里，安装包以后改成沙盒文件。 */
  addImage(id: string, body?: string): Promise<void>
  /** 读出图片内容。扫描导入把原图存成 data URL，界面用它对照显示。没有这张图时返回 null。 */
  readImage(id: string): Promise<string | null>
  /** 查看图片属于谁。图片不存在时返回 null。ownerId 为 null 表示还没被题目使用。 */
  imageRecord(id: string): Promise<{ ownerId: string | null } | null>
  /** 模拟一份试卷副本记录了来源题目。 */
  addPaperReference(questionId: string, itemId: string): Promise<void>
  /**
   * 查看某份副本的来源。
   * 没登记过这份副本时返回 undefined。登记过、原题已删除时返回 null。
   */
  paperSource(itemId: string): Promise<string | null | undefined>
}

interface ListRow {
  id: string
  stage: string
  subject: string
  grade: string | null
  chapter: string | null
  type: string
  difficulty: string
  score_half: number
  stem: string
  image_ids_json: string
  updated_at: string
}

interface QuestionRow {
  id: string
  stage: string
  subject: string
  grade: string | null
  chapter: string | null
  type: string
  difficulty: string
  score_half: number
  stem: string
  analysis: string
  options_json: string
  answer_json: string
  image_ids_json: string
  answer_image_ids_json: string
  body: string
  created_at: string
  updated_at: string
}

/**
 * 已经用过的编号。重新打开题库时接着往后编，避免新题又从 1 开始，和库里的题撞号。
 * 手工指定的标识，例如测试里的 q_file，不参与这段计数。
 */
/** 已经写入的编号若比内存里的计数更大，就把计数抬到它，避免下一道新题撞上这个编号。 */
function rememberSerial(current: number, id: string, prefix: string): number {
  if (!id.startsWith(prefix)) return current
  const value = Number(id.slice(prefix.length))
  if (!Number.isInteger(value) || value < current) return current
  return value
}

async function highestSerial(db: SqlDatabase, table: "questions" | "images", prefix: string): Promise<number> {
  const sql = table === "questions" ? "SELECT id FROM questions" : "SELECT id FROM images"
  const rows = await db.all<{ id: string }>(sql)
  let highest = 0
  for (const row of rows) {
    if (!row.id.startsWith(prefix)) continue
    const value = Number(row.id.slice(prefix.length))
    if (Number.isInteger(value) && value > highest) highest = value
  }
  return highest
}

/** 已经建过表的题库没有答案图片这一列。补上一列，旧题的答案图片为空。 */
async function ensureAnswerImageColumn(db: SqlDatabase): Promise<void> {
  const columns = await db.all<{ name: string }>("PRAGMA table_info(questions)")
  if (columns.some((column) => column.name === "answer_image_ids_json")) return
  await db.exec("ALTER TABLE questions ADD COLUMN answer_image_ids_json TEXT NOT NULL DEFAULT '[]'")
}

/** 已经建过表的题库没有「文字 / 图片」这一列。旧题都是文字题。 */
async function ensureBodyColumn(db: SqlDatabase): Promise<void> {
  const columns = await db.all<{ name: string }>("PRAGMA table_info(questions)")
  if (columns.some((column) => column.name === "body")) return
  await db.exec("ALTER TABLE questions ADD COLUMN body TEXT NOT NULL DEFAULT '文字'")
}

/** 打开一张已经建好表的连接。now 可以传入固定时间，测试才不依赖当时的时钟。 */
export async function createSqliteQuestionBank(
  db: SqlDatabase,
  options?: { now?: () => string },
): Promise<SqliteQuestionBank> {
  await db.exec(QUESTION_BANK_SCHEMA)
  await ensureAnswerImageColumn(db)
  await ensureBodyColumn(db)
  let questionSerial = await highestSerial(db, "questions", "q_sql_")
  let imageSerial = await highestSerial(db, "images", "img_sql_")
  let transactionDepth = 0

  async function transaction<T>(work: () => Promise<T>): Promise<T> {
    const owns = transactionDepth === 0
    if (owns) await db.exec("BEGIN")
    transactionDepth += 1
    try {
      const result = await work()
      if (owns) await db.exec("COMMIT")
      return result
    } catch (error) {
      if (owns) await db.exec("ROLLBACK")
      throw error
    } finally {
      transactionDepth -= 1
    }
  }

  const store: QuestionStore = {
    async list(query) {
      const where = filters(query)
      const orderColumn = query.sort === "score" ? "score_half" : "updated_at"
      const direction = query.order === "asc" ? "ASC" : "DESC"
      const totalRow = await db.get<{ total: number }>(
        `SELECT COUNT(*) AS total FROM questions ${where.sql}`,
        where.params,
      )
      const rows = await db.all<ListRow>(
        `SELECT id, stage, subject, grade, chapter, type, difficulty, score_half, stem, image_ids_json, updated_at
         FROM questions ${where.sql}
         ORDER BY ${orderColumn} ${direction}, id ASC
         LIMIT ? OFFSET ?`,
        [...where.params, query.limit, query.offset],
      )
      return {
        total: Number(totalRow?.total ?? 0),
        items: rows.map(toListItem),
      }
    },

    async findById(id) {
      return readQuestion(db, id)
    },

    async insert(question) {
      questionSerial = rememberSerial(questionSerial, question.id, "q_sql_")
      return transaction(async () => {
        const existing = await db.get<{ id: string }>("SELECT id FROM questions WHERE id = ?", [question.id])
        if (existing) return "duplicate"
        await writeQuestion(db, question)
        return null
      })
    },

    async replace(question, expectedUpdatedAt) {
      return transaction(async () => {
        const current = await db.get<{ updated_at: string }>("SELECT updated_at FROM questions WHERE id = ?", [question.id])
        if (!current) return "missing"
        if (current.updated_at !== expectedUpdatedAt) return "stale"
        const result = await db.run(
          `UPDATE questions SET
             stage = ?, subject = ?, grade = ?, chapter = ?, type = ?, difficulty = ?, score_half = ?,
             stem = ?, analysis = ?, options_json = ?, answer_json = ?, image_ids_json = ?, answer_image_ids_json = ?, body = ?, search_text = ?,
             updated_at = ?
           WHERE id = ? AND updated_at = ?`,
          [...questionValues(question), question.updatedAt, question.id, expectedUpdatedAt],
        )
        if (result.changes === 0) return "stale"
        await replaceWords(db, "question_knowledge", "point", question.id, question.knowledgePoints)
        await replaceWords(db, "question_tags", "tag", question.id, question.tags)
        return null
      })
    },

    async delete(id) {
      return transaction(async () => {
        const result = await db.run("DELETE FROM questions WHERE id = ?", [id])
        return result.changes > 0
      })
    },
  }

  const images: QuestionImages = {
    async checkAvailable(imageIds, ownerId) {
      for (const imageId of imageIds) {
        const image = await db.get<{ owner_id: string | null }>("SELECT owner_id FROM images WHERE id = ?", [imageId])
        if (!image) return "missing"
        if (image.owner_id !== null && image.owner_id !== ownerId) return "owned"
      }
      return "ok"
    },

    async duplicate(imageIds) {
      return transaction(async () => {
        const copies: string[] = []
        for (const imageId of imageIds) {
          const image = await db.get<{ body: string }>("SELECT body FROM images WHERE id = ?", [imageId])
          if (!image) throw new Error(`图片不存在：${imageId}`)
          imageSerial += 1
          const copyId = `img_sql_${imageSerial}`
          await db.run("INSERT INTO images (id, owner_id, body) VALUES (?, NULL, ?)", [copyId, image.body])
          copies.push(copyId)
        }
        return copies
      })
    },

    async attach(imageIds, questionId) {
      await transaction(async () => {
        for (const imageId of imageIds) {
          const image = await db.get<{ owner_id: string | null }>("SELECT owner_id FROM images WHERE id = ?", [imageId])
          if (!image) throw new Error(`图片不存在：${imageId}`)
          if (image.owner_id !== null && image.owner_id !== questionId) {
            throw new Error(`图片已经属于其他内容：${imageId}`)
          }
          await db.run("UPDATE images SET owner_id = ? WHERE id = ?", [questionId, imageId])
        }
      })
    },

    async detach(imageIds) {
      await transaction(async () => {
        for (const imageId of imageIds) await db.run("DELETE FROM images WHERE id = ?", [imageId])
      })
    },
  }

  const links: QuestionLinks = {
    async countReferences(questionId) {
      const row = await db.get<{ total: number }>(
        "SELECT COUNT(*) AS total FROM paper_sources WHERE question_id = ?",
        [questionId],
      )
      return Number(row?.total ?? 0)
    },

    async clearSource(questionId) {
      await transaction(async () => {
        await db.run("UPDATE paper_sources SET question_id = NULL WHERE question_id = ?", [questionId])
      })
    },
  }

  return {
    store,
    images,
    links,
    accounts: sqliteAccounts(db),
    ids: {
      questionId() {
        questionSerial += 1
        return `q_sql_${questionSerial}`
      },
      now: options?.now ?? localTimestamp,
    },
    run: transaction,
    async addImage(id, body = "") {
      imageSerial = rememberSerial(imageSerial, id, "img_sql_")
      await transaction(async () => {
        const existing = await db.get<{ id: string }>("SELECT id FROM images WHERE id = ?", [id])
        if (existing) throw new Error(`图片标识重复：${id}`)
        await db.run("INSERT INTO images (id, owner_id, body) VALUES (?, NULL, ?)", [id, body])
      })
    },
    async readImage(id) {
      const image = await db.get<{ body: string }>("SELECT body FROM images WHERE id = ?", [id])
      return image?.body ?? null
    },
    async imageRecord(id) {
      const image = await db.get<{ owner_id: string | null }>("SELECT owner_id FROM images WHERE id = ?", [id])
      if (!image) return null
      return { ownerId: image.owner_id }
    },
    async addPaperReference(questionId, itemId) {
      await transaction(async () => {
        await db.run(
          `INSERT INTO paper_sources (item_id, question_id) VALUES (?, ?)
           ON CONFLICT(item_id) DO UPDATE SET question_id = excluded.question_id`,
          [itemId, questionId],
        )
      })
    },
    async paperSource(itemId) {
      const row = await db.get<{ question_id: string | null }>(
        "SELECT question_id FROM paper_sources WHERE item_id = ?",
        [itemId],
      )
      if (!row) return undefined
      return row.question_id
    },
  }
}

/** 精确条件、知识点、标签和搜索拼成 WHERE。值全部走参数，不拼进句子。 */
function filters(query: QuestionQuery): { sql: string; params: SqlValue[] } {
  const clauses: string[] = []
  const params: SqlValue[] = []
  const exact = (column: string, value: string | undefined) => {
    if (value === undefined) return
    clauses.push(`${column} = ?`)
    params.push(value)
  }
  const like = (column: string, value: string | undefined) => {
    if (value === undefined || value === "") return
    clauses.push(`lower(ifnull(${column}, '')) LIKE ? ESCAPE '\\'`)
    params.push(`%${escapeLike(value.toLowerCase())}%`)
  }
  exact("stage", query.stage)
  exact("subject", query.subject)
  exact("grade", query.grade)
  exact("type", query.type)
  exact("difficulty", query.difficulty)
  exact("chapter", query.chapter)
  like("type", query.typeKeyword)
  like("grade", query.gradeKeyword)
  like("chapter", query.chapterKeyword)
  for (const point of query.knowledge ?? []) {
    clauses.push("EXISTS (SELECT 1 FROM question_knowledge WHERE question_id = questions.id AND point = ?)")
    params.push(point)
  }
  for (const tag of query.tag ?? []) {
    clauses.push("EXISTS (SELECT 1 FROM question_tags WHERE question_id = questions.id AND tag = ?)")
    params.push(tag)
  }
  if (query.q !== undefined && query.q !== "") {
    clauses.push("search_text LIKE ? ESCAPE '\\'")
    params.push(`%${escapeLike(query.q.toLowerCase())}%`)
  }
  return { sql: clauses.length === 0 ? "" : `WHERE ${clauses.join(" AND ")}`, params }
}

/** 百分号和下划线在 LIKE 里是通配符。老师搜索这两个字符时，把它们当成普通文字。 */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`)
}

async function writeQuestion(db: SqlDatabase, question: StoredQuestion): Promise<void> {
  await db.run(
    `INSERT INTO questions (
       id, stage, subject, grade, chapter, type, difficulty, score_half,
       stem, analysis, options_json, answer_json, image_ids_json, answer_image_ids_json, body, search_text, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [question.id, ...questionValues(question), question.createdAt, question.updatedAt],
  )
  await replaceWords(db, "question_knowledge", "point", question.id, question.knowledgePoints)
  await replaceWords(db, "question_tags", "tag", question.id, question.tags)
}

function questionValues(question: StoredQuestion): SqlValue[] {
  return [
    question.stage,
    question.subject,
    question.grade,
    question.chapter,
    question.type,
    question.difficulty,
    scoreToHalfUnits(question.score),
    question.stem,
    question.analysis,
    JSON.stringify(question.options),
    JSON.stringify(question.answer),
    JSON.stringify(question.imageIds),
    JSON.stringify(question.answerImageIds),
    question.body,
    searchText(question),
  ]
}

async function replaceWords(
  db: SqlDatabase,
  table: "question_knowledge" | "question_tags",
  column: "point" | "tag",
  questionId: string,
  words: string[],
): Promise<void> {
  await db.run(`DELETE FROM ${table} WHERE question_id = ?`, [questionId])
  for (let position = 0; position < words.length; position += 1) {
    const word = words[position]
    if (word === undefined) continue
    await db.run(`INSERT INTO ${table} (question_id, position, ${column}) VALUES (?, ?, ?)`, [questionId, position, word])
  }
}

async function readQuestion(db: SqlDatabase, id: string): Promise<StoredQuestion | null> {
  const row = await db.get<QuestionRow>("SELECT * FROM questions WHERE id = ?", [id])
  if (!row) return null
  const knowledge = await db.all<{ point: string }>(
    "SELECT point FROM question_knowledge WHERE question_id = ? ORDER BY position",
    [id],
  )
  const tags = await db.all<{ tag: string }>(
    "SELECT tag FROM question_tags WHERE question_id = ? ORDER BY position",
    [id],
  )
  return {
    id: row.id,
    stage: row.stage,
    subject: row.subject,
    grade: row.grade,
    chapter: row.chapter,
    type: row.type,
    difficulty: row.difficulty,
    knowledgePoints: knowledge.map((item) => item.point),
    tags: tags.map((item) => item.tag),
    score: scoreFromHalfUnits(row.score_half),
    stem: row.stem,
    options: JSON.parse(row.options_json) as Option[],
    answer: JSON.parse(row.answer_json) as Answer,
    analysis: row.analysis,
    imageIds: JSON.parse(row.image_ids_json) as string[],
    answerImageIds: JSON.parse(row.answer_image_ids_json || "[]") as string[],
    body: row.body === "图片" ? "图片" : "文字",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toListItem(row: ListRow): QuestionListItem {
  return {
    id: row.id,
    stage: row.stage,
    subject: row.subject,
    grade: row.grade,
    chapter: row.chapter,
    type: row.type,
    difficulty: row.difficulty,
    score: scoreFromHalfUnits(row.score_half),
    stem: row.stem,
    previewImageId: firstImageId(row.image_ids_json),
    updatedAt: row.updated_at,
  }
}

function firstImageId(json: string): string | null {
  const ids = JSON.parse(json || "[]") as unknown
  if (!Array.isArray(ids)) return null
  const first = ids[0]
  return typeof first === "string" && first.length > 0 ? first : null
}

/** 和内存题库的搜索同一规则：各段用换行隔开，英文换成小写。 */
function searchText(question: StoredQuestion): string {
  const pieces = [question.stem, question.chapter ?? "", question.analysis]
  for (const option of question.options) pieces.push(option.key, option.text)
  pieces.push(...answerPieces(question.answer))
  return pieces.join("\n").toLowerCase()
}

function answerPieces(answer: Answer): string[] {
  switch (answer.type) {
    case "单选":
      return [answer.choice]
    case "多选":
      return [...answer.choices]
    case "判断":
      return [answer.value]
    case "填空":
      return answer.blanks.flat()
    default:
      return [answer.text]
  }
}

interface UserRow {
  id: string
  username: string
  account: string
  password_hash: string
  phone: string | null
}

function sqliteAccounts(db: SqlDatabase): AccountStore {
  return {
    async findByAccount(account) {
      const row = await db.get<UserRow>("SELECT id, username, account, password_hash, phone FROM users WHERE account = ?", [account])
      return row ? toAccount(row) : null
    },
    async findById(id) {
      const row = await db.get<UserRow>("SELECT id, username, account, password_hash, phone FROM users WHERE id = ?", [id])
      return row ? toAccount(row) : null
    },
    async insert(account) {
      try {
        await db.run(
          "INSERT INTO users (id, username, account, password_hash, phone) VALUES (?, ?, ?, ?, ?)",
          [account.id, account.username, account.account, account.passwordHash, account.phone],
        )
        return null
      } catch (error) {
        const message = error instanceof Error ? error.message : ""
        if (message.includes("UNIQUE")) return "duplicate"
        throw error
      }
    },
    async updatePhone(id, phone) {
      const result = await db.run("UPDATE users SET phone = ? WHERE id = ?", [phone, id])
      return result.changes === 1
    },
    async updatePassword(id, passwordHash) {
      const result = await db.run("UPDATE users SET password_hash = ? WHERE id = ?", [passwordHash, id])
      return result.changes === 1
    },
  }
}

function toAccount(row: UserRow): StoredAccount {
  return {
    id: row.id,
    username: row.username,
    account: row.account,
    passwordHash: row.password_hash,
    phone: row.phone,
  }
}

function localTimestamp(): string {
  const date = new Date()
  const pad = (value: number, width = 2) => String(value).padStart(width, "0")
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? "+" : "-"
  const absolute = Math.abs(offsetMinutes)
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}` +
    `${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`
  )
}
