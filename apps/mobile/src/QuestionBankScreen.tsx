/**
 * 题库页。
 *
 * 窄屏幕一次只显示一块：先是列表，点进去才是查看或编辑。
 * 宽屏幕左右分栏，左边始终是列表，右边是正在看或正在改的题。
 * 宽度以 768 为界。
 *
 * 保存、复制、删除和查询都调用题目用例。这个文件不写 SQL，也不检查选项字母。
 */
import { useCallback, useEffect, useState } from "react"
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native"
import type { AccountProfile } from "@xiaochugao/application/accounts"
import type { PaperUseCases } from "@xiaochugao/application/papers"
import type {
  QuestionDetail,
  QuestionFailure,
  QuestionSummary,
  QuestionUseCases,
} from "@xiaochugao/application/questions"
import { STAGES, answerText, type QuestionDraft } from "@xiaochugao/domain"
import { FullQuestion, QuestionContent } from "./QuestionBody.js"
import { NaturalImage } from "./PictureField.js"
import { PaperComposeScreen } from "./PaperComposeScreen.js"
import { QuestionForm } from "./QuestionForm.js"
import { ScanImportScreen } from "./ScanImportScreen.js"
import type { BankFiles, LibraryPlace } from "./remoteBank.js"
import { theme } from "./theme.js"

const PAGE_SIZE = 50
const WIDE_WIDTH = 768

type Pane =
  | { kind: "empty" }
  | { kind: "view"; question: QuestionDetail }
  | { kind: "edit"; question: QuestionDetail | null }

