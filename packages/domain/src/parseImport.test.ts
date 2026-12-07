/**
 * 锁定导入规范里的例子：两道示例题、缺答案时部分入库、等价写法、填空和空段。
 * 改解析规则时这些测试应该一起变，避免卷面和入库悄悄分叉。
 */
import { describe, expect, it } from "vitest"
import { parseImport, type QuestionBlock } from "./index.js"

const sample = `学段: 小学
学科: 数学
年级: 二年级
题型: 单选
章节: 100 以内加法

37 加 25 等于多少？

A. 52
B. 62
C. 63
D. 72

答案: B
解析: 37 加 20 得 57，再加 5 得 62。
---
学段: 高中
学科: 语文
题型: 解答
章节: 古诗词

解释「海日生残夜」中「生」字的表达效果。

答案:
「生」字把海日写成从残夜中生长出来，写出昼夜交替的动势。

解析:
评分时可接受「新生」「孕育」等同方向的表述。
`

function questionsOf(text: string): QuestionBlock[] {
  return parseImport(text).filter((block): block is QuestionBlock => block.kind === "question")
}

describe("parseImport", () => {
  it("把示例解析成两道可导入的题", () => {
    const questions = questionsOf(sample)
    expect(questions.map((block) => block.status)).toEqual(["ready", "ready"])

    expect(questions[0]?.question).toMatchObject({
      stage: "小学",
      subject: "数学",
      grade: "二年级",
      type: "单选",
      difficulty: "中等",
      chapter: "100 以内加法",
      score: 3,
      stem: "37 加 25 等于多少？",
      answer: { type: "单选", choice: "B" },
      analysis: "37 加 20 得 57，再加 5 得 62。",
    })
    expect(questions[0]?.question.options.map((option) => option.text)).toEqual(["52", "62", "63", "72"])

    expect(questions[1]?.question).toMatchObject({
      stage: "高中",
      subject: "语文",
      type: "解答",
      difficulty: "中等",
      score: 10,
      stem: "解释「海日生残夜」中「生」字的表达效果。",
      answer: {
        type: "解答",
        text: "「生」字把海日写成从残夜中生长出来，写出昼夜交替的动势。",
      },
      analysis: "评分时可接受「新生」「孕育」等同方向的表述。",
    })
  })

  it("第二道缺答案时，第一道仍然可以导入", () => {
    const blocks = questionsOf(`学段: 小学
学科: 数学
题型: 单选
1+1 等于多少？
A. 1
B. 2
答案: A
---
学段: 小学
学科: 数学
题型: 单选
2+2 等于多少？
A. 3
B. 4
`)
    expect(blocks[0]?.status).toBe("ready")
    expect(blocks[1]?.status).toBe("incomplete")
    expect(blocks[1]?.issues.map((item) => item.message)).toContain("缺答案")
  })

  it("接受等价写法并给出提示", () => {
    const [block] = questionsOf(`学段: 初中
学科: 数学
题型: 单选题
难度: 易
1+1=?
A. 1
B. 2
答案: B
`)
    expect(block?.status).toBe("ready")
    expect(block?.question.type).toBe("单选")
    expect(block?.question.difficulty).toBe("容易")
    expect(block?.notices).toEqual(["题型已按「单选题」识别为单选", "难度已按「易」识别为容易"])
  })

  it("解析填空，并在空数不一致时写明原因", () => {
    const ready = questionsOf(`学段: 小学
学科: 语文
题型: 填空
年级: 三年级
中国的首都是____，长江流向____。
答案: 北京；零/0
`)[0]
    expect(ready?.status).toBe("ready")
    expect(ready?.question.answer).toEqual({ type: "填空", blanks: [["北京"], ["零", "0"]] })

    const broken = questionsOf(`学段: 小学
学科: 语文
题型: 填空
中国的首都是____，长江流向____。
答案: 北京
`)[0]
    expect(broken?.issues).toContainEqual({
      path: "answer",
      code: "BLANK_COUNT_MISMATCH",
      message: "填空有 2 个空，答案只有 1 段",
    })
  })

  it("把判断题的「对」收成「正确」", () => {
    const [block] = questionsOf(`学段: 高中
学科: 物理
题型: 判断
光从空气斜射入水中时，折射角大于入射角。
答案: 对
`)
    expect(block?.status).toBe("ready")
    expect(block?.question.answer).toEqual({ type: "判断", value: "正确" })
    expect(block?.notices).toEqual(["答案已按「对」识别为正确"])
  })

  it("多选答案按字母顺序保存", () => {
    const [block] = questionsOf(`学段: 初中
学科: 数学
题型: 多选
哪些是偶数？
A. 1
B. 2
C. 4
D. 5
答案: C,A
`)
    expect(block?.status).toBe("ready")
    expect(block?.question.answer).toEqual({ type: "多选", choices: ["A", "C"] })
  })

  it("多选只写一个字母时不能导入", () => {
    const [block] = questionsOf(`学段: 初中
学科: 数学
题型: 多选
哪些是偶数？
A. 1
B. 2
C. 4
答案: B
`)
    expect(block?.issues.map((item) => item.code)).toContain("MULTI_ANSWER_TOO_FEW")
  })

  it("只有题干时作为待补充题目", () => {
    const blocks = parseImport("方程的两个根是 2 和 3")
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({
      kind: "question",
      status: "incomplete",
      question: { stem: "方程的两个根是 2 和 3" },
    })
    expect(blocks[0]?.kind === "question" ? blocks[0].issues.map((item) => item.message) : []).toEqual([
      "缺学段",
      "缺学科",
      "缺题型",
      "缺答案",
    ])
  })

  it("题目之间的空块保留为无法识别", () => {
    const blocks = parseImport(`学段: 小学
学科: 数学
题型: 判断
1 大于 0。
答案: 正确
---
---
学段: 小学
学科: 数学
题型: 判断
2 大于 1。
答案: 正确
`)
    expect(blocks.map((block) => block.kind)).toEqual(["question", "unrecognized", "question"])
  })
})
