/**
 * 按题型、年级、章节的关键词筛选题目。
 * 三个词都填时要同时满足。没填的那一项不限制。
 * 下面的搜索框仍用来找题干、答案和解析。
 */
import { useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { theme } from "./theme.js"

export interface QuestionKeywords {
  typeKeyword: string
  gradeKeyword: string
  chapterKeyword: string
  q: string
}

export function QuestionFilters(props: {
  onSearch: (keywords: QuestionKeywords) => void
}) {
  const [typeKeyword, setTypeKeyword] = useState("")
  const [gradeKeyword, setGradeKeyword] = useState("")
  const [chapterKeyword, setChapterKeyword] = useState("")
  const [q, setQ] = useState("")

  function search() {
    props.onSearch({
      typeKeyword: typeKeyword.trim(),
      gradeKeyword: gradeKeyword.trim(),
      chapterKeyword: chapterKeyword.trim(),
      q: q.trim(),
    })
  }

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <KeywordField label="题型" value={typeKeyword} onChangeText={setTypeKeyword} placeholder="例如 单选" onSubmit={search} />
        <KeywordField label="年级" value={gradeKeyword} onChangeText={setGradeKeyword} placeholder="例如 八年" onSubmit={search} />
        <KeywordField label="章节" value={chapterKeyword} onChangeText={setChapterKeyword} placeholder="例如 函数" onSubmit={search} />
      </View>
      <View style={styles.row}>
        <TextInput
          style={[styles.input, styles.grow]}
          value={q}
          onChangeText={setQ}
          placeholder="搜索题干、答案或解析"
          placeholderTextColor={theme.muted}
          onSubmitEditing={search}
        />
        <Pressable style={styles.button} onPress={search}>
          <Text style={styles.buttonText}>搜索</Text>
        </Pressable>
      </View>
    </View>
  )
}

function KeywordField(props: {
  label: string
  value: string
  onChangeText: (value: string) => void
  placeholder: string
  onSubmit: () => void
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{props.label}</Text>
      <TextInput
        style={styles.input}
        value={props.value}
        onChangeText={props.onChangeText}
        placeholder={props.placeholder}
        placeholderTextColor={theme.muted}
        onSubmitEditing={props.onSubmit}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "flex-end" },
  field: { flexGrow: 1, flexBasis: 120, gap: 4 },
  label: { fontSize: 13, fontWeight: "600", color: theme.ink },
  input: {
    minHeight: 42,
    borderWidth: 1,
    borderColor: theme.line,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    backgroundColor: theme.surface,
    color: theme.ink,
  },
  grow: { flexGrow: 1, flexBasis: 180 },
  button: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.line,
  },
  buttonText: { fontSize: 14, color: theme.ink },
})
