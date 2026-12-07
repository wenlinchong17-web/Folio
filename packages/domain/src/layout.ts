/**
 * 把老师排好的题目变成卷面上的大题和题号。
 *
 * 这里只产出结构：标题、本题分数、全卷题号。不产生浏览器分页，也不画 PDF。
 * 电脑、手机和 iPad 以后用各自的渲染器消费同一份结果。
 */

import { GROUP_TITLES, SECTION_NUMERALS, isQuestionType } from "./catalog.js"
import { sumScores } from "./score.js"
import { QUESTION_TYPES, type Grouping } from "./types.js"

export interface LayoutQuestion<T> {
  number: number
  item: T
}

export interface LayoutSection<T> {
  heading: string | null
  score: number
  questions: LayoutQuestion<T>[]
}

export interface PaperLayout<T> {
  totalScore: number
  sections: LayoutSection<T>[]
}

export interface Scoped {
  stage: string
  subject: string
}

/** 学段和学科都相同，题目才能放进这份试卷。 */
export function isSamePaperScope(paper: Scoped, question: Scoped): boolean {
  return paper.stage === question.stage && paper.subject === question.subject
}

/**
 * grouping 为「不分组」时，只有一个没有标题的部分，顺序就是老师排的顺序。
 * 为「按题型」时，按单选到其他的固定顺序归类，空的题型不出现。
 * 题号全卷连续，不会在每个大题里从 1 重新开始。
 * 不认识的题型排在七种正式题型之后，正常入库的题目不会走到那里。
 */
export function layoutPaper<T extends { type: string; score: number }>(
  items: readonly T[],
  grouping: Grouping,
): PaperLayout<T> {
  const totalScore = sumScores(items.map((item) => item.score))
  if (items.length === 0) return { totalScore, sections: [] }
  if (grouping === "不分组") {
    return {
      totalScore,
      sections: [{ heading: null, score: totalScore, questions: numberFrom(items, 1).questions }],
    }
  }

  const sections: LayoutSection<T>[] = []
  let nextNumber = 1
  for (const type of QUESTION_TYPES) {
    const group = items.filter((item) => item.type === type)
    if (group.length === 0) continue
    const numbered = numberFrom(group, nextNumber)
    nextNumber = numbered.nextNumber
    sections.push({
      heading: sectionHeading(sections.length, GROUP_TITLES[type]),
      score: sumScores(group.map((item) => item.score)),
      questions: numbered.questions,
    })
  }

  const unknowns = items.filter((item) => !isQuestionType(item.type))
  const unknownTypes = [...new Set(unknowns.map((item) => item.type))]
  for (const type of unknownTypes) {
    const group = unknowns.filter((item) => item.type === type)
    const numbered = numberFrom(group, nextNumber)
    nextNumber = numbered.nextNumber
    sections.push({
      heading: sectionHeading(sections.length, type),
      score: sumScores(group.map((item) => item.score)),
      questions: numbered.questions,
    })
  }

  return { totalScore, sections }
}

/** 给一组题目编连续题号，并返回下一题该用的号码，供下一个大题接着编。 */
function numberFrom<T>(items: readonly T[], start: number): { questions: LayoutQuestion<T>[]; nextNumber: number } {
  const questions = items.map((item, index) => ({ number: start + index, item }))
  return { questions, nextNumber: start + items.length }
}

/** 大题序号按实际印出的组重新取。「一、填空题」里的「一」不是题型表里的固定位置。 */
function sectionHeading(index: number, title: string): string {
  const numeral = SECTION_NUMERALS[index] ?? String(index + 1)
  return `${numeral}、${title}`
}
