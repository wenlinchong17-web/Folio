/**
 * 题目存储接口。
 *
 * 这一份只规定「题库里的一道题怎样被放进去、读出来、换掉、删掉」。
 * 它不判断题目合不合法，不生成标识，也不知道文件存在磁盘的哪里。
 *
 * 谁来调用它：questionUseCases.ts 里的题目用例。界面不直接调用这里。
 * 谁来实现它：memoryQuestionBank.ts 放在内存里；sqliteQuestionBank.ts 写入 SQLite。手机上换数据库驱动，不改这几份方法。
 *
 * 这里的函数都不调用领域包里的校验或解析。
 * 用例会先用 completeQuestion、validateQuestion 检查，通过之后才把整道题交给这里。
 * 列表上的短题干也不在这里截取，用例读出完整题干后，再调用领域包的 plainStemPreview。
 */

import type { QuestionInput } from "@xiaochugao/domain"

/**
 * 已经入库的一道题。
 *
 * 它在领域包的 QuestionInput 上多了三个字段。
 * QuestionInput 里有学段、学科、题干、选项、答案、分值、图片标识等老师填写的内容。
 * 分值用老师看到的数字，例如 2.5。换成整数再写入数据库是实现的事，这个接口不出现半分个数。
 */
export interface StoredQuestion extends QuestionInput {
  /** 创建后不变。由用例生成，存储只负责按它查找。 */
  id: string
  /** 首次入库的时间。ISO 8601，带时区，例如 2026-11-22T18:40:00+08:00。 */
  createdAt: string
  /** 最近一次整题保存的时间。修改时用它判断老师看到的是不是最新内容。 */
  updatedAt: string
}

/**
 * 列表里的一行。
 *
 * 只放列表筛选和排序要用的字段，加上完整题干和第一张题目图片的标识。
 * 不含选项、答案、解析和图片文件。打开详情时再按标识读取整道 StoredQuestion。
 */
export interface QuestionListItem {
  id: string
  stage: string
  subject: string
  grade: string | null
  type: string
  difficulty: string
  chapter: string | null
  score: number
  /** 完整题干。用例负责把它收成大约 80 字的预览。 */
  stem: string
  /** 第一张题目图片。没有题目图片时是 null。答案图片不放在这里。 */
  previewImageId: string | null
  updatedAt: string
}

/**
 * 列表查询条件。
 *
 * 每个写上的条件都要同时满足。没写的字段表示不限制。
 * 用例在调用前填好 sort、order、offset、limit。存储不再改默认值，也不把 limit 封顶。
 * 封顶（默认 50，最大 200）是用例的产品规则，避免每一种数据库实现各写一遍。
 */
export interface QuestionQuery {
  stage?: string
  subject?: string
  /** 精确匹配。题目没填年级时是 null，传了年级就不会出现在结果里。 */
  grade?: string
  type?: string
  difficulty?: string
  /** 精确匹配章节原文。首尾空白由用例在更早的步骤去掉。 */
  chapter?: string
  /** 题型关键词。包含这段文字即可，例如「单」能找到「单选」。英文不区分大小写。 */
  typeKeyword?: string
  /** 年级关键词。包含即可，例如「八年」能找到「八年级」。没填年级的题目不会被年级关键词选中。 */
  gradeKeyword?: string
  /** 章节关键词。包含即可，例如「函数」能找到「一次函数」。 */
  chapterKeyword?: string
  /** 题目必须同时含有这里的每一个知识点。空数组与不传相同。 */
  knowledge?: string[]
  /** 题目必须同时含有这里的每一个标签。空数组与不传相同。 */
  tag?: string[]
  /**
   * 在题干、章节、选项字母、选项内容、答案和解析里做子串匹配。
   * 英文不区分大小写。不传或空字符串表示不搜索。
   * 答案要按它的结构取出文字：单选的字母、多选的各个字母、判断的「正确」或「错误」、
   * 填空每一空的每一种写法、解答类题目的整段文字。
   */
  q?: string
  sort: "updatedAt" | "score"
  order: "asc" | "desc"
  offset: number
  limit: number
}

/** 符合条件的总数，以及当前这一页。total 是筛选后的全部数量，不受 offset 和 limit 影响。 */
export interface QuestionPage {
  total: number
  items: QuestionListItem[]
}

/**
 * 替换没有写成。
 *
 * missing：库里没有这个标识。
 * stale：老师打开时看到的修改时间，和库里现在的修改时间不一样。本次不写入。
 * duplicate：插入时这个标识已经有一道题。标识应由用例保证不重复，出现时说明生成或调用错了。
 */
export type QuestionWriteRejection = "missing" | "stale" | "duplicate"

/**
 * 题目的持久化边界。
 *
 * 一次调用只处理题目本身：
 * - 不删除图片文件。题目上只保存有序的图片标识，文件由以后的图片存储负责。
 * - 不改试卷。删题之后把试卷副本的来源清空，是试卷存储和用例一起做的事。
 * - 不开始事务。用例以后会在同一次保存里协调题目和图片；SQLite 实现到时再把多次调用放进一个事务。
 *
 * 排序：先按 sort 和 order，时间或分值相同时按 id 从小到大。
 * 这样翻页不会因为两道题的修改时间相同而漏掉或重复。
 */
export interface QuestionStore {
  /**
   * 按条件返回一页题目。
   * 没有符合的题目时，total 为 0，items 为空数组。
   */
  list(query: QuestionQuery): Promise<QuestionPage>

  /**
   * 按标识读取整道题。
   * 没有这道题时返回 null，不抛出「找不到」错误。用例决定要不要告诉老师。
   */
  findById(id: string): Promise<StoredQuestion | null>

  /**
   * 放入一道新题。
   * question 的 id、createdAt、updatedAt 和题目内容都已经由用例填好。
   * 标识已存在时返回 duplicate，并且不覆盖原来的题。
   */
  insert(question: StoredQuestion): Promise<QuestionWriteRejection | null>

  /**
   * 用整道题换掉库里的同一道题。
   *
   * expectedUpdatedAt 是老师打开这道题时看到的修改时间。
   * 它必须和库里的 updatedAt 相同，才会写入 question。
   * question.id 指出要替换哪一道。question.updatedAt 是这次保存后的新时间。
   * question.imageIds 是保存后的完整顺序，少掉的标识只是从这道题上解除，本接口不删文件。
   *
   * 成功返回 null。题不存在返回 missing。时间对不上返回 stale，库中的题保持原样。
   */
  replace(question: StoredQuestion, expectedUpdatedAt: string): Promise<QuestionWriteRejection | null>

  /**
   * 从题库删除这道题。
   * 删掉了返回 true。本来就没有这道题返回 false。
   */
  delete(id: string): Promise<boolean>
}
