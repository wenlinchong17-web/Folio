/**
 * 选择、排列并保存题目图片或答案图片。
 * 图片先留在页面上，按下保存时才写入题库。已经有标识的图不会再存一次。
 * 题目或答案有多张截图时，保存时按当前顺序从上到下拼成一张。
 */
import { useEffect, useState } from "react"
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native"
import * as ImagePicker from "expo-image-picker"
import type { BankFiles } from "./remoteBank.js"
import { theme } from "./theme.js"

export interface LocalPicture {
  key: string
  storedId: string | null
  name: string
  url: string
}

export function PictureField(props: {
  label: string
  hint: string
  pictures: LocalPicture[]
  disabled: boolean
  /** 多于一张时，按当前顺序从上到下拼成一张再保存。 */
  joinVertically?: boolean
  onChange: (pictures: LocalPicture[]) => void
  onPick: () => void
  onCrop?: () => void
}) {
  function move(key: string, direction: -1 | 1) {
    const index = props.pictures.findIndex((picture) => picture.key === key)
    const target = index + direction
    if (index < 0 || target < 0 || target >= props.pictures.length) return
    const next = [...props.pictures]
    const [item] = next.splice(index, 1)
    if (!item) return
    next.splice(target, 0, item)
    props.onChange(next)
  }

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <Text style={styles.hint}>{props.hint}</Text>
      <View style={styles.row}>
        <Pressable style={styles.secondary} onPress={props.onPick} disabled={props.disabled}>
          <Text style={styles.secondaryText}>选择图片</Text>
        </Pressable>
        {props.onCrop ? (
          <Pressable style={styles.secondary} onPress={props.onCrop} disabled={props.disabled}>
            <Text style={styles.secondaryText}>从 PDF 截取</Text>
          </Pressable>
        ) : null}
      </View>
      {props.pictures.map((picture, index) => (
        <View key={picture.key} style={styles.card}>
          <Text style={styles.name}>{index + 1}. {picture.name}</Text>
          <Image source={{ uri: picture.url }} style={styles.image} resizeMode="contain" />
          <View style={styles.row}>
            <Pressable style={styles.secondary} onPress={() => move(picture.key, -1)} disabled={props.disabled}>
              <Text style={styles.secondaryText}>上移</Text>
            </Pressable>
            <Pressable style={styles.secondary} onPress={() => move(picture.key, 1)} disabled={props.disabled}>
              <Text style={styles.secondaryText}>下移</Text>
            </Pressable>
            <Pressable style={styles.secondary} onPress={() => props.onChange(props.pictures.filter((item) => item.key !== picture.key))} disabled={props.disabled}>
              <Text style={styles.secondaryText}>移除</Text>
            </Pressable>
          </View>
        </View>
      ))}
      {props.joinVertically && props.pictures.length > 1 ? <JoinPreview pictures={props.pictures} /> : null}
    </View>
  )
}

function JoinPreview(props: { pictures: LocalPicture[] }) {
  const [url, setUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const source = props.pictures.map((picture) => picture.url).join("\n")

  useEffect(() => {
    let cancelled = false
    void stitchVertically(props.pictures.map((picture) => picture.url)).then(
      (joined) => {
        if (!cancelled) {
          setUrl(joined)
          setError(null)
        }
      },
      (caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "拼不出图片")
      },
    )
    return () => {
      cancelled = true
    }
  }, [source, props.pictures])

  return (
    <View style={styles.card}>
      <Text style={styles.name}>拼接预览</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {url ? <NaturalImage uri={url} /> : <Text style={styles.hint}>正在把这些截图拼成一张。</Text>}
    </View>
  )
}

/** 按图片本来的宽高显示，避免一张很长的拼接图被压进固定高度。 */
export function NaturalImage(props: { uri: string }) {
  const [ratio, setRatio] = useState(1)

  useEffect(() => {
    let cancelled = false
    const apply = (width: number, height: number) => {
      if (!cancelled && width > 0 && height > 0) setRatio(width / height)
    }
    if (typeof document !== "undefined") {
      const image = document.createElement("img")
      image.onload = () => apply(image.naturalWidth, image.naturalHeight)
      image.src = props.uri
    } else {
      Image.getSize(props.uri, apply, () => undefined)
    }
    return () => {
      cancelled = true
    }
  }, [props.uri])

  return (
    <Image
      source={{ uri: props.uri }}
      style={[styles.natural, { aspectRatio: ratio }]}
      resizeMode="contain"
    />
  )
}

export function pickImageFiles(onFiles: (files: File[]) => void): void {
  const input = document.createElement("input")
  input.type = "file"
  input.accept = "image/jpeg,image/png,image/webp"
  input.multiple = true
  input.onchange = () => onFiles(Array.from(input.files ?? []))
  input.click()
}

