/**
 * 在这台电脑上把图片和 PDF 读成文字。
 *
 * 图片走本机文字识别。PDF 如果自带文字层，直接抽出文字；
 * 扫描版 PDF 没有文字层时，先画成图片再识别。
 * 文件不会上传。第一次识别中文时，浏览器会下载识别模型，之后留在本机。
 * 传入 readImage 时改由大模型阅读画面，这样分数能按公式留下来。
 */

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_PDF_BYTES = 20 * 1024 * 1024
const MAX_PAGES = 20
/** 一页里中文、英文或数字少于此数，就当作扫描页，改用识别。 */
const TEXT_LAYER_MIN = 8

export interface RecognizedPage {
  id: string
  label: string
  /** 校对时对照的原图，data URL。 */
  previewUrl: string
}

export interface RecognizeProgress {
  current: number
  total: number
  label: string
}

interface PdfjsModule {
  GlobalWorkerOptions: { workerSrc: string }
  getDocument: (src: {
    data: Uint8Array
    isEvalSupported: boolean
    cMapUrl: string
    cMapPacked: boolean
    standardFontDataUrl: string
  }) => {
    promise: Promise<PdfDocument>
  }
}

interface PdfDocument {
  numPages: number
  getPage: (pageNumber: number) => Promise<PdfPage>
  destroy: () => Promise<void>
}

/** 打开后的 PDF。页面先画出来，老师框选截图，截图再交给识别。 */
export interface OpenedPdf {
  name: string
  numPages: number
  renderPage: (pageNumber: number) => Promise<HTMLCanvasElement>
  close: () => Promise<void>
}

interface PdfPage {
  getViewport: (params: { scale: number }) => { width: number; height: number }
  getTextContent: () => Promise<{ items: Array<{ str?: string; hasEOL?: boolean; transform?: number[] }> }>
  render: (params: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }) => { promise: Promise<void> }
}

interface OcrWorker {
  recognize: (image: string) => Promise<{ data: { text: string } }>
  setParameters: (params: Record<string, string>) => Promise<unknown>
  terminate: () => Promise<unknown>
}

interface TesseractApi {
  createWorker: (
    langs: string,
    oem: number,
    options: {
      workerPath: string
      corePath: string
      logger?: (message: { status: string; progress: number }) => void
    },
  ) => Promise<OcrWorker>
}

let pdfjsModule: PdfjsModule | null = null
let ocrWorker: OcrWorker | null = null

/** 只打开 PDF，不识别。截图面板用它翻页和画页面。 */
export async function openPdf(file: File): Promise<OpenedPdf> {
  if (file.size > MAX_PDF_BYTES) throw new Error(`${file.name} 超过 20 MB，请先拆开或压缩后再打开`)
  const pdfjs = await loadPdfjs()
  const data = new Uint8Array(await file.arrayBuffer())
  const document = await pdfjs.getDocument(pdfSource(data)).promise
  return {
    name: file.name,
    numPages: document.numPages,
    async renderPage(pageNumber: number) {
      const page = await document.getPage(pageNumber)
      return renderPageCanvas(page)
    },
    close: () => document.destroy(),
  }
}

export interface RecognizeOptions {
  /** 大模型阅读图片。不传则用本机文字识别。 */
  readImage?: (dataUrl: string, onStatus: (fraction: number, status: string) => void, signal: AbortSignal) => Promise<string>
  /** 为真时不采用 PDF 文字层。文字层经常丢掉分数的上下结构。 */
  preferImage?: boolean
}

export async function recognizeFiles(
  files: File[],
  onProgress: (progress: RecognizeProgress) => void,
  signal: AbortSignal,
  options?: RecognizeOptions,
): Promise<{ text: string; pages: RecognizedPage[] }> {
  const onAbort = () => cancelOcr()
  signal.addEventListener("abort", onAbort)
  try {
    return await recognizePrepared(files, onProgress, signal, options ?? {})
  } finally {
    signal.removeEventListener("abort", onAbort)
  }
}

