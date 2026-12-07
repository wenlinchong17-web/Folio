/**
 * 判断一道完整题目能不能入库。
 *
 * 这里不修改题目，也不把「单选题」收成「单选」。等价写法只在解析粘贴文本时处理。
 * 一次返回全部问题，遇到第一个错误不会停，方便老师一次看全要改的地方。
 */

import { gradesForStage, isDifficulty, isQuestionType, isStage } from "./catalog.js"
import { issue, type FieldIssue } from "./issues.js"
import { isValidScore } from "./score.js"
import { countBlanks } from "./text.js"
import type { Answer, QuestionInput } from "./types.js"

/**
 * 先查各题型共用的字段。
 * 图片题目只查学段、学科、年级、章节等分类，以及题目图片和答案图片，不查选项。
 * 文字题目再按题型查选项和答案。题型本身不合法时，只在答案全空时报缺答案。
 */
export function validateQuestion(input: QuestionInput): FieldIssue[] {
  const issues: FieldIssue[] = []

  if (!input.stage.trim()) issues.push(issue("stage", "MISSING_STAGE"))
  else if (!isStage(input.stage)) issues.push(issue("stage", "INVALID_STAGE"))

  if (!input.subject.trim()) issues.push(issue("subject", "MISSING_SUBJECT"))

  if (input.grade && isStage(input.stage) && !gradesForStage(input.stage).includes(input.grade)) {
    issues.push(issue("grade", "INVALID_GRADE"))
  }

  if (!input.type.trim()) issues.push(issue("type", "MISSING_TYPE"))
  else if (!isQuestionType(input.type)) issues.push(issue("type", "INVALID_TYPE"))

  if (!isDifficulty(input.difficulty)) issues.push(issue("difficulty", "INVALID_DIFFICULTY"))
  if (!isValidScore(input.score)) issues.push(issue("score", "INVALID_SCORE"))

  // 图片题目：画面就是题干和选项，答案也是图片。只核对分类，不核对选项和文字答案。
  if (input.body === "图片") {
    if (!input.grade?.trim()) issues.push(issue("grade", "MISSING_GRADE"))
    if (!input.chapter?.trim()) issues.push(issue("chapter", "MISSING_CHAPTER"))
    if (input.imageIds.length === 0) issues.push(issue("imageIds", "MISSING_QUESTION_IMAGE"))
    if (input.answerImageIds.length === 0) issues.push(issue("answerImageIds", "MISSING_ANSWER_IMAGE"))
    return issues
  }

  if (!input.stem.trim()) issues.push(issue("stem", "MISSING_STEM"))

  if (isQuestionType(input.type)) validateByType(input, issues)
  else if (!hasAnswerContent(input.answer)) issues.push(issue("answer", "MISSING_ANSWER"))
  return issues
}

function validateByType(input: QuestionInput, issues: FieldIssue[]): void {
  if (input.type === "单选" || input.type === "多选") {
    if (input.options.length < 2) issues.push(issue("options", "OPTIONS_TOO_FEW"))
    if (input.options.length > 0 && !keysAreContinuous(input.options.map((option) => option.key))) {
      issues.push(issue("options", "OPTIONS_NOT_CONTINUOUS"))
    }
  }

  if (input.type === "判断" && input.options.length > 0) {
    issues.push(issue("options", "JUDGE_HAS_OPTIONS"))
  }

  validateAnswer(input, issues)
}

/** 选择题的答案必须是选项里的字母。判断题不能带选项。填空要让空的数量和答案段数一致。 */
function validateAnswer(input: QuestionInput, issues: FieldIssue[]): void {
  const { answer } = input
  if (input.type === "单选") {
    const keys = new Set(input.options.map((option) => option.key))
    if (answer.type !== "单选" || !answer.choice.trim()) {
      issues.push(issue("answer", "MISSING_ANSWER"))
      return
    }
    if (!/^[A-Z]$/.test(answer.choice) || !keys.has(answer.choice)) {
      issues.push(issue("answer", "SINGLE_ANSWER_INVALID"))
    }
    return
  }

  if (input.type === "多选") {
    if (answer.type !== "多选" || answer.choices.length === 0) {
      issues.push(issue("answer", "MISSING_ANSWER"))
      return
    }
    const keys = new Set(input.options.map((option) => option.key))
    const valid = answer.choices.length >= 2 && answer.choices.every((choice) => /^[A-Z]$/.test(choice) && keys.has(choice))
    if (!valid) issues.push(issue("answer", "MULTI_ANSWER_TOO_FEW"))
    return
  }

  if (input.type === "判断") {
    if (answer.type !== "判断" || (answer.value !== "正确" && answer.value !== "错误")) {
      issues.push(issue("answer", answer.type === "判断" && !answer.value.trim() ? "MISSING_ANSWER" : "JUDGE_ANSWER_INVALID"))
    }
    return
  }

  if (input.type === "填空") {
    if (answer.type !== "填空" || answer.blanks.length === 0) {
      issues.push(issue("answer", "MISSING_ANSWER"))
      return
    }
    const expected = countBlanks(input.stem)
    if (expected !== answer.blanks.length) {
      const actual = answer.blanks.length
      const message = actual < expected
        ? `填空有 ${expected} 个空，答案只有 ${actual} 段`
        : `填空有 ${expected} 个空，答案有 ${actual} 段`
      issues.push(issue("answer", "BLANK_COUNT_MISMATCH", message))
    }
    if (answer.blanks.some((blank) => blank.length === 0)) issues.push(issue("answer", "MISSING_ANSWER"))
    return
  }

  if (answer.type !== input.type || !("text" in answer) || !answer.text.trim()) {
    issues.push(issue("answer", "MISSING_ANSWER"))
  }
}

/** 题型还不认识时，用这里判断答案是不是完全空着。空着才补一条「缺答案」。 */
function hasAnswerContent(answer: Answer): boolean {
  switch (answer.type) {
    case "单选":
      return answer.choice.trim() !== ""
    case "多选":
      return answer.choices.length > 0
    case "判断":
      return answer.value.trim() !== ""
    case "填空":
      return answer.blanks.some((blank) => blank.length > 0)
    case "解答":
    case "作文":
    case "其他":
      return answer.text.trim() !== ""
  }
}

/** 字母必须从 A 开始连续。只有「C」一项时，既是数量不够，也不是从 A 开始。没有选项时只报数量不够。 */
function keysAreContinuous(keys: string[]): boolean {
  return keys.every((key, index) => key === String.fromCharCode("A".charCodeAt(0) + index))
}
