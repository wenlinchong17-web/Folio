/**
 * 题目在程序内部的形状。
 *
 * 这个文件只声明「有哪些字段、取值是什么」，不判断一道题能不能入库。
 * 能不能入库由 validate.ts 决定。
 *
 * 学段和题型这里用普通字符串，而不是只允许「小学」「单选」这几个字。
 * 这样老师还没改完的草稿，哪怕写成「单选题」，也能先放进结构里，再由检查指出错误。
 */

/** 学段只有这三档。正式保存前必须是其中之一。 */
export const STAGES = ["小学", "初中", "高中"] as const
export type Stage = (typeof STAGES)[number]

/** 题型。卷面大题也按这个顺序排列。 */
export const QUESTION_TYPES = ["单选", "多选", "判断", "填空", "解答", "作文", "其他"] as const
export type QuestionType = (typeof QUESTION_TYPES)[number]

export const DIFFICULTIES = ["容易", "中等", "困难"] as const
export type Difficulty = (typeof DIFFICULTIES)[number]

/** 组卷时的两种排法：按题型分成大题，或者完全按老师排的顺序。 */
export const GROUPINGS = ["按题型", "不分组"] as const
export type Grouping = (typeof GROUPINGS)[number]

/** 解答题留给学生书写的空白有三档。选择、判断、填空不用这个字段。 */
export const SPACINGS = ["少", "中", "多"] as const
export type Spacing = (typeof SPACINGS)[number]

/** 选择题的一个选项。key 是 A、B、C 这类字母。 */
export interface Option {
  key: string
  text: string
}

/**
 * 答案按题型分成不同形状，避免所有题都挤在一段看不出结构的文字里。
 * 判断题的 value 用字符串，是为了让「对」这种还没转换成「正确」的草稿也能被表示。
 */
export interface SingleAnswer {
  type: "单选"
  /** 一个大写选项字母，例如 "B"。 */
  choice: string
}

export interface MultipleAnswer {
  type: "多选"
  /** 按字母排序后的选项，例如 ["A", "C"]。 */
  choices: string[]
}

export interface JudgementAnswer {
  type: "判断"
  value: string
}

export interface BlankAnswer {
  type: "填空"
  /**
   * 外层按题干里空的顺序。
   * 内层是这一空可以接受的几种写法，例如 [["零", "0"]]。
   */
  blanks: string[][]
}

export interface TextAnswer {
  type: "解答" | "作文" | "其他"
  text: string
}

export type Answer = SingleAnswer | MultipleAnswer | JudgementAnswer | BlankAnswer | TextAnswer

/**
 * 补全之后的题目。每个字段都有值。
 * grade、chapter 用 null 表示老师没填。列表没有内容时用空数组，不用 null。
 */
export interface QuestionInput {
  stage: string
  subject: string
  grade: string | null
  chapter: string | null
  knowledgePoints: string[]
  type: string
  difficulty: string
  tags: string[]
  score: number
  /**
   * 文字：题干、选项和答案都是文字，按题型检查。
   * 图片：题目和答案都是图片，不检查选项、题干和文字答案。
   */
  body: "文字" | "图片"
  stem: string
  options: Option[]
  answer: Answer
  analysis: string
  /**
   * 题目图片，按老师排列的顺序。
   * 图片题目里，这些图就是题干、选项和图形，不再另写文字。
   */
  imageIds: string[]
  /** 答案图片。图片题目用这些图作为答案，不检查选项字母或文字答案。 */
  answerImageIds: string[]
}

/**
 * 老师还没填完的草稿。字段都可以省略。
 * completeQuestion 会把它补成 QuestionInput：补上默认难度、默认分值，并整理空白。
 */
export interface QuestionDraft {
  stage?: string
  subject?: string
  grade?: string | null
  chapter?: string | null
  knowledgePoints?: string[]
  type?: string
  difficulty?: string
  tags?: string[]
  score?: number
  body?: "文字" | "图片"
  stem?: string
  options?: Option[]
  answer?: Answer
  analysis?: string
  imageIds?: string[]
  answerImageIds?: string[]
}