async function recognizePrepared(
  files: File[],
  onProgress: (progress: RecognizeProgress) => void,
  signal: AbortSignal,
  options: RecognizeOptions,
): Promise<{ text: string; pages: RecognizedPage[] }> {
  const prepared = await prepareFiles(files, options)
  const pages: RecognizedPage[] = []
  const texts: string[] = []
  for (let index = 0; index < prepared.length; index += 1) {
    throwIfCancelled(signal)
    const item = prepared[index]
    if (!item) continue
    onProgress({ current: index + 1, total: prepared.length, label: `正在读取${item.label}` })
    const text = await item.read((fraction, status) => {
      onProgress({
        current: index + 1,
        total: prepared.length,
        label: `${statusLabel(status)}${item.label}${fraction > 0 ? ` ${Math.round(fraction * 100)}%` : ""}`,
      })
    }, signal)
    pages.push({ id: item.id, label: item.label, previewUrl: item.previewUrl })
    texts.push(text.trim())
  }
  return { text: texts.filter((part) => part !== "").join("\n\n"), pages }
}

interface PreparedPage {
  id: string
  label: string
  previewUrl: string
  read: (onStatus: (fraction: number, status: string) => void, signal: AbortSignal) => Promise<string>
}

async function prepareFiles(files: File[], options: RecognizeOptions): Promise<PreparedPage[]> {
  const pages: PreparedPage[] = []
  const readImage = options.readImage ?? recognizeImage
  for (const file of files) {
    if (isPdf(file)) {
      if (file.size > MAX_PDF_BYTES) throw new Error(`${file.name} 超过 20 MB，请先拆开或压缩后再识别`)
      pages.push(...await preparePdf(file, pages.length, options))
    } else if (IMAGE_TYPES.has(file.type)) {
      if (file.size > MAX_IMAGE_BYTES) throw new Error(`${file.name} 超过 10 MB。图片只接受 10 MB 以内的 JPEG、PNG 或 WebP`)
      const previewUrl = await blobToDataUrl(file)
      const label = file.name
      pages.push({
        id: newId(),
        label,
        previewUrl,
        read: (onStatus, signal) => readImage(previewUrl, onStatus, signal),
      })
    } else {
      throw new Error(`${file.name} 不是 JPEG、PNG、WebP 或 PDF`)
    }
    if (pages.length > MAX_PAGES) throw new Error("一次最多识别 20 页")
  }
  if (pages.length === 0) throw new Error("还没有选择图片或 PDF")
  return pages
}

async function preparePdf(file: File, already: number, options: RecognizeOptions): Promise<PreparedPage[]> {
  const pdfjs = await loadPdfjs()
  const data = new Uint8Array(await file.arrayBuffer())
  const document = await pdfjs.getDocument(pdfSource(data)).promise
  try {
    if (already + document.numPages > MAX_PAGES) throw new Error("一次最多识别 20 页")
    const pages: PreparedPage[] = []
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber)
      const previewUrl = await renderPage(page)
      const layer = options.preferImage ? "" : cleanOcrText(await readPdfText(page))
      const label = document.numPages === 1 ? file.name : `${file.name} 第 ${pageNumber} 页`
      const readImage = options.readImage ?? recognizeImage
      pages.push({
        id: newId(),
        label,
        previewUrl,
        read: async (onStatus, signal) => {
          if (readableGlyphs(layer) >= TEXT_LAYER_MIN) return layer
          onStatus(0, "recognizing text")
          return readImage(previewUrl, onStatus, signal)
        },
      })
    }
    return pages
  } finally {
    await document.destroy()
  }
}

async function readPdfText(page: PdfPage): Promise<string> {
  const content = await page.getTextContent()
  let text = ""
  let lastY: number | null = null
  for (const item of content.items) {
    if (!item.str) continue
    const y = item.transform?.[5]
    if (item.hasEOL) {
      text += `${item.str}\n`
      lastY = y ?? lastY
      continue
    }
    if (lastY !== null && y !== undefined && Math.abs(y - lastY) > 2) text += "\n"
    else if (text && !text.endsWith("\n") && !text.endsWith(" ") && !item.str.startsWith(" ")) text += ""
    text += item.str
    if (y !== undefined) lastY = y
  }
  return text
}

async function renderPage(page: PdfPage): Promise<string> {
  const canvas = await renderPageCanvas(page)
  return canvas.toDataURL("image/jpeg", 0.82)
}

async function renderPageCanvas(page: PdfPage): Promise<HTMLCanvasElement> {
  const base = page.getViewport({ scale: 1 })
  const scale = Math.min(2, 1600 / base.width)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const context = canvas.getContext("2d")
  if (!context) throw new Error("这台浏览器画不出 PDF 页面")
  await page.render({ canvasContext: context, viewport }).promise
  return canvas
}

