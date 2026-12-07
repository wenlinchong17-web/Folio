/**
 * 把草稿整理成完整题目。
 *
 * completeQuestion 负责补默认值和整理空白，不判断对错。
 * normalizeQuestion 在此基础上，把不连续的选项字母重排成 A、B、C，并提醒老师确认答案。
 * 真正保存时不调用重排。字母不连续会在 validate.ts 里被拒绝，避免悄悄改掉答案。
 */

import { scoreForType } from "./score.js"
import { cleanList, emptyToNull } from "./text.js"
import type { Answer, Option, QuestionDraft, QuestionInput } from "./types.js"

/** 补默认难度「中等」、按题型补默认分，并把选项字母改成大写。多选答案去重后按字母排序。 */
export function completeQuestion(draft: QuestionDraft): QuestionInput {
  const type = draft.type?.trim() ?? ""
  const difficulty = draft.difficulty?.trim() || "中等"
  return {
    stage: draft.stage?.trim() ?? "",
    subject: draft.subject?.trim() ?? "",
    grade: emptyToNull(draft.grade),
    chapter: emptyToNull(draft.chapter),
    knowledgePoints: cleanList(draft.knowledgePoints ?? []),
    type,
    difficulty,
    tags: cleanList(draft.tags ?? []),
    score: scoreForType(type, draft.score),
    body: draft.body === "图片" ? "图片" : "文字",
    stem: draft.stem?.trim() ?? "",
    options: (draft.options ?? []).map((option) => ({
      key: option.key.trim().toUpperCase(),
      text: option.text.trim(),
    })),
    answer: cleanAnswer(type, draft.answer),
    analysis: draft.analysis?.trim() ?? "",
    imageIds: cleanList(draft.imageIds ?? []),
    answerImageIds: cleanList(draft.answerImageIds ?? []),
  }
}

/**
 * 给界面上的「规范化」用。
 * 只有单选和多选会重排字母。A、C 会变成 A、B，原来的答案 C 会跟着改成 B。
 * 字母本来就是从 A 连续排列时，不产生提示。
 */
export function normalizeQuestion(draft: QuestionDraft): { question: QuestionInput; notices: string[] } {
  const question = completeQuestion(draft)
  const notices: string[] = []
  if (question.type !== "单选" && question.type !== "多选") return { question, notices }

  const relabeled = relabelOptions(question.options, question.answer)
  if (!relabeled.changed) return { question, notices }
  return {
    question: { ...question, options: relabeled.options, answer: relabeled.answer },
    notices: ["选项字母已重排，请确认答案"],
  }
}

/** 让答案的形状和题型一致。题型还不认识时，先收成一段「其他」文字，避免老师已经写下的答案丢失。 */
function cleanAnswer(type: string, answer: Answer | undefined): Answer {
  if (type === "单选") {
    return { type: "单选", choice: answer?.type === "单选" ? answer.choice.trim().toUpperCase() : "" }
  }
  if (type === "多选") {
    const choices = answer?.type === "多选"
      ? [...new Set(answer.choices.map((choice) => choice.trim().toUpperCase()).filter(Boolean))].sort()
      : []
    return { type: "多选", choices }
  }
  if (type === "判断") {
    return { type: "判断", value: answer?.type === "判断" ? answer.value.trim() : "" }
  }
  if (type === "填空") {
    const blanks = answer?.type === "填空" ? answer.blanks.map((blank) => cleanList(blank)) : []
    return { type: "填空", blanks }
  }
  if (type === "作文" || type === "其他" || type === "解答") {
    return { type, text: textOf(answer) }
  }
  return { type: "其他", text: textOf(answer) }
}

function textOf(answer: Answer | undefined): string {
  if (!answer) return ""
  if (answer.type === "解答" || answer.type === "作文" || answer.type === "其他") return answer.text.trim()
  return ""
}

/**
 * 按选项当前的先后顺序重编号为 A、B、C。
 * 旧字母到新字母的对应关系用来改写答案，所以删掉 B 之后，原来的 C 会变成 B。
 */
function relabelOptions(options: Option[], answer: Answer): { options: Option[]; answer: Answer; changed: boolean } {
  const nextOptions = options.map((option, index) => ({
    ...option,
    key: String.fromCharCode("A".charCodeAt(0) + index),
  }))
  const changed = options.some((option, index) => option.key !== nextOptions[index]?.key)
  if (!changed) return { options, answer, changed: false }

  const keyMap = new Map(options.map((option, index) => [option.key, nextOptions[index]?.key ?? option.key]))
  if (answer.type === "单选") {
    return {
      options: nextOptions,
      answer: { type: "单选", choice: keyMap.get(answer.choice) ?? answer.choice },
      changed: true,
    }
  }
  if (answer.type === "多选") {
    const choices = [...new Set(answer.choices.map((choice) => keyMap.get(choice) ?? choice))].sort()
    return { options: nextOptions, answer: { type: "多选", choices }, changed: true }
  }
  return { options: nextOptions, answer, changed: true }
}
