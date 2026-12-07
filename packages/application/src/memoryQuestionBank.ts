/**
 * 内存中的题库。
 *
 * 它实现上一份用例所依赖的接口：题目存储、图片、试卷来源、标识与时间，以及一次写入的整体提交。
 * 数据放在进程里的 Map 中。进程结束就没有了。sqliteQuestionBank.ts 用同一批依赖把数据写入 SQLite。
 *
 * 这一份不调用领域包的校验，也不读硬盘。
 * 题目合不合法由用例在调用存储之前决定。这里只按已经交给它的内容保存和查找。
 */

import type { Answer } from "@xiaochugao/domain"
import type { QuestionUseCaseDeps } from "./questionUseCases.js"
import type { QuestionImages, QuestionLinks } from "./questionUseCases.js"
import type { QuestionListItem, QuestionQuery, QuestionStore, StoredQuestion } from "./questionStore.js"

/** 一张图在内存里的记录。body 代表文件内容，真正的安装包会改成沙盒里的文件。 */
interface MemoryImage {
  id: string
  /** null 表示还没有挂到任何题目上。 */
  ownerId: string | null
  body: string
}

interface BankState {
  questions: Map<string, StoredQuestion>
  images: Map<string, MemoryImage>
  /** 试卷副本标识 → 来源题目标识。来源被清空后，值是 null，副本这条记录还在。 */
  sources: Map<string, string | null>
}

/**
 * 内存题库在用例依赖之外，多四个给测试和安装包试调用的方法。
 * 用例本身看不到这四个方法。
 */
export interface MemoryQuestionBank extends QuestionUseCaseDeps {
  /** 放进一张还没有所有者的图片。创建题目时可以把这个标识写进 imageIds。 */
  addImage(id: string, body?: string): void
  /** 查看图片属于谁。图片不存在时返回 null。ownerId 为 null 表示还没被题目使用。 */
  imageRecord(id: string): { ownerId: string | null } | null
  /** 模拟一份试卷副本记录了来源题目。正式的试卷用例以后会自己写入。 */
  addPaperReference(questionId: string, itemId: string): void
  /**
   * 查看某份副本的来源。
   * 没登记过这份副本时返回 undefined。登记过、原题已删除时返回 null。
   */
  paperSource(itemId: string): string | null | undefined
}

/** 建一个空题库。now 可以传入固定时间，测试才不会依赖当时的时钟。 */
export function createMemoryQuestionBank(options?: { now?: () => string }): MemoryQuestionBank {
  let state: BankState = { questions: new Map(), images: new Map(), sources: new Map() }
  let questionSerial = 0
  let imageSerial = 0
  let transactionDepth = 0

  const store: QuestionStore = {
    async list(query) {
      const matched = [...state.questions.values()].filter((question) => matches(question, query))
      matched.sort((left, right) => compareQuestions(query, left, right))
      const page = matched.slice(query.offset, query.offset + query.limit)
      return { total: matched.length, items: page.map(toListItem) }
    },

    async findById(id) {
      const question = state.questions.get(id)
      return question ? structuredClone(question) : null
    },

    async insert(question) {
      if (state.questions.has(question.id)) return "duplicate"
      state.questions.set(question.id, structuredClone(question))
      return null
    },

    async replace(question, expectedUpdatedAt) {
      const current = state.questions.get(question.id)
      if (!current) return "missing"
      if (current.updatedAt !== expectedUpdatedAt) return "stale"
      state.questions.set(question.id, structuredClone(question))
      return null
    },

    async delete(id) {
      return state.questions.delete(id)
    },
  }

  const images: QuestionImages = {
    async checkAvailable(imageIds, ownerId) {
      for (const imageId of imageIds) {
        if (!state.images.has(imageId)) return "missing"
      }
      for (const imageId of imageIds) {
        const image = state.images.get(imageId)
        if (!image) return "missing"
        if (image.ownerId === null || image.ownerId === ownerId) continue
        return "owned"
      }
      return "ok"
    },

    async duplicate(imageIds) {
      const copies: string[] = []
      for (const imageId of imageIds) {
        const image = state.images.get(imageId)
        if (!image) throw new Error(`图片不存在：${imageId}`)
        imageSerial += 1
        const copyId = `img_mem_${imageSerial}`
        state.images.set(copyId, { id: copyId, ownerId: null, body: image.body })
        copies.push(copyId)
      }
      return copies
    },

    async attach(imageIds, questionId) {
      for (const imageId of imageIds) {
        const image = state.images.get(imageId)
        if (!image) throw new Error(`图片不存在：${imageId}`)
        if (image.ownerId !== null && image.ownerId !== questionId) {
          throw new Error(`图片已经属于其他内容：${imageId}`)
        }
        image.ownerId = questionId
      }
    },

    async detach(imageIds) {
      for (const imageId of imageIds) state.images.delete(imageId)
    },
  }

  const links: QuestionLinks = {
    async countReferences(questionId) {
      let count = 0
      for (const source of state.sources.values()) {
        if (source === questionId) count += 1
      }
      return count
    },

    async clearSource(questionId) {
      for (const [itemId, source] of state.sources) {
        if (source === questionId) state.sources.set(itemId, null)
      }
    },
  }

  return {
    store,
    images,
    links,
    ids: {
      questionId() {
        questionSerial += 1
        return `q_mem_${questionSerial}`
      },
      now: options?.now ?? formatLocalTimestamp,
    },
    async run(work) {
      const snapshot = transactionDepth === 0 ? cloneState(state) : null
      transactionDepth += 1
      try {
        return await work()
      } catch (error) {
        if (snapshot) state = snapshot
        throw error
      } finally {
        transactionDepth -= 1
      }
    },

    addImage(id, body = "") {
      if (state.images.has(id)) throw new Error(`图片标识重复：${id}`)
      state.images.set(id, { id, ownerId: null, body })
    },

    imageRecord(id) {
      const image = state.images.get(id)
      if (!image) return null
      return { ownerId: image.ownerId }
    },

    addPaperReference(questionId, itemId) {
      state.sources.set(itemId, questionId)
    },

    paperSource(itemId) {
      if (!state.sources.has(itemId)) return undefined
      return state.sources.get(itemId) ?? null
    },
  }
}