/** 从相册选出图片。电脑打开文件选择，手机打开系统相册。取消时返回空数组。 */
export async function pickPictures(): Promise<LocalPicture[]> {
  if (Platform.OS === "web") {
    const files = await new Promise<File[]>((resolve) => pickImageFiles(resolve))
    return readPictures(files)
  }
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync()
  if (!permission.granted) throw new Error("需要允许访问相册，才能选择题目图片")
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsMultipleSelection: true,
    base64: true,
    quality: 0.85,
  })
  if (result.canceled) return []
  return result.assets.map((asset) => {
    if (!asset.base64) throw new Error("读不出这张照片")
    const mime = asset.mimeType ?? "image/jpeg"
    return {
      key: newKey(),
      storedId: null,
      name: asset.fileName ?? "照片",
      url: `data:${mime};base64,${asset.base64}`,
    }
  })
}

export async function readPictures(files: File[]): Promise<LocalPicture[]> {
  return Promise.all(files.map(async (file) => ({
    key: newKey(),
    storedId: null,
    name: file.name,
    url: await readDataUrl(file),
  })))
}

export async function loadStoredPictures(bank: BankFiles, ids: string[]): Promise<LocalPicture[]> {
  const pictures: LocalPicture[] = []
  for (const id of ids) {
    const url = await bank.readImage(id)
    if (!url) continue
    pictures.push({ key: id, storedId: id, name: "已保存的图片", url })
  }
  return pictures
}

/**
 * 把还没入库的图写进题库，并返回保存后的标识顺序。已入库的图沿用原来的标识。
 * joinVertically 为真且多于一张时，先按顺序拼成一张，只保存这张。
 */
export async function storePictures(
  bank: BankFiles,
  pictures: LocalPicture[],
  options?: { joinVertically?: boolean },
): Promise<{ ids: string[]; pictures: LocalPicture[] }> {
  if (options?.joinVertically && pictures.length > 1) {
    const url = await stitchVertically(pictures.map((picture) => picture.url))
    const id = `img_${Math.random().toString(16).slice(2)}`
    await bank.addImage(id, url)
    return { ids: [id], pictures: [{ key: newKey(), storedId: id, name: "拼接后的图片", url }] }
  }
  const next: LocalPicture[] = []
  const ids: string[] = []
  for (const picture of pictures) {
    if (picture.storedId) {
      ids.push(picture.storedId)
      next.push(picture)
      continue
    }
    const id = `img_${Math.random().toString(16).slice(2)}`
    await bank.addImage(id, picture.url)
    ids.push(id)
    next.push({ ...picture, storedId: id })
  }
  return { ids, pictures: next }
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(`读不出图片：${file.name}`))
    reader.readAsDataURL(file)
  })
}

function newKey(): string {
  return `pic_${Math.random().toString(16).slice(2)}`
}

const MAX_STITCH_WIDTH = 1600
const MAX_STITCH_HEIGHT = 16384

/** 按给定顺序从上到下拼成一张图。宽度对齐到最宽的一张，过宽或过高时再缩小。 */
export async function stitchVertically(urls: string[]): Promise<string> {
  if (urls.length === 0) throw new Error("没有可以拼接的图片")
  const first = urls[0]
  if (urls.length === 1 && first) return first
  if (typeof document === "undefined") throw new Error("多张截图拼成一张请在电脑上完成")
  const images = await Promise.all(urls.map(loadHtmlImage))
  const widest = Math.max(...images.map((image) => image.naturalWidth))
  const width = Math.min(widest, MAX_STITCH_WIDTH)
  const pieces = images.map((image) => {
    const scale = width / image.naturalWidth
    return { image, height: Math.max(1, Math.round(image.naturalHeight * scale)) }
  })
  let totalHeight = pieces.reduce((sum, piece) => sum + piece.height, 0)
  let drawWidth = width
  if (totalHeight > MAX_STITCH_HEIGHT) {
    const scale = MAX_STITCH_HEIGHT / totalHeight
    drawWidth = Math.max(1, Math.round(width * scale))
    for (const piece of pieces) piece.height = Math.max(1, Math.round(piece.height * scale))
    totalHeight = pieces.reduce((sum, piece) => sum + piece.height, 0)
  }
  const canvas = document.createElement("canvas")
  canvas.width = drawWidth
  canvas.height = totalHeight
  const context = canvas.getContext("2d")
  if (!context) throw new Error("拼不出图片")
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, drawWidth, totalHeight)
  let top = 0
  for (const piece of pieces) {
    context.drawImage(piece.image, 0, top, drawWidth, piece.height)
    top += piece.height
  }
  return canvas.toDataURL("image/jpeg", 0.92)
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = document.createElement("img")
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("有一张图片读不出来，无法拼接"))
    image.src = url
  })
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 14, fontWeight: "600", color: theme.ink },
  hint: { fontSize: 13, lineHeight: 20, color: theme.muted },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  card: { gap: 8, padding: 12, backgroundColor: theme.bg, borderRadius: 12, borderWidth: 1, borderColor: theme.line },
  name: { fontSize: 14, color: theme.ink },
  image: { width: "100%", height: 180, borderRadius: 8, backgroundColor: theme.surface },
  natural: { width: "100%", backgroundColor: theme.bg },
  error: { fontSize: 14, lineHeight: 22, color: theme.danger },
  secondary: { minHeight: 36, paddingHorizontal: 12, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  secondaryText: { fontSize: 14, color: theme.ink },
})