async function recognizeImage(
  dataUrl: string,
  onStatus: (fraction: number, status: string) => void,
  signal: AbortSignal,
): Promise<string> {
  throwIfCancelled(signal)
  const worker = await loadOcrWorker(onStatus)
  if (signal.aborted) cancelOcr()
  throwIfCancelled(signal)
  try {
    const result = await worker.recognize(dataUrl)
    throwIfCancelled(signal)
    return cleanOcrText(result.data.text)
  } catch (error) {
    throwIfCancelled(signal)
    throw error
  }
}

function cancelOcr(): void {
  const worker = ocrWorker
  ocrWorker = null
  void worker?.terminate()
}

async function loadOcrWorker(onStatus: (fraction: number, status: string) => void): Promise<OcrWorker> {
  if (ocrWorker) return ocrWorker
  await loadScript("/vendor/tesseract.min.js")
  const api = (window as unknown as { Tesseract?: TesseractApi }).Tesseract
  if (!api) throw new Error("文字识别程序没有加载成功")
  const coreFile = (await supportsSimd())
    ? "/vendor/tesseract-core-simd-lstm.wasm.js"
    : "/vendor/tesseract-core-lstm.wasm.js"
  let worker: OcrWorker
  try {
    // 识别程序跑在 blob 工作线程里，只接受完整地址。页面相对路径会被当成无效地址。
    worker = await api.createWorker("chi_sim+eng", 1, {
      workerPath: new URL("/vendor/tesseract.worker.min.js", window.location.href).href,
      corePath: new URL(coreFile, window.location.href).href,
      logger: (message) => onStatus(message.progress, message.status),
    })
  } catch (caught) {
    const detail = caught instanceof Error ? caught.message : typeof caught === "string" ? caught : ""
    throw new Error(detail ? `文字识别程序没有准备好：${detail}` : "文字识别程序没有准备好")
  }
  // 截图和画出来的页面没有分辨率信息。不指定时识别器会按很低的分辨率猜，中文容易碎。
  await worker.setParameters({ preserve_interword_spaces: "1", user_defined_dpi: "300" })
  ocrWorker = worker
  return worker
}

function pdfSource(data: Uint8Array): {
  data: Uint8Array
  isEvalSupported: boolean
  cMapUrl: string
  cMapPacked: boolean
  standardFontDataUrl: string
} {
  return {
    data,
    isEvalSupported: false,
    cMapUrl: "/vendor/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/vendor/standard_fonts/",
  }
}

async function loadPdfjs(): Promise<PdfjsModule> {
  if (pdfjsModule) return pdfjsModule
  const dynamicImport = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<PdfjsModule>
  const pdfjs = await dynamicImport("/vendor/pdf.min.mjs")
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs"
  pdfjsModule = pdfjs
  return pdfjs
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve()
      return
    }
    const script = document.createElement("script")
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error("文字识别程序没有加载成功。请确认这个页面是从本机开发服务打开的"))
    document.head.appendChild(script)
  })
}

/** 这台浏览器能不能跑加速版识别核心。不能就用普通版，结果一样。 */
function supportsSimd(): Promise<boolean> {
  try {
    return Promise.resolve(WebAssembly.validate(new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11,
    ])))
  } catch {
    return Promise.resolve(false)
  }
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
}

function readableGlyphs(text: string): number {
  return (text.match(/[\u4e00-\u9fffA-Za-z0-9]/g) ?? []).length
}

/** 去掉识别器插在汉字中间的空格，保留中英文之间的间隔。 */
export function cleanOcrText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/([\u4e00-\u9fff])[ \t]+(?=[\u4e00-\u9fff])/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .trim()
}

function statusLabel(status: string): string {
  if (status === "reading model") return "正在让大模型阅读"
  if (status === "loading language traineddata") return "正在下载中文识别模型，"
  if (status === "recognizing text") return "正在识别"
  if (status.startsWith("loading") || status.startsWith("initializing")) return "正在准备识别程序，"
  return "正在识别"
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error("读不了这个文件"))
    reader.readAsDataURL(blob)
  })
}

function throwIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("已取消识别", "AbortError")
}

function newId(): string {
  return `page_${Math.random().toString(16).slice(2)}`
}
