/**
 * 用大模型读题目图片。
 *
 * 页面只把图片交给本机的 /api/vision，由它再转发到老师填写的服务。
 * 分数要求写成 LaTeX。密钥存在这台浏览器里，不写进仓库。
 */

const STORAGE_KEY = "xiaochugao.vision"

export interface ModelSettings {
  baseUrl: string
  apiKey: string
  model: string
}

/** Cursor 密钥走本机上的 Cursor 代理看图。模型留空时用这个账号的默认模型。 */
const CURSOR_DEFAULTS = {
  baseUrl: "https://api.cursor.com",
  model: "grok-4.7",
}

export function loadModelSettings(): ModelSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) as Partial<ModelSettings> : {}
    return normalizeSettings(parsed)
  } catch {
    return { baseUrl: CURSOR_DEFAULTS.baseUrl, apiKey: "", model: CURSOR_DEFAULTS.model }
  }
}

/** 到不了的 xAI、DeepSeek 默认地址改成 Cursor。老师另外填过的地址保持不动。 */
function normalizeSettings(parsed: Partial<ModelSettings>): ModelSettings {
  const baseUrl = typeof parsed.baseUrl === "string" ? parsed.baseUrl.trim() : ""
  const model = typeof parsed.model === "string" ? parsed.model.trim() : ""
  const apiKey = typeof parsed.apiKey === "string" ? parsed.apiKey : ""
  const blocked = !baseUrl || /api\.x\.ai/i.test(baseUrl) || /api\.deepseek\.com/i.test(baseUrl)
  if (blocked) {
    return {
      baseUrl: CURSOR_DEFAULTS.baseUrl,
      apiKey: /^xai-/i.test(apiKey) ? "" : apiKey,
      model: CURSOR_DEFAULTS.model,
    }
  }
  return { baseUrl, apiKey, model }
}

export function saveModelSettings(settings: ModelSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
}

export function settingsProblem(settings: ModelSettings, allowSend: boolean): string | null {
  if (!allowSend) return "请先同意把图片发送到这个服务"
  const cursor = isCursorService(settings.baseUrl)
  if (!settings.baseUrl.trim() || (!cursor && !settings.model.trim())) return "请填写识别服务的地址和模型"
  if (!settings.apiKey.trim() && !isLocalService(settings.baseUrl)) {
    if (cursor) return "请填写 Cursor 密钥"
    return /api\.x\.ai/i.test(settings.baseUrl) ? "请填写 xAI 密钥" : "请填写密钥。本机服务可以不填密钥"
  }
  return null
}

export async function recognizeWithModel(
  dataUrl: string,
  settings: ModelSettings,
  onStatus: (fraction: number, status: string) => void,
  signal: AbortSignal,
): Promise<string> {
  if (signal.aborted) throw new DOMException("已取消识别", "AbortError")
  onStatus(0, "reading model")
  const image = await shrinkForModel(dataUrl)
  if (signal.aborted) throw new DOMException("已取消识别", "AbortError")
  let response: Response
  try {
    response = await fetch("/api/vision", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        baseUrl: settings.baseUrl.trim(),
        apiKey: settings.apiKey,
        model: settings.model.trim(),
        image,
      }),
      signal,
    })
  } catch (caught) {
    if (caught instanceof DOMException && caught.name === "AbortError") throw caught
    throw new Error("连不上本机的识别转发")
  }
  const payload = await response.json().catch(() => null) as { text?: unknown; error?: unknown } | null
  if (!response.ok) {
    const message = typeof payload?.error === "string" ? payload.error : ""
    throw new Error(message || "大模型没有完成识别")
  }
  if (typeof payload?.text !== "string" || payload.text.trim() === "") throw new Error("模型没有返回文字")
  return payload.text.trim()
}

function isCursorService(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl.trim()).hostname
    return host === "api.cursor.com" || host === "cursor.com" || host.endsWith(".cursor.com")
  } catch {
    return false
  }
}

function isLocalService(baseUrl: string): boolean {
  try {
    const url = new URL(baseUrl.trim())
    return url.hostname === "localhost" || url.hostname === "127.0.0.1"
  } catch {
    return false
  }
}

function shrinkForModel(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const scale = Math.min(1, 1600 / image.width, 2200 / image.height)
      const canvas = document.createElement("canvas")
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const context = canvas.getContext("2d")
      if (!context) {
        reject(new Error("画不出要发送的图片"))
        return
      }
      context.fillStyle = "#ffffff"
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL("image/jpeg", 0.9))
    }
    image.onerror = () => reject(new Error("这张图没法送给大模型"))
    image.src = dataUrl
  })
}
