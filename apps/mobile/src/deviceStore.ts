/**
 * 这台手机或浏览器上记住的少量文字。
 * 浏览器用 localStorage。手机用本机 SQLite，只放登录状态和电脑地址，不放题目。
 */
import { Platform } from "react-native"
import * as SQLite from "expo-sqlite"

let opening: Promise<SQLite.SQLiteDatabase> | null = null

export async function readDeviceValue(key: string): Promise<string | null> {
  if (Platform.OS === "web") return readWeb(key)
  const db = await deviceDatabase()
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM device_values WHERE key = ?", [key])
  return row?.value ?? null
}

export async function writeDeviceValue(key: string, value: string | null): Promise<void> {
  if (Platform.OS === "web") {
    writeWeb(key, value)
    return
  }
  const db = await deviceDatabase()
  if (value == null) {
    await db.runAsync("DELETE FROM device_values WHERE key = ?", [key])
    return
  }
  await db.runAsync(
    "INSERT INTO device_values (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  )
}

function readWeb(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeWeb(key: string, value: string | null) {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // 浏览器禁止本地存储时，这次内容只保留到刷新前。
  }
}

function deviceDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!opening) {
    opening = SQLite.openDatabaseAsync("device.sqlite").then(async (db) => {
      await db.execAsync("CREATE TABLE IF NOT EXISTS device_values (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
      return db
    })
  }
  return opening
}
