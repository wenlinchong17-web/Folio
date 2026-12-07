/**
 * 新建和修改一道题的填写区。
 *
 * 它只收集老师填的内容，并在按下保存时交给外面的用例。
 * 图片题目会先把新图片写入题库，再把标识交给用例。文字题目不在这里存图。
 * 它不判断题目能不能入库。入库失败时，外面把 failure 传回来显示。
 */
import { useEffect, useState, type ReactNode } from "react"
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native"
import type { QuestionDetail, QuestionFailure } from "@xiaochugao/application/questions"
import type { BankFiles } from "./remoteBank.js"
import {
  DIFFICULTIES,
  QUESTION_TYPES,
  STAGES,
  gradesForStage,
  subjectsForStage,
  type Answer,
  type QuestionDraft,
} from "@xiaochugao/domain"
import { PictureField, pickPictures, loadStoredPictures, storePictures, type LocalPicture } from "./PictureField.js"
import { theme } from "./theme.js"

interface FormState {
  stage: string
  subject: string
  grade: string
  type: string
  difficulty: string
  chapter: string
  knowledge: string
  tags: string
  score: string
  stem: string
  options: { key: string; text: string }[]
  choice: string
  choices: string
  judgement: string
  blanks: string
  textAnswer: string
  analysis: string
}

