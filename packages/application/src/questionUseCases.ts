/**
 * 题目用例。
 *
 * 界面以后只调用这里的 list、get、normalize、create、update、copy、remove。
 * 这一份负责把一次操作做完整：先整理并检查题目，再交给存储。
 * 它不写 SQL，不打开图片文件，也不画页面。
 *
 * 它调用三处：
 * - 领域包：completeQuestion、validateQuestion、normalizeQuestion、plainStemPreview
 * - 上一份的 QuestionStore：题目的增删改查
 * - 本文件里声明、尚未实现的 QuestionImages、QuestionLinks、QuestionIds
 *   图片文件和试卷副本以后由安装包实现。用例只按这些方法的约定调用。
 */

import {
  completeQuestion,
  normalizeQuestion,
  plainStemPreview,
  validateQuestion,
} from "@xiaochugao/domain"
import type { Answer, FieldIssue, QuestionDraft, QuestionInput } from "@xiaochugao/domain"
import type { QuestionQuery, QuestionStore, StoredQuestion } from "./questionStore.js"

/** 列表默认每页条数。老师没指定时用它。 */
const DEFAULT_LIMIT = 50
/** 一页最多返回多少条。再大的数字也会收成这个值。 */
const MAX_LIMIT = 200

/**
 * 给界面的一道已保存题目。
 * 在存储里的题目之外，多一个「还有几份试卷副本把这道题当作来源」。
 * 题目图片在 imageIds，答案图片在 answerImageIds，都按顺序保存。界面要显示图片时，按标识去图片存储取文件。这里不拼网址。
 */
export interface QuestionDetail extends StoredQuestion {
  referencedPaperCount: number
}

/**
 * 列表中的一行。
 * stemPreview 是去掉公式定界符后、大约 80 个字的题干，由 plainStemPreview 生成。
 * previewImageId 是第一张题目图片，列表用它显示预览。没有题目图片时是 null。
 */
export interface QuestionSummary {
  id: string
  stage: string
  subject: string
  grade: string | null
  type: string
  difficulty: string
  chapter: string | null
  score: number
  stemPreview: string
  previewImageId: string | null
  updatedAt: string
}

/** 老师在列表上设置的筛选。没写的字段表示不限制。排序和翻页也可以不写，用例会补上默认值。 */
export interface QuestionListRequest {
  stage?: string
  subject?: string
  grade?: string
  type?: string
  difficulty?: string
  chapter?: string
  /** 题型里包含这段文字。 */
  typeKeyword?: string
  /** 年级里包含这段文字。 */
  gradeKeyword?: string
  /** 章节里包含这段文字。 */
  chapterKeyword?: string
  /** 必须同时含有这些知识点。 */
  knowledge?: string[]
  /** 必须同时含有这些标签。 */
  tag?: string[]
  /** 在题干、章节、选项、答案和解析里搜索。 */
  q?: string
  sort?: "updatedAt" | "score"
  order?: "asc" | "desc"
  offset?: number
  limit?: number
}

export interface QuestionListResult {
  total: number
  items: QuestionSummary[]
}

/**
 * 老师能看到的失败。
 *
 * VALIDATION：题目内容还不能入库，issues 里是字段原因。
 * NOT_FOUND：题目或图片不存在。
 * STALE：保存时用的修改时间已经旧了，库里的题没被覆盖。
 * IMAGE_OWNED：图片属于别的题目、试卷副本或识别稿。
 */
export interface QuestionFailure {
  code: "VALIDATION" | "NOT_FOUND" | "STALE" | "IMAGE_OWNED"
  message: string
  /** 只有 VALIDATION 会放入字段原因，其余情况是空数组。 */
  issues: FieldIssue[]
}

/**
 * 一次操作的两种结局。
 * ok 为 true 时读取 value。ok 为 false 时读取 failure。
 * TypeScript 会按 ok 的值判断当时存在的是哪一边。
 */
export type QuestionResult<T> =
  | { ok: true; value: T }
  | { ok: false; failure: QuestionFailure }

