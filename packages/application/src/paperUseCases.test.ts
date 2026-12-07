/**
 * 试卷配置写入 SQLite 后，可以再读出来改，也可以删掉。
 */
import { DatabaseSync } from "node:sqlite"
import { describe, expect, it } from "vitest"
import { createPaperUseCases } from "./paperUseCases.js"
import { createQuestionUseCases } from "./questionUseCases.js"
import { createSqliteQuestionBank, type SqlDatabase, type SqlValue } from "./sqliteQuestionBank.js"

const NOW = "2026-11-22T18:40:00.000+08:00"
const LATER = "2026-11-22T19:00:00.000+08:00"

describe("保存试卷配置", () => {
  it("新建后能列出、打开，再保存会换标题和题目顺序", async () => {
    let current = NOW
    const { papers, questions } = await openPapers(() => current)
    const math = await mustCreate(questions, "初中", "数学", "第一题")
    const second = await mustCreate(questions, "初中", "数学", "第二题")

    const created = await papers.save({
      title: "阶段练习",
      grouping: "按题型",
      questionIds: [math, second],
    })
    expect(created.id).toBe("paper_1")
    expect(created.questionIds).toEqual([math, second])
    expect(created.stage).toBe("初中")
    expect(created.createdAt).toBe(NOW)

    current = LATER
    const updated = await papers.save({
      id: created.id,
      title: "阶段练习修订",
      grouping: "不分组",
      questionIds: [second, math],
    })
    expect(updated.title).toBe("阶段练习修订")
    expect(updated.grouping).toBe("不分组")
    expect(updated.questionIds).toEqual([second, math])
    expect(updated.createdAt).toBe(NOW)
    expect(updated.updatedAt).toBe(LATER)

    const listed = await papers.list()
    expect(listed).toEqual([
      {
        id: "paper_1",
        title: "阶段练习修订",
        grouping: "不分组",
        stage: "初中",
        subject: "数学",
        itemCount: 2,
        updatedAt: LATER,
      },
    ])
    expect(await papers.get(created.id)).toEqual(updated)
  })

  it("学段不同、题目缺失或标题为空时不写入", async () => {
    const { papers, questions } = await openPapers(() => NOW)
    const math = await mustCreate(questions, "初中", "数学", "数学题")
    const chinese = await mustCreate(questions, "初中", "语文", "语文题")

    await expect(papers.save({ title: "   ", grouping: "按题型", questionIds: [] })).rejects.toThrow("请填写试卷标题")
    await expect(papers.save({
      title: "混合",
      grouping: "按题型",
      questionIds: [math, chinese],
    })).rejects.toThrow("学段或学科不同")
    await expect(papers.save({
      title: "缺题",
      grouping: "按题型",
      questionIds: ["missing"],
    })).rejects.toThrow("有题目已经不在题库里")
    expect(await papers.list()).toEqual([])
  })

  it("删除后不能再打开", async () => {
    const { papers } = await openPapers(() => NOW)
    const created = await papers.save({ title: "练习", grouping: "按题型", questionIds: [] })
    await papers.remove(created.id)
    await expect(papers.get(created.id)).rejects.toThrow("没有这份试卷")
    expect(await papers.list()).toEqual([])
  })
})

async function openPapers(now: () => string) {
  const db = new DatabaseSync(":memory:")
  const sql = openNodeDatabase(db)
  const bank = await createSqliteQuestionBank(sql, { now })
  const questions = createQuestionUseCases(bank)
  let serial = 0
  const papers = createPaperUseCases({
    db: sql,
    questions,
    ids: {
      paperId() {
        serial += 1
        return `paper_${serial}`
      },
    },
    now,
  })
  return { papers, questions }
}

async function mustCreate(
  questions: ReturnType<typeof createQuestionUseCases>,
  stage: string,
  subject: string,
  stem: string,
) {
  const result = await questions.create({
    stage,
    subject,
    type: "单选",
    stem,
    options: [
      { key: "A", text: "1" },
      { key: "B", text: "2" },
    ],
    answer: { type: "单选", choice: "B" },
  })
  if (!result.ok) throw new Error(result.failure.message)
  return result.value.id
}

function openNodeDatabase(db: DatabaseSync): SqlDatabase {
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
