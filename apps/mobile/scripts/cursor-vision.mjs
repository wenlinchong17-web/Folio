/**
 * 用老师粘贴的 Cursor 密钥看一页题目。
 *
 * 识别跑在本机的临时目录里，文件工具只看到一块空的内存盘，不读题库目录。
 * 密钥和图片都不写进日志。临时目录在结束时删掉。
 */

import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Agent, Cursor, emptyFs, JsonlLocalAgentStore } from "@cursor/sdk"

export async function recognizeWithCursor(input) {
  const root = await mkdtemp(join(tmpdir(), "xiaochugao-scan-"))
  let agent
  try {
    const image = decodeImage(input.image)
    const ready = { ...input, model: await resolveModel(input) }
    agent = await openAgent(ready, root, true)
    try {
      return await readPage(agent, ready, image)
    } catch (caught) {
      if (!isSystemPromptError(caught)) throw caught
      await dispose(agent)
      agent = await openAgent(ready, root, false)
      return await readPage(agent, ready, image)
    }
  } catch (caught) {
    throw new Error(safeMessage(caught, input.apiKey))
  } finally {
    await dispose(agent)
    await rm(root, { recursive: true, force: true })
  }
}

async function resolveModel(input) {
  const models = await Cursor.models.list({ apiKey: input.apiKey })
  const ids = models.map((model) => model.id).filter((id) => typeof id === "string" && id.length > 0)
  const wanted = input.model || "grok-4.7"
  if (ids.includes(wanted)) return wanted
  const fallback = ["grok-4.7", "composer-2.5", "grok-4.5", "default"].find((id) => ids.includes(id)) ?? ids[0]
  if (input.model && !ids.includes(input.model)) {
    throw new Error(fallback ? `这个密钥不能用 ${input.model}。可以改成 ${fallback}` : `这个密钥不能用 ${input.model}`)
  }
  if (fallback) return fallback
  throw new Error("这个 Cursor 密钥没有可用的模型")
}

function decodeImage(image) {
  const match = String(image ?? "").match(/^data:(image\/(?:jpeg|png|webp));base64,([a-zA-Z0-9+/=]+)$/)
  if (!match) throw new Error("只能把 JPEG、PNG 或 WebP 交给大模型")
  return { mimeType: match[1], data: match[2] }
}

async function openAgent(input, root, withPrompt) {
  const local = {
    cwd: root,
    fs: emptyFs(),
    settingSources: [],
    store: new JsonlLocalAgentStore(root),
    sandboxOptions: { enabled: true },
  }
  const options = { apiKey: input.apiKey, local }
  if (withPrompt) options.systemPrompt = `${input.prompt}\n不要调用工具，不要搜索，不要解释。`
  if (input.model) options.model = { id: input.model }
  try {
    return await Agent.create(options)
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : ""
    if (!/sandbox/i.test(message)) throw caught
    return Agent.create({ ...options, local: { ...local, sandboxOptions: { enabled: false } } })
  }
}

async function readPage(agent, input, image) {
  if (input.signal?.aborted) throw new Error(abortMessage(input.signal))
  const run = await agent.send({
    text: `${input.prompt}\n\n识别这一页。只输出题目文字。不要调用工具。`,
    images: [{ data: image.data, mimeType: image.mimeType }],
  })
  const onAbort = () => {
    void run.cancel().catch(() => {})
  }
  input.signal?.addEventListener("abort", onAbort, { once: true })
  try {
    const result = await run.wait()
    if (result.status === "cancelled") throw new Error(abortMessage(input.signal))
    if (result.status !== "finished") throw new Error(result.error?.message || "Cursor 没有完成识别")
    const text = String(result.result ?? "").replace(/\r\n/g, "\n").trim()
    if (!text) throw new Error("模型没有返回文字")
    return text
  } finally {
    input.signal?.removeEventListener("abort", onAbort)
  }
}

function abortMessage(signal) {
  const reason = signal?.reason
  if (reason instanceof Error && reason.message) return reason.message
  return "已取消识别"
}

function isSystemPromptError(caught) {
  const message = caught instanceof Error ? caught.message : ""
  return /system-prompt|systemPrompt/i.test(message)
}

async function dispose(agent) {
  if (!agent) return
  try {
    await agent[Symbol.asyncDispose]()
  } catch {
    // 结束代理失败时，临时目录仍会删掉。
  }
}

function safeMessage(caught, apiKey) {
  let message = caught instanceof Error && caught.message ? caught.message : "Cursor 没有完成识别"
  if (apiKey) message = message.split(apiKey).join("")
  message = message.replace(/[A-Za-z0-9+/=]{80,}/g, "").replace(/\s+/g, " ").trim()
  if (/unauthorized|invalid api key|invalid user api key|\b401\b/i.test(message)) return "Cursor 密钥无效"
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|timed out|timeout/i.test(message)) return "连不上 Cursor"
  if (!message || message.length > 180) return "Cursor 没有完成识别"
  return message
}
