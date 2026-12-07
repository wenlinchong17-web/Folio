/**
 * 学段、年级、预设学科，以及卷面大题的中文名称。
 * 自定义学科不写死在这里。科目列表会把预设名单和老师已经用过的名字合在一起。
 */

import type { Difficulty, QuestionType, Stage } from "./types.js"
import { DIFFICULTIES, QUESTION_TYPES, STAGES } from "./types.js"
import { cleanList } from "./text.js"

/** 某学段允许选择的年级。年级可以不填，填了就必须落在这个表里。 */
export const GRADES_BY_STAGE: Record<Stage, readonly string[]> = {
  小学: ["一年级", "二年级", "三年级", "四年级", "五年级", "六年级"],
  初中: ["七年级", "八年级", "九年级"],
  高中: ["高一", "高二", "高三"],
}

/** 各学段的预设学科。老师另外用过的学科会接在这些名字后面。 */
export const SUBJECTS_BY_STAGE: Record<Stage, readonly string[]> = {
  小学: ["语文", "数学", "英语", "科学", "道德与法治"],
  初中: ["语文", "数学", "英语", "物理", "化学", "生物", "历史", "地理", "道德与法治"],
  高中: ["语文", "数学", "英语", "物理", "化学", "生物", "历史", "地理", "思想政治"],
}

/** 题型在试卷上印出的大题名称。单选印成「单项选择题」，不是再印一遍「单选」。 */
export const GROUP_TITLES: Record<QuestionType, string> = {
  单选: "单项选择题",
  多选: "多项选择题",
  判断: "判断题",
  填空: "填空题",
  解答: "解答题",
  作文: "作文",
  其他: "其他",
}

/** 实际印出来的大题序号。没有题目的题型会跳过，所以序号按出现顺序取，不按题型固定死。 */
export const SECTION_NUMERALS = ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"] as const

/** 下面三个函数把普通字符串收窄成正式取值，供检查和分组使用。 */
export function isStage(value: string): value is Stage {
  return (STAGES as readonly string[]).includes(value)
}

export function isQuestionType(value: string): value is QuestionType {
  return (QUESTION_TYPES as readonly string[]).includes(value)
}

export function isDifficulty(value: string): value is Difficulty {
  return (DIFFICULTIES as readonly string[]).includes(value)
}

/** 学段无法识别时返回空列表，调用方就知道现在还不能核对年级。 */
export function gradesForStage(stage: string): readonly string[] {
  return isStage(stage) ? GRADES_BY_STAGE[stage] : []
}

/**
 * 预设学科在前，老师用过且不在预设里的学科接在后面。
 * 已经出现在预设里的名字不会再重复一次。
 */
export function subjectsForStage(stage: string, usedSubjects: readonly string[] = []): string[] {
  const used = cleanList(usedSubjects)
  if (!isStage(stage)) return used
  const preset = SUBJECTS_BY_STAGE[stage]
  return [...preset, ...used.filter((subject) => !preset.includes(subject))]
}
