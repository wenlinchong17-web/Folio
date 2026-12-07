/**
 * 锁定组卷顺序、全卷连续题号、半分相加，以及自定义学科怎样接在预设学科后面。
 */
import { describe, expect, it } from "vitest"
import { isSamePaperScope, layoutPaper, subjectsForStage, sumScores } from "./index.js"

describe("layoutPaper", () => {
  const items = [
    { id: "fill-1", type: "填空", score: 4 },
    { id: "single", type: "单选", score: 3 },
    { id: "solve", type: "解答", score: 10 },
    { id: "fill-2", type: "填空", score: 2.5 },
  ]

  it("按固定题型顺序分组，题号全卷连续", () => {
    const layout = layoutPaper(items, "按题型")
    expect(layout.totalScore).toBe(19.5)
    expect(layout.sections.map((section) => section.heading)).toEqual(["一、单项选择题", "二、填空题", "三、解答题"])
    expect(layout.sections[1]?.questions.map((question) => question.item.id)).toEqual(["fill-1", "fill-2"])
    expect(layout.sections.flatMap((section) => section.questions.map((question) => question.number))).toEqual([1, 2, 3, 4])
    expect(layout.sections[1]?.score).toBe(6.5)
  })

  it("不分组时保持老师排列的顺序", () => {
    const layout = layoutPaper(items, "不分组")
    expect(layout.sections).toHaveLength(1)
    expect(layout.sections[0]?.heading).toBeNull()
    expect(layout.sections[0]?.questions.map((question) => question.item.id)).toEqual(["fill-1", "single", "solve", "fill-2"])
  })

  it("空试卷没有大题", () => {
    expect(layoutPaper([], "按题型")).toEqual({ totalScore: 0, sections: [] })
  })
})

describe("试卷范围和学科候选项", () => {
  it("学段或学科不同就不能加入同一份试卷", () => {
    expect(isSamePaperScope({ stage: "初中", subject: "数学" }, { stage: "初中", subject: "数学" })).toBe(true)
    expect(isSamePaperScope({ stage: "初中", subject: "数学" }, { stage: "高中", subject: "物理" })).toBe(false)
  })

  it("自定义学科接在预设学科后面", () => {
    expect(subjectsForStage("高中", ["数学", "通用技术"])).toEqual([
      "语文",
      "数学",
      "英语",
      "物理",
      "化学",
      "生物",
      "历史",
      "地理",
      "思想政治",
      "通用技术",
    ])
  })

  it("半分相加不产生小数误差", () => {
    expect(sumScores([2.5, 2.5, 0.5])).toBe(5.5)
  })
})
