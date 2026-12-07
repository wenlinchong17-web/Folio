/**
 * 把题目图片转给老师填写的大模型。
 *
 * 浏览器不能直接调用多数识别服务，所以由本机开发服务代发。
 * 只接受 https，以及本机的 http（方便本机模型）。密钥和图片都不写进日志。
 */

const MAX_BODY_BYTES = 12 * 1024 * 1024

const PROMPT = [
  "你是题目识别助手。只输出识别到的题目文字，不要解释，不要加标题，不要用 Markdown 代码围栏。",
  "看不清的字写成□。图上没有学段、学科、题型或答案时不要编造。",
  "分数、根号、上下标写成 LaTeX，放在一对美元符号里。二分之一写成 $\\frac{1}{2}$，x 的平方写成 $x^2$。",
  "选项各占一行，以 A. B. C. 开头。多道题之间单独一行写 ---。",
  "按页面从上到下阅读。缺了的选项不要补。",
].join("\n")

function extractModelText(content) {
  const raw = Array.isArray(content)
    ? content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
    : typeof content === "string"
      ? content
      : ""
  let text = raw.replace(/\r\n/g, "\n").trim()
  const fenced = text.match(/^```[a-zA-Z]*\n([\s\S]*?)\n?```$/)
  if (fenced) text = fenced[1].trim()
  return text
}

function completionsUrl(baseUrl) {
  const trimmed = String(baseUrl ?? "").trim().replace(/\/$/, "")
  if (!trimmed) throw new Error("请填写识别服务的地址")
  if (trimmed.endsWith("/chat/completions")) return trimmed
  return `${trimmed}/chat/completions`
}

function resolveEndpoint(baseUrl) {
  let url
  try {
    url = new URL(completionsUrl(baseUrl))
  } catch {
    throw new Error("识别服务的地址无法打开")
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1"
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("识别服务只接受 https，或本机的 http")
  }
  return { href: url.href, local }
}

function validateRequest(body) {
  const endpoint = resolveEndpoint(body.baseUrl)
  const cursor = isCursor(endpoint.href)
  const model = String(body.model ?? "").trim()
  if (model.length > 80 || /[\r\n]/.test(model) || (!model && !cursor)) throw new Error("请填写模型名称")
  const apiKey = String(body.apiKey ?? "")
  if (!apiKey.trim() && !endpoint.local) throw new Error("请填写密钥。本机服务可以不填密钥")
  const image = String(body.image ?? "")
  if (!/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(image)) {
    throw new Error("只能把 JPEG、PNG 或 WebP 交给大模型")
  }
  return { endpoint: endpoint.href, local: endpoint.local, model, apiKey: apiKey.trim(), image }
}

async function readBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error("图片太大，请先裁小再识别")
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString("utf8")
}

function modelRequest(input) {
  const body = {
    model: input.model,
    temperature: 0,
    messages: [
      { role: "system", content: PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: "识别这一页。只输出题目文字。" },
          { type: "image_url", image_url: { url: input.image, detail: "high" } },
        ],
      },
    ],
  }
  // 看图识题要直接得到文字。DeepSeek 默认会先长篇推理，这里关掉。
  if (new URL(input.endpoint).hostname === "api.deepseek.com") {
    body.thinking = { type: "disabled" }
  }
  return body
}

function isXai(endpoint) {
  return new URL(endpoint).hostname === "api.x.ai"
}

function isCursor(endpoint) {
  const host = new URL(endpoint).hostname
  return host === "api.cursor.com" || host === "cursor.com" || host.endsWith(".cursor.com")
}

/** Grok 4.7 用 Responses 接口看图。不在服务端保存这次请求，否则带图片的调用会失败。 */
function xaiRequest(input) {
  return {
    model: input.model,
    store: false,
    input: [
      {
        role: "user",
        content: [
          { type: "input_image", image_url: input.image, detail: "high" },
          { type: "input_text", text: `${PROMPT}\n\n识别这一页。只输出题目文字。` },
        ],
      },
    ],
  }
}

function textFromProvider(payload) {
  const chat = extractModelText(payload?.choices?.[0]?.message?.content)
  if (chat) return chat
  if (typeof payload?.output_text === "string") return extractModelText(payload.output_text)
  const pieces = []
  for (const item of payload?.output ?? []) {
    const content = Array.isArray(item?.content) ? item.content : []
    for (const part of content) {
      if (typeof part?.text === "string") pieces.push(part.text)
    }
  }
  return extractModelText(pieces.join("\n"))
}

async function callCursor(input, signal) {
  let recognizeWithCursor
  try {
    ;({ recognizeWithCursor } = await import("./cursor-vision.mjs"))
  } catch {
    throw new Error("Cursor 识别程序没有准备好")
  }
  return recognizeWithCursor({
    apiKey: input.apiKey,
    model: input.model,
    image: input.image,
    prompt: PROMPT,
    signal,
  })
}

async function callModel(input, signal) {
  if (isCursor(input.endpoint)) return callCursor(input, signal)
  const headers = { "Content-Type": "application/json" }
  if (input.apiKey) headers.Authorization = `Bearer ${input.apiKey}`
  const xai = isXai(input.endpoint)
  let response
  try {
    response = await fetch(xai ? "https://api.x.ai/v1/responses" : input.endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(xai ? xaiRequest(input) : modelRequest(input)),
    signal: AbortSignal.timeout(90000),
  })
  } catch (caught) {
    if (caught?.name === "TimeoutError" || caught?.name === "AbortError") throw new Error("识别超时，请稍后再试")
    throw new Error("连不上这个识别服务")
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const message = payload?.error?.message
    throw new Error(typeof message === "string" && message.length > 0 && message.length < 180 ? message : `识别服务返回 ${response.status}`)
  }
  const text = textFromProvider(payload)
  if (!text) throw new Error("模型没有返回文字")
  return text
}

function sendJson(response, status, body) {
  const json = JSON.stringify(body)
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    "Cache-Control": "no-store",
  })
  response.end(json)
}

/** 处理 /api/vision。不是这个地址时返回 false，交给原来的页面服务。 */
async function handleVisionRequest(request, response) {
  const path = String(request.url ?? "").split("?")[0]
  if (path !== "/api/vision") return false
  if (request.method !== "POST") {
    sendJson(response, 405, { error: "请用识别按钮发起请求" })
    return true
  }
  try {
    const raw = await readBody(request)
    let body
    try {
      body = JSON.parse(raw)
    } catch {
      throw new Error("识别请求无法读取")
    }
    const validated = validateRequest(body)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error("识别超时，请稍后再试")), 180000)
    const onClose = () => {
      if (!response.writableEnded) controller.abort(new Error("已取消识别"))
    }
    response.on("close", onClose)
    try {
      const text = await callModel(validated, controller.signal)
      sendJson(response, 200, { text })
    } finally {
      clearTimeout(timer)
      response.removeListener("close", onClose)
    }
  } catch (caught) {
    const message = caught instanceof Error && caught.message ? caught.message : "大模型没有完成识别"
    sendJson(response, 400, { error: message })
  }
  return true
}

module.exports = {
  extractModelText,
  resolveEndpoint,
  handleVisionRequest,
}
