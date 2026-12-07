/**
 * 从 PDF 里截一块图。
 *
 * 调用 openPdf 把某一页画到画布上。老师拖出一个方框后，这块图变成 JPEG 文件，
 * 交给上传页，作为题目图片或答案图片。
 * 这里不识别文字，也不写入题库。
 */
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { openPdf, type OpenedPdf } from "./recognizeLocal.js"
import { theme } from "./theme.js"

const MAX_IMAGE_BYTES = 10 * 1024 * 1024

interface DragBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

export function PdfCropPanel(props: { disabled: boolean; onAdd: (file: File) => void; onClose: () => void }) {
  const [pdf, setPdf] = useState<OpenedPdf | null>(null)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [box, setBox] = useState<DragBox | null>(null)
  const [canvasSize, setCanvasSize] = useState({ width: 1, height: 1 })
  const pdfRef = useRef<OpenedPdf | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const shotCount = useRef(0)

  useEffect(() => () => {
    void pdfRef.current?.close()
  }, [])

  useEffect(() => {
    if (!pdf) return
    let cancelled = false
    setBox(null)
    setError(null)
    void pdf.renderPage(page).then((canvas) => {
      if (cancelled || !hostRef.current) return
      canvas.style.width = "100%"
      canvas.style.height = "auto"
      canvas.style.display = "block"
      hostRef.current.replaceChildren(canvas)
      canvasRef.current = canvas
      setCanvasSize({ width: canvas.width, height: canvas.height })
    }).catch((caught: unknown) => {
      if (!cancelled) setError(caught instanceof Error ? caught.message : "这一页画不出来")
    })
    return () => {
      cancelled = true
    }
  }, [pdf, page])

  function pickPdf() {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "application/pdf,.pdf"
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      void replacePdf(file)
    }
    input.click()
  }

  async function replacePdf(file: File) {
    setError(null)
    setNotice(null)
    try {
      const opened = await openPdf(file)
      await pdfRef.current?.close()
      pdfRef.current = opened
      setPdf(opened)
      setPage(1)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "打不开这份 PDF")
    }
  }

  function pointerPoint(event: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } {
    const canvas = canvasRef.current
    const rect = event.currentTarget.getBoundingClientRect()
    if (!canvas || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 }
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height
    return {
      x: Math.max(0, Math.min(canvas.width, x)),
      y: Math.max(0, Math.min(canvas.height, y)),
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!canvasRef.current || props.disabled) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = pointerPoint(event)
    setBox({ x0: point.x, y0: point.y, x1: point.x, y1: point.y })
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const point = pointerPoint(event)
    setBox((current) => current ? { ...current, x1: point.x, y1: point.y } : current)
  }

  async function addCrop(wholePage: boolean) {
    const canvas = canvasRef.current
    if (!canvas || !pdf) {
      setError("先打开一份 PDF")
      return
    }
    try {
      const source = wholePage ? canvas : cropCanvas(canvas, box)
      shotCount.current += 1
      const base = pdf.name.replace(/\.pdf$/i, "")
      const name = `${base} 第${page}页截图${shotCount.current}.jpg`
      const file = await canvasToJpegFile(source, name)
      props.onAdd(file)
      setError(null)
      setNotice(`已加入「${name}」。可以继续截，也可以点开始识别。`)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "截图没有生成")
    }
  }

  const selection = box && canvasSize.width > 0 ? selectionStyle(box, canvasSize.width, canvasSize.height) : null

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>从 PDF 截取</Text>
      <Text style={styles.note}>打开 PDF 后，在页面上按住拖出一个方框。这块截图会加入上面的文件列表，再和图片一起识别。文字不会在截图这一步入库。</Text>
      <View style={styles.row}>
        <Pressable style={styles.secondary} onPress={pickPdf} disabled={props.disabled}>
          <Text style={styles.secondaryText}>{pdf ? "换一份 PDF" : "打开 PDF"}</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={() => setPage((current) => Math.max(1, current - 1))} disabled={!pdf || page <= 1 || props.disabled}>
          <Text style={styles.secondaryText}>上一页</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={() => setPage((current) => Math.min(pdf?.numPages ?? current, current + 1))} disabled={!pdf || page >= (pdf?.numPages ?? 1) || props.disabled}>
          <Text style={styles.secondaryText}>下一页</Text>
        </Pressable>
        <Text style={styles.note}>{pdf ? `第 ${page} / ${pdf.numPages} 页` : "还没有打开 PDF"}</Text>
      </View>
      <div style={frameStyle}>
        <div ref={hostRef} />
        <div
          style={overlayStyle}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
        />
        {selection ? <div style={selection} /> : null}
      </div>
      <View style={styles.row}>
        <Pressable style={styles.primary} onPress={() => void addCrop(false)} disabled={props.disabled || !pdf}>
          <Text style={styles.primaryText}>加入这块截图</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={() => void addCrop(true)} disabled={props.disabled || !pdf}>
          <Text style={styles.secondaryText}>加入整页</Text>
        </Pressable>
        <Pressable style={styles.secondary} onPress={props.onClose}>
          <Text style={styles.secondaryText}>收起</Text>
        </Pressable>
      </View>
      {notice ? <Text style={styles.note}>{notice}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  )
}

