// Node 自带的 SQLite。这里只声明测试会用到的方法，让 TypeScript 认得这个模块。
declare module "node:sqlite" {
  interface StatementSync {
    all(...params: Array<string | number | null>): Array<Record<string, unknown>>
    get(...params: Array<string | number | null>): Record<string, unknown> | undefined
    run(...params: Array<string | number | null>): { changes: number }
  }

  export class DatabaseSync {
    constructor(path: string)
    exec(sql: string): void
    prepare(sql: string): StatementSync
    close(): void
  }
}

declare module "node:fs/promises" {
  export function mkdtemp(prefix: string): Promise<string>
  export function rm(path: string, options: { recursive: boolean; force: boolean }): Promise<void>
}

declare module "node:os" {
  export function tmpdir(): string
}

declare module "node:path" {
  export function join(...parts: string[]): string
}
