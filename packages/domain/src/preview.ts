/**
 * 题库列表上的题干摘要。
 * 列表不渲染公式，只去掉 $ 和 $$ 定界符，留下大约 80 个字供老师辨认。
 * 打开详情或进入卷面时，才由界面把同一段原文渲染成公式。
 */

export function plainStemPreview(stem: string, limit = 80): string {
  // 先处理独占一行的 $$...$$，再处理行内的 $...$。
  // 定界符去掉，括号里的内容留下。换行和连续空格收成一个空格。
  const withoutBlocks = stem.replace(/\$\$[\s\S]*?\$\$/g, (match) => match.slice(2, -2))
  const withoutInline = withoutBlocks.replace(/\$([^$\n]+)\$/g, (_match, inner: string) => inner)
  return withoutInline.replace(/\s+/g, " ").trim().slice(0, limit)
}
