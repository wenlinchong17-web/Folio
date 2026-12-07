/**
 * 同一批题目操作用两种存储各跑一遍：内存，以及 Node 自带的 SQLite。
 * 图片内容先放在存储里，试卷只记录副本指向哪道题。
 */
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { completeQuestion } from "@xiaochugao/domain"
import { describe, expect, it } from "vitest"
import { createMemoryQuestionBank, type MemoryQuestionBank } from "./memoryQuestionBank.js"
import { createQuestionUseCases } from "./questionUseCases.js"
import { createSqliteQuestionBank, type SqlDatabase, type SqlValue, type SqliteQuestionBank } from "./sqliteQuestionBank.js"
import type { StoredQuestion } from "./questionStore.js"

const NOW = "2026-11-22T18:40:00.000+08:00"
const LATER = "2026-11-22T19:00:00.000+08:00"

type Bank = MemoryQuestionBank | SqliteQuestionBank

exercise("内存题库上的题目用例", (now) => createMemoryQuestionBank({ now }))
exercise("SQLite 题库上的题目用例", (now) => createSqliteQuestionBank(openNodeDatabase(new DatabaseSync(":memory:")), { now }))

describe("SQLite 文件", () => {
  it("关闭数据库后再打开，题目还在", async () => {
    const dir = await mkdtemp(join(tmpdir(), "xiaochugao-bank-"))
    const file = join(dir, "bank.sqlite")
    try {
      const firstDb = new DatabaseSync(file)
      const first = await createSqliteQuestionBank(openNodeDatabase(firstDb), { now: () => NOW })
      await first.store.insert(stored("q_file", 3))
      firstDb.close()

      const secondDb = new DatabaseSync(file)
      const second = await createSqliteQuestionBank(openNodeDatabase(secondDb), { now: () => NOW })
      const loaded = await second.store.findById("q_file")
      expect(loaded?.stem).toBe("q_file")
      expect(loaded?.score).toBe(3)
      expect(loaded?.answerImageIds).toEqual([])
      secondDb.close()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("旧表没有答案图片列时，打开后仍能读出题目", async () => {
    const db = new DatabaseSync(":memory:")
    db.exec(`
      CREATE TABLE questions (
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
        search_text TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
    db.prepare(
      `INSERT INTO questions (
         id, stage, subject, grade, chapter, type, difficulty, score_half,
         stem, analysis, options_json, answer_json, image_ids_json, search_text, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      "q_old", "初中", "数学", "八年级", "一次函数", "其他", "中等", 6,
      "旧题", "", "[]", JSON.stringify({ type: "其他", text: "略" }), "[]", "旧题", NOW, NOW,
    )
    const bank = await createSqliteQuestionBank(openNodeDatabase(db), { now: () => NOW })
    const loaded = await bank.store.findById("q_old")
    expect(loaded?.stem).toBe("旧题")
    expect(loaded?.answerImageIds).toEqual([])
    expect(loaded?.body).toBe("文字")
    db.close()
  })
})

function exercise(title: string, open: (now: () => string) => Bank | Promise<Bank>) {
  async function bankAt(times: string[]) {
    let index = 0
    const bank = await open(() => times[Math.min(index++, times.length - 1)] ?? NOW)
    return { bank, questions: createQuestionUseCases(bank) }
  }

  describe(title, () => {
    it("创建后能按标识读回，列表给出去掉公式符号的题干", async () => {
      const { questions } = await bankAt([NOW])
      const created = await questions.create({
        stage: "初中",
        subject: "数学",
        grade: "八年级",
        type: "单选",
        stem: "方程 $x^2$ 的根",
        options: [
          { key: "A", text: "1" },
          { key: "B", text: "2" },
        ],
        answer: { type: "单选", choice: "b" },
      })
      if (!created.ok) throw new Error(created.failure.message)

      expect(created.value.score).toBe(3)
      expect(created.value.difficulty).toBe("中等")
      expect(created.value.answer).toEqual({ type: "单选", choice: "B" })
      expect(created.value.referencedPaperCount).toBe(0)

      const loaded = await questions.get(created.value.id)
      if (!loaded.ok) throw new Error(loaded.failure.message)
      expect(loaded.value.id).toBe(created.value.id)
      expect(loaded.value.stem).toBe("方程 $x^2$ 的根")

      const page = await questions.list({})
      expect(page.total).toBe(1)
      expect(page.items[0]?.stemPreview).toBe("方程 x^2 的根")
      expect(page.items[0]?.previewImageId).toBeNull()
    })

    it("缺题干时不写入", async () => {
      const { bank, questions } = await bankAt([NOW])
      const created = await questions.create({ stage: "小学", subject: "数学", type: "解答", stem: "  " })
      expect(created.ok).toBe(false)
      if (created.ok) return
      expect(created.failure.code).toBe("VALIDATION")
      expect(await bank.store.list({ sort: "updatedAt", order: "desc", offset: 0, limit: 50 })).toEqual({
        total: 0,
        items: [],
      })
    })

    it("修改时间对不上时不覆盖，图片归属也不变", async () => {
      const { bank, questions } = await bankAt([NOW, LATER])
      await bank.addImage("img_a")
      await bank.addImage("img_b")
      const created = await questions.create(choice("初中", "数学", ["img_a"]))
      if (!created.ok) throw new Error(created.failure.message)

      const stale = await questions.update(
        created.value.id,
        choice("初中", "数学", ["img_b"]),
        "1999-01-01T00:00:00.000+08:00",
      )
      expect(stale.ok).toBe(false)
      if (stale.ok) return
      expect(stale.failure.code).toBe("STALE")
      expect(await bank.imageRecord("img_a")).toEqual({ ownerId: created.value.id })
      expect(await bank.imageRecord("img_b")).toEqual({ ownerId: null })

      const saved = await questions.update(created.value.id, choice("初中", "数学", ["img_b"]), created.value.updatedAt)
      if (!saved.ok) throw new Error(saved.failure.message)
      expect(saved.value.updatedAt).toBe(LATER)
      expect(await bank.imageRecord("img_a")).toBeNull()
      expect(await bank.imageRecord("img_b")).toEqual({ ownerId: created.value.id })
    })

    it("属于别的题目的图片不能再用于新建", async () => {
      const { bank, questions } = await bankAt([NOW])
      await bank.addImage("img_01")
      const first = await questions.create(choice("初中", "数学", ["img_01"]))
      if (!first.ok) throw new Error(first.failure.message)

      const second = await questions.create(choice("小学", "语文", ["img_01"]))
      expect(second.ok).toBe(false)
      if (second.ok) return
      expect(second.failure.code).toBe("IMAGE_OWNED")
    })

    it("复制出独立的新题和新图片", async () => {
      const { bank, questions } = await bankAt([NOW, LATER])
      await bank.addImage("img_01", "原图")
      const created = await questions.create({
        ...choice("高中", "语文"),
        type: "解答",
        stem: "概括原文",
        options: [],
        answer: { type: "解答", text: "要点" },
        imageIds: ["img_01"],
      })
      if (!created.ok) throw new Error(created.failure.message)

      const copied = await questions.copy(created.value.id)
      if (!copied.ok) throw new Error(copied.failure.message)
      expect(copied.value.id).not.toBe(created.value.id)
      expect(copied.value.imageIds).not.toEqual(created.value.imageIds)
      expect(copied.value.referencedPaperCount).toBe(0)
      expect((await bank.imageRecord(copied.value.imageIds[0] ?? ""))?.ownerId).toBe(copied.value.id)

      const changed = await questions.update(
        copied.value.id,
        { ...choice("高中", "语文"), type: "解答", stem: "改过的题干", options: [], answer: { type: "解答", text: "要点" } },
        copied.value.updatedAt,
      )
      if (!changed.ok) throw new Error(changed.failure.message)
      const original = await questions.get(created.value.id)
      if (!original.ok) throw new Error(original.failure.message)
      expect(original.value.stem).toBe("概括原文")
    })

    it("图片题目按章节能搜到，复制和删除都带上答案图片", async () => {
      const { bank, questions } = await bankAt([NOW, LATER])
      await bank.addImage("img_q", "题目")
      await bank.addImage("img_a", "答案")
      const created = await questions.create({
        stage: "初中",
        subject: "数学",
        grade: "八年级",
        chapter: "一次函数",
        type: "单选",
        body: "图片",
        imageIds: ["img_q"],
        answerImageIds: ["img_a"],
      })
      if (!created.ok) throw new Error(created.failure.message)
      expect(created.value.options).toEqual([])
      expect(created.value.answerImageIds).toEqual(["img_a"])

      const found = await questions.list({ q: "一次函数" })
      expect(found.total).toBe(1)
      expect(found.items[0]?.stemPreview).toBe("")
      expect(found.items[0]?.previewImageId).toBe("img_q")

      const copied = await questions.copy(created.value.id)
      if (!copied.ok) throw new Error(copied.failure.message)
      expect(copied.value.imageIds).not.toEqual(["img_q"])
      expect(copied.value.answerImageIds).not.toEqual(["img_a"])
      expect((await bank.imageRecord(copied.value.answerImageIds[0] ?? ""))?.ownerId).toBe(copied.value.id)
      expect((await bank.imageRecord("img_a"))?.ownerId).toBe(created.value.id)

      const removed = await questions.remove(created.value.id)
      expect(removed.ok).toBe(true)
      expect(await bank.imageRecord("img_q")).toBeNull()
      expect(await bank.imageRecord("img_a")).toBeNull()
      expect(await bank.imageRecord(copied.value.answerImageIds[0] ?? "")).not.toBeNull()
    })

    it("删除题目后，试卷副本留下且来源变空，图片被移除", async () => {
      const { bank, questions } = await bankAt([NOW])
      await bank.addImage("img_01")
      const created = await questions.create(choice("初中", "数学", ["img_01"]))
      if (!created.ok) throw new Error(created.failure.message)
      await bank.addPaperReference(created.value.id, "item_01")

      const removed = await questions.remove(created.value.id)
      expect(removed.ok).toBe(true)
      expect(await bank.paperSource("item_01")).toBeNull()
      expect(await bank.imageRecord("img_01")).toBeNull()
      const loaded = await questions.get(created.value.id)
      expect(loaded.ok).toBe(false)
    })

    it("题型、年级和章节可以按关键词一起筛选", async () => {
      const { questions } = await bankAt([NOW])
      await questions.create({ ...choice("初中", "数学"), grade: "八年级", chapter: "一次函数", type: "单选", stem: "甲" })
      await questions.create({ ...choice("初中", "数学"), grade: "九年级", chapter: "一次函数", type: "单选", stem: "乙" })
      await questions.create({ ...choice("初中", "数学"), grade: "八年级", chapter: "二次函数", type: "填空", stem: "丙" })

      const page = await questions.list({ typeKeyword: "单", gradeKeyword: "八年", chapterKeyword: "一次" })
      expect(page.total).toBe(1)
      expect(page.items[0]?.stemPreview).toBe("甲")
    })

    it("按学段筛选，并用不区分大小写的英文搜索选项", async () => {
      const { questions } = await bankAt([NOW])
      await questions.create(choice("初中", "数学"))
      await questions.create({
        ...choice("小学", "英语"),
        stem: "Choose",
        options: [
          { key: "A", text: "Apple" },
          { key: "B", text: "Book" },
        ],
      })

      const page = await questions.list({ stage: "小学", q: "apple" })
      expect(page.total).toBe(1)
      expect(page.items[0]?.subject).toBe("英语")
    })

    it("知识点必须同时包含，搜索里的下划线不当作通配符", async () => {
      const { questions } = await bankAt([NOW])
      await questions.create({ ...choice("初中", "数学"), stem: "A_B", knowledgePoints: ["因式分解", "根"] })
      await questions.create({ ...choice("初中", "数学"), stem: "AXB", knowledgePoints: ["因式分解"] })

      const byKnowledge = await questions.list({ knowledge: ["因式分解", "根"] })
      expect(byKnowledge.total).toBe(1)
      expect(byKnowledge.items[0]?.stemPreview).toBe("A_B")

      const byText = await questions.list({ q: "A_B" })
      expect(byText.total).toBe(1)
    })

    it("半分写入后再读出仍是原来的分值", async () => {
      const { bank } = await bankAt([NOW])
      await bank.store.insert(stored("q_half", 2.5))
      const loaded = await bank.store.findById("q_half")
      expect(loaded?.score).toBe(2.5)
    })

    it("分值相同时按标识从小到大排，避免翻页重复", async () => {
      const { bank } = await bankAt([NOW])
      await bank.store.insert(stored("q_b", 2))
      await bank.store.insert(stored("q_a", 2))
      await bank.store.insert(stored("q_c", 5))

      const page = await bank.store.list({ sort: "score", order: "asc", offset: 0, limit: 2 })
      expect(page.total).toBe(3)
      expect(page.items.map((item) => item.id)).toEqual(["q_a", "q_b"])
    })

    it("写入中途抛出时，题目回到操作之前", async () => {
      const { bank } = await bankAt([NOW])
      await bank.store.insert(stored("q_01", 3))
      await expect(
        bank.run(async () => {
          await bank.store.delete("q_01")
          throw new Error("中断")
        }),
      ).rejects.toThrow("中断")
      expect(await bank.store.findById("q_01")).not.toBeNull()
    })
  })
}

/** 测试用的数据库连接。它实现 SqlDatabase，包一层 Node 自带的同步 SQLite。 */
function openNodeDatabase(db: DatabaseSync): SqlDatabase {
  return {
    async exec(sql) {
      db.exec(sql)
    },
    async run(sql, params = []) {
      return db.prepare(sql).run(...params)
    },
    async get<T extends object>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).get(...params) as T | undefined
    },
    async all<T extends object>(sql: string, params: SqlValue[] = []) {
      return db.prepare(sql).all(...params) as T[]
    },
  }
}

function choice(stage: string, subject: string, imageIds: string[] = []) {
  return {
    stage,
    subject,
    type: "单选" as const,
    stem: "1+1 等于多少？",
    options: [
      { key: "A", text: "1" },
      { key: "B", text: "2" },
    ],
    answer: { type: "单选" as const, choice: "B" },
    imageIds,
  }
}

function stored(id: string, score: number): StoredQuestion {
  return {
    ...completeQuestion({
      stage: "初中",
      subject: "数学",
      type: "单选",
      stem: id,
      score,
      options: [
        { key: "A", text: "1" },
        { key: "B", text: "2" },
      ],
      answer: { type: "单选", choice: "A" },
    }),
    id,
    createdAt: NOW,
    updatedAt: NOW,
  }
}
