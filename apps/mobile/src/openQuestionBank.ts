/**
 * 打开这台设备上的题库。
 *
 * 界面只调用 openQuestionBank，然后把返回值交给 createQuestionUseCases。
 * 界面不写 SQL。用例也不知道数据库文件在沙盒的哪个目录。
 *
 * 这一份调用两处：
 * - expo-sqlite：系统提供的 SQLite，负责真正打开 bank.sqlite
 * - createSqliteQuestionBank：上一份写好的建表和题目读写
 */

import { createSqliteQuestionBank, type SqlDatabase, type SqlValue, type SqliteQuestionBank } from "@xiaochugao/application/sqlite"
import * as SQLite from "expo-sqlite"

/** 沙盒里的数据库文件名。关掉应用再打开，还是这个文件。 */
export const QUESTION_BANK_FILE = "bank.sqlite"

/**
 * 把 expo-sqlite 的连接收成用例能用的 SqlDatabase。
 * expo 读不到行时返回 null，用例约定没有行时是 undefined，所以这里把 null 换成 undefined。
 */
export function adaptSqliteDatabase(db: SQLite.SQLiteDatabase): SqlDatabase {
  return {
    async exec(sql) {
      // 建表和事务语句是程序自己写的，不包含老师输入的文字。
      await db.execAsync(sql)
    },
    async run(sql, params = []) {
      const result = await db.runAsync(sql, toBindValues(params))
      return { changes: result.changes }
    },
    async get<T extends object>(sql: string, params: SqlValue[] = []) {
      const row = await db.getFirstAsync<T>(sql, toBindValues(params))
      return row ?? undefined
    },
    async all<T extends object>(sql: string, params: SqlValue[] = []) {
      return db.getAllAsync<T>(sql, toBindValues(params))
    },
  }
}

/**
 * 打开沙盒中的 bank.sqlite，建好表，返回题目存储。
 * 文件不存在时由系统新建。已经有题目时，原样接着用。
 */
export async function openQuestionBank(): Promise<SqliteQuestionBank> {
  const db = await SQLite.openDatabaseAsync(QUESTION_BANK_FILE)
  // 写入先记到旁边的日志，读题目不必等这次写入完全落盘。这是手机上 SQLite 的常用设置。
  await db.execAsync("PRAGMA journal_mode = WAL;")
  return createSqliteQuestionBank(adaptSqliteDatabase(db))
}

/** expo 接受的参数是只读数组。这里复制一份，避免调用方之后改动数组。 */
function toBindValues(params: readonly SqlValue[]): SQLite.SQLiteBindValue[] {
  return params.map((value) => value)
}
