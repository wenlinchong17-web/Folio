/**
 * 把结构化答案收成卷末可以印出来的一行字。
 * 图片题的答案是图片，不经过这里。
 */

import type { Answer } from "./types.js"

export function answerText(answer: Answer): string {
  if (answer.type === "单选") return answer.choice
  if (answer.type === "多选") return answer.choices.join("、")
  if (answer.type === "判断") return answer.value
  if (answer.type === "填空") return answer.blanks.map((blank) => blank.join("/")).join("；")
  return answer.text
}
