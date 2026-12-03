import fs from "node:fs"
import path from "node:path"
import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import { createClient, type Client, type InValue, type Transaction } from "@libsql/client"

export type SqlValue = SQLInputValue
export type SqlRow = Record<string, SqlValue | bigint | null | undefined>

export interface Statement {
  get(...args: SqlValue[]): Promise<SqlRow | undefined>
  all(...args: SqlValue[]): Promise<SqlRow[]>
  run(...args: SqlValue[]): Promise<{ changes: number }>
}

export interface AppDb {
  exec(sql: string): Promise<void>
  prepare(sql: string): Statement
  transaction<T>(fn: () => Promise<T>): Promise<T>
}

const SCHEMA = `
    CREATE TABLE IF NOT EXISTS modes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      preset_key TEXT,
      nag_interval_minutes INTEGER NOT NULL,
      advance_minutes TEXT NOT NULL,
      auto_speak INTEGER NOT NULL DEFAULT 0,
      is_default INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      mode_id TEXT NOT NULL,
      title TEXT NOT NULL,
      note TEXT,
      local_date TEXT NOT NULL,
      local_time TEXT NOT NULL,
      timezone TEXT NOT NULL,
      repeat_rule TEXT NOT NULL,
      repeat_days TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active',
      snooze_until TEXT,
      completed_occurrence TEXT,
      completed_at TEXT,
      last_nag_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (mode_id) REFERENCES modes(id)
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      expiration_time INTEGER,
      user_agent TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_log (
      id TEXT PRIMARY KEY,
      reminder_id TEXT NOT NULL,
      occurrence_key TEXT NOT NULL,
      kind TEXT NOT NULL,
      advance_minutes INTEGER,
      slot TEXT,
      sent_at TEXT NOT NULL,
      FOREIGN KEY (reminder_id) REFERENCES reminders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pin (
      user_id TEXT PRIMARY KEY,
      pin_hash TEXT NOT NULL,
      pin_salt TEXT NOT NULL,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timetable_lessons (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      weekday INTEGER NOT NULL,
      lesson_number INTEGER NOT NULL,
      start_time TEXT,
      end_time TEXT,
      subject TEXT NOT NULL,
      room TEXT,
      teacher TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS timetable_settings (
      user_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      mode_id TEXT,
      pause_until TEXT,
      bells TEXT NOT NULL DEFAULT '[]',
      timezone TEXT NOT NULL DEFAULT 'Europe/Moscow',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS reminders_user ON reminders(user_id, status);
    CREATE INDEX IF NOT EXISTS timetable_lessons_user ON timetable_lessons(user_id, weekday, lesson_number);
    CREATE INDEX IF NOT EXISTS modes_user ON modes(user_id, sort_order);
`

let singleton: Promise<AppDb> | null = null

export function databasePath(): string {
  return process.env.DATABASE_PATH || path.join(process.cwd(), "data", "app.db")
}

export function usesTurso(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN)
}

/**
 * One person uses the app today. Every row still carries user_id so a later
 * login can scope data without a schema change.
 */
export function currentUserId(): string {
  return process.env.DEFAULT_USER_ID?.trim() || "local"
}

export function getDb(): Promise<AppDb> {
  if (!singleton) singleton = openDatabase(usesTurso() ? "turso" : databasePath())
  return singleton
}

export async function openDatabase(file: string): Promise<AppDb> {
  const db = file === "turso" ? await openTurso() : openSqlite(file)
  await migrate(db)
  return db
}

async function migrate(db: AppDb) {
  await db.exec(SCHEMA)
  await addColumn(db, "ALTER TABLE notification_log ADD COLUMN slot TEXT")
  // Timetable lessons drive ordinary weekly reminders that stop nagging when the lesson ends.
  await addColumn(db, "ALTER TABLE reminders ADD COLUMN lesson_id TEXT")
  await addColumn(db, "ALTER TABLE reminders ADD COLUMN active_minutes INTEGER")
  // Optional in-app siren per mode. Existing modes stay quiet, except the built-in «Настойчивый».
  if (await addColumn(db, "ALTER TABLE modes ADD COLUMN siren INTEGER NOT NULL DEFAULT 0")) {
    await db.exec("UPDATE modes SET siren = 1 WHERE preset_key = 'persistent'")
  }
  await db.exec("CREATE INDEX IF NOT EXISTS reminders_lesson ON reminders(lesson_id)")
  await db.exec(`
    DELETE FROM notification_log
    WHERE kind = 'due' AND rowid NOT IN (
      SELECT MIN(rowid) FROM notification_log WHERE kind = 'due' GROUP BY reminder_id, occurrence_key
    );
    DELETE FROM notification_log
    WHERE kind IN ('advance', 'advance_skipped') AND rowid NOT IN (
      SELECT MIN(rowid) FROM notification_log WHERE kind IN ('advance', 'advance_skipped')
      GROUP BY reminder_id, occurrence_key, advance_minutes
    );
    CREATE UNIQUE INDEX IF NOT EXISTS notification_log_advance
      ON notification_log (reminder_id, occurrence_key, advance_minutes)
      WHERE kind IN ('advance', 'advance_skipped');
    CREATE UNIQUE INDEX IF NOT EXISTS notification_log_due
      ON notification_log (reminder_id, occurrence_key)
      WHERE kind = 'due';
    CREATE UNIQUE INDEX IF NOT EXISTS notification_log_nag
      ON notification_log (reminder_id, occurrence_key, slot)
      WHERE kind = 'nag' AND slot IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS notification_log_snooze
      ON notification_log (reminder_id, occurrence_key, slot)
      WHERE kind = 'snooze' AND slot IS NOT NULL;
  `)
}

