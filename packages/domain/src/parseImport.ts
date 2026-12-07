/**
 * 把老师粘贴的纯文本解析成一道道待入库题目。
 *
 * 扫描识别出的文字也走这里，不另写第二种格式。
 * 这个文件不写数据库。图片归哪道题，由以后的服务在调用前或调用后决定。
 *
 * 一段文本会经历四步：
 * 1. 用单独成行的 --- 切成多道题。
 * 2. 每道题再切成字段、题干和选项、答案和解析。
 * 3. 把「单选题」「易」「对」收成正式值。
 * 4. 交给 completeQuestion 补默认值，再交给 validateQuestion 产生错误列表。
 */

import { isQuestionType } from "./catalog.js"
import type { FieldIssue } from "./issues.js"
import { completeQuestion } from "./question.js"
import { validateQuestion } from "./validate.js"
import type { Answer, QuestionInput, QuestionType } from "./types.js"

/** 行首是字段名，中文冒号或英文冒号都可以。答案和解析也能跨行，所以不能只靠这一行读完。 */
const FIELD_PATTERN = /^(学段|学科|年级|题型|难度|章节|知识点|分值|标签|答案|解析)\s*[:：]\s*(.*)$/
/** 选项行以 A. 、A、 或 A) 开头。全角点号和全角括号也认。 */
const OPTION_PATTERN = /^([A-Z])[.．、)）]\s*(.*)$/i
/** 这些字段出现在题干前面。答案和解析在题干后面，不放进这组。 */
const HEADER_FIELDS = new Set(["学段", "学科", "年级", "题型", "难度", "章节", "知识点", "分值", "标签"])

/** 「单选题」收成「单选」。表里没有的写法保持原样，后面的检查会报「题型无法识别」。 */
const TYPE_ALIASES: Record<string, QuestionType> = {
  选择: "单选",
  单选题: "单选",
  单选: "单选",
  多选题: "多选",
  多选: "多选",
  判断题: "判断",
  判断: "判断",
  填空题: "填空",
  填空: "填空",
  简答: "解答",
  解答题: "解答",
  计算: "解答",
  解答: "解答",
  作文题: "作文",
  作文: "作文",
  其他: "其他",
}

/** 「易」「较易」收成「容易」。已经是正式值时不另外提示。 */
const DIFFICULTY_ALIASES: Record<string, string> = {
  易: "容易",
  较易: "容易",
  简单: "容易",
  容易: "容易",
  中: "中等",
  一般: "中等",
  中等: "中等",
  难: "困难",
  较难: "困难",
  困难: "困难",
}

/** 判断题答案的口语写法。只有整段答案完全等于这些词时才转换。 */
const JUDGEMENT_ALIASES: Record<string, "正确" | "错误"> = {
  对: "正确",
  正确: "正确",
  T: "正确",
  t: "正确",
  "√": "正确",
  错: "错误",
  错误: "错误",
  F: "错误",
  f: "错误",
  "×": "错误",
}

/** 可以入库的题，或还要老师补充的题。status 由 issues 是否为空决定。tempId 只在这一次解析里有效。 */
export interface QuestionBlock {
  kind: "question"
  tempId: string
  startLine: number
  status: "ready" | "incomplete"
  notices: string[]
  issues: FieldIssue[]
  question: QuestionInput
}

/** 连题干都分不出来的原文，通常是两道题之间多出来的空段。起始行号方便界面指给老师看。 */
export interface UnrecognizedBlock {
  kind: "unrecognized"
  startLine: number
  text: string
}

export type ImportBlock = QuestionBlock | UnrecognizedBlock

interface RawFields {
  学段?: string
  学科?: string
  年级?: string
  题型?: string
  难度?: string
  章节?: string
  知识点?: string
  分值?: string
  标签?: string
}

/** 解析整段粘贴。题目中间的空段保留；最后一道题末尾多余的分隔不再报错。 */
export function parseImport(text: string): ImportBlock[] {
  const blocks: ImportBlock[] = []
  let questionCount = 0
  for (const block of splitImportBlocks(text)) {
    if (!block.text.trim()) {
      blocks.push({ kind: "unrecognized", startLine: block.startLine, text: block.text })
      continue
    }
    questionCount += 1
    blocks.push(parseQuestionBlock(block.text, block.startLine, `tmp_${questionCount}`))
  }
  return blocks
}

