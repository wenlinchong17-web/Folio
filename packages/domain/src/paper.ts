/**
 * 把老师排好的题目拆成卷面和卷末答案。
 *
 * 两边共用同一次 layoutPaper，所以题号一致，而且全卷连续。
 * 这里不画 PDF。导出时先画 questions，再另起一页画 answers。
 */

import { layoutPaper } from "./layout.js"
import type { Grouping } from "./types.js"

export interface NumberedPaperItem<T> {
  number: number
  /** 这一大题的第一题才有标题。同一大题后面的题是 null。不分组时一直是 null。 */
  sectionHeading: string | null
  sectionScore: number
  item: T
}

export interface PaperSides<T> {
  totalScore: number
  questions: NumberedPaperItem<T>[]
  answers: NumberedPaperItem<T>[]
}

export function splitPaper<T extends { type: string; score: number }>(
  items: readonly T[],
  grouping: Grouping,
): PaperSides<T> {
  const layout = layoutPaper(items, grouping)
  const questions: NumberedPaperItem<T>[] = []
  for (const section of layout.sections) {
    section.questions.forEach((question, index) => {
      questions.push({
        number: question.number,
        sectionHeading: index === 0 ? section.heading : null,
        sectionScore: section.score,
        item: question.item,
      })
    })
  }
  return {
    totalScore: layout.totalScore,
    questions,
    answers: questions.map((question) => ({ ...question })),
  }
}
