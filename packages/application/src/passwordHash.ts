/**
 * 把密码变成可以存放的字符串，并在登录时核对。
 *
 * 存放的是 PBKDF2 结果和盐，不是密码原文。
 * 浏览器和 Node 都有 crypto.subtle，所以这一份两边都能用。
 */

const ROUNDS = 100_000

export interface PasswordHasher {
  hash(password: string): Promise<string>
  verify(password: string, passwordHash: string): Promise<boolean>
}

export const passwordHasher: PasswordHasher = {
  async hash(password) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const digest = await derive(password, salt, ROUNDS)
    return `pbkdf2$${ROUNDS}$${encode(salt)}$${encode(digest)}`
  },

  async verify(password, passwordHash) {
    const [kind, roundsText, saltText, digestText] = passwordHash.split("$")
    const rounds = Number(roundsText)
    if (kind !== "pbkdf2" || !Number.isInteger(rounds) || rounds < 1 || !saltText || !digestText) return false
    const actual = await derive(password, decode(saltText), rounds)
    return encode(actual) === digestText
  },
}

async function derive(password: string, salt: Uint8Array, rounds: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"])
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes(salt), iterations: rounds },
    key,
    256,
  )
  return new Uint8Array(bits)
}

function saltBytes(salt: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(salt.byteLength)
  copy.set(salt)
  return copy
}

function encode(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function decode(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}
