/**
 * 和题目业务无关的文字处理。
 * 知识点、标签、图片标识和填空的空，都从这里走，避免每处各写一种去空白的办法。
 */

/**
 * 去掉首尾空白，丢掉空字符串，并按第一次出现的顺序去重。
 * 「易错, 易错」会变成只有一个「易错」。
 */
export function cleanList(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const cleaned = value.trim()
    if (!cleaned || seen.has(cleaned)) continue
    seen.add(cleaned)
    result.push(cleaned)
  }
  return result
}

/** 空白或没填的年级、章节收成 null，表示「老师没有写」。 */
export function emptyToNull(value: string | null | undefined): string | null {
  const cleaned = value?.trim() ?? ""
  return cleaned ? cleaned : null
}

/**
 * 数题干里有几个空。
 * 连续四个及以上的下划线算一个空：____ 和 ________ 都是一个空。
 * 两个空之间必须有别的字符，例如 ____和____ 才是两个空。
 */
export function countBlanks(stem: string): number {
  return stem.match(/_{4,}/g)?.length ?? 0
}
