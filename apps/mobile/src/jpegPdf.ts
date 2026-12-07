/**
 * 把已经画好的 JPEG 页面装进一份 PDF。
 *
 * 页面上的中文在画布里用系统字体画成图，这里不再嵌字体。
 * 每一页是一张铺满 A4 的图。
 */

export interface JpegPage {
  jpeg: Uint8Array
  width: number
  height: number
}

const PAGE_WIDTH = "595.28"
const PAGE_HEIGHT = "841.89"

export function encodeJpegPdf(pages: readonly JpegPage[]): Uint8Array {
  if (pages.length === 0) throw new Error("没有可以导出的页面")

  const parts: Uint8Array[] = []
  let size = 0
  const write = (chunk: Uint8Array) => {
    parts.push(chunk)
    size += chunk.length
  }
  const writeText = (value: string) => write(text(value))

  writeText("%PDF-1.4\n")
  write(new Uint8Array([0x25, 0xc7, 0xec, 0x8f, 0xa2, 0x0a]))

  const offsets: number[] = [0]
  const startObject = (id: number) => {
    offsets[id] = size
    writeText(`${id} 0 obj\n`)
  }
  const endObject = () => writeText("endobj\n")

  const pageObjectId = (index: number) => 3 + index * 3
  const contentObjectId = (index: number) => 4 + index * 3
  const imageObjectId = (index: number) => 5 + index * 3

  startObject(1)
  writeText("<< /Type /Catalog /Pages 2 0 R >>\n")
  endObject()

  const kids = pages.map((_, index) => `${pageObjectId(index)} 0 R`).join(" ")
  startObject(2)
  writeText(`<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>\n`)
  endObject()

  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index]
    if (!page) throw new Error("PDF 页面缺失")
    startObject(pageObjectId(index))
    writeText(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Contents ${contentObjectId(index)} 0 R /Resources << /XObject << /Im0 ${imageObjectId(index)} 0 R >> >> >>\n`,
    )
    endObject()

    const stream = text(`q\n${PAGE_WIDTH} 0 0 ${PAGE_HEIGHT} 0 0 cm\n/Im0 Do\nQ\n`)
    startObject(contentObjectId(index))
    writeText(`<< /Length ${stream.length} >>\nstream\n`)
    write(stream)
    writeText("\nendstream\n")
    endObject()

    startObject(imageObjectId(index))
    writeText(
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
    )
    write(page.jpeg)
    writeText("\nendstream\n")
    endObject()
  }

  const xrefAt = size
  const objectCount = 3 + pages.length * 3
  writeText(`xref\n0 ${objectCount}\n`)
  writeText("0000000000 65535 f \n")
  for (let id = 1; id < objectCount; id += 1) {
    const offset = offsets[id]
    if (offset === undefined) throw new Error("PDF 对象缺失")
    writeText(`${String(offset).padStart(10, "0")} 00000 n \n`)
  }
  writeText(`trailer\n<< /Size ${objectCount} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`)

  const out = new Uint8Array(size)
  let cursor = 0
  for (const part of parts) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}

function text(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}
