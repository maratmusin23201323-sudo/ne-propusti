import { DateTime } from "luxon"
import { flag, int, text, textOrNull, withTx, type AppDb, type SqlRow } from "./db"
import { plural } from "./modes"
import { isValidZone } from "./schedule"
import { defaultMode, getMode, listLessonReminders, type ActiveReminder } from "./store"
import { lessonDetails, lessonLine, type BellTime } from "./timetable-parse"

/** Lesson reminders fire this many minutes before the lesson starts. */
export const LESSON_LEAD_MINUTES = 5
/** Used when a lesson has no end time: nagging stops this long after the start. */
export const DEFAULT_LESSON_MINUTES = 45
const MAX_LESSONS = 100

export type LessonWrite = {
  id?: string
  weekday: number
  number: number
  start: string | null
  end: string | null
  subject: string
  room: string | null
  teacher: string | null
}

export type LessonDto = Required<Omit<LessonWrite, "id">> & {
  id: string
  /** Times after filling gaps from the bell schedule. */
  effectiveStart: string | null
  effectiveEnd: string | null
  reminderId: string | null
  occurrenceKey: string | null
  /** True from 5 minutes before the start until the end, while not done or snoozed. */
  ringing: boolean
  snoozeUntil: string | null
}

export type TimetableSettings = {
  enabled: boolean
  modeId: string | null
  pauseUntil: string | null
  bells: BellTime[]
  timezone: string
}

export type TimetableDto = {
  settings: TimetableSettings
  lessons: LessonDto[]
  serverNow: string
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number)
  return h * 60 + m
}