/** 每个写出的条件都要满足。没写的条件不参与。 */
function matches(question: StoredQuestion, query: QuestionQuery): boolean {
  if (query.stage !== undefined && question.stage !== query.stage) return false
  if (query.subject !== undefined && question.subject !== query.subject) return false
  if (query.grade !== undefined && question.grade !== query.grade) return false
  if (query.type !== undefined && question.type !== query.type) return false
  if (query.difficulty !== undefined && question.difficulty !== query.difficulty) return false
  if (query.chapter !== undefined && question.chapter !== query.chapter) return false
  if (!includesKeyword(question.type, query.typeKeyword)) return false
  if (!includesKeyword(question.grade ?? "", query.gradeKeyword)) return false
  if (!includesKeyword(question.chapter ?? "", query.chapterKeyword)) return false
  if (!containsAll(question.knowledgePoints, query.knowledge)) return false
  if (!containsAll(question.tags, query.tag)) return false
  if (!matchesText(question, query.q)) return false
  return true
}

/** 关键词为空时不限制。比较前把英文换成小写。 */
function includesKeyword(value: string, keyword: string | undefined): boolean {
  if (keyword === undefined || keyword === "") return true
  return value.toLowerCase().includes(keyword.toLowerCase())
}

/** 题目上的知识点或标签必须包含查询里的每一个词。空数组和没传一样。 */
function containsAll(values: string[], required: string[] | undefined): boolean {
  if (!required || required.length === 0) return true
  return required.every((item) => values.includes(item))
}

/**
 * 在题干、章节、选项字母、选项内容、答案和解析里找子串。
 * 英文比较时先变成小写。各段用换行隔开，避免两段文字粘在一起凑出一个本来没有的词。
 */
function matchesText(question: StoredQuestion, query: string | undefined): boolean {
  if (query === undefined || query === "") return true
  const needle = query.toLowerCase()
  const pieces = [question.stem, question.chapter ?? "", question.analysis]
  for (const option of question.options) {
    pieces.push(option.key, option.text)
  }
  pieces.push(...answerPieces(question.answer))
  return pieces.join("\n").toLowerCase().includes(needle)
}

function answerPieces(answer: Answer): string[] {
  switch (answer.type) {
    case "单选":
      return [answer.choice]
    case "多选":
      return [...answer.choices]
    case "判断":
      return [answer.value]
    case "填空":
      return answer.blanks.flat()
    default:
      return [answer.text]
  }
}

/**
 * 先按指定字段和方向排。分值或时间相同，再按 id 从小到大。
 * 时间用 Date.parse，因此带 +08:00 和带 Z 的时间可以比先后。
 */
function compareQuestions(query: QuestionQuery, left: StoredQuestion, right: StoredQuestion): number {
  const primary = query.sort === "score"
    ? left.score - right.score
    : compareTime(left.updatedAt, right.updatedAt)
  const directed = query.order === "desc" ? -primary : primary
  if (directed !== 0) return directed
  if (left.id < right.id) return -1
  if (left.id > right.id) return 1
  return 0
}

function compareTime(left: string, right: string): number {
  const leftTime = Date.parse(left)
  const rightTime = Date.parse(right)
  if (Number.isNaN(leftTime) || Number.isNaN(rightTime)) {
    if (left < right) return -1
    if (left > right) return 1
    return 0
  }
  return leftTime - rightTime
}

function toListItem(question: StoredQuestion): QuestionListItem {
  return {
    id: question.id,
    stage: question.stage,
    subject: question.subject,
    grade: question.grade,
    type: question.type,
    difficulty: question.difficulty,
    chapter: question.chapter,
    score: question.score,
    stem: question.stem,
    previewImageId: question.imageIds[0] ?? null,
    updatedAt: question.updatedAt,
  }
}

function cloneState(current: BankState): BankState {
  return {
    questions: new Map([...current.questions].map(([id, question]) => [id, structuredClone(question)])),
    images: new Map([...current.images].map(([id, image]) => [id, { ...image }])),
    sources: new Map(current.sources),
  }
}

/** 当前时区的 ISO 8601 时间，精确到毫秒，例如 2026-11-22T18:40:00.123+08:00。 */
function formatLocalTimestamp(): string {
  const date = new Date()
  const pad = (value: number, width = 2) => String(value).padStart(width, "0")
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? "+" : "-"
  const absolute = Math.abs(offsetMinutes)
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}` +
    `${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`
  )
}