function cropCanvas(source: HTMLCanvasElement, box: DragBox | null): HTMLCanvasElement {
  if (!box) throw new Error("请先在页面上拖出一个方框")
  const x = clamp(Math.round(Math.min(box.x0, box.x1)), 0, source.width - 1)
  const y = clamp(Math.round(Math.min(box.y0, box.y1)), 0, source.height - 1)
  const width = Math.min(source.width - x, Math.round(Math.abs(box.x1 - box.x0)))
  const height = Math.min(source.height - y, Math.round(Math.abs(box.y1 - box.y0)))
  if (width < 8 || height < 8) throw new Error("请把方框拉大一点")
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext("2d")
  if (!context) throw new Error("截图没有生成")
  context.drawImage(source, x, y, width, height, 0, 0, width, height)
  return canvas
}

async function canvasToJpegFile(source: HTMLCanvasElement, name: string): Promise<File> {
  let canvas = source
  let quality = 0.92
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))
    if (!blob) throw new Error("截图没有生成")
    if (blob.size <= MAX_IMAGE_BYTES) return new File([blob], name, { type: "image/jpeg" })
    if (quality > 0.5) {
      quality -= 0.15
      continue
    }
    const smaller = document.createElement("canvas")
    smaller.width = Math.max(1, Math.round(canvas.width * 0.7))
    smaller.height = Math.max(1, Math.round(canvas.height * 0.7))
    const context = smaller.getContext("2d")
    if (!context) throw new Error("截图没有生成")
    context.drawImage(canvas, 0, 0, smaller.width, smaller.height)
    canvas = smaller
    quality = 0.8
  }
  throw new Error("这块截图超过 10 MB，请缩小范围")
}

function selectionStyle(box: DragBox, width: number, height: number): CSSProperties {
  return {
    position: "absolute",
    left: `${(Math.min(box.x0, box.x1) / width) * 100}%`,
    top: `${(Math.min(box.y0, box.y1) / height) * 100}%`,
    width: `${(Math.abs(box.x1 - box.x0) / width) * 100}%`,
    height: `${(Math.abs(box.y1 - box.y0) / height) * 100}%`,
    border: "2px solid #1d4e89",
    background: "rgba(29, 78, 137, 0.18)",
    pointerEvents: "none",
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

const frameStyle: CSSProperties = {
  position: "relative",
  width: "100%",
  minHeight: 120,
  background: "#f4f6f8",
}

const overlayStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  cursor: "crosshair",
  touchAction: "none",
}

const styles = StyleSheet.create({
  panel: { gap: 12, padding: 16, backgroundColor: theme.bg, borderRadius: 12, borderWidth: 1, borderColor: theme.line },
  heading: { fontSize: 16, fontWeight: "700", color: theme.ink },
  note: { fontSize: 14, lineHeight: 22, color: theme.muted },
  error: { fontSize: 14, lineHeight: 22, color: theme.danger },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  primary: { minHeight: 40, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: theme.primary, paddingHorizontal: 14 },
  primaryText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },
  secondary: { minHeight: 40, paddingHorizontal: 12, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  secondaryText: { fontSize: 14, color: theme.ink },
})
