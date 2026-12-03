import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"
import { int, text, textOrNull, type AppDb, type SqlRow } from "./db"

const scryptAsync = promisify(scrypt)
const SESSION_MS = 400 * 24 * 60 * 60 * 1000
const MAX_ATTEMPTS = 5
const LOCK_MS = 5 * 60 * 1000
export const SESSION_COOKIE = "np_session"

export function isPinShape(pin: string): boolean {
  return /^\d{4,6}$/.test(pin)
}

export async function hashSecret(secret: string, salt?: string): Promise<{ salt: string; hash: string }> {
  const realSalt = salt || randomBytes(16).toString("base64url")
  const derived = (await scryptAsync(secret, realSalt, 32)) as Buffer
  return { salt: realSalt, hash: derived.toString("base64url") }
}

export async function secretMatches(secret: string, salt: string, expectedHash: string): Promise<boolean> {
  const derived = (await scryptAsync(secret, salt, 32)) as Buffer
  const expected = Buffer.from(expectedHash, "base64url")
  if (derived.length !== expected.length) return false
  return timingSafeEqual(derived, expected)
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("base64url")
}

export async function pinStatus(db: AppDb, userId: string, now = new Date()): Promise<{
  pinSet: boolean
  lockedForSeconds: number
}> {
  const row = await db.prepare(`SELECT locked_until FROM pin WHERE user_id = ?`).get(userId)
  if (!row) return { pinSet: false, lockedForSeconds: 0 }
  const lockedUntil = textOrNull(row, "locked_until")
  const remaining = lockedUntil ? Math.ceil((Date.parse(lockedUntil) - now.getTime()) / 1000) : 0
  return { pinSet: true, lockedForSeconds: Math.max(0, remaining) }
}

export async function setPin(
  db: AppDb,
  userId: string,
  pin: string,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isPinShape(pin)) return { ok: false, error: "Код — это 4, 5 или 6 цифр" }
  if ((await pinStatus(db, userId, now)).pinSet) return { ok: false, error: "Код уже задан" }
  const hashed = await hashSecret(pin)
  const stamp = now.toISOString()
  await db.prepare(
    `INSERT INTO pin (user_id, pin_hash, pin_salt, failed_attempts, locked_until, created_at, updated_at)
     VALUES (?, ?, ?, 0, NULL, ?, ?)`,
  ).run(userId, hashed.hash, hashed.salt, stamp, stamp)
  return { ok: true }
}

export async function changePin(
  db: AppDb,
  userId: string,
  pin: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(await pinStatus(db, userId)).pinSet) return { ok: false, error: "Сначала задайте код" }
  if (!isPinShape(pin)) return { ok: false, error: "Код — это 4, 5 или 6 цифр" }
  const hashed = await hashSecret(pin)
  await db.prepare(`UPDATE pin SET pin_hash = ?, pin_salt = ?, failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE user_id = ?`).run(
    hashed.hash,
    hashed.salt,
    new Date().toISOString(),
    userId,
  )
  return { ok: true }
}

export type UnlockResult =
  | { ok: true; token: string }
  | { ok: false; error: string; status: number; retryAfter: number }

export async function unlockPin(db: AppDb, userId: string, pin: string, now = new Date()): Promise<UnlockResult> {
  const row = await db.prepare(`SELECT pin_hash, pin_salt, failed_attempts, locked_until FROM pin WHERE user_id = ?`).get(userId) as
    | SqlRow
    | undefined
  if (!row) return { ok: false, error: "Сначала задайте код", status: 400, retryAfter: 0 }
  const lockedUntil = textOrNull(row, "locked_until")
  if (lockedUntil && Date.parse(lockedUntil) > now.getTime()) {
    const retryAfter = Math.ceil((Date.parse(lockedUntil) - now.getTime()) / 1000)
    return { ok: false, error: waitMessage(retryAfter), status: 429, retryAfter }
  }
  const matches = isPinShape(pin) && (await secretMatches(pin, text(row, "pin_salt"), text(row, "pin_hash")))
  if (!matches) {
    const attempts = int(row, "failed_attempts") + 1
    const stamp = now.toISOString()
    if (attempts >= MAX_ATTEMPTS) {
      const until = new Date(now.getTime() + LOCK_MS).toISOString()
      await db.prepare(`UPDATE pin SET failed_attempts = 0, locked_until = ?, updated_at = ? WHERE user_id = ?`).run(until, stamp, userId)
      return { ok: false, error: waitMessage(LOCK_MS / 1000), status: 429, retryAfter: LOCK_MS / 1000 }
    }
    await db.prepare(`UPDATE pin SET failed_attempts = ?, locked_until = NULL, updated_at = ? WHERE user_id = ?`).run(attempts, stamp, userId)
    return { ok: false, error: "Неверный код", status: 401, retryAfter: 0 }
  }
  await db.prepare(`UPDATE pin SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE user_id = ?`).run(now.toISOString(), userId)
  const token = randomBytes(32).toString("base64url")
  const expires = new Date(now.getTime() + SESSION_MS).toISOString()
  await db.prepare(`INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`).run(
    crypto.randomUUID(),
    userId,
    tokenHash(token),
    expires,
    now.toISOString(),
  )
  return { ok: true, token }
}

export async function sessionUser(db: AppDb, token: string | null, now = new Date()): Promise<string | null> {
  if (!token) return null
  const row = await db.prepare(`SELECT user_id, expires_at FROM sessions WHERE token_hash = ?`).get(tokenHash(token))
  if (!row) return null
  if (Date.parse(text(row, "expires_at")) <= now.getTime()) return null
  return text(row, "user_id")
}

function waitMessage(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60))
  const word = minutes === 1 ? "минуту" : minutes < 5 ? "минуты" : "минут"
  return `Слишком много попыток. Подождите ${minutes} ${word}.`
}
