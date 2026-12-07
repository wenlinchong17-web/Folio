/**
 * 锁定卷面和卷末答案共用一套题号，以及答案怎样印成一行。
 */
import { describe, expect, it } from "vitest"
import { answerText, splitPaper } from "./index.js"

describe("answerText", () => {
  it("按题型收成一行", () => {
    expect(answerText({ type: "单选", choice: "B" })).toBe("B")
    expect(answerText({ type: "多选", choices: ["A", "C"] })).toBe("A、C")
    expect(answerText({ type: "判断", value: "正确" })).toBe("正确")
    expect(answerText({ type: "填空", blanks: [["零", "0"], ["1"]] })).toBe("零/0；1")
    expect(answerText({ type: "解答", text: "因为所以" })).toBe("因为所以")
  })
})

describe("splitPaper", () => {
  const items = [
    { id: "fill-1", type: "填空", score: 4 },
    { id: "single", type: "单选", score: 3 },
    { id: "solve", type: "解答", score: 10 },
    { id: "fill-2", type: "填空", score: 2.5 },
  ]

  it("按题型分组后，答案使用和卷面相同的题号", () => {
    const sides = splitPaper(items, "按题型")
    expect(sides.totalScore).toBe(19.5)
    expect(sides.questions.map((question) => [question.number, question.item.id, question.sectionHeading])).toEqual([
      [1, "single", "一、单项选择题"],
      [2, "fill-1", "二、填空题"],
      [3, "fill-2", null],
      [4, "solve", "三、解答题"],
    ])
    expect(sides.answers.map((question) => [question.number, question.item.id])).toEqual([
      [1, "single"],
      [2, "fill-1"],
      [3, "fill-2"],
      [4, "solve"],
    ])
    expect(sides.questions[1]?.sectionScore).toBe(6.5)
  })

  it("不分组时卷面顺序就是老师排的顺序", () => {
    const sides = splitPaper(items, "不分组")
    expect(sides.questions.map((question) => question.sectionHeading)).toEqual([null, null, null, null])
    expect(sides.questions.map((question) => question.item.id)).toEqual(["fill-1", "single", "solve", "fill-2"])
    expect(sides.answers.map((question) => question.number)).toEqual([1, 2, 3, 4])
  })

  it("没有题目时两边都是空的", () => {
    expect(splitPaper([], "按题型")).toEqual({ totalScore: 0, questions: [], answers: [] })
  })
})
