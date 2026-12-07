/**
 * 锁定题目检查、选项重排和列表摘要。
 * 这里的输入是已经结构化的题目，不经过粘贴文本解析。
 */
import { describe, expect, it } from "vitest"
import { completeQuestion, normalizeQuestion, plainStemPreview, validateQuestion } from "./index.js"

describe("validateQuestion", () => {
  it("接受一道完整的单选题", () => {
    const question = completeQuestion({
      stage: "初中",
      subject: "数学",
      grade: "八年级",
      type: "单选",
      stem: "1+1 等于多少？",
      options: [
        { key: "A", text: "1" },
        { key: "B", text: "2" },
      ],
      answer: { type: "单选", choice: "b" },
      score: 3,
    })
    expect(question.answer).toEqual({ type: "单选", choice: "B" })
    expect(question.difficulty).toBe("中等")
    expect(validateQuestion(question)).toEqual([])
  })

  it("缺题干或缺答案时不能通过", () => {
    const question = completeQuestion({
      stage: "小学",
      subject: "数学",
      type: "解答",
      stem: "   ",
      answer: { type: "解答", text: "" },
    })
    expect(validateQuestion(question).map((item) => item.code)).toEqual(["MISSING_STEM", "MISSING_ANSWER"])
  })

  it("单选写了多个字母时不能通过", () => {
    const question = completeQuestion({
      stage: "小学",
      subject: "数学",
      type: "单选",
      stem: "选一个",
      options: [
        { key: "A", text: "1" },
        { key: "B", text: "2" },
      ],
      answer: { type: "单选", choice: "AB" },
    })
    expect(validateQuestion(question).map((item) => item.code)).toContain("SINGLE_ANSWER_INVALID")
  })

  it("判断题带选项时不能通过", () => {
    const question = completeQuestion({
      stage: "高中",
      subject: "物理",
      type: "判断",
      stem: "光从空气进入水中，折射角大于入射角。",
      options: [
        { key: "A", text: "对" },
        { key: "B", text: "错" },
      ],
      answer: { type: "判断", value: "错误" },
    })
    expect(validateQuestion(question).map((item) => item.code)).toContain("JUDGE_HAS_OPTIONS")
  })

  it("接口里的题型必须已经是正式值", () => {
    const question = completeQuestion({
      stage: "小学",
      subject: "语文",
      type: "单选题",
      stem: "题干",
      answer: { type: "其他", text: "A" },
    })
    expect(validateQuestion(question).map((item) => item.code)).toContain("INVALID_TYPE")
  })

  it("拒绝 0.25 分，接受半分", () => {
    const half = completeQuestion({
      stage: "初中",
      subject: "数学",
      type: "填空",
      stem: "一半是____。",
      answer: { type: "填空", blanks: [["0.5"]] },
      score: 2.5,
    })
    const quarter = completeQuestion({ ...half, score: 0.25 })
    expect(validateQuestion(half)).toEqual([])
    expect(validateQuestion(quarter).map((item) => item.code)).toContain("INVALID_SCORE")
  })

  it("图片题目不检查选项，但要有年级、章节、题目图片和答案图片", () => {
    const ready = completeQuestion({
      stage: "初中",
      subject: "数学",
      grade: "八年级",
      chapter: "一次函数",
      type: "单选",
      body: "图片",
      imageIds: ["question"],
      answerImageIds: ["answer"],
    })
    expect(ready.stem).toBe("")
    expect(ready.options).toEqual([])
    expect(validateQuestion(ready)).toEqual([])

    const incomplete = completeQuestion({
      stage: "初中",
      subject: "数学",
      type: "其他",
      body: "图片",
      imageIds: ["question"],
    })
    expect(validateQuestion(incomplete).map((item) => item.code)).toEqual([
      "MISSING_GRADE",
      "MISSING_CHAPTER",
      "MISSING_ANSWER_IMAGE",
    ])
    const empty = completeQuestion({ stage: "初中", subject: "数学", type: "其他", body: "图片" })
    expect(validateQuestion(empty).map((item) => item.code)).toEqual([
      "MISSING_GRADE",
      "MISSING_CHAPTER",
      "MISSING_QUESTION_IMAGE",
      "MISSING_ANSWER_IMAGE",
    ])
  })

  it("年级必须属于学段", () => {
    const question = completeQuestion({
      stage: "初中",
      subject: "数学",
      grade: "一年级",
      type: "判断",
      stem: "1 大于 0。",
      answer: { type: "判断", value: "正确" },
    })
    expect(validateQuestion(question)).toEqual([
      { path: "grade", code: "INVALID_GRADE", message: "年级不属于该学段" },
    ])
  })
})

describe("normalizeQuestion", () => {
  it("把跳过的选项字母重排，并提醒确认答案", () => {
    const { question, notices } = normalizeQuestion({
      stage: "初中",
      subject: "数学",
      type: "单选",
      stem: "选一个",
      options: [
        { key: "A", text: "甲" },
        { key: "C", text: "乙" },
      ],
      answer: { type: "单选", choice: "C" },
    })
    expect(question.options.map((option) => option.key)).toEqual(["A", "B"])
    expect(question.answer).toEqual({ type: "单选", choice: "B" })
    expect(notices).toEqual(["选项字母已重排，请确认答案"])
  })
})

describe("plainStemPreview", () => {
  it("去掉公式定界符并截断", () => {
    expect(plainStemPreview("方程 $x^2-5x+6=0$ 的两个根是")).toBe("方程 x^2-5x+6=0 的两个根是")
    expect(plainStemPreview(`计算：\n$$\nx^2\n$$`)).toBe("计算： x^2")
    expect(plainStemPreview("字".repeat(100))).toHaveLength(80)
  })
})
