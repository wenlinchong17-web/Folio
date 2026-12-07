/**
 * 手机第一次打开时，填写电脑上题库显示的地址。
 */
import { useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { theme } from "./theme.js"

export function ServerScreen(props: {
  message: string | null
  busy: boolean
  onSubmit: (address: string) => void
}) {
  const [address, setAddress] = useState("")

  return (
    <View style={styles.page}>
      <View style={styles.card}>
        <Text style={styles.title}>小初高题库</Text>
        <Text style={styles.heading}>连接这台电脑</Text>
        <Text style={styles.note}>手机和电脑连同一个 Wi-Fi。把电脑上题库显示的地址填在这里，例如 http://10.63.183.165:8090</Text>
        <Text style={styles.label}>电脑地址</Text>
        <TextInput
          style={styles.input}
          value={address}
          onChangeText={setAddress}
          placeholder="http://电脑地址:8090"
          placeholderTextColor={theme.muted}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        {props.message ? <Text style={styles.message}>{props.message}</Text> : null}
        <Pressable
          style={[styles.primary, props.busy ? styles.disabled : null]}
          disabled={props.busy}
          onPress={() => props.onSubmit(address)}
        >
          <Text style={styles.primaryText}>{props.busy ? "正在连接" : "连接"}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: theme.bg },
  card: { width: "100%", maxWidth: 420, gap: 14, padding: 24, borderRadius: 16, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  title: { fontSize: 14, fontWeight: "700", color: theme.primary },
  heading: { fontSize: 24, fontWeight: "700", color: theme.ink },
  note: { fontSize: 14, lineHeight: 22, color: theme.muted },
  label: { fontSize: 14, fontWeight: "600", color: theme.ink },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: theme.line,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 16,
    backgroundColor: theme.bg,
    color: theme.ink,
  },
  message: { fontSize: 14, lineHeight: 22, color: theme.danger },
  primary: { minHeight: 44, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: theme.primary },
  primaryText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.45 },
})
