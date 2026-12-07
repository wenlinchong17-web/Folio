/**
 * 一道题的题目部分。
 *
 * 题干、选项和题目图片都按原样展开，图片不裁成缩略图。
 * 答案不在这里显示。
 */
import { useEffect, useState } from "react"
import { StyleSheet, Text, View } from "react-native"
import type { QuestionUseCases } from "@xiaochugao/application/questions"
import type { BankFiles } from "./remoteBank.js"
import type { Option } from "@xiaochugao/domain"
import { NaturalImage } from "./PictureField.js"
import { theme } from "./theme.js"

export function FullQuestion(props: { bank: BankFiles; questions: QuestionUseCases; id: string }) {
  const [question, setQuestion] = useState<{ body: "文字" | "图片"; stem: string; options: Option[]; imageIds: string[] } | null>(null)
  const [pictures, setPictures] = useState<string[]>([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    void props.questions.get(props.id).then(async (result) => {
      if (cancelled) return
      if (!result.ok) {
        setFailed(true)
        return
      }
      const bodies = await Promise.all(result.value.imageIds.map((id) => props.bank.readImage(id)))
      if (cancelled) return
      setQuestion(result.value)
      setPictures(bodies.filter((body): body is string => Boolean(body)))
    })
    return () => {
      cancelled = true
    }
  }, [props.bank, props.id, props.questions])

  if (failed) return <Text style={styles.stem}>题目读不出来</Text>
  if (!question) return <Text style={styles.meta}>正在读取题目</Text>
  return <QuestionContent question={question} pictures={pictures} />
}

export function QuestionContent(props: {
  question: { body: "文字" | "图片"; stem: string; options: Option[]; imageIds: string[] }
  pictures: string[]
}) {
  const { question, pictures } = props
  const imageQuestion = question.body === "图片"
  return (
    <View style={styles.body}>
      {!imageQuestion && question.stem ? <Text style={styles.stem}>{question.stem}</Text> : null}
      {question.options.map((option) => (
        <View key={option.key} style={styles.option}>
          <View style={styles.optionKey}><Text style={styles.optionKeyText}>{option.key}</Text></View>
          <Text style={styles.optionText}>{option.text}</Text>
        </View>
      ))}
      {pictures.map((uri, index) => (
        <View key={question.imageIds[index] ?? String(index)} style={styles.figure}>
          <NaturalImage uri={uri} />
        </View>
      ))}
      {imageQuestion && pictures.length === 0 ? <Text style={styles.stem}>图片题目</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  body: { gap: 8 },
  meta: { fontSize: 13, color: theme.muted },
  stem: { fontSize: 16, lineHeight: 26, color: theme.ink },
  option: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  optionKey: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: theme.primarySoft },
  optionKeyText: { fontSize: 14, fontWeight: "700", color: theme.primary },
  optionText: { flex: 1, fontSize: 16, lineHeight: 26, color: theme.ink },
  figure: { borderRadius: 10, overflow: "hidden", borderWidth: 1, borderColor: theme.line, backgroundColor: theme.bg },
})
