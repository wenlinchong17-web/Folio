/**
 * 分值和默认分。
 *
 * 相加时不直接用小数。2.5 分先化成 5 个「半分」，用整数相加后再除以 2。
 * 这样 2.5 + 2.5 得到 5，而不是 4.999999999。
 * 以后写入数据库时也按半分的个数存整数，和这里的换算一致。
 */

import type { QuestionType } from "./types.js"
import { isQuestionType } from "./catalog.js"

export const DEFAULT_SCORES: Record<QuestionType, number> = {
  单选: 3,
  多选: 4,
  判断: 2,
  填空: 4,
  解答: 10,
  作文: 40,
  其他: 5,
}

export function defaultScore(type: QuestionType): number {
  return DEFAULT_SCORES[type]
}

/** 大于 0，并且是 0.5 的倍数。3 和 2.5 合法，0.25 不合法。 */
export function isValidScore(score: number): boolean {
  if (!Number.isFinite(score) || score <= 0) return false
  const units = score * 2
  return Math.abs(units - Math.round(units)) < 1e-8
}

/** 3 分变成 6，2.5 分变成 5。调用前应先确认分值合法。 */
export function scoreToHalfUnits(score: number): number {
  return Math.round(score * 2)
}

/** 把半分的个数换回老师看到的分值。 */
export function scoreFromHalfUnits(units: number): number {
  return units / 2
}

/** 先换成半分的个数再相加，避免小数误差。 */
export function sumScores(scores: readonly number[]): number {
  const units = scores.reduce((total, score) => total + scoreToHalfUnits(score), 0)
  return scoreFromHalfUnits(units)
}

/**
 * 老师没写分值时，认识的题型用默认分。
 * 题型还不认识时先放 0。导入解析会在题型缺失时去掉由此产生的分值错误，避免和「缺题型」叠在一起。
 */
export function scoreForType(type: string, score: number | undefined): number {
  if (score !== undefined) return score
  return isQuestionType(type) ? defaultScore(type) : 0
}