/** 按单独成行的 --- 切开。先把 Windows 换行收成普通换行，避免同一道题被切错。 */
export function splitImportBlocks(text: string): Array<{ text: string; startLine: number }> {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")
  const blocks: Array<{ lines: string[]; startLine: number }> = []
  let current: string[] = []
  let startLine = 1

  const flush = () => {
    blocks.push({ lines: current, startLine })
    current = []
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ""
    if (line.trim() === "---") {
      flush()
      startLine = index + 2
      continue
    }
    if (current.length === 0) startLine = index + 1
    current.push(line)
  }
  flush()

  while (blocks.length > 0 && blocks[blocks.length - 1]?.lines.every((line) => line.trim() === "")) {
    blocks.pop()
  }

  return blocks.map((block) => ({ text: block.lines.join("\n"), startLine: block.startLine }))
}

function parseQuestionBlock(text: string, startLine: number, tempId: string): QuestionBlock {
  const lines = text.split("\n")
  const fields: RawFields = {}
  let index = 0
  // 第一截：题干前面的学段、学科、题型等。空行可以夹在字段之间。遇到普通正文就停。
  while (index < lines.length) {
    const line = lines[index] ?? ""
    if (!line.trim()) {
      index += 1
      continue
    }
    const field = readField(line)
    if (!field || !HEADER_FIELDS.has(field.key)) break
    fields[field.key as keyof RawFields] = field.value
    index += 1
  }

  const body: string[] = []
  // 第二截：题干和选项，直到「答案」或「解析」。
  while (index < lines.length) {
    const line = lines[index] ?? ""
    const field = readField(line)
    if (field?.key === "答案" || field?.key === "解析") break
    body.push(line)
    index += 1
  }

  let answerText: string | undefined
  let analysisText: string | undefined
  let mode: "答案" | "解析" | null = null
  const buffer: string[] = []
  // 把当前正在读的答案或解析收起来。后出现的同名字段盖住先出现的。
  const flushMode = () => {
    if (!mode) return
    const value = buffer.join("\n").trim()
    if (mode === "答案") answerText = value
    else analysisText = value
    buffer.length = 0
  }

  for (; index < lines.length; index += 1) {
    const line = lines[index] ?? ""
    const field = readField(line)
    if (field?.key === "答案" || field?.key === "解析") {
      flushMode()
      mode = field.key
      buffer.push(field.value)
      continue
    }
    if (mode) buffer.push(line)
    else body.push(line)
  }
  flushMode()

  // 第三截已经读完。这里把口语写法收成正式值，再补默认分、做检查。
  const notices: string[] = []
  const type = mapNamedAlias(fields.题型, TYPE_ALIASES, "题型", notices)
  const difficulty = mapNamedAlias(fields.难度, DIFFICULTY_ALIASES, "难度", notices)
  const judgement = mapJudgement(type.value, answerText, notices)
  const extracted = extractBody(body, type.value)
  const scoreProvided = fields.分值 !== undefined && fields.分值.trim() !== ""
  const score = scoreProvided ? Number(fields.分值?.trim()) : undefined

  const question = completeQuestion({
    stage: fields.学段,
    subject: fields.学科,
    grade: fields.年级,
    chapter: fields.章节,
    knowledgePoints: splitCsv(fields.知识点),
    type: type.value,
    difficulty: difficulty.value,
    tags: splitCsv(fields.标签),
    ...(score !== undefined ? { score } : {}),
    stem: extracted.stem,
    options: extracted.options,
    answer: buildAnswer(type.value, judgement.value, judgement.noticeAlreadyApplied),
    analysis: analysisText,
  })

  let issues = validateQuestion(question)
  // 题型还不认识，老师也没写分值时，临时的 0 分不再另报一条分值错误。
  if (!scoreProvided && !isQuestionType(question.type)) {
    issues = issues.filter((item) => item.code !== "INVALID_SCORE")
  }

  return {
    kind: "question",
    tempId,
    startLine,
    status: issues.length === 0 ? "ready" : "incomplete",
    notices,
    issues,
    question,
  }
}

/** 从正文里分出题干和选项。选项开始之后的普通文字算上一个选项的续行。 */
function extractBody(lines: string[], type: string | undefined): { stem: string; options: Array<{ key: string; text: string }> } {
  if (!shouldExtractOptions(type)) {
    return { stem: trimOuterBlankLines(lines).join("\n").trim(), options: [] }
  }

  const stem: string[] = []
  const options: Array<{ key: string; text: string }> = []
  for (const line of lines) {
    const matched = line.trim().match(OPTION_PATTERN)
    if (matched?.[1]) {
      options.push({ key: matched[1].toUpperCase(), text: matched[2]?.trim() ?? "" })
      continue
    }
    if (options.length > 0 && line.trim()) {
      const last = options[options.length - 1]
      if (last) last.text = `${last.text}\n${line.trim()}`.trim()
      continue
    }
    stem.push(line)
  }
  return { stem: trimOuterBlankLines(stem).join("\n").trim(), options }
}