function timeOf(minutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, minutes))
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`
}

function parseBells(value: string): BellTime[] {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return []
    return normalizeBells(parsed)
  } catch {
    return []
  }
}

export function normalizeBells(input: unknown[]): BellTime[] {
  const out = new Map<number, BellTime>()
  for (const item of input) {
    if (!item || typeof item !== "object") continue
    const bell = item as Record<string, unknown>
    const number = Number(bell.number)
    const start = typeof bell.start === "string" ? bell.start : ""
    const end = typeof bell.end === "string" ? bell.end : ""
    if (!Number.isInteger(number) || number < 0 || number > 12) continue
    if (!TIME_RE.test(start)) continue
    out.set(number, { number, start, end: TIME_RE.test(end) && minutesOf(end) > minutesOf(start) ? end : "" })
  }
  return [...out.values()].sort((a, b) => a.number - b.number)
}

export async function getTimetableSettings(db: AppDb, userId: string): Promise<TimetableSettings> {
  const row = await db.prepare(`SELECT * FROM timetable_settings WHERE user_id = ?`).get(userId)
  if (!row) return { enabled: true, modeId: null, pauseUntil: null, bells: [], timezone: "Europe/Moscow" }
  return {
    enabled: flag(row, "enabled"),
    modeId: textOrNull(row, "mode_id"),
    pauseUntil: textOrNull(row, "pause_until"),
    bells: parseBells(text(row, "bells")),
    timezone: text(row, "timezone") || "Europe/Moscow",
  }
}

async function writeSettings(db: AppDb, userId: string, value: TimetableSettings, stamp: string) {
  await db.prepare(
    `INSERT INTO timetable_settings (user_id, enabled, mode_id, pause_until, bells, timezone, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       enabled = excluded.enabled,
       mode_id = excluded.mode_id,
       pause_until = excluded.pause_until,
       bells = excluded.bells,
       timezone = excluded.timezone,
       updated_at = excluded.updated_at`,
  ).run(userId, value.enabled ? 1 : 0, value.modeId, value.pauseUntil, JSON.stringify(value.bells), value.timezone, stamp)
}

export type SettingsPatch = Partial<{
  enabled: boolean
  modeId: string | null
  pauseUntil: string | null
  bells: unknown[]
  timezone: string
}>

export async function updateTimetableSettings(
  db: AppDb,
  userId: string,
  patch: SettingsPatch,
  now = new Date(),
): Promise<{ ok: true; timetable: TimetableDto } | { ok: false; error: string }> {
  const current = await getTimetableSettings(db, userId)
  const next: TimetableSettings = { ...current }
  if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled)
  if (patch.modeId !== undefined) {
    if (patch.modeId && !(await getMode(db, userId, patch.modeId))) return { ok: false, error: "Режим не найден" }
    next.modeId = patch.modeId || null
  }
  if (patch.pauseUntil !== undefined) {
    if (patch.pauseUntil && !/^\d{4}-\d{2}-\d{2}$/.test(patch.pauseUntil)) return { ok: false, error: "Выберите дату" }
    if (patch.pauseUntil && !DateTime.fromISO(patch.pauseUntil).isValid) return { ok: false, error: "Такой даты нет" }
    next.pauseUntil = patch.pauseUntil || null
  }
  if (patch.bells !== undefined) next.bells = normalizeBells(patch.bells)
  if (patch.timezone !== undefined) {
    if (!patch.timezone || !isValidZone(patch.timezone)) return { ok: false, error: "Неизвестный часовой пояс" }
    next.timezone = patch.timezone
  }
  await writeSettings(db, userId, next, now.toISOString())
  await syncLessonReminders(db, userId, now)
  return { ok: true, timetable: await getTimetable(db, userId, now) }
}

function mapLesson(row: SqlRow): Required<LessonWrite> {
  return {
    id: text(row, "id"),
    weekday: int(row, "weekday"),
    number: int(row, "lesson_number"),
    start: textOrNull(row, "start_time"),
    end: textOrNull(row, "end_time"),
    subject: text(row, "subject"),
    room: textOrNull(row, "room"),
    teacher: textOrNull(row, "teacher"),
  }
}

async function loadLessons(db: AppDb, userId: string) {
  const rows = await db
    .prepare(
      `SELECT * FROM timetable_lessons WHERE user_id = ?
       ORDER BY weekday ASC, lesson_number ASC, COALESCE(start_time, '99:99') ASC, created_at ASC`,
    )
    .all(userId)
  return rows.map(mapLesson)
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : ""
}

export function normalizeLessons(
  input: unknown,
): { ok: true; value: LessonWrite[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "Нет списка уроков" }
  if (input.length > MAX_LESSONS) return { ok: false, error: `Не больше ${MAX_LESSONS} уроков` }
  const out: LessonWrite[] = []
  for (const item of input) {
    if (!item || typeof item !== "object") return { ok: false, error: "Проверьте уроки" }
    const raw = item as Record<string, unknown>
    const weekday = Number(raw.weekday)
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) return { ok: false, error: "Выберите день недели" }
    const number = Number(raw.number)
    if (!Number.isInteger(number) || number < 0 || number > 12) return { ok: false, error: "Номер урока от 0 до 12" }
    const subject = cleanText(raw.subject, 80)
    if (!subject) return { ok: false, error: `Впишите предмет для ${number}-го урока` }
    const start = cleanText(raw.start, 5) || null
    const end = cleanText(raw.end, 5) || null
    if (start && !TIME_RE.test(start)) return { ok: false, error: `Неверное время начала: ${subject}` }
    if (end && !TIME_RE.test(end)) return { ok: false, error: `Неверное время конца: ${subject}` }
    if (start && end && minutesOf(end) <= minutesOf(start)) {
      return { ok: false, error: `Урок «${subject}» кончается раньше, чем начинается` }
    }
    out.push({
      id: typeof raw.id === "string" && raw.id ? raw.id : undefined,
      weekday,
      number,
      start,
      end,
      subject,
      room: cleanText(raw.room, 30) || null,
      teacher: cleanText(raw.teacher, 60) || null,
    })
  }
  return { ok: true, value: out }
}

/** Replaces the whole timetable with the confirmed list. Unchanged lessons keep their reminder state. */
export async function saveTimetable(
  db: AppDb,
  userId: string,
  input: { lessons: unknown; timezone?: string },
  now = new Date(),
): Promise<{ ok: true; timetable: TimetableDto } | { ok: false; error: string }> {
  const checked = normalizeLessons(input.lessons)
  if (!checked.ok) return checked
  const stamp = now.toISOString()
  const settings = await getTimetableSettings(db, userId)
  if (input.timezone && isValidZone(input.timezone)) settings.timezone = input.timezone
  const existing = new Map((await loadLessons(db, userId)).map((lesson) => [lesson.id, lesson]))
  await withTx(db, async () => {
    await writeSettings(db, userId, settings, stamp)
    const keep = new Set<string>()
    for (const lesson of checked.value) {
      const id = lesson.id && existing.has(lesson.id) && !keep.has(lesson.id) ? lesson.id : crypto.randomUUID()
      keep.add(id)
      if (existing.has(id)) {
        await db.prepare(
          `UPDATE timetable_lessons SET weekday = ?, lesson_number = ?, start_time = ?, end_time = ?,
             subject = ?, room = ?, teacher = ?, updated_at = ?
           WHERE id = ? AND user_id = ?`,
        ).run(lesson.weekday, lesson.number, lesson.start, lesson.end, lesson.subject, lesson.room, lesson.teacher, stamp, id, userId)
      } else {
        await db.prepare(
          `INSERT INTO timetable_lessons (id, user_id, weekday, lesson_number, start_time, end_time, subject, room, teacher, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, userId, lesson.weekday, lesson.number, lesson.start, lesson.end, lesson.subject, lesson.room, lesson.teacher, stamp, stamp)
      }
    }
    for (const id of existing.keys()) {
      if (!keep.has(id)) await db.prepare(`DELETE FROM timetable_lessons WHERE id = ? AND user_id = ?`).run(id, userId)
    }
  })
  await syncLessonReminders(db, userId, now)
  return { ok: true, timetable: await getTimetable(db, userId, now) }
}