/**
 * 图片。用例不关心文件放在哪个目录。
 *
 * checkAvailable：这些标识能不能挂到某道题上。
 *   ownerId 为 null 时，每张图都必须还没有所有者（新建题目）。
 *   ownerId 有值时，图片可以属于这道题，或还没有所有者。属于别人则返回 owned。
 *   找不到文件返回 missing。
 * duplicate：按原顺序复制出新文件，返回新标识。复制题目时用。
 * attach：把图片的所有者设为这道题。已经属于这道题时保持不变。
 * detach：从题目上解除。没有任何题目、副本或识别稿再用到时，实现再删除文件。
 *   删除文件要等数据库事务提交之后，避免保存失败却把图删了。
 */
export interface QuestionImages {
  checkAvailable(imageIds: string[], ownerId: string | null): Promise<"ok" | "missing" | "owned">
  duplicate(imageIds: string[]): Promise<string[]>
  attach(imageIds: string[], questionId: string): Promise<void>
  detach(imageIds: string[]): Promise<void>
}

/**
 * 题目和试卷副本之间的联系。
 * 试卷存储还没写时，安装包可以先让 countReferences 返回 0，clearSource 什么都不做。
 * 等试卷写入后，换成真实计数和「原题删除则来源留空」。
 */
export interface QuestionLinks {
  countReferences(questionId: string): Promise<number>
  clearSource(questionId: string): Promise<void>
}

/**
 * 标识和当前时间。
 * 用例自己不调用随机数和时钟，测试就可以传入固定的标识和时间。
 * now 返回带时区的 ISO 8601 字符串。questionId 每次调用都要不同。
 */
export interface QuestionIds {
  questionId(): string
  now(): string
}

/**
 * 用例要使用的四个依赖。
 * run 把一次写入包成一个整体：函数正常返回才提交，中途抛出则撤销已经写入的题目行。
 * 内存测试里 run 直接执行函数。SQLite 实现里 run 开启事务。
 */
export interface QuestionUseCaseDeps {
  store: QuestionStore
  images: QuestionImages
  links: QuestionLinks
  ids: QuestionIds
  run<T>(work: () => Promise<T>): Promise<T>
}

/** 界面调用的七个操作。 */
export interface QuestionUseCases {
  /** 按筛选返回一页摘要。没有符合的题目时 total 为 0。 */
  list(request: QuestionListRequest): Promise<QuestionListResult>
  /** 读取整道题。没有这道题时 ok 为 false，code 为 NOT_FOUND。 */
  get(id: string): Promise<QuestionResult<QuestionDetail>>
  /**
   * 整理草稿，不入库。
   * 补上默认难度和默认分值。单选、多选的字母不连续时重排成从 A 开始，并在 notices 里提醒老师确认答案。
   * 不调用 validateQuestion。缺题干这样的问题留到 create 或 update 再拒绝。
   */
  normalize(draft: QuestionDraft): { question: QuestionInput; notices: string[] }
  /** 检查通过后写入一道新题。题目图片和答案图片都必须还没有所有者。 */
  create(draft: QuestionDraft): Promise<QuestionResult<QuestionDetail>>
  /**
   * 用整道题替换已有的题。
   * basedOnUpdatedAt 必须是老师打开时看到的 updatedAt，否则返回 STALE，不写入。
   * 请求里的 imageIds 和 answerImageIds 是保存后的完整顺序。少掉的图片从这道题解除。
   * 不修改任何试卷副本。
   */
  update(id: string, draft: QuestionDraft, basedOnUpdatedAt: string): Promise<QuestionResult<QuestionDetail>>
  /** 复制成一道新题，图片也各复制一份。新题的 referencedPaperCount 为 0。 */
  copy(id: string): Promise<QuestionResult<QuestionDetail>>
  /**
   * 从题库删除题目及其图片。
   * 试卷副本保留，副本上的来源题目标识被清空。
   * 成功时 value 里是被删掉的题目标识。
   */
  remove(id: string): Promise<QuestionResult<{ id: string }>>
}