/** Runs an ADD COLUMN once. Returns true only when the column was just created. */
async function addColumn(db: AppDb, sql: string): Promise<boolean> {
  try {
    await db.exec(sql)
    return true
  } catch {
    return false /* column already exists */
  }
}

function withLock(run: <T>(fn: () => Promise<T>) => Promise<T>, raw: RawDb | (() => RawDb)): AppDb {
  const current = () => (typeof raw === "function" ? raw() : raw)
  return {
    exec: (sql) => run(() => current().exec(sql)),
    prepare(sql) {
      return {
        get: (...args) => run(() => current().get(sql, args)),
        all: (...args) => run(() => current().all(sql, args)),
        run: (...args) => run(() => current().run(sql, args)),
      }
    },
    transaction(fn) {
      return run(async () => {
        await current().exec("BEGIN IMMEDIATE")
        try {
          const value = await fn()
          await current().exec("COMMIT")
          return value
        } catch (error) {
          try {
            await current().exec("ROLLBACK")
          } catch {
            /* already closed */
          }
          throw error
        }
      })
    },
  }
}

interface RawDb {
  exec(sql: string): Promise<void>
  get(sql: string, args: SqlValue[]): Promise<SqlRow | undefined>
  all(sql: string, args: SqlValue[]): Promise<SqlRow[]>
  run(sql: string, args: SqlValue[]): Promise<{ changes: number }>
}

function createLock() {
  let depth = 0
  let tail: Promise<void> = Promise.resolve()
  return function run<T>(fn: () => Promise<T>): Promise<T> {
    if (depth > 0) return fn()
    const job = tail.then(async () => {
      depth += 1
      try {
        return await fn()
      } finally {
        depth -= 1
      }
    })
    tail = job.then(
      () => undefined,
      () => undefined,
    )
    return job
  }
}

function openSqlite(file: string): AppDb {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true })
  const raw = new DatabaseSync(file)
  if (file !== ":memory:") raw.exec("PRAGMA journal_mode = WAL;")
  raw.exec("PRAGMA foreign_keys = ON;")
  const driver: RawDb = {
    async exec(sql) {
      raw.exec(sql)
    },
    async get(sql, args) {
      return raw.prepare(sql).get(...args) as SqlRow | undefined
    },
    async all(sql, args) {
      return raw.prepare(sql).all(...args) as SqlRow[]
    },
    async run(sql, args) {
      const result = raw.prepare(sql).run(...args)
      return { changes: Number(result.changes) }
    },
  }
  return withLock(createLock(), driver)
}

async function openTurso(): Promise<AppDb> {
  const client = createClient({
    url: process.env.TURSO_DATABASE_URL || "",
    authToken: process.env.TURSO_AUTH_TOKEN || "",
  })
  let active: RawDb | null = null
  const base = libsqlRaw(client)
  const lock = createLock()
  const db = withLock(lock, () => active ?? base)
  db.transaction = (fn) =>
    lock(async () => {
      const tx = await client.transaction("write")
      active = libsqlRaw(tx)
      try {
        const value = await fn()
        await tx.commit()
        return value
      } catch (error) {
        try {
          await tx.rollback()
        } catch {
          /* already closed */
        }
        throw error
      } finally {
        active = null
        tx.close()
      }
    })
  return db
}

function rowObject(columns: string[], row: { [key: string]: InValue | undefined }): SqlRow {
  const out: SqlRow = {}
  for (const column of columns) {
    const value = row[column]
    out[column] = value instanceof ArrayBuffer ? null : (value as SqlRow[string])
  }
  return out
}

function libsqlRaw(client: Pick<Client, "execute"> | Transaction): RawDb {
  return {
    async exec(sql) {
      const statements = sql
        .split(";")
        .map((part) => part.trim())
        .filter(Boolean)
      for (const statement of statements) await client.execute(statement)
    },
    async get(sql, args) {
      const result = await client.execute({ sql, args: args as InValue[] })
      const row = result.rows[0]
      return row ? rowObject(result.columns, row) : undefined
    },
    async all(sql, args) {
      const result = await client.execute({ sql, args: args as InValue[] })
      return result.rows.map((row) => rowObject(result.columns, row))
    },
    async run(sql, args) {
      const result = await client.execute({ sql, args: args as InValue[] })
      return { changes: Number(result.rowsAffected) }
    },
  }
}

export async function withTx<T>(db: AppDb, fn: () => Promise<T>): Promise<T> {
  return db.transaction(fn)
}

export function text(row: SqlRow, key: string): string {
  const value = row[key]
  if (value == null) return ""
  return typeof value === "bigint" ? value.toString() : String(value)
}

export function textOrNull(row: SqlRow, key: string): string | null {
  const value = row[key]
  if (value == null || value === "") return null
  return typeof value === "bigint" ? value.toString() : String(value)
}

export function int(row: SqlRow, key: string): number {
  return Number(row[key] ?? 0)
}

export function flag(row: SqlRow, key: string): boolean {
  return Number(row[key] ?? 0) === 1
}