export function QuestionBankScreen(props: {
  bank: BankFiles
  questions: QuestionUseCases
  papers: PaperUseCases
  library: LibraryPlace
  account: AccountProfile
  onBindPhone: (phone: string) => Promise<string | null>
  onLogout: () => void
  onChangeServer?: () => void
}) {
  const { width } = useWindowDimensions()
  const wide = width >= WIDE_WIDTH
  const questions = props.questions
  const [items, setItems] = useState<QuestionSummary[]>([])
  const [total, setTotal] = useState(0)
  const [stage, setStage] = useState<string | undefined>(undefined)
  const [query, setQuery] = useState("")
  const [submittedQuery, setSubmittedQuery] = useState("")
  const [pane, setPane] = useState<Pane>({ kind: "empty" })
  const [failure, setFailure] = useState<QuestionFailure | null>(null)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [pendingDelete, setPendingDelete] = useState<QuestionSummary | null>(null)
  const [scanning, setScanning] = useState(false)
  const [composing, setComposing] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [phone, setPhone] = useState("")
  const [phoneMessage, setPhoneMessage] = useState<string | null>(null)
  const [binding, setBinding] = useState(false)

  const load = useCallback(async (offset: number, replace: boolean) => {
    const page = await questions.list({ stage, q: submittedQuery, offset, limit: PAGE_SIZE })
    setTotal(page.total)
    setItems((current) => replace ? page.items : [...current, ...page.items])
  }, [questions, stage, submittedQuery])

  useEffect(() => {
    void load(0, true).catch((error: unknown) => {
      setMessage(error instanceof Error ? error.message : "读不出题目")
    })
  }, [load])

  async function openQuestion(id: string, kind: "view" | "edit") {
    const result = await questions.get(id)
    if (!result.ok) {
      setMessage(result.failure.message)
      return
    }
    setFailure(null)
    setPane(kind === "view" ? { kind: "view", question: result.value } : { kind: "edit", question: result.value })
  }

  async function save(draft: QuestionDraft) {
    setSaving(true)
    const editing = pane.kind === "edit" ? pane.question : null
    const result = editing
      ? await questions.update(editing.id, draft, editing.updatedAt)
      : await questions.create(draft)
    setSaving(false)
    if (!result.ok) {
      setFailure(result.failure)
      return
    }
    setFailure(null)
    setMessage("已保存")
    setPane({ kind: "edit", question: result.value })
    await load(0, true)
  }

  async function copy(id: string) {
    const result = await questions.copy(id)
    if (!result.ok) {
      setMessage(result.failure.message)
      return
    }
    setMessage("已复制成一道新题")
    await load(0, true)
  }

  async function remove(id: string) {
    const result = await questions.remove(id)
    setPendingDelete(null)
    if (!result.ok) {
      setMessage(result.failure.message)
      return
    }
    if (pane.kind !== "empty" && pane.question?.id === id) setPane({ kind: "empty" })
    setMessage("已从题库删除")
    await load(0, true)
  }

  const showList = wide || pane.kind === "empty"
  const showDetail = wide || pane.kind !== "empty"

  if (scanning) {
    return (
      <ScanImportScreen
        bank={props.bank}
        questions={questions}
        onClose={() => setScanning(false)}
        onSaved={(count) => {
          setMessage(`已上传 ${count} 道题`)
          void load(0, true)
        }}
      />
    )
  }

  if (composing) {
    return (
      <PaperComposeScreen
        bank={props.bank}
        questions={questions}
        papers={props.papers}
        onClose={() => setComposing(false)}
      />
    )
  }

  const openId = pane.kind === "empty" ? null : pane.question?.id ?? null

  return (
    <View style={styles.page}>
      <View style={styles.topbar}>
        <View style={styles.brand}>
          <Text style={styles.title}>题库</Text>
          <Text style={styles.count}>{total > 0 ? `共 ${total} 道` : "本机题库"}</Text>
        </View>
        <View style={styles.toolbar}>
          <Pressable style={styles.secondary} onPress={() => setAccountOpen((open) => !open)}>
            <Text style={styles.secondaryText}>{props.account.username}</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={() => setComposing(true)}>
            <Text style={styles.secondaryText}>组卷</Text>
          </Pressable>
          <Pressable style={styles.primary} onPress={() => setScanning(true)}>
            <Text style={styles.primaryText}>上传题目</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={() => { setFailure(null); setPane({ kind: "edit", question: null }) }}>
            <Text style={styles.secondaryText}>新建题目</Text>
          </Pressable>
        </View>
      </View>
      {accountOpen ? (
        <View style={styles.accountPanel}>
          <Text style={styles.meta}>账号 {props.account.account}</Text>
          <Text style={styles.meta}>题目保存在这台电脑：{props.library.file}</Text>
          <Text style={styles.meta}>同一 Wi-Fi 打开 {props.library.shareUrl}</Text>
          <Text style={styles.meta}>{props.account.phone ? `已绑定 ${props.account.phone}` : "还没有绑定手机号。绑定后可以用它找回密码。"}</Text>
          <View style={styles.searchRow}>
            <TextInput
              style={styles.search}
              value={phone}
              onChangeText={setPhone}
              placeholder="11 位手机号"
              placeholderTextColor={theme.muted}
              keyboardType="phone-pad"
            />
            <Pressable
              style={[styles.primary, binding ? styles.disabled : null]}
              disabled={binding}
              onPress={() => {
                setBinding(true)
                void props.onBindPhone(phone).then((errorMessage) => {
                  setPhoneMessage(errorMessage ?? "手机号已绑定")
                  if (!errorMessage) setPhone("")
                  setBinding(false)
                })
              }}
            >
              <Text style={styles.primaryText}>{binding ? "正在绑定" : "绑定"}</Text>
            </Pressable>
          </View>
          {phoneMessage ? <Text style={styles.message}>{phoneMessage}</Text> : null}
          <Pressable style={styles.secondary} onPress={props.onLogout}>
            <Text style={styles.secondaryText}>退出登录</Text>
          </Pressable>
          {props.onChangeServer ? (
            <Pressable style={styles.secondary} onPress={props.onChangeServer}>
              <Text style={styles.secondaryText}>换一台电脑</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <View style={[styles.body, wide ? styles.wide : null]}>
        {showList ? (
          <View style={[styles.listPane, wide ? styles.listPaneWide : null]}>
            <View style={styles.segment}>
              <Pressable style={[styles.segmentItem, stage === undefined ? styles.segmentOn : null]} onPress={() => setStage(undefined)}>
                <Text style={[styles.segmentText, stage === undefined ? styles.segmentTextOn : null]}>全部</Text>
              </Pressable>
              {STAGES.map((item) => (
                <Pressable key={item} style={[styles.segmentItem, stage === item ? styles.segmentOn : null]} onPress={() => setStage(item)}>
                  <Text style={[styles.segmentText, stage === item ? styles.segmentTextOn : null]}>{item}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.searchRow}>
              <TextInput
                style={styles.search}
                value={query}
                onChangeText={setQuery}
                placeholder="搜索题干、章节、答案或解析"
                placeholderTextColor={theme.muted}
                onSubmitEditing={() => setSubmittedQuery(query.trim())}
              />
              <Pressable style={styles.secondary} onPress={() => setSubmittedQuery(query.trim())}>
                <Text style={styles.secondaryText}>搜索</Text>
              </Pressable>
            </View>
            {message ? <Text style={styles.message}>{message}</Text> : null}
            {items.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>还没有题目</Text>
                <Text style={styles.empty}>可以手工录入，也可以上传题目图片和答案图片。</Text>
              </View>
            ) : null}
            <FlatList
              data={items}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => {
                const selected = item.id === openId
                return (
                  <View style={[styles.card, selected ? styles.cardOn : null]}>
                    <MetaPills values={[item.stage, item.subject, item.grade ?? "", item.chapter ?? "", item.type, `${item.score} 分`]} />
                    <FullQuestion bank={props.bank} questions={questions} id={item.id} />
                    <View style={styles.actions}>
                      <SmallButton label="查看" tone="primary" onPress={() => void openQuestion(item.id, "view")} />
                      <SmallButton label="编辑" onPress={() => void openQuestion(item.id, "edit")} />
                      <SmallButton label="复制" onPress={() => void copy(item.id)} />
                      <SmallButton label="删除" tone="danger" onPress={() => setPendingDelete(item)} />
                    </View>
                    {pendingDelete?.id === item.id ? (
                      <View style={styles.confirm}>
                        <Text style={styles.confirmText}>从题库删除这道题？已经放进试卷的副本会留下。</Text>
                        <View style={styles.actions}>
                          <SmallButton label="确认删除" tone="danger" onPress={() => void remove(item.id)} />
                          <SmallButton label="取消" onPress={() => setPendingDelete(null)} />
                        </View>
                      </View>
                    ) : null}
                  </View>
                )
              }}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              ListFooterComponent={items.length < total ? (
                <Pressable style={styles.secondary} onPress={() => void load(items.length, false)}>
                  <Text style={styles.secondaryText}>再显示 {Math.min(PAGE_SIZE, total - items.length)} 道</Text>
                </Pressable>
              ) : undefined}
            />
          </View>
        ) : null}
        {showDetail ? (
          <View style={styles.detailPane}>
            {pane.kind === "empty" ? (
              <View style={styles.emptyPane}>
                <Text style={styles.emptyTitle}>题目详情</Text>
                <Text style={styles.empty}>在左侧打开一道题，题干和答案会显示在这里。</Text>
              </View>
            ) : null}
            {pane.kind === "view" ? <QuestionView bank={props.bank} question={pane.question} onEdit={() => setPane({ kind: "edit", question: pane.question })} onClose={() => setPane({ kind: "empty" })} /> : null}
            {pane.kind === "edit" ? (
              <QuestionForm
                bank={props.bank}
                question={pane.question}
                saving={saving}
                failure={failure}
                onSave={(draft) => void save(draft)}
                onClose={() => setPane({ kind: "empty" })}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  )
}

function QuestionView(props: { bank: BankFiles; question: QuestionDetail; onEdit: () => void; onClose: () => void }) {
  const question = props.question
  const imageQuestion = question.body === "图片"
  const [questionPictures, setQuestionPictures] = useState<string[]>([])
  const [answerPictures, setAnswerPictures] = useState<string[]>([])
  useEffect(() => {
    let cancelled = false
    void Promise.all([loadPictures(props.bank, question.imageIds), loadPictures(props.bank, question.answerImageIds)]).then(([questions, answers]) => {
      if (!cancelled) {
        setQuestionPictures(questions)
        setAnswerPictures(answers)
      }
    })
    return () => {
      cancelled = true
    }
  }, [props.bank, question])
  const written = answerText(question.answer)
  return (
    <ScrollView style={styles.viewScroll} contentContainerStyle={styles.view} keyboardShouldPersistTaps="handled">
      <View style={styles.paper}>
        <View style={styles.viewHeader}>
          <Text style={styles.heading}>查看题目</Text>
          <View style={styles.toolbar}>
            <Pressable style={styles.secondary} onPress={props.onClose}><Text style={styles.secondaryText}>返回</Text></Pressable>
            <Pressable style={styles.primary} onPress={props.onEdit}><Text style={styles.primaryText}>编辑</Text></Pressable>
          </View>
        </View>
        <MetaPills values={[question.stage, question.subject, question.grade ?? "", question.chapter ?? "", question.type, question.difficulty, `${question.score} 分`]} />
        {question.knowledgePoints.length > 0 || question.tags.length > 0 ? (
          <MetaPills values={[...question.knowledgePoints, ...question.tags]} />
        ) : null}
        <View style={styles.section}>
          <SectionTitle title="题目" />
          <QuestionContent question={question} pictures={questionPictures} />
        </View>
        <View style={styles.answerBox}>
          <SectionTitle title="答案" />
          {answerPictures.map((uri, index) => (
            <View key={question.answerImageIds[index] ?? String(index)} style={styles.figure}>
              <NaturalImage uri={uri} />
            </View>
          ))}
          {!imageQuestion && written ? <Text style={styles.copy}>{written}</Text> : null}
          {imageQuestion && answerPictures.length === 0 ? <Text style={styles.meta}>还没有答案图片</Text> : null}
        </View>
        {question.analysis ? (
          <View style={styles.section}>
            <SectionTitle title="解析" />
            <Text style={styles.copy}>{question.analysis}</Text>
          </View>
        ) : null}
        <Text style={styles.meta}>被 {question.referencedPaperCount} 份试卷引用</Text>
      </View>
    </ScrollView>
  )
}

async function loadPictures(bank: BankFiles, ids: string[]): Promise<string[]> {
  const bodies = await Promise.all(ids.map((id) => bank.readImage(id)))
  return bodies.filter((body): body is string => Boolean(body))
}

function MetaPills(props: { values: string[] }) {
  const values = props.values.filter((value) => value !== "")
  if (values.length === 0) return null
  return (
    <View style={styles.pills}>
      {values.map((value, index) => (
        <View key={`${value}-${index}`} style={styles.pill}>
          <Text style={styles.pillText}>{value}</Text>
        </View>
      ))}
    </View>
  )
}

function SectionTitle(props: { title: string }) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.sectionMark} />
      <Text style={styles.sectionTitle}>{props.title}</Text>
    </View>
  )
}

function SmallButton(props: { label: string; onPress: () => void; tone?: "primary" | "danger" }) {
  const textStyle = props.tone === "danger" ? styles.dangerText : props.tone === "primary" ? styles.linkText : styles.secondaryText
  return (
    <Pressable style={styles.link} onPress={props.onPress}>
      <Text style={textStyle}>{props.label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, height: "100%", minHeight: 0, overflow: "hidden", backgroundColor: theme.bg },
  topbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: theme.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.line,
  },
  brand: { gap: 2 },
  body: { flex: 1, minHeight: 0 },
  wide: { flexDirection: "row" },
  listPane: { flex: 1, minHeight: 0, overflow: "hidden", padding: 16, gap: 12 },
  list: { flex: 1 },
  listContent: { gap: 12, paddingBottom: 16 },
  listPaneWide: { maxWidth: 480, borderRightWidth: 1, borderRightColor: theme.line },
  detailPane: { flex: 1, minHeight: 0, overflow: "hidden", backgroundColor: theme.bg },
  title: { fontSize: 22, fontWeight: "700", color: theme.ink },
  heading: { fontSize: 22, fontWeight: "700", color: theme.ink },
  count: { fontSize: 13, color: theme.muted },
  toolbar: { flexDirection: "row", gap: 8 },
  segment: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 12, backgroundColor: "#e7eef6" },
  segmentItem: { flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  segmentOn: { backgroundColor: theme.surface },
  segmentText: { fontSize: 14, color: theme.muted },
  segmentTextOn: { color: theme.primary, fontWeight: "600" },
  searchRow: { flexDirection: "row", gap: 8 },
  accountPanel: { gap: 10, padding: 16, borderBottomWidth: 1, borderBottomColor: theme.line, backgroundColor: theme.surface },
  disabled: { opacity: 0.45 },
  search: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1,
    borderColor: theme.line,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    backgroundColor: theme.surface,
    color: theme.ink,
  },
  primary: { minHeight: 40, paddingHorizontal: 16, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: theme.primary },
  primaryText: { color: "#ffffff", fontSize: 15, fontWeight: "600" },
  secondary: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.line,
  },
  secondaryText: { fontSize: 14, color: theme.ink },
  card: {
    gap: 10,
    padding: 14,
    borderRadius: 14,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.line,
  },
  cardOn: { borderColor: theme.primary, backgroundColor: "#f8fbff" },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: theme.primarySoft },
  pillText: { fontSize: 12, color: theme.primary },
  meta: { fontSize: 13, color: theme.muted },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 4, borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 8 },
  link: { minHeight: 32, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  linkText: { fontSize: 14, fontWeight: "600", color: theme.primary },
  dangerText: { fontSize: 14, color: theme.danger },
  emptyPane: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 32 },
  emptyCard: { gap: 6, padding: 20, borderRadius: 14, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  emptyTitle: { fontSize: 18, fontWeight: "600", color: theme.ink },
  empty: { fontSize: 15, lineHeight: 24, color: theme.muted },
  message: { fontSize: 14, color: theme.primary, backgroundColor: theme.primarySoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  confirm: { gap: 8, padding: 12, backgroundColor: theme.warn, borderRadius: 10 },
  confirmText: { fontSize: 14, lineHeight: 22, color: theme.ink },
  viewScroll: { flex: 1 },
  view: { padding: 20 },
  paper: { gap: 16, padding: 20, borderRadius: 16, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  viewHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  section: { gap: 10 },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionMark: { width: 3, height: 16, borderRadius: 2, backgroundColor: theme.primary },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: theme.ink },
  copy: { fontSize: 16, lineHeight: 26, color: theme.ink },
  answerBox: { gap: 10, padding: 14, borderRadius: 12, backgroundColor: theme.answer },
  figure: { borderRadius: 10, overflow: "hidden", borderWidth: 1, borderColor: theme.line, backgroundColor: theme.bg },
})
