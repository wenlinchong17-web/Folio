/**
 * 导出一份试卷 PDF。
 *
 * 先把题目画完，再另起一页画参考答案。题号来自 splitPaper，两边相同。
 * 文字画在画布上，再用系统字体，所以中文能印出来。画布最后变成 JPEG 页。
 */
import { answerText, splitPaper, type Grouping, type QuestionInput } from "@xiaochugao/domain"
import { encodeJpegPdf } from "./jpegPdf.js"

const PAGE_WIDTH = 1240
const PAGE_HEIGHT = 1754
const MARGIN = 80
const BOTTOM = 72
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2
const FAMILY = '"Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", "PingFang SC", sans-serif'

export async function exportPaperPdf(paper: {
  title: string
  subtitle?: string
  grouping: Grouping
  items: readonly QuestionInput[]
  readImage: (id: string) => Promise<string | null>
}): Promise<Uint8Array> {
  if (paper.items.length === 0) throw new Error("还没有题目")
  if (typeof document === "undefined") throw new Error("导出 PDF 请在电脑上完成")

  const sides = splitPaper(paper.items, paper.grouping)
  const painter = new PaperPainter()
  painter.title(paper.title.trim() || "试卷")
  if (paper.subtitle) painter.centered(paper.subtitle, 22, "#647184")
  painter.centered(`满分 ${formatScore(sides.totalScore)} 分`, 22, "#647184")
  painter.gap(12)

  for (const question of sides.questions) {
    if (question.sectionHeading) {
      painter.heading(`${question.sectionHeading}（共 ${formatScore(question.sectionScore)} 分）`)
    }
    painter.paragraph(`${question.number}.（${formatScore(question.item.score)} 分）`, true)
    await drawQuestionBody(painter, question.item, paper.readImage)
    painter.gap(18)
  }

  painter.breakPage()
  painter.title("参考答案")
  painter.gap(8)
  for (const answer of sides.answers) {
    if (answer.sectionHeading) painter.heading(answer.sectionHeading)
    await drawAnswerBody(painter, answer.number, answer.item, paper.readImage)
    painter.gap(12)
  }

  return painter.toPdf()
}