export function effectiveTimes(
  lesson: { number: number; start: string | null; end: string | null },
  bells: BellTime[],
): { start: string | null; end: string | null } {
  const bell = bells.find((item) => item.number === lesson.number)
  const start = lesson.start ?? bell?.start ?? null
  let end = lesson.end
  if (!end && bell?.end && start === bell.start) end = bell.end
  return { start, end: end ?? null }
}

/** When the reminder fires and how long it may nag, for a lesson starting at `start`. */
export function lessonPlan(start: string, end: string | null): { localTime: string; activeMinutes: number } {
  const startMin = minutesOf(start)
  const fireMin = Math.max(0, startMin - LESSON_LEAD_MINUTES)
  const endMin = end ? minutesOf(end) : startMin + DEFAULT_LESSON_MINUTES
  const activeMinutes = Math.max(1, (endMin > startMin ? endMin : startMin + DEFAULT_LESSON_MINUTES) - fireMin)
  return { localTime: timeOf(fireMin), activeMinutes }
}

/** The first date (yyyy-MM-dd) on that weekday whose fire time is still ahead. */
export function nextLessonDate(weekday: number, localTime: string, timezone: string, now: Date): string {
  const local = DateTime.fromJSDate(now).setZone(timezone)
  const [hour, minute] = localTime.split(":").map(Number)
  for (let offset = 0; offset <= 7; offset++) {
    const day = local.plus({ days: offset }).set({ hour, minute, second: 0, millisecond: 0 })
    if (day.weekday === weekday && day > local) return day.toFormat("yyyy-MM-dd")
  }
  return local.plus({ days: 7 }).toFormat("yyyy-MM-dd")
}