/** 填空、解答、作文、其他不拆选项，避免题干里碰巧出现的「A.」被当成选项。 */
function shouldExtractOptions(type: string | undefined): boolean {
  return type !== "填空" && type !== "解答" && type !== "作文" && type !== "其他"
}

/**
 * 按题型把答案原文收成结构化答案。
 * 填空只用中文分号分段，同一空的多种写法用 / 分开。
 * alreadyCanonical 为真时，判断题答案已经转换过，这里不再转换第二次。
 */
function buildAnswer(type: string | undefined, raw: string | undefined, alreadyCanonical: boolean): Answer | undefined {
  if (raw === undefined) return undefined
  const trimmed = raw.trim()
  if (type === "单选") {
    return { type: "单选", choice: trimmed.replace(/[.．、)）]\s*$/, "").toUpperCase() }
  }
  if (type === "多选") return { type: "多选", choices: parseChoices(trimmed) }
  if (type === "判断") {
    const mapped = alreadyCanonical ? trimmed : JUDGEMENT_ALIASES[trimmed] ?? trimmed
    return { type: "判断", value: mapped }
  }
  if (type === "填空") {
    if (!trimmed) return { type: "填空", blanks: [] }
    return {
      type: "填空",
      blanks: trimmed.split("；").map((part) => part.split("/").map((item) => item.trim()).filter(Boolean)),
    }
  }
  if (type === "解答" || type === "作文" || type === "其他") return { type, text: trimmed }
  return { type: "其他", text: trimmed }
}

/** 有逗号或顿号时按分隔符拆。写成 AC 这种连续字母时，逐个字母拆开。 */
function parseChoices(raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return []
  const pieces = /[,，、]/.test(trimmed) ? trimmed.split(/[,，、]/) : [...trimmed]
  return pieces.map((piece) => piece.trim().toUpperCase()).filter((piece) => /^[A-Z]$/.test(piece))
}

/** 只有判断题才把「对」收成「正确」，并写入提示。其他题型的答案保持原文。 */
function mapJudgement(
  type: string | undefined,
  raw: string | undefined,
  notices: string[],
): { value: string | undefined; noticeAlreadyApplied: boolean } {
  if (raw === undefined) return { value: undefined, noticeAlreadyApplied: false }
  const trimmed = raw.trim()
  if (type !== "判断") return { value: trimmed, noticeAlreadyApplied: false }
  const mapped = JUDGEMENT_ALIASES[trimmed]
  if (mapped && mapped !== trimmed) {
    notices.push(`答案已按「${trimmed}」识别为${mapped}`)
    return { value: mapped, noticeAlreadyApplied: true }
  }
  return { value: trimmed, noticeAlreadyApplied: false }
}

/** 通用的等价写法转换。正式值和原文不同时，往 notices 里加一句给老师看的说明。 */
function mapNamedAlias<T extends string>(
  raw: string | undefined,
  aliases: Record<string, T>,
  label: string,
  notices: string[],
): { value: string | undefined } {
  if (raw === undefined) return { value: undefined }
  const trimmed = raw.trim()
  if (!trimmed) return { value: undefined }
  const mapped = aliases[trimmed]
  if (!mapped) return { value: trimmed }
  if (mapped !== trimmed) notices.push(`${label}已按「${trimmed}」识别为${mapped}`)
  return { value: mapped }
}

/** 知识点、标签按中文逗号或英文逗号分开。 */
function splitCsv(value: string | undefined): string[] {
  if (!value) return []
  return value.split(/[,，]/).map((item) => item.trim()).filter(Boolean)
}

function readField(line: string): { key: string; value: string } | null {
  const matched = line.trim().match(FIELD_PATTERN)
  if (!matched?.[1]) return null
  return { key: matched[1], value: matched[2] ?? "" }
}

function trimOuterBlankLines(lines: string[]): string[] {
  let start = 0
  let end = lines.length
  while (start < end && !(lines[start] ?? "").trim()) start += 1
  while (end > start && !(lines[end - 1] ?? "").trim()) end -= 1
  return lines.slice(start, end)
}
