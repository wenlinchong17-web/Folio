/**
 * 上传一道图片题目。
 *
 * 题目图片就是这道题的全部内容，答案也用图片上传。
 * 不识别文字，也不检查选项。学段、学科、年级和章节仍要填写。
 */
import { useState, type ReactNode } from "react"
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import type { QuestionUseCases } from "@xiaochugao/application/questions"
import type { BankFiles } from "./remoteBank.js"
import {
  DIFFICULTIES,
  QUESTION_TYPES,
  STAGES,
  gradesForStage,
  subjectsForStage,
} from "@xiaochugao/domain"
import { PdfCropPanel } from "./PdfCropPanel.js"
import { PictureField, pickPictures, readPictures, storePictures, type LocalPicture } from "./PictureField.js"
import { theme } from "./theme.js"

type CropTarget = "question" | "answer"

export function ScanImportScreen(props: {
  bank: BankFiles
  questions: QuestionUseCases
  onClose: () => void
  onSaved: (count: number) => void
}) {
  const [stage, setStage] = useState("")
  const [subject, setSubject] = useState("")
  const [grade, setGrade] = useState("")
  const [chapter, setChapter] = useState("")
  const [type, setType] = useState("其他")
  const [difficulty, setDifficulty] = useState("中等")
  const [knowledge, setKnowledge] = useState("")
  const [tags, setTags] = useState("")
  const [score, setScore] = useState("")
  const [questionPictures, setQuestionPictures] = useState<LocalPicture[]>([])
  const [answerPictures, setAnswerPictures] = useState<LocalPicture[]>([])
  const [cropTarget, setCropTarget] = useState<CropTarget | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [confirmLeave, setConfirmLeave] = useState(false)

  const dirty = questionPictures.length > 0 || answerPictures.length > 0

  async function addPicked(target: CropTarget) {
    setError(null)
    try {
      const pictures = await pickPictures()
      const update = target === "question" ? setQuestionPictures : setAnswerPictures
      update((current) => [...current, ...pictures])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "读不出图片")
    }
  }

  async function addFiles(target: CropTarget, files: File[]) {
    setError(null)
    try {
      const pictures = await readPictures(files)
      const update = target === "question" ? setQuestionPictures : setAnswerPictures
      update((current) => [...current, ...pictures])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "读不出图片")
    }
  }

  async function save() {
    setSaving(true)
    setError(null)
    setIssues([])
    setNotice(null)
    try {
      const storedQuestions = await storePictures(props.bank, questionPictures, { joinVertically: true })
      const storedAnswers = await storePictures(props.bank, answerPictures, { joinVertically: true })
      setQuestionPictures(storedQuestions.pictures)
      const parsedScore = score.trim() === "" ? undefined : Number(score)
      const result = await props.questions.create({
        stage,
        subject,
        grade,
        chapter,
        knowledgePoints: splitWords(knowledge),
        type,
        difficulty,
        tags: splitWords(tags),
        score: parsedScore !== undefined && Number.isFinite(parsedScore) ? parsedScore : undefined,
        body: "图片",
        stem: "",
        options: [],
        answer: { type: "其他", text: "" },
        imageIds: storedQuestions.ids,
        answerImageIds: storedAnswers.ids,
      })
      if (!result.ok) {
        setIssues(result.failure.issues.map((item) => item.message))
        setError(result.failure.issues.length === 0 ? result.failure.message : null)
        return
      }
      setQuestionPictures([])
      setAnswerPictures([])
      setNotice("已写入题库，可以继续上传下一题")
      props.onSaved(1)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "没有写入题库")
    } finally {
      setSaving(false)
    }
  }

  function requestClose() {
    if (dirty) {
      setConfirmLeave(true)
      return
    }
    props.onClose()
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <View style={styles.brand}>
          <Text style={styles.title}>上传题目</Text>
          <Text style={styles.note}>题目用图片，答案另外上传。学段、学科、年级和章节需要填写。</Text>
        </View>
        <Pressable style={styles.secondary} onPress={requestClose}>
          <Text style={styles.secondaryText}>返回题库</Text>
        </Pressable>
      </View>

      <View style={styles.group}>
        <Text style={styles.groupTitle}>基本信息</Text>
      <Field label="学段">
        <Choices values={[...STAGES]} selected={stage} onSelect={(value) => { setStage(value); setGrade("") }} />
      </Field>
      <Field label="学科">
        <TextInput style={styles.input} value={subject} onChangeText={setSubject} placeholder="数学，或自定义学科" />
        <Choices values={subjectsForStage(stage)} selected={subject} onSelect={setSubject} />
      </Field>
      <Field label="年级">
        <Choices values={gradesForStage(stage)} selected={grade} onSelect={setGrade} />
      </Field>
      <Field label="章节">
        <TextInput style={styles.input} value={chapter} onChangeText={setChapter} placeholder="例如 一次函数" />
      </Field>
      <Field label="题型">
        <Choices values={[...QUESTION_TYPES]} selected={type} onSelect={setType} />
      </Field>
      <Field label="难度">
        <Choices values={[...DIFFICULTIES]} selected={difficulty} onSelect={setDifficulty} />
      </Field>
      <Field label="知识点">
        <TextInput style={styles.input} value={knowledge} onChangeText={setKnowledge} placeholder="多个用顿号分开，可以不填" />
      </Field>
      <Field label="标签">
        <TextInput style={styles.input} value={tags} onChangeText={setTags} placeholder="多个用顿号分开，可以不填" />
      </Field>
      <Field label="默认分值">
        <TextInput style={styles.input} value={score} onChangeText={setScore} keyboardType="decimal-pad" placeholder="留空则按题型填写" />
      </Field>
      </View>

      <View style={styles.group}>
        <Text style={styles.groupTitle}>题目与答案</Text>
      <PictureField
        label="题目图片"
        hint="可以上传多张截图。保存时按从上到下的顺序拼成一张。"
        pictures={questionPictures}
        joinVertically
        disabled={saving}
        onChange={setQuestionPictures}
        onPick={() => void addPicked("question")}
        onCrop={Platform.OS === "web" ? () => setCropTarget("question") : undefined}
      />
      <PictureField
        label="答案图片"
        hint="可以上传多张截图。保存时按从上到下的顺序拼成一张。"
        pictures={answerPictures}
        joinVertically
        disabled={saving}
        onChange={setAnswerPictures}
        onPick={() => void addPicked("answer")}
        onCrop={Platform.OS === "web" ? () => setCropTarget("answer") : undefined}
      />
      </View>
      {cropTarget ? (
        <PdfCropPanel
          disabled={saving}
          onAdd={(file) => void addFiles(cropTarget, [file])}
          onClose={() => setCropTarget(null)}
        />
      ) : null}

      {confirmLeave ? (
        <View style={styles.confirm}>
          <Text style={styles.body}>返回后，还没写入的图片会丢掉。</Text>
          <View style={styles.row}>
            <Pressable style={styles.primary} onPress={props.onClose}><Text style={styles.primaryText}>仍然返回</Text></Pressable>
            <Pressable style={styles.secondary} onPress={() => setConfirmLeave(false)}><Text style={styles.secondaryText}>留下</Text></Pressable>
          </View>
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {issues.map((item) => <Text key={item} style={styles.error}>{item}</Text>)}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      <Pressable style={[styles.primary, saving ? styles.disabled : null]} disabled={saving} onPress={() => void save()}>
        <Text style={styles.primaryText}>{saving ? "正在写入" : "写入题库"}</Text>
      </Pressable>
    </ScrollView>
  )
}

function Field(props: { label: string; children: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      {props.children}
    </View>
  )
}

function Choices(props: { values: readonly string[]; selected: string; onSelect: (value: string) => void }) {
  return (
    <View style={styles.row}>
      {props.values.map((value) => {
        const selected = value === props.selected
        return (
          <Pressable key={value} style={[styles.chip, selected ? styles.chipSelected : null]} onPress={() => props.onSelect(value)}>
            <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{value}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

function splitWords(value: string): string[] {
  return value.split(/[、，,]/).map((item) => item.trim()).filter((item) => item !== "")
}

const styles = StyleSheet.create({
  screen: { flex: 1, height: "100%", minHeight: 0, backgroundColor: theme.bg },
  page: { padding: 24, gap: 16, width: "100%", maxWidth: 760, alignSelf: "center" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 16 },
  brand: { flex: 1, gap: 6 },
  title: { fontSize: 24, fontWeight: "700", color: theme.ink },
  note: { fontSize: 14, lineHeight: 22, color: theme.muted },
  notice: { fontSize: 14, lineHeight: 22, color: theme.primary, backgroundColor: theme.primarySoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  body: { fontSize: 15, lineHeight: 24, color: theme.ink },
  error: { fontSize: 14, lineHeight: 22, color: theme.danger },
  group: { gap: 14, padding: 16, borderRadius: 16, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  groupTitle: { fontSize: 15, fontWeight: "700", color: theme.ink },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: "600", color: theme.muted },
  input: { minHeight: 44, borderWidth: 1, borderColor: theme.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, backgroundColor: theme.bg, color: theme.ink },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  chip: { minHeight: 36, justifyContent: "center", paddingHorizontal: 12, borderRadius: 999, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  chipSelected: { backgroundColor: theme.primary, borderColor: theme.primary },
  chipText: { fontSize: 14, color: theme.ink },
  chipTextSelected: { color: "#ffffff" },
  confirm: { gap: 8, padding: 12, backgroundColor: theme.warn, borderRadius: 12 },
  primary: { minHeight: 46, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: theme.primary, paddingHorizontal: 16 },
  primaryText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
  secondary: { minHeight: 40, paddingHorizontal: 14, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  secondaryText: { fontSize: 14, color: theme.ink },
  disabled: { opacity: 0.6 },
})