/** Makes the weekly reminders match the lessons. Idempotent: running it twice changes nothing. */
export async function syncLessonReminders(db: AppDb, userId: string, now = new Date()) {
  const settings = await getTimetableSettings(db, userId)
  const mode = (settings.modeId && (await getMode(db, userId, settings.modeId))) || (await defaultMode(db, userId))
  const lessons = await loadLessons(db, userId)
  const rows = await db
    .prepare(`SELECT id, lesson_id, local_date, local_time, timezone, repeat_rule FROM reminders WHERE user_id = ? AND lesson_id IS NOT NULL`)
    .all(userId)
  const byLesson = new Map<string, SqlRow>()
  for (const row of rows) byLesson.set(text(row, "lesson_id"), row)
  const stamp = now.toISOString()
  const wanted = new Set<string>()

  await withTx(db, async () => {
    for (const lesson of lessons) {
      const times = effectiveTimes(lesson, settings.bells)
      if (!times.start) continue
      wanted.add(lesson.id)
      const plan = lessonPlan(times.start, times.end)
      const note = lessonDetails(lesson) || null
      const existing = byLesson.get(lesson.id)
      if (existing) {
        const date = DateTime.fromISO(text(existing, "local_date"), { zone: text(existing, "timezone") })
        const sameSchedule =
          date.isValid &&
          date.weekday === lesson.weekday &&
          text(existing, "local_time") === plan.localTime &&
          text(existing, "timezone") === settings.timezone &&
          text(existing, "repeat_rule") === "weekly"
        if (sameSchedule) {
          await db.prepare(
            `UPDATE reminders SET title = ?, note = ?, mode_id = ?, active_minutes = ?, status = 'active'
             WHERE id = ? AND (title IS NOT ? OR note IS NOT ? OR mode_id IS NOT ? OR active_minutes IS NOT ? OR status IS NOT 'active')`,
          ).run(lesson.subject, note, mode.id, plan.activeMinutes, text(existing, "id"), lesson.subject, note, mode.id, plan.activeMinutes)
          continue
        }
        const id = text(existing, "id")
        await db.prepare(`DELETE FROM notification_log WHERE reminder_id = ?`).run(id)
        await db.prepare(
          `UPDATE reminders SET title = ?, note = ?, mode_id = ?, local_date = ?, local_time = ?, timezone = ?,
             repeat_rule = 'weekly', repeat_days = '[]', status = 'active', snooze_until = NULL,
             completed_occurrence = NULL, completed_at = NULL, last_nag_at = NULL, active_minutes = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          lesson.subject,
          note,
          mode.id,
          nextLessonDate(lesson.weekday, plan.localTime, settings.timezone, now),
          plan.localTime,
          settings.timezone,
          plan.activeMinutes,
          stamp,
          id,
        )
        continue
      }
      await db.prepare(
        `INSERT INTO reminders (
          id, user_id, mode_id, title, note, local_date, local_time, timezone,
          repeat_rule, repeat_days, status, lesson_id, active_minutes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'weekly', '[]', 'active', ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        userId,
        mode.id,
        lesson.subject,
        note,
        nextLessonDate(lesson.weekday, plan.localTime, settings.timezone, now),
        plan.localTime,
        settings.timezone,
        lesson.id,
        plan.activeMinutes,
        stamp,
        stamp,
      )
    }
    for (const [lessonId, row] of byLesson) {
      if (!wanted.has(lessonId)) await db.prepare(`DELETE FROM reminders WHERE id = ?`).run(text(row, "id"))
    }
  })
}

/** Whether lesson notifications may go out for an occurrence (on/off switch and holiday pause). */
export function lessonAllowed(settings: Pick<TimetableSettings, "enabled" | "pauseUntil">, occurrenceKey: string): boolean {
  if (!settings.enabled) return false
  if (settings.pauseUntil && occurrenceKey.slice(0, 10) <= settings.pauseUntil) return false
  return true
}

/** The window in which a lesson reminder may ring: from its fire time to the lesson end. */
export function lessonWindow(reminder: Pick<ActiveReminder, "occurrenceAt" | "activeMinutes">): { from: number; until: number } | null {
  if (!reminder.occurrenceAt) return null
  const from = Date.parse(reminder.occurrenceAt)
  if (!Number.isFinite(from)) return null
  const minutes = reminder.activeMinutes ?? LESSON_LEAD_MINUTES + DEFAULT_LESSON_MINUTES
  return { from, until: from + minutes * 60 * 1000 }
}

export function isRinging(reminder: ActiveReminder, settings: Pick<TimetableSettings, "enabled" | "pauseUntil">, nowMs: number): boolean {
  if (reminder.status !== "active" || !reminder.occurrenceKey) return false
  if (reminder.snoozeUntil && Date.parse(reminder.snoozeUntil) > nowMs) return false
  const window = lessonWindow(reminder)
  if (!window || nowMs < window.from || nowMs >= window.until) return false
  return lessonAllowed(settings, reminder.occurrenceKey)
}

/** Push text: «Через 5 минут: Алгебра, кабинет 214, ведёт Иванова М. П.» */
export function lessonPushBody(reminder: Pick<ActiveReminder, "title" | "note">, occMs: number, nowMs: number): string {
  const line = lessonLine({ subject: reminder.title, room: null, teacher: null }) + (reminder.note ? `, ${reminder.note}` : "")
  const startMs = occMs + LESSON_LEAD_MINUTES * 60 * 1000
  const minutes = Math.ceil((startMs - nowMs) / 60000)
  if (minutes > 0) return `Через ${minutes} ${plural(minutes, "минуту", "минуты", "минут")}: ${line}`.slice(0, 180)
  return `Урок уже идёт: ${line}`.slice(0, 180)
}

export async function getTimetable(db: AppDb, userId: string, now = new Date()): Promise<TimetableDto> {
  const settings = await getTimetableSettings(db, userId)
  const lessons = await loadLessons(db, userId)
  const reminders = new Map((await listLessonReminders(db, userId, now)).map((item) => [item.lessonId, item]))
  const nowMs = now.getTime()
  return {
    settings,
    serverNow: now.toISOString(),
    lessons: lessons.map((lesson) => {
      const times = effectiveTimes(lesson, settings.bells)
      const reminder = reminders.get(lesson.id)
      return {
        ...lesson,
        effectiveStart: times.start,
        effectiveEnd: times.end,
        reminderId: reminder?.id ?? null,
        occurrenceKey: reminder?.occurrenceKey ?? null,
        ringing: reminder ? isRinging(reminder, settings, nowMs) : false,
        snoozeUntil: reminder?.snoozeUntil ?? null,
      }
    }),
  }
}
