/**
 * 从题库里选题，保存试卷配置，并导出 PDF。
 *
 * 保存的是标题、排列方式和题目顺序。关掉页面后再打开，可以继续改，也可以再次导出。
 * 题目按老师加入的顺序保留。按题型时，卷面再按固定题型重排，题号仍然全卷连续。
 */
import { useCallback, useEffect, useState } from "react"
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native"
import type { PaperSummary, PaperUseCases } from "@xiaochugao/application/papers"
import type { QuestionDetail, QuestionSummary, QuestionUseCases } from "@xiaochugao/application/questions"
import type { BankFiles } from "./remoteBank.js"
import { GROUPINGS, STAGES, isSamePaperScope, layoutPaper, plainStemPreview, type Grouping } from "@xiaochugao/domain"
import { downloadPdf, exportPaperPdf, paperFileName } from "./exportPaperPdf.js"
import { FullQuestion } from "./QuestionBody.js"
import { theme } from "./theme.js"

const PAGE_SIZE = 50
const WIDE_WIDTH = 768

export function PaperComposeScreen(props: {
  bank: BankFiles
  questions: QuestionUseCases
  papers: PaperUseCases
  onClose: () => void
}) {
  const { width } = useWindowDimensions()
  const wide = width >= WIDE_WIDTH
  const [items, setItems] = useState<QuestionSummary[]>([])
  const [total, setTotal] = useState(0)
  const [stage, setStage] = useState<string | undefined>(undefined)
  const [query, setQuery] = useState("")
  const [submittedQuery, setSubmittedQuery] = useState("")
  const [selected, setSelected] = useState<QuestionSummary[]>([])
  const [title, setTitle] = useState("试卷")
  const [grouping, setGrouping] = useState<Grouping>("按题型")
  const [tab, setTab] = useState<"pick" | "paper">("pick")
  const [message, setMessage] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [view, setView] = useState<"list" | "edit">("list")
  const [saved, setSaved] = useState<PaperSummary[]>([])
  const [paperId, setPaperId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)

  const load = useCallback(async (offset: number, replace: boolean) => {
    const page = await props.questions.list({ stage, q: submittedQuery, offset, limit: PAGE_SIZE })
    setTotal(page.total)
    setItems((current) => replace ? page.items : [...current, ...page.items])
  }, [props.questions, stage, submittedQuery])

  const refreshSaved = useCallback(async () => {
    setSaved(await props.papers.list())
  }, [props.papers])

  useEffect(() => {
    void load(0, true).catch((error: unknown) => {
      setMessage(error instanceof Error ? error.message : "读不出题目")
    })
  }, [load])

  useEffect(() => {
    if (view !== "list") return
    void refreshSaved().catch((error: unknown) => {
      setMessage(error instanceof Error ? error.message : "读不出已保存的试卷")
    })
  }, [view, refreshSaved])

  const layout = layoutPaper(selected, grouping)
  const numbers = new Map(layout.sections.flatMap((section) => section.questions.map((question) => [question.item.id, question.number])))
  const scope = selected[0]
  const showPick = wide || tab === "pick"
  const showPaper = wide || tab === "paper"

  function add(item: QuestionSummary) {
    if (selected.some((current) => current.id === item.id)) return
    const first = selected[0]
    if (first && !isSamePaperScope(first, item)) {
      setMessage("学段或学科不同，不能放进同一份试卷")
      return
    }
    setMessage(null)
    setSelected((current) => [...current, item])
    if (!wide) setTab("paper")
  }

  function remove(id: string) {
    setSelected((current) => current.filter((item) => item.id !== id))
  }

  function move(index: number, delta: number) {
    setSelected((current) => {
      const next = index + delta
      if (next < 0 || next >= current.length) return current
      const copy = [...current]
      const [item] = copy.splice(index, 1)
      if (!item) return current
      copy.splice(next, 0, item)
      return copy
    })
  }

  function startNew() {
    setPaperId(null)
    setTitle("试卷")
    setGrouping("按题型")
    setSelected([])
    setMessage(null)
    setTab("pick")
    setView("edit")
  }

  async function openSaved(id: string) {
    setMessage(null)
    try {
      const paper = await props.papers.get(id)
      const next: QuestionSummary[] = []
      let missing = 0
      for (const questionId of paper.questionIds) {
        const result = await props.questions.get(questionId)
        if (!result.ok) {
          missing += 1
          continue
        }
        next.push(toSummary(result.value))
      }
      setPaperId(paper.id)
      setTitle(paper.title)
      setGrouping(paper.grouping)
      setSelected(next)
      setTab("paper")
      setView("edit")
      setMessage(missing > 0 ? `有 ${missing} 道题已经不在题库里，打开后不再包含。保存后会按现在的题目更新。` : null)
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "打不开这份试卷")
    }
  }

  async function savePaper() {
    if (saving) return
    const trimmed = title.trim()
    if (!trimmed) {
      setMessage("请填写试卷标题")
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      const savedPaper = await props.papers.save({
        id: paperId ?? undefined,
        title: trimmed,
        grouping,
        questionIds: selected.map((item) => item.id),
      })
      setPaperId(savedPaper.id)
      setTitle(savedPaper.title)
      setMessage("已保存。以后可以从试卷列表打开，继续修改或导出。")
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  async function removeSaved(id: string) {
    if (confirmingId !== id) {
      setConfirmingId(id)
      return
    }
    setConfirmingId(null)
    try {
      await props.papers.remove(id)
      await refreshSaved()
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "删除失败")
    }
  }

  async function exportPdf() {
    if (selected.length === 0 || exporting) return
    setExporting(true)
    setMessage(null)
    try {
      const details = []
      for (const item of selected) {
        const result = await props.questions.get(item.id)
        if (!result.ok) throw new Error(result.failure.message)
        details.push(result.value)
      }
      const first = details[0]
      if (!first) throw new Error("还没有题目")
      for (const item of details) {
        if (!isSamePaperScope(first, item)) throw new Error("学段或学科不同，不能放进同一份试卷")
      }
      const bytes = await exportPaperPdf({
        title,
        subtitle: `${first.stage} · ${first.subject}`,
        grouping,
        items: details,
        readImage: (id) => props.bank.readImage(id),
      })
      downloadPdf(bytes, paperFileName(title))
      setMessage("已导出。题目在前，答案在后。")
    } catch (error: unknown) {
      setMessage(error instanceof Error ? error.message : "导出失败")
    } finally {
      setExporting(false)
    }
  }

  if (view === "list") {
    return (
      <View style={styles.page}>
        <View style={styles.topbar}>
          <View style={styles.brand}>
            <Text style={styles.title}>试卷</Text>
            <Text style={styles.count}>{saved.length > 0 ? `已保存 ${saved.length} 份` : "保存后可以随时打开、修改和导出"}</Text>
          </View>
          <View style={styles.toolbar}>
            <Pressable style={styles.secondary} onPress={props.onClose}>
              <Text style={styles.secondaryText}>返回</Text>
            </Pressable>
            <Pressable style={styles.primary} onPress={startNew}>
              <Text style={styles.primaryText}>新建试卷</Text>
            </Pressable>
          </View>
        </View>
        <ScrollView style={styles.paperPane} contentContainerStyle={styles.paperContent}>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          {saved.length === 0 ? <Text style={styles.empty}>还没有保存过试卷。新建一份，选题后点保存。</Text> : null}
          {saved.map((paper) => (
            <View key={paper.id} style={styles.card}>
              <Text style={styles.number}>{paper.title}</Text>
              <Text style={styles.meta}>
                {[paper.stage, paper.subject, paper.grouping, `${paper.itemCount} 道题`, paper.updatedAt.replace("T", " ").slice(0, 16)].filter(Boolean).join(" · ")}
              </Text>
              <View style={styles.actions}>
                <Pressable style={styles.link} onPress={() => void openSaved(paper.id)}>
                  <Text style={styles.linkText}>打开</Text>
                </Pressable>
                <Pressable style={styles.link} onPress={() => void removeSaved(paper.id)}>
                  <Text style={styles.dangerText}>{confirmingId === paper.id ? "确认删除" : "删除"}</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    )
  }

  return (
    <View style={styles.page}>
      <View style={styles.topbar}>
        <View style={styles.brand}>
          <Text style={styles.title}>组卷</Text>
          <Text style={styles.count}>{selected.length > 0 ? `已选 ${selected.length} 道 · 满分 ${layout.totalScore} 分` : "从题库选题"}</Text>
        </View>
        <View style={styles.toolbar}>
          <Pressable style={styles.secondary} onPress={() => { setMessage(null); setView("list") }}>
            <Text style={styles.secondaryText}>返回</Text>
          </Pressable>
          <Pressable style={[styles.secondary, saving ? styles.disabled : null]} onPress={() => void savePaper()} disabled={saving}>
            <Text style={styles.secondaryText}>{saving ? "正在保存" : "保存"}</Text>
          </Pressable>
          <Pressable style={[styles.primary, selected.length === 0 || exporting ? styles.disabled : null]} onPress={() => void exportPdf()} disabled={selected.length === 0 || exporting}>
            <Text style={styles.primaryText}>{exporting ? "正在导出" : "导出 PDF"}</Text>
          </Pressable>
        </View>
      </View>
      {!wide ? (
        <View style={styles.segmentWrap}>
          <View style={styles.segment}>
            <Pressable style={[styles.segmentItem, tab === "pick" ? styles.segmentOn : null]} onPress={() => setTab("pick")}>
              <Text style={[styles.segmentText, tab === "pick" ? styles.segmentTextOn : null]}>选题</Text>
            </Pressable>
            <Pressable style={[styles.segmentItem, tab === "paper" ? styles.segmentOn : null]} onPress={() => setTab("paper")}>
              <Text style={[styles.segmentText, tab === "paper" ? styles.segmentTextOn : null]}>试卷</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      <View style={[styles.body, wide ? styles.wide : null]}>
        {showPick ? (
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
            {items.length === 0 ? <Text style={styles.empty}>这一页没有题目。</Text> : null}
            <FlatList
              data={items}
              keyExtractor={(item) => item.id}
              extraData={selected.map((item) => item.id).join(" ")}
              renderItem={({ item }) => {
                const added = selected.some((current) => current.id === item.id)
                return (
                  <View style={styles.card}>
                    <Text style={styles.meta}>{[item.stage, item.subject, item.type, `${item.score} 分`].filter(Boolean).join(" · ")}</Text>
                    <FullQuestion bank={props.bank} questions={props.questions} id={item.id} />
                    <Pressable style={[styles.secondary, added ? styles.disabled : null]} onPress={() => add(item)} disabled={added}>
                      <Text style={styles.secondaryText}>{added ? "已加入" : "加入试卷"}</Text>
                    </Pressable>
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
        {showPaper ? (
          <ScrollView style={styles.paperPane} contentContainerStyle={styles.paperContent}>
            <Text style={styles.label}>试卷标题</Text>
            <TextInput style={styles.search} value={title} onChangeText={setTitle} placeholder="试卷标题" placeholderTextColor={theme.muted} />
            <Text style={styles.label}>排列</Text>
            <View style={styles.segment}>
              {GROUPINGS.map((item) => (
                <Pressable key={item} style={[styles.segmentItem, grouping === item ? styles.segmentOn : null]} onPress={() => setGrouping(item)}>
                  <Text style={[styles.segmentText, grouping === item ? styles.segmentTextOn : null]}>{item}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.note}>
              {grouping === "按题型"
                ? "卷面按题型排列，同一题型里按下面的顺序。题号全卷连续。导出后题目在前，答案在后。"
                : "卷面按下面的顺序。题号从 1 连续编号。导出后题目在前，答案在后。"}
            </Text>
            {scope ? <Text style={styles.meta}>{scope.stage} · {scope.subject}</Text> : null}
            {message ? <Text style={styles.message}>{message}</Text> : null}
            {selected.length === 0 ? <Text style={styles.empty}>还没有选题。加入后可以调整顺序，保存后再导出 PDF。</Text> : null}
            {selected.map((item, index) => (
              <View key={item.id} style={styles.card}>
                <Text style={styles.number}>第 {numbers.get(item.id) ?? index + 1} 题 · {item.type} · {item.score} 分</Text>
                <FullQuestion bank={props.bank} questions={props.questions} id={item.id} />
                <View style={styles.actions}>
                  <Pressable style={styles.link} onPress={() => move(index, -1)} disabled={index === 0}>
                    <Text style={[styles.linkText, index === 0 ? styles.mutedText : null]}>上移</Text>
                  </Pressable>
                  <Pressable style={styles.link} onPress={() => move(index, 1)} disabled={index === selected.length - 1}>
                    <Text style={[styles.linkText, index === selected.length - 1 ? styles.mutedText : null]}>下移</Text>
                  </Pressable>
                  <Pressable style={styles.link} onPress={() => remove(item.id)}>
                    <Text style={styles.dangerText}>移出</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </ScrollView>
        ) : null}
      </View>
    </View>
  )
}

function toSummary(detail: QuestionDetail): QuestionSummary {
  return {
    id: detail.id,
    stage: detail.stage,
    subject: detail.subject,
    grade: detail.grade,
    type: detail.type,
    difficulty: detail.difficulty,
    chapter: detail.chapter,
    score: detail.score,
    stemPreview: plainStemPreview(detail.stem),
    previewImageId: detail.imageIds[0] ?? null,
    updatedAt: detail.updatedAt,
  }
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
  title: { fontSize: 22, fontWeight: "700", color: theme.ink },
  count: { fontSize: 13, color: theme.muted },
  toolbar: { flexDirection: "row", gap: 8 },
  body: { flex: 1, minHeight: 0 },
  wide: { flexDirection: "row" },
  listPane: { flex: 1, minHeight: 0, overflow: "hidden", padding: 16, gap: 12 },
  listPaneWide: { maxWidth: 480, borderRightWidth: 1, borderRightColor: theme.line },
  list: { flex: 1 },
  listContent: { gap: 12, paddingBottom: 16 },
  paperPane: { flex: 1 },
  paperContent: { gap: 12, padding: 16, paddingBottom: 32 },
  segmentWrap: { paddingHorizontal: 16, paddingTop: 12 },
  segment: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 12, backgroundColor: "#e7eef6" },
  segmentItem: { flex: 1, minHeight: 36, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  segmentOn: { backgroundColor: theme.surface },
  segmentText: { fontSize: 14, color: theme.muted },
  segmentTextOn: { color: theme.primary, fontWeight: "600" },
  searchRow: { flexDirection: "row", gap: 8 },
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
  label: { fontSize: 14, fontWeight: "600", color: theme.ink },
  note: { fontSize: 14, lineHeight: 22, color: theme.muted },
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
  disabled: { opacity: 0.45 },
  card: { gap: 8, padding: 14, borderRadius: 14, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  meta: { fontSize: 13, color: theme.muted },
  number: { fontSize: 14, fontWeight: "700", color: theme.primary },
  empty: { fontSize: 15, lineHeight: 24, color: theme.muted },
  message: { fontSize: 14, color: theme.primary, backgroundColor: theme.primarySoft, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  actions: { flexDirection: "row", gap: 4 },
  link: { minHeight: 32, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  linkText: { fontSize: 14, fontWeight: "600", color: theme.primary },
  mutedText: { color: theme.muted },
  dangerText: { fontSize: 14, color: theme.danger },
})