/** 把存储、图片、试卷联系和时钟装配成用例。界面拿到的是返回值，不是这些依赖。 */
export function createQuestionUseCases(deps: QuestionUseCaseDeps): QuestionUseCases {
  return {
    async list(request) {
      const page = await deps.store.list(toQuery(request))
      return {
        total: page.total,
        items: page.items.map((item) => ({
          id: item.id,
          stage: item.stage,
          subject: item.subject,
          grade: item.grade,
          type: item.type,
          difficulty: item.difficulty,
          chapter: item.chapter,
          score: item.score,
          stemPreview: plainStemPreview(item.stem),
          previewImageId: item.previewImageId,
          updatedAt: item.updatedAt,
        })),
      }
    },

    async get(id) {
      const question = await deps.store.findById(id)
      if (!question) return missingQuestion()
      return ok(await withReferenceCount(deps, question))
    },

    normalize(draft) {
      return normalizeQuestion(draft)
    },

    async create(draft) {
      const question = completeQuestion(draft)
      const rejected = rejectIfInvalid(question)
      if (rejected) return rejected

      return deps.run(async () => {
        const imageFailure = await imagesAvailable(deps.images, allImageIds(question), null)
        if (imageFailure) return imageFailure

        const now = deps.ids.now()
        const stored: StoredQuestion = {
          ...question,
          id: deps.ids.questionId(),
          createdAt: now,
          updatedAt: now,
        }
        const writeFailure = await insertNew(deps.store, stored)
        if (writeFailure) return writeFailure
        await claim(deps.images, allImageIds(stored), stored.id)
        return ok(await withReferenceCount(deps, stored))
      })
    },

    async update(id, draft, basedOnUpdatedAt) {
      const question = completeQuestion(draft)
      const rejected = rejectIfInvalid(question)
      if (rejected) return rejected

      return deps.run(async () => {
        const existing = await deps.store.findById(id)
        if (!existing) return missingQuestion()

        const imageFailure = await imagesAvailable(deps.images, allImageIds(question), id)
        if (imageFailure) return imageFailure

        const stored: StoredQuestion = {
          ...question,
          id,
          createdAt: existing.createdAt,
          updatedAt: deps.ids.now(),
        }
        const rejection = await deps.store.replace(stored, basedOnUpdatedAt)
        if (rejection === "stale") return failure("STALE", "题目已被修改，请重新打开后再保存")
        if (rejection === "missing") return missingQuestion()
        if (rejection) throw new Error(`未能保存题目：${rejection}`)

        const nextIds = allImageIds(stored)
        const removed = allImageIds(existing).filter((imageId) => !nextIds.includes(imageId))
        await release(deps.images, removed)
        await claim(deps.images, nextIds, id)
        return ok(await withReferenceCount(deps, stored))
      })
    },

    async copy(id) {
      return deps.run(async () => {
        const existing = await deps.store.findById(id)
        if (!existing) return missingQuestion()

        const imageIds = await deps.images.duplicate(existing.imageIds)
        const answerImageIds = await deps.images.duplicate(existing.answerImageIds)
        const now = deps.ids.now()
        const stored: StoredQuestion = {
          ...copyContent(existing),
          imageIds,
          answerImageIds,
          id: deps.ids.questionId(),
          createdAt: now,
          updatedAt: now,
        }
        const writeFailure = await insertNew(deps.store, stored)
        if (writeFailure) return writeFailure
        await claim(deps.images, allImageIds(stored), stored.id)
        return ok(await withReferenceCount(deps, stored))
      })
    },

    async remove(id) {
      return deps.run(async () => {
        const existing = await deps.store.findById(id)
        if (!existing) return missingQuestion()
        await deps.links.clearSource(id)
        const deleted = await deps.store.delete(id)
        if (!deleted) return missingQuestion()
        await release(deps.images, allImageIds(existing))
        return ok({ id })
      })
    },
  }
}

/** 把列表请求补成存储要求的查询。存储不再改默认值，所以默认分页在这里完成。 */
function toQuery(request: QuestionListRequest): QuestionQuery {
  return {
    stage: blankToUndefined(request.stage),
    subject: blankToUndefined(request.subject),
    grade: blankToUndefined(request.grade),
    type: blankToUndefined(request.type),
    difficulty: blankToUndefined(request.difficulty),
    chapter: blankToUndefined(request.chapter),
    typeKeyword: blankToUndefined(request.typeKeyword),
    gradeKeyword: blankToUndefined(request.gradeKeyword),
    chapterKeyword: blankToUndefined(request.chapterKeyword),
    knowledge: cleanWords(request.knowledge),
    tag: cleanWords(request.tag),
    q: blankToUndefined(request.q),
    sort: request.sort === "score" ? "score" : "updatedAt",
    order: request.order === "asc" ? "asc" : "desc",
    offset: pageOffset(request.offset),
    limit: pageLimit(request.limit),
  }
}

