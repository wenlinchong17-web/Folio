/**
 * 检查失败时交给界面的错误。
 *
 * code 给程序分支用，和接口文档里的表一致。
 * message 是直接给老师看的中文。
 * path 指出要改哪个字段，例如 "answer"、"grade"。
 */

export const ISSUE_CODES = [
  "MISSING_STAGE",
  "MISSING_SUBJECT",
  "MISSING_GRADE",
  "MISSING_CHAPTER",
  "MISSING_TYPE",
  "MISSING_STEM",
  "MISSING_ANSWER",
  "MISSING_QUESTION_IMAGE",
  "MISSING_ANSWER_IMAGE",
  "INVALID_STAGE",
  "INVALID_TYPE",
  "INVALID_DIFFICULTY",
  "INVALID_GRADE",
  "INVALID_SCORE",
  "OPTIONS_TOO_FEW",
  "OPTIONS_NOT_CONTINUOUS",
  "SINGLE_ANSWER_INVALID",
  "MULTI_ANSWER_TOO_FEW",
  "JUDGE_HAS_OPTIONS",
  "JUDGE_ANSWER_INVALID",
  "BLANK_COUNT_MISMATCH",
] as const

export type IssueCode = (typeof ISSUE_CODES)[number]

export interface FieldIssue {
  path: string
  code: IssueCode
  message: string
}

/** 每条 code 的默认中文。填空空数不一致时，调用方会换成带具体数字的句子。 */
export const ISSUE_MESSAGES: Record<IssueCode, string> = {
  MISSING_STAGE: "缺学段",
  MISSING_SUBJECT: "缺学科",
  MISSING_GRADE: "缺年级",
  MISSING_CHAPTER: "缺章节",
  MISSING_TYPE: "缺题型",
  MISSING_STEM: "缺题干",
  MISSING_ANSWER: "缺答案",
  MISSING_QUESTION_IMAGE: "缺题目图片",
  MISSING_ANSWER_IMAGE: "缺答案图片",
  INVALID_STAGE: "学段无法识别",
  INVALID_TYPE: "题型无法识别",
  INVALID_DIFFICULTY: "难度无法识别",
  INVALID_GRADE: "年级不属于该学段",
  INVALID_SCORE: "分值须为大于 0 的整数或半分",
  OPTIONS_TOO_FEW: "选项少于两项",
  OPTIONS_NOT_CONTINUOUS: "选项字母须从 A 连续排列",
  SINGLE_ANSWER_INVALID: "单选答案须是一个选项字母",
  MULTI_ANSWER_TOO_FEW: "多选答案至少两个选项字母",
  JUDGE_HAS_OPTIONS: "判断题不能有选项",
  JUDGE_ANSWER_INVALID: "判断题答案须为正确或错误",
  BLANK_COUNT_MISMATCH: "填空的空数和答案段数不一致",
}

/** 生成一条错误。不传 message 时使用上面的默认句子。 */
export function issue(path: string, code: IssueCode, message = ISSUE_MESSAGES[code]): FieldIssue {
  return { path, code, message }
}