export function QuestionForm(props: {
  bank: BankFiles
  question: QuestionDetail | null
  saving: boolean
  failure: QuestionFailure | null
  onSave: (draft: QuestionDraft) => void
  onClose: () => void
}) {
  const imageMode = isImageQuestion(props.question)
  const [form, setForm] = useState<FormState>(() => formFrom(props.question))
  const [pendingType, setPendingType] = useState<string | null>(null)
  const [questionPictures, setQuestionPictures] = useState<LocalPicture[]>([])
  const [answerPictures, setAnswerPictures] = useState<LocalPicture[]>([])
  const [pictureError, setPictureError] = useState<string | null>(null)

  useEffect(() => {
    setForm(formFrom(props.question))
    setPendingType(null)
    setPictureError(null)
    if (!isImageQuestion(props.question) || !props.question) {
      setQuestionPictures([])
      setAnswerPictures([])
      return
    }
    let cancelled = false
    void Promise.all([
      loadStoredPictures(props.bank, props.question.imageIds),
      loadStoredPictures(props.bank, props.question.answerImageIds),
    ]).then(([questions, answers]) => {
      if (!cancelled) {
        setQuestionPictures(questions)
        setAnswerPictures(answers)
      }
    })
    return () => {
      cancelled = true
    }
  }, [props.bank, props.question])

  async function addPicked(target: "question" | "answer") {
    setPictureError(null)
    try {
      const pictures = await pickPictures()
      const update = target === "question" ? setQuestionPictures : setAnswerPictures
      update((current) => [...current, ...pictures])
    } catch (caught) {
      setPictureError(caught instanceof Error ? caught.message : "读不出图片")
    }
  }

  async function saveImageQuestion() {
    setPictureError(null)
    const storedQuestions = await storePictures(props.bank, questionPictures, { joinVertically: true })
    const storedAnswers = await storePictures(props.bank, answerPictures, { joinVertically: true })
    setQuestionPictures(storedQuestions.pictures)
    props.onSave(toDraft(form, storedQuestions.ids, storedAnswers.ids, true))
  }

  function chooseType(type: string) {
    const leavingChoices = (form.type === "单选" || form.type === "多选") && type !== "单选" && type !== "多选"
    const hasOptionText = form.options.some((option) => option.text.trim() !== "")
    if (leavingChoices && hasOptionText) {
      setPendingType(type)
      return
    }
    applyType(type)
  }

  function applyType(type: string) {
    setPendingType(null)
    setForm((current) => ({
      ...current,
      type,
      options: type === "单选" || type === "多选" ? withTwoOptions(current.options) : current.options,
    }))
  }

  return (
    <ScrollView style={styles.scroller} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Text style={styles.heading}>{props.question ? "编辑题目" : "新建题目"}</Text>
        <Pressable style={styles.secondary} onPress={props.onClose}>
          <Text style={styles.secondaryText}>返回</Text>
        </Pressable>
      </View>

      <View style={styles.group}>
        <Text style={styles.groupTitle}>基本信息</Text>
      <Field label="学段">
        <Choices values={[...STAGES]} selected={form.stage} onSelect={(stage) => setForm({ ...form, stage, grade: "" })} />
      </Field>
      <Field label="学科">
        <TextInput style={styles.input} value={form.subject} onChangeText={(subject) => setForm({ ...form, subject })} placeholder="数学，或自定义学科" />
        <Choices values={subjectsForStage(form.stage)} selected={form.subject} onSelect={(subject) => setForm({ ...form, subject })} />
      </Field>
      <Field label="年级">
        <Choices
          values={imageMode ? gradesForStage(form.stage) : ["不填", ...gradesForStage(form.stage)]}
          selected={form.grade === "" ? (imageMode ? "" : "不填") : form.grade}
          onSelect={(grade) => setForm({ ...form, grade: grade === "不填" ? "" : grade })}
        />
      </Field>
      <Field label="题型">
        <Choices values={[...QUESTION_TYPES]} selected={form.type} onSelect={chooseType} />
        {pendingType ? (
          <View style={styles.confirm}>
            <Text style={styles.confirmText}>改成{pendingType}后，选项会从这道题里拿掉。题干、答案和解析仍保留。</Text>
            <Pressable style={styles.secondary} onPress={() => applyType(pendingType)}>
              <Text style={styles.secondaryText}>确认更改</Text>
            </Pressable>
          </View>
        ) : null}
      </Field>
      <Field label="难度">
        <Choices values={[...DIFFICULTIES]} selected={form.difficulty} onSelect={(difficulty) => setForm({ ...form, difficulty })} />
      </Field>
      <Field label="章节">
        <TextInput style={styles.input} value={form.chapter} onChangeText={(chapter) => setForm({ ...form, chapter })} />
      </Field>
      <Field label="知识点">
        <TextInput style={styles.input} value={form.knowledge} onChangeText={(knowledge) => setForm({ ...form, knowledge })} placeholder="多个用顿号分开" />
      </Field>
      <Field label="标签">
        <TextInput style={styles.input} value={form.tags} onChangeText={(tags) => setForm({ ...form, tags })} placeholder="多个用顿号分开" />
      </Field>
      <Field label="默认分值">
        <TextInput style={styles.input} value={form.score} onChangeText={(score) => setForm({ ...form, score })} keyboardType="decimal-pad" placeholder="留空则按题型填写" />
      </Field>
      </View>
      <View style={styles.group}>
        <Text style={styles.groupTitle}>{imageMode ? "题目与答案" : "题目内容"}</Text>
      {imageMode ? (
        <>
          <PictureField
            label="题目图片"
            hint="多张截图会按从上到下的顺序拼成一张。"
            pictures={questionPictures}
            joinVertically
            disabled={props.saving}
            onChange={setQuestionPictures}
            onPick={() => void addPicked("question")}
          />
          <PictureField
            label="答案图片"
            hint="多张截图会按从上到下的顺序拼成一张。不检查选项。"
            pictures={answerPictures}
            joinVertically
            disabled={props.saving}
            onChange={setAnswerPictures}
            onPick={() => void addPicked("answer")}
          />
        </>
      ) : (
      <>
      <Field label="题干">
        <TextInput style={[styles.input, styles.multiline]} value={form.stem} onChangeText={(stem) => setForm({ ...form, stem })} multiline />
      </Field>

      {form.type === "单选" || form.type === "多选" ? (
        <Field label="选项">
          {form.options.map((option, index) => (
            <View key={index} style={styles.optionRow}>
              <TextInput
                style={[styles.input, styles.optionKey]}
                value={option.key}
                onChangeText={(key) => setForm({ ...form, options: replaceOption(form.options, index, { ...option, key }) })}
              />
              <TextInput
                style={[styles.input, styles.optionText]}
                value={option.text}
                onChangeText={(text) => setForm({ ...form, options: replaceOption(form.options, index, { ...option, text }) })}
              />
            </View>
          ))}
          <Pressable style={styles.secondary} onPress={() => setForm({ ...form, options: [...form.options, { key: "", text: "" }] })}>
            <Text style={styles.secondaryText}>添加选项</Text>
          </Pressable>
        </Field>
      ) : null}

      <Field label="答案">
        {form.type === "单选" ? <TextInput style={styles.input} value={form.choice} onChangeText={(choice) => setForm({ ...form, choice })} placeholder="例如 B" /> : null}
        {form.type === "多选" ? <TextInput style={styles.input} value={form.choices} onChangeText={(choices) => setForm({ ...form, choices })} placeholder="例如 A、C" /> : null}
        {form.type === "判断" ? <Choices values={["正确", "错误"]} selected={form.judgement} onSelect={(judgement) => setForm({ ...form, judgement })} /> : null}
        {form.type === "填空" ? <TextInput style={[styles.input, styles.multiline]} value={form.blanks} onChangeText={(blanks) => setForm({ ...form, blanks })} multiline placeholder="每空用分号分开，同一空的多种写法用斜线分开" /> : null}
        {form.type !== "单选" && form.type !== "多选" && form.type !== "判断" && form.type !== "填空" ? (
          <TextInput style={[styles.input, styles.multiline]} value={form.textAnswer} onChangeText={(textAnswer) => setForm({ ...form, textAnswer })} multiline />
        ) : null}
      </Field>
      <Field label="解析">
        <TextInput style={[styles.input, styles.multiline]} value={form.analysis} onChangeText={(analysis) => setForm({ ...form, analysis })} multiline />
      </Field>
      </>
      )}
      </View>

      {pictureError ? <Text style={styles.error}>{pictureError}</Text> : null}
      {props.failure ? (
        <View>
          <Text style={styles.error}>{props.failure.message}</Text>
          {props.failure.issues.map((issue) => (
            <Text key={`${issue.path}-${issue.code}`} style={styles.error}>{issue.message}</Text>
          ))}
        </View>
      ) : null}

      <Pressable
        style={[styles.primary, props.saving ? styles.disabled : null]}
        disabled={props.saving}
        onPress={() => {
          if (imageMode) void saveImageQuestion().catch((caught: unknown) => {
            setPictureError(caught instanceof Error ? caught.message : "图片没有保存")
          })
          else props.onSave(toDraft(form, props.question?.imageIds ?? [], props.question?.answerImageIds ?? [], false))
        }}
      >
        <Text style={styles.primaryText}>{props.saving ? "正在保存" : "保存"}</Text>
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
    <View style={styles.choices}>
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

function blankForm(): FormState {
  return {
    stage: "",
    subject: "",
    grade: "",
    type: "",
    difficulty: "中等",
    chapter: "",
    knowledge: "",
    tags: "",
    score: "",
    stem: "",
    options: [],
    choice: "",
    choices: "",
    judgement: "",
    blanks: "",
    textAnswer: "",
    analysis: "",
  }
}

function formFrom(question: QuestionDetail | null): FormState {
  if (!question) return blankForm()
  return {
    ...blankForm(),
    stage: question.stage,
    subject: question.subject,
    grade: question.grade ?? "",
    type: question.type,
    difficulty: question.difficulty,
    chapter: question.chapter ?? "",
    knowledge: question.knowledgePoints.join("、"),
    tags: question.tags.join("、"),
    score: String(question.score),
    stem: question.stem,
    options: question.options.map((option) => ({ key: option.key, text: option.text })),
    choice: question.answer.type === "单选" ? question.answer.choice : "",
    choices: question.answer.type === "多选" ? question.answer.choices.join("、") : "",
    judgement: question.answer.type === "判断" ? question.answer.value : "",
    blanks: question.answer.type === "填空" ? question.answer.blanks.map((blank) => blank.join("/")).join("；") : "",
    textAnswer: textOf(question.answer),
    analysis: question.analysis,
  }
}

function textOf(answer: Answer): string {
  return answer.type === "解答" || answer.type === "作文" || answer.type === "其他" ? answer.text : ""
}

function toDraft(form: FormState, imageIds: string[], answerImageIds: string[], imageMode: boolean): QuestionDraft {
  const score = form.score.trim() === "" ? undefined : Number(form.score)
  return {
    stage: form.stage,
    subject: form.subject,
    grade: form.grade.trim() === "" ? null : form.grade,
    chapter: form.chapter.trim() === "" ? null : form.chapter,
    knowledgePoints: splitWords(form.knowledge),
    type: form.type,
    difficulty: form.difficulty,
    tags: splitWords(form.tags),
    score: score !== undefined && Number.isFinite(score) ? score : undefined,
    body: imageMode ? "图片" : "文字",
    stem: imageMode ? "" : form.stem,
    options: imageMode || (form.type !== "单选" && form.type !== "多选") ? [] : form.options,
    answer: imageMode ? { type: "其他", text: "" } : answerOf(form),
    analysis: imageMode ? "" : form.analysis,
    imageIds,
    answerImageIds,
  }
}

function isImageQuestion(question: QuestionDetail | null): boolean {
  return question?.body === "图片"
}

function answerOf(form: FormState): Answer {
  if (form.type === "单选") return { type: "单选", choice: form.choice }
  if (form.type === "多选") return { type: "多选", choices: splitWords(form.choices) }
  if (form.type === "判断") return { type: "判断", value: form.judgement }
  if (form.type === "填空") {
    const blanks = form.blanks.split("；").map((part) => part.split("/").map((item) => item.trim()).filter((item) => item !== ""))
    return { type: "填空", blanks: blanks.filter((blank) => blank.length > 0) }
  }
  if (form.type === "作文" || form.type === "其他") return { type: form.type, text: form.textAnswer }
  return { type: "解答", text: form.textAnswer }
}

function splitWords(value: string): string[] {
  return value.split(/[、，,]/).map((item) => item.trim()).filter((item) => item !== "")
}

function withTwoOptions(options: { key: string; text: string }[]): { key: string; text: string }[] {
  const next = [...options]
  const keys = ["A", "B"]
  while (next.length < 2) {
    const key = keys[next.length] ?? ""
    next.push({ key, text: "" })
  }
  return next
}

function replaceOption(options: { key: string; text: string }[], index: number, option: { key: string; text: string }) {
  return options.map((current, currentIndex) => currentIndex === index ? option : current)
}

const styles = StyleSheet.create({
  scroller: { flex: 1 },
  form: { padding: 20, gap: 16 },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  heading: { fontSize: 22, fontWeight: "700", color: theme.ink },
  group: { gap: 14, padding: 16, borderRadius: 16, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  groupTitle: { fontSize: 15, fontWeight: "700", color: theme.ink },
  field: { gap: 8 },
  label: { fontSize: 13, fontWeight: "600", color: theme.muted },
  input: { minHeight: 44, borderWidth: 1, borderColor: theme.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, backgroundColor: theme.bg, color: theme.ink },
  multiline: { minHeight: 96, textAlignVertical: "top" },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { minHeight: 36, justifyContent: "center", paddingHorizontal: 12, borderRadius: 999, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  chipSelected: { backgroundColor: theme.primary, borderColor: theme.primary },
  chipText: { fontSize: 14, color: theme.ink },
  chipTextSelected: { color: "#ffffff" },
  optionRow: { flexDirection: "row", gap: 8 },
  optionKey: { width: 64 },
  optionText: { flex: 1 },
  confirm: { gap: 8, padding: 12, backgroundColor: theme.warn, borderRadius: 10 },
  confirmText: { fontSize: 14, lineHeight: 22, color: theme.ink },
  primary: { minHeight: 46, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: theme.primary },
  primaryText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
  secondary: { minHeight: 40, paddingHorizontal: 14, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  secondaryText: { fontSize: 14, color: theme.ink },
  disabled: { opacity: 0.6 },
  error: { color: theme.danger, fontSize: 14, lineHeight: 22 },
})