export function downloadPdf(bytes: Uint8Array, filename: string): void {
  const buffer = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(buffer).set(bytes)
  const blob = new Blob([buffer], { type: "application/pdf" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function paperFileName(title: string): string {
  const cleaned = title.trim().replace(/[\\/:*?"<>|]/g, "") || "试卷"
  return `${cleaned}.pdf`
}

async function drawQuestionBody(
  painter: PaperPainter,
  item: QuestionInput,
  readImage: (id: string) => Promise<string | null>,
): Promise<void> {
  if (item.body !== "图片") {
    if (item.stem) painter.paragraph(item.stem)
    for (const option of item.options) painter.paragraph(`${option.key}. ${option.text}`)
  }
  await drawImages(painter, item.imageIds, readImage)
  if (item.body !== "图片" && item.type === "解答") painter.blank(180)
  if (item.body !== "图片" && item.type === "作文") painter.blank(320)
}

async function drawAnswerBody(
  painter: PaperPainter,
  number: number,
  item: QuestionInput,
  readImage: (id: string) => Promise<string | null>,
): Promise<void> {
  if (item.body === "图片") {
    painter.paragraph(`${number}.`, true)
    if (item.answerImageIds.length === 0) painter.paragraph("（无）")
  } else {
    const text = answerText(item.answer).trim()
    painter.paragraph(`${number}. ${text || "（无）"}`)
  }
  await drawImages(painter, item.answerImageIds, readImage)
}

async function drawImages(
  painter: PaperPainter,
  ids: readonly string[],
  readImage: (id: string) => Promise<string | null>,
): Promise<void> {
  for (const id of ids) {
    const url = await readImage(id)
    if (!url) {
      painter.paragraph("（图片缺失）")
      continue
    }
    await painter.image(url)
  }
}

function formatScore(score: number): string {
  return String(score)
}

class PaperPainter {
  private readonly canvases: HTMLCanvasElement[] = []
  private canvas: HTMLCanvasElement | null = null
  private context: CanvasRenderingContext2D | null = null
  private y = MARGIN

  constructor() {
    this.start()
  }

  title(value: string): void {
    this.centered(value, 40, "#1c2430", true)
    this.gap(8)
  }

  heading(value: string): void {
    if (this.y > MARGIN + 8) this.gap(8)
    this.paragraph(value, true, 30)
    this.gap(6)
  }

  centered(value: string, size: number, color: string, bold = false): void {
    const measured = this.measure(value, size, bold)
    for (const line of measured) {
      this.ensure(size + 14)
      const context = this.paint(size, bold, color)
      const width = context.measureText(line).width
      context.fillText(line, MARGIN + (CONTENT_WIDTH - width) / 2, this.y)
      this.y += size + 14
    }
  }

  paragraph(value: string, bold = false, size = 26): void {
    const lines = this.measure(value, size, bold)
    const drawn = lines.length === 0 ? [""] : lines
    for (const line of drawn) {
      this.ensure(size + 14)
      this.paint(size, bold, "#1c2430").fillText(line, MARGIN, this.y)
      this.y += size + 14
    }
  }

  gap(height: number): void {
    this.y += height
  }

  /** 解答和作文留给学生书写。剩下的空白不够时，就用这一页的页尾。 */
  blank(height: number): void {
    const room = PAGE_HEIGHT - BOTTOM - this.y
    this.y += Math.min(height, Math.max(room, 0))
  }

  async image(url: string): Promise<void> {
    const image = await loadImage(url)
    const maxHeight = PAGE_HEIGHT - BOTTOM - MARGIN
    let width = image.naturalWidth || image.width
    let height = image.naturalHeight || image.height
    if (width < 1 || height < 1) throw new Error("图片读不出来")
    const fitted = fit(width, height, CONTENT_WIDTH, maxHeight)
    width = fitted.width
    height = fitted.height
    if (this.y + height > PAGE_HEIGHT - BOTTOM && this.y > MARGIN + 8) this.breakPage()
    const context = this.requireContext()
    context.drawImage(image, MARGIN, this.y, width, height)
    this.y += height + 12
  }

  breakPage(): void {
    this.finish()
    this.start()
  }

  async toPdf(): Promise<Uint8Array> {
    this.finish()
    const pages = []
    for (let index = 0; index < this.canvases.length; index += 1) {
      const canvas = this.canvases[index]
      if (!canvas) continue
      drawPageNumber(canvas, index + 1)
      pages.push({ jpeg: await canvasToJpeg(canvas), width: canvas.width, height: canvas.height })
    }
    return encodeJpegPdf(pages)
  }

  private start(): void {
    const canvas = document.createElement("canvas")
    canvas.width = PAGE_WIDTH
    canvas.height = PAGE_HEIGHT
    const context = canvas.getContext("2d")
    if (!context) throw new Error("画布不可用")
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT)
    context.fillStyle = "#1c2430"
    context.textBaseline = "top"
    this.canvas = canvas
    this.context = context
    this.y = MARGIN
  }

  private finish(): void {
    if (!this.canvas) return
    this.canvases.push(this.canvas)
    this.canvas = null
    this.context = null
  }

  private ensure(height: number): void {
    if (this.y + height <= PAGE_HEIGHT - BOTTOM) return
    if (this.y <= MARGIN) return
    this.breakPage()
  }

  private measure(value: string, size: number, bold: boolean): string[] {
    return wrap(this.paint(size, bold, "#1c2430"), value, CONTENT_WIDTH)
  }

  private paint(size: number, bold: boolean, color: string): CanvasRenderingContext2D {
    const context = this.requireContext()
    context.font = font(size, bold)
    context.fillStyle = color
    context.textBaseline = "top"
    return context
  }

  private requireContext(): CanvasRenderingContext2D {
    if (!this.context) throw new Error("画布不可用")
    return this.context
  }
}

function drawPageNumber(canvas: HTMLCanvasElement, page: number): void {
  const context = canvas.getContext("2d")
  if (!context) return
  const label = String(page)
  context.font = font(18, false)
  context.fillStyle = "#647184"
  context.textBaseline = "top"
  const width = context.measureText(label).width
  context.fillText(label, (PAGE_WIDTH - width) / 2, PAGE_HEIGHT - 48)
}

function font(size: number, bold: boolean): string {
  return `${bold ? "700 " : ""}${size}px ${FAMILY}`
}

function wrap(context: CanvasRenderingContext2D, value: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const paragraph of value.split(/\n/)) {
    if (paragraph === "") {
      lines.push("")
      continue
    }
    let line = ""
    for (const char of paragraph) {
      const next = line + char
      if (line !== "" && context.measureText(next).width > maxWidth) {
        lines.push(line)
        line = char
      } else {
        line = next
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

function fit(width: number, height: number, maxWidth: number, maxHeight: number): { width: number; height: number } {
  const scale = Math.min(1, maxWidth / width, maxHeight / height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("图片读不出来"))
    image.src = url
  })
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("这一页画不出来"))
        return
      }
      blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer))).catch(reject)
    }, "image/jpeg", 0.92)
  })
}
