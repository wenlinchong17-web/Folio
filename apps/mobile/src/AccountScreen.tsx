/**
 * 登录、注册和找回密码。
 *
 * 找回密码核对的是账号里已经绑定的手机号，不发送短信。
 * 登录成功后把账号资料交给外面，这里不进入题库。
 */
import { useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import type { AccountProfile, AccountUseCases } from "@xiaochugao/application/accounts"
import type { LibraryPlace } from "./remoteBank.js"
import { theme } from "./theme.js"

type Mode = "login" | "register" | "reset"

export function AccountScreen(props: {
  accounts: AccountUseCases
  library: LibraryPlace
  onSignedIn: (account: AccountProfile) => void
}) {
  const [mode, setMode] = useState<Mode>("login")
  const [username, setUsername] = useState("")
  const [account, setAccount] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [phone, setPhone] = useState("")
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function switchMode(next: Mode) {
    setMode(next)
    setMessage(null)
  }

  async function submit() {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      if (mode === "register" && password !== confirm) {
        setMessage("两次密码不一致")
        return
      }
      const result = mode === "login"
        ? await props.accounts.login({ account, password })
        : mode === "register"
          ? await props.accounts.register({ username, account, password })
          : await props.accounts.resetPassword({ account, phone, password })
      if (!result.ok) {
        setMessage(result.failure.message)
        return
      }
      if (mode === "reset") {
        setMode("login")
        setPassword("")
        setMessage("密码已更新，请登录")
        return
      }
      props.onSignedIn(result.value)
    } finally {
      setBusy(false)
    }
  }

  const title = mode === "login" ? "登录" : mode === "register" ? "注册" : "找回密码"
  return (
    <View style={styles.page}>
      <View style={styles.card}>
        <Text style={styles.title}>小初高题库</Text>
        <Text style={styles.heading}>{title}</Text>
        <Text style={styles.note}>题目保存在这台电脑：{props.library.file}</Text>
        <Text style={styles.note}>同一 Wi-Fi 的手机或平板打开 {props.library.shareUrl}</Text>
        {mode === "register" ? (
          <Field label="用户名" value={username} onChangeText={setUsername} placeholder="老师看到的称呼" />
        ) : null}
        <Field label="账号" value={account} onChangeText={setAccount} placeholder="4 到 32 位字母、数字或下划线" autoCapitalize="none" />
        {mode === "reset" ? (
          <Field label="手机号" value={phone} onChangeText={setPhone} placeholder="绑定在这个账号上的手机号" keyboardType="phone-pad" />
        ) : null}
        <Field label={mode === "reset" ? "新密码" : "密码"} value={password} onChangeText={setPassword} placeholder="6 到 64 位" secureTextEntry />
        {mode === "register" ? (
          <Field label="确认密码" value={confirm} onChangeText={setConfirm} placeholder="再输入一次密码" secureTextEntry />
        ) : null}
        {mode === "reset" ? <Text style={styles.note}>核对的是这个账号已绑定的手机号，不会发送短信。</Text> : null}
        {message ? <Text style={styles.message}>{message}</Text> : null}
        <Pressable style={[styles.primary, busy ? styles.disabled : null]} disabled={busy} onPress={() => void submit()}>
          <Text style={styles.primaryText}>{busy ? "请稍候" : title}</Text>
        </Pressable>
        <View style={styles.links}>
          {mode !== "login" ? <TextLink label="去登录" onPress={() => switchMode("login")} /> : null}
          {mode !== "register" ? <TextLink label="没有账号，去注册" onPress={() => switchMode("register")} /> : null}
          {mode !== "reset" ? <TextLink label="找回密码" onPress={() => switchMode("reset")} /> : null}
        </View>
      </View>
    </View>
  )
}

function Field(props: {
  label: string
  value: string
  onChangeText: (value: string) => void
  placeholder: string
  secureTextEntry?: boolean
  autoCapitalize?: "none"
  keyboardType?: "phone-pad"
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
        secureTextEntry={props.secureTextEntry}
        autoCapitalize={props.autoCapitalize}
        keyboardType={props.keyboardType}
      />
    </View>
  )
}

function TextLink(props: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={props.onPress}>
      <Text style={styles.link}>{props.label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, backgroundColor: theme.bg },
  card: { width: "100%", maxWidth: 420, gap: 14, padding: 24, borderRadius: 16, backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.line },
  title: { fontSize: 14, fontWeight: "700", color: theme.primary },
  heading: { fontSize: 24, fontWeight: "700", color: theme.ink },
  field: { gap: 6 },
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
  note: { fontSize: 13, lineHeight: 20, color: theme.muted },
  message: { fontSize: 14, lineHeight: 22, color: theme.danger },
  primary: { minHeight: 44, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: theme.primary },
  primaryText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
  disabled: { opacity: 0.45 },
  links: { gap: 8 },
  link: { fontSize: 14, color: theme.primary },
})