/** 去掉首尾空白。空白和没传一样，表示这个条件不参与筛选。 */
function blankToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const text = value.trim()
  return text === "" ? undefined : text
}

/** 知识点、标签：去掉空白项。一项都不剩时当成没传。 */
function cleanWords(values: string[] | undefined): string[] | undefined {
  if (!values) return undefined
  const words = values.map((value) => value.trim()).filter((value) => value !== "")
  return words.length === 0 ? undefined : words
}

function pageOffset(offset: number | undefined): number {
  if (offset === undefined || !Number.isFinite(offset) || offset < 0) return 0
  return Math.floor(offset)
}

function pageLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit) || limit < 1) return DEFAULT_LIMIT
  return Math.min(Math.floor(limit), MAX_LIMIT)
}

/** 校验失败就停，不调用存储。message 用第一条给老师看的句子。 */
function rejectIfInvalid(question: QuestionInput): QuestionResult<never> | null {
  const issues = validateQuestion(question)
  const first = issues[0]
  if (!first) return null
  return failure("VALIDATION", first.message, issues)
}

async function imagesAvailable(
  images: QuestionImages,
  imageIds: string[],
  ownerId: string | null,
): Promise<QuestionResult<never> | null> {
  if (imageIds.length === 0) return null
  const status = await images.checkAvailable(imageIds, ownerId)
  if (status === "ok") return null
  if (status === "owned") return failure("IMAGE_OWNED", "图片已经属于其他内容")
  return failure("NOT_FOUND", "图片不存在")
}

/** 插入新题。标识重复说明 questionId 生成坏了，这不是老师能处理的失败，所以抛出。 */
async function insertNew(store: QuestionStore, question: StoredQuestion): Promise<QuestionResult<never> | null> {
  const rejection = await store.insert(question)
  if (!rejection) return null
  if (rejection === "duplicate") throw new Error("题目标识重复")
  throw new Error(`未能保存题目：${rejection}`)
}

async function claim(images: QuestionImages, imageIds: string[], questionId: string): Promise<void> {
  if (imageIds.length === 0) return
  await images.attach(imageIds, questionId)
}

async function release(images: QuestionImages, imageIds: string[]): Promise<void> {
  if (imageIds.length === 0) return
  await images.detach(imageIds)
}

async function withReferenceCount(deps: QuestionUseCaseDeps, question: StoredQuestion): Promise<QuestionDetail> {
  return {
    ...question,
    referencedPaperCount: await deps.links.countReferences(question.id),
  }
}

/** 抄出一份独立的题目内容。数组重新建立，避免改新题时带动原来的题。 */
function copyContent(question: StoredQuestion): QuestionInput {
  return {
    stage: question.stage,
    subject: question.subject,
    grade: question.grade,
    chapter: question.chapter,
    knowledgePoints: [...question.knowledgePoints],
    type: question.type,
    difficulty: question.difficulty,
    tags: [...question.tags],
    score: question.score,
    body: question.body,
    stem: question.stem,
    options: question.options.map((option) => ({ key: option.key, text: option.text })),
    answer: copyAnswer(question.answer),
    analysis: question.analysis,
    imageIds: [...question.imageIds],
    answerImageIds: [...question.answerImageIds],
  }
}

function allImageIds(question: { imageIds: string[]; answerImageIds: string[] }): string[] {
  return [...question.imageIds, ...question.answerImageIds]
}

function copyAnswer(answer: Answer): Answer {
  if (answer.type === "多选") return { type: "多选", choices: [...answer.choices] }
  if (answer.type === "填空") return { type: "填空", blanks: answer.blanks.map((blank) => [...blank]) }
  return { ...answer }
}

function missingQuestion(): QuestionResult<never> {
  return failure("NOT_FOUND", "题目不存在")
}

function ok<T>(value: T): QuestionResult<T> {
  return { ok: true, value }
}

function failure(code: QuestionFailure["code"], message: string, issues: FieldIssue[] = []): QuestionResult<never> {
  return { ok: false, failure: { code, message, issues } }
}
