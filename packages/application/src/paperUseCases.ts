/**
 * 保存试卷配置。
 *
 * 记下标题、排列方式和题目顺序。题目内容仍在题库里，打开试卷时再按标识读出来。
 * 这样老师可以关掉页面，以后再打开同一份配置，继续修改或导出 PDF。
 */
import { GROUPINGS, isSamePaperScope, type Grouping } from "@xiaochugao/domain"
import type { QuestionUseCases } from "./questionUseCases.js"
import type { SqlDatabase } from "./sqliteQuestionBank.js"

export interface PaperSummary {
  id: string
  title: string
  grouping: Grouping
  stage: string | null
  subject: string | null
  itemCount: number
  updatedAt: string
}

export interface PaperConfig {
  id: string
  title: string
  grouping: Grouping
  stage: string | null
  subject: string | null
  questionIds: string[]
  createdAt: string
  updatedAt: string
}

/** 不带 id 时新建。带上已有 id 时覆盖那一份配置。 */
export interface PaperDraft {
  id?: string
  title: string
  grouping: Grouping
  questionIds: string[]
}

export interface PaperUseCases {
  list(): Promise<PaperSummary[]>
  get(id: string): Promise<PaperConfig>
  save(draft: PaperDraft): Promise<PaperConfig>
  remove(id: string): Promise<void>
}

export function createPaperUseCases(deps: {
  db: SqlDatabase
  questions: QuestionUseCases
  ids: { paperId(): string }
  now?: () => string
}): PaperUseCases {
  const now = deps.now ?? localTimestamp
  const db = deps.db

  return {
    async list() {
      const rows = await db.all<PaperRow & { item_count: number }>(
        `SELECT papers.id, papers.title, papers.grouping, papers.stage, papers.subject, papers.updated_at,
                (SELECT COUNT(*) FROM paper_questions WHERE paper_questions.paper_id = papers.id) AS item_count
         FROM papers
         ORDER BY papers.updated_at DESC, papers.id DESC`,
      )
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        grouping: asGrouping(row.grouping),
        stage: row.stage,
        subject: row.subject,
        itemCount: Number(row.item_count),
        updatedAt: row.updated_at,
      }))
    },

    async get(id) {
      const paper = await findPaper(db, id)
      if (!paper) throw new Error("没有这份试卷")
      return paper
    },

    async save(draft) {
      const title = draft.title.trim()
      if (!title) throw new Error("请填写试卷标题")
      if (!isGrouping(draft.grouping)) throw new Error("排列方式不正确")
      const questionIds = draft.questionIds
      if (new Set(questionIds).size !== questionIds.length) throw new Error("同一道题不能放进试卷两次")

      const loaded = []
      for (const questionId of questionIds) {
        const result = await deps.questions.get(questionId)
        if (!result.ok) throw new Error("有题目已经不在题库里")
        loaded.push(result.value)
      }
      const first = loaded[0]
      if (first) {
        for (const question of loaded) {
          if (!isSamePaperScope(first, question)) throw new Error("学段或学科不同，不能放进同一份试卷")
        }
      }

      const requestedId = draft.id?.trim() ?? ""
      const existing = requestedId ? await findPaper(db, requestedId) : undefined
      if (requestedId && !existing) throw new Error("没有这份试卷")
      const id = existing?.id ?? deps.ids.paperId()
      const createdAt = existing?.createdAt ?? now()
      const updatedAt = now()
      const stage = first?.stage ?? null
      const subject = first?.subject ?? null

      await db.exec("BEGIN")
      try {
        if (existing) {
          await db.run(
            "UPDATE papers SET title = ?, grouping = ?, stage = ?, subject = ?, updated_at = ? WHERE id = ?",
            [title, draft.grouping, stage, subject, updatedAt, id],
          )
          await db.run("DELETE FROM paper_questions WHERE paper_id = ?", [id])
        } else {
          await db.run(
            `INSERT INTO papers (id, title, grouping, stage, subject, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [id, title, draft.grouping, stage, subject, createdAt, updatedAt],
          )
        }
        for (const [position, questionId] of questionIds.entries()) {
          await db.run(
            "INSERT INTO paper_questions (paper_id, position, question_id) VALUES (?, ?, ?)",
            [id, position, questionId],
          )
        }
        await db.exec("COMMIT")
      } catch (error) {
        await db.exec("ROLLBACK")
        throw error
      }
      const saved = await findPaper(db, id)
      if (!saved) throw new Error("试卷没有保存成功")
      return saved
    },

    async remove(id) {
      const result = await db.run("DELETE FROM papers WHERE id = ?", [id])
      if (result.changes === 0) throw new Error("没有这份试卷")
    },
  }
}

interface PaperRow {
  id: string
  title: string
  grouping: string
  stage: string | null
  subject: string | null
  created_at: string
  updated_at: string
}

async function findPaper(db: SqlDatabase, id: string): Promise<PaperConfig | undefined> {
  const row = await db.get<PaperRow>("SELECT * FROM papers WHERE id = ?", [id])
  if (!row) return undefined
  const items = await db.all<{ question_id: string }>(
    "SELECT question_id FROM paper_questions WHERE paper_id = ? ORDER BY position",
    [id],
  )
  return {
    id: row.id,
    title: row.title,
    grouping: asGrouping(row.grouping),
    stage: row.stage,
    subject: row.subject,
    questionIds: items.map((item) => item.question_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function isGrouping(value: string): value is Grouping {
  return (GROUPINGS as readonly string[]).includes(value)
}

function asGrouping(value: string): Grouping {
  return isGrouping(value) ? value : "按题型"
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
