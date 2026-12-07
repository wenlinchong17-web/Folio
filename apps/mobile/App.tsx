/**
 * 打开这台电脑上的题库。手机先填写电脑地址，未登录时停在登录页。
 * 连不上题库文件时停在这页，并写出原因。
 */
import { useEffect, useState, type ReactNode } from "react"
import { Platform, SafeAreaView, StyleSheet, Text, View } from "react-native"
import type { AccountProfile, AccountUseCases } from "@xiaochugao/application/accounts"
import type { PaperUseCases } from "@xiaochugao/application/papers"
import type { QuestionUseCases } from "@xiaochugao/application/questions"
import { AccountScreen } from "./src/AccountScreen.js"
import { QuestionBankScreen } from "./src/QuestionBankScreen.js"
import { readDeviceValue, writeDeviceValue } from "./src/deviceStore.js"
import { forgetServer, openSharedBank, rememberServer, ServerAddressNeeded, type BankFiles, type LibraryPlace } from "./src/remoteBank.js"
import { ServerScreen } from "./src/ServerScreen.js"
import { theme } from "./src/theme.js"

const SESSION_KEY = "xiaochugao.userId"

export default function App() {
  const [bank, setBank] = useState<BankFiles | null>(null)
  const [questions, setQuestions] = useState<QuestionUseCases | null>(null)
  const [papers, setPapers] = useState<PaperUseCases | null>(null)
  const [accounts, setAccounts] = useState<AccountUseCases | null>(null)
  const [library, setLibrary] = useState<LibraryPlace | null>(null)
  const [session, setSession] = useState<AccountProfile | null>(null)
  const [ready, setReady] = useState(false)
  const [needsServer, setNeedsServer] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void connect(null, () => cancelled)
    return () => {
      cancelled = true
    }
  }, [])

  async function connect(address: string | null, cancelled: () => boolean = () => false) {
    setBusy(true)
    setError(null)
    try {
      if (address) await rememberServer(address)
      const opened = await openSharedBank()
      const savedId = await readDeviceValue(SESSION_KEY)
      const current = savedId ? await opened.accounts.current(savedId) : null
      if (cancelled()) return
      setBank(opened.bank)
      setQuestions(opened.questions)
      setPapers(opened.papers)
      setAccounts(opened.accounts)
      setLibrary(opened.library)
      setSession(current)
      setNeedsServer(false)
      setReady(true)
    } catch (caught: unknown) {
      if (cancelled()) return
      const needsAddress = Platform.OS !== "web"
      setReady(false)
      setNeedsServer(needsAddress)
      if (needsAddress && caught instanceof ServerAddressNeeded) return
      setError(caught instanceof Error ? caught.message : "打不开题库")
    } finally {
      if (!cancelled()) setBusy(false)
    }
  }

  function signIn(account: AccountProfile) {
    void writeDeviceValue(SESSION_KEY, account.id)
    setSession(account)
  }

  function signOut() {
    void writeDeviceValue(SESSION_KEY, null)
    setSession(null)
  }

  async function changeServer() {
    await forgetServer()
    await writeDeviceValue(SESSION_KEY, null)
    setSession(null)
    setBank(null)
    setReady(false)
    setError(null)
    setNeedsServer(true)
  }

  let body: ReactNode
  if (needsServer) {
    body = <ServerScreen message={error} busy={busy} onSubmit={(address) => void connect(address)} />
  } else if (error) {
    body = (
      <View style={styles.page}>
        <Text style={styles.title}>小初高题库</Text>
        <Text style={styles.body}>{error}</Text>
      </View>
    )
  } else if (!bank || !questions || !papers || !accounts || !library || !ready) {
    body = (
      <View style={styles.page}>
        <Text style={styles.title}>小初高题库</Text>
        <Text style={styles.body}>正在打开这台电脑上的题库</Text>
      </View>
    )
  } else if (!session) {
    body = <AccountScreen accounts={accounts} library={library} onSignedIn={signIn} />
  } else {
    body = (
      <QuestionBankScreen
        bank={bank}
        questions={questions}
        papers={papers}
        library={library}
        account={session}
        onBindPhone={async (phone) => {
          const result = await accounts.bindPhone(session.id, phone)
          if (!result.ok) return result.failure.message
          setSession(result.value)
          return null
        }}
        onLogout={signOut}
        onChangeServer={Platform.OS === "web" ? undefined : () => void changeServer()}
      />
    )
  }

  return <SafeAreaView style={styles.safe}>{body}</SafeAreaView>
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  page: { flex: 1, justifyContent: "center", padding: 24, gap: 12, backgroundColor: theme.bg },
  title: { fontSize: 24, fontWeight: "700", color: theme.ink },
  body: { fontSize: 16, lineHeight: 26, color: theme.muted },
})
