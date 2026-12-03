import { DateTime } from "luxon"
import { currentUserId, flag, int, text, textOrNull, withTx, type AppDb, type SqlRow } from "./db"
import { whenLabel } from "./format"
import { PRESETS, validateModeWrite } from "./modes"
import { currentOpen, firstOccurrence, isValidZone, type ScheduleInput } from "./schedule"
import type { ModeDto, ModeWrite, ReminderDto, ReminderStatus, ReminderWrite, RepeatRule } from "./types"

const SNOOZE_MINUTES = new Set([5, 10, 15, 30, 60, 180])

type ModeRow = ModeDto & { userId: string; sortOrder: number }

function parseJsonNumbers(value: string, allow: (n: number) => boolean): number[] {
  try {
    const parsed = JSON.parse(value) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item): item is number => typeof item === "number" && allow(item))
  } catch {
    return []
  }
}

function mapMode(row: SqlRow): ModeRow {
  return {
    id: text(row, "id"),
    userId: text(row, "user_id"),
    name: text(row, "name"),
    presetKey: (textOrNull(row, "preset_key") as ModeDto["presetKey"]) ?? null,
    nagIntervalMinutes: int(row, "nag_interval_minutes"),
    advanceMinutes: parseJsonNumbers(text(row, "advance_minutes"), (n) => n === 15 || n === 60 || n === 1440),
    autoSpeak: flag(row, "auto_speak"),
    siren: flag(row, "siren"),
    isDefault: flag(row, "is_default"),
    sortOrder: int(row, "sort_order"),
  }
}

function toModeDto(mode: ModeRow): ModeDto {
  return {
    id: mode.id,
    name: mode.name,
    presetKey: mode.presetKey,
    nagIntervalMinutes: mode.nagIntervalMinutes,
    advanceMinutes: mode.advanceMinutes,
    autoSpeak: mode.autoSpeak,
    siren: mode.siren,
    isDefault: mode.isDefault,
  }
}

export async function listModes(db: AppDb, userId: string): Promise<ModeDto[]> {
  await ensureModes(db, userId)
  const rows = await db
    .prepare(
      `SELECT * FROM modes WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(userId)
  return rows.map((row) => toModeDto(mapMode(row)))
}

export async function ensureModes(db: AppDb, userId: string): Promise<void> {
  const count = await db.prepare(`SELECT COUNT(*) AS n FROM modes WHERE user_id = ?`).get(userId)
  if (Number(count?.n ?? 0) > 0) return
  const now = new Date().toISOString()
  const insert = await db.prepare(
    `INSERT INTO modes (
      id, user_id, name, preset_key, nag_interval_minutes, advance_minutes,
      auto_speak, siren, is_default, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const preset of PRESETS) {
    await insert.run(
      crypto.randomUUID(),
      userId,
      preset.name,
      preset.key,
      preset.nagIntervalMinutes,
      JSON.stringify(preset.advanceMinutes),
      preset.autoSpeak ? 1 : 0,
      preset.siren ? 1 : 0,
      preset.isDefault ? 1 : 0,
      preset.sortOrder,
      now,
      now,
    )
  }
}

export async function getMode(db: AppDb, userId: string, id: string): Promise<ModeDto | null> {
  const row = await db.prepare(`SELECT * FROM modes WHERE id = ? AND user_id = ?`).get(id, userId)
  return row ? toModeDto(mapMode(row)) : null
}

export async function defaultMode(db: AppDb, userId: string): Promise<ModeDto> {
  await ensureModes(db, userId)
  const row = await db
    .prepare(`SELECT * FROM modes WHERE user_id = ? AND is_default = 1 ORDER BY sort_order LIMIT 1`)
    .get(userId)
  if (row) return toModeDto(mapMode(row))
  const fallback = await db.prepare(`SELECT * FROM modes WHERE user_id = ? ORDER BY sort_order LIMIT 1`).get(userId)
  if (!fallback) throw new Error("Нет режимов")
  return toModeDto(mapMode(fallback))
}

export async function setDefaultMode(db: AppDb, userId: string, id: string): Promise<ModeDto | null> {
  return await withTx(db, async () => {
    const mode = await getMode(db, userId, id)
    if (!mode) return null
    const now = new Date().toISOString()
    await db.prepare(`UPDATE modes SET is_default = 0, updated_at = ? WHERE user_id = ?`).run(now, userId)
    await db.prepare(`UPDATE modes SET is_default = 1, updated_at = ? WHERE id = ? AND user_id = ?`).run(now, id, userId)
    return await getMode(db, userId, id)
  })
}

export async function createMode(
  db: AppDb,
  userId: string,
  input: ModeWrite,
): Promise<{ ok: true; mode: ModeDto } | { ok: false; error: string }> {
  await ensureModes(db, userId)
  const names = (await listModes(db, userId)).map((mode) => ({ id: mode.id, name: mode.name }))
  const checked = validateModeWrite(input, names)
  if (!checked.ok) return checked
  const now = new Date().toISOString()
  const id = crypto.randomUUID()
  const sortRow = await db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS n FROM modes WHERE user_id = ?`).get(userId)
  await withTx(db, async () => {
    if (checked.value.makeDefault) {
      await db.prepare(`UPDATE modes SET is_default = 0 WHERE user_id = ?`).run(userId)
    }
    await db.prepare(
      `INSERT INTO modes (
        id, user_id, name, preset_key, nag_interval_minutes, advance_minutes,
        auto_speak, siren, is_default, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      userId,
      checked.value.name,
      checked.value.nagIntervalMinutes,
      JSON.stringify(checked.value.advanceMinutes),
      checked.value.autoSpeak ? 1 : 0,
      checked.value.siren ? 1 : 0,
      checked.value.makeDefault ? 1 : 0,
      Number(sortRow?.n ?? 0) + 1,
      now,
      now,
    )
  })
  const mode = await getMode(db, userId, id)
  if (!mode) return { ok: false, error: "Не удалось сохранить режим" }
  return { ok: true, mode }
}

export async function updateMode(
  db: AppDb,
  userId: string,
  id: string,
  input: ModeWrite,
): Promise<{ ok: true; mode: ModeDto } | { ok: false; error: string; status: number }> {
  const current = await getMode(db, userId, id)
  if (!current) return { ok: false, error: "Режим не найден", status: 404 }
  const names = (await listModes(db, userId)).map((mode) => ({ id: mode.id, name: mode.name }))
  const checked = validateModeWrite(input, names, id)
  if (!checked.ok) return { ...checked, status: 400 }
  const now = new Date().toISOString()
  await withTx(db, async () => {
    if (checked.value.makeDefault) {
      await db.prepare(`UPDATE modes SET is_default = 0, updated_at = ? WHERE user_id = ?`).run(now, userId)
    }
    await db.prepare(
      `UPDATE modes
       SET name = ?, nag_interval_minutes = ?, advance_minutes = ?, auto_speak = ?, siren = ?,
           is_default = CASE WHEN ? = 1 THEN 1 ELSE is_default END,
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
    ).run(
      checked.value.name,
      checked.value.nagIntervalMinutes,
      JSON.stringify(checked.value.advanceMinutes),
      checked.value.autoSpeak ? 1 : 0,
      checked.value.siren ? 1 : 0,
      checked.value.makeDefault ? 1 : 0,
      now,
      id,
      userId,
    )
  })
  const mode = await getMode(db, userId, id)
  if (!mode) return { ok: false, error: "Режим не найден", status: 404 }
  return { ok: true, mode }
}

export async function deleteMode(
  db: AppDb,
  userId: string,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const mode = await getMode(db, userId, id)
  if (!mode) return { ok: false, error: "Режим не найден", status: 404 }
  if (mode.presetKey) {
    return { ok: false, error: "Этот режим можно изменить, но не удалить", status: 400 }
  }
  if (mode.isDefault) {
    return { ok: false, error: "Сначала выберите другой режим по умолчанию", status: 400 }
  }
  const timetable = await db
    .prepare(`SELECT 1 AS ok FROM timetable_settings WHERE user_id = ? AND mode_id = ?`)
    .get(userId, id)
  if (timetable) {
    return { ok: false, error: "Этот режим выбран для расписания. Сначала выберите там другой.", status: 400 }
  }
  const used = await db.prepare(`SELECT COUNT(*) AS n FROM reminders WHERE mode_id = ? AND user_id = ?`).get(id, userId)
  if (Number(used?.n ?? 0) > 0) {
    return {
      ok: false,
      error: "Этот режим выбран в напоминаниях. Сначала поставьте им другой.",
      status: 400,
    }
  }
  await db.prepare(`DELETE FROM modes WHERE id = ? AND user_id = ?`).run(id, userId)
  return { ok: true }
}

type Joined = {
  reminder: SqlRow
  mode: ModeDto
}

type JoinScope = "user" | "lessons" | "all"

async function loadJoined(db: AppDb, userId: string, id?: string, scope: JoinScope = "user"): Promise<Joined[]> {
  const where = scope === "user" ? "AND r.lesson_id IS NULL" : scope === "lessons" ? "AND r.lesson_id IS NOT NULL" : ""
  const sql = id
    ? `SELECT r.*, m.name AS mode_name, m.preset_key, m.nag_interval_minutes, m.advance_minutes AS mode_advances,
              m.auto_speak, m.siren, m.is_default
       FROM reminders r JOIN modes m ON m.id = r.mode_id
       WHERE r.user_id = ? AND r.id = ?`
    : `SELECT r.*, m.name AS mode_name, m.preset_key, m.nag_interval_minutes, m.advance_minutes AS mode_advances,
              m.auto_speak, m.siren, m.is_default
       FROM reminders r JOIN modes m ON m.id = r.mode_id
       WHERE r.user_id = ? ${where}
       ORDER BY r.created_at DESC`
  const rows = (id
    ? await db.prepare(sql).all(userId, id)
    : await db.prepare(sql).all(userId))
  return rows.map((row) => ({
    reminder: row,
    mode: {
      id: text(row, "mode_id"),
      name: text(row, "mode_name"),
      presetKey: (textOrNull(row, "preset_key") as ModeDto["presetKey"]) ?? null,
      nagIntervalMinutes: int(row, "nag_interval_minutes"),
      advanceMinutes: parseJsonNumbers(text(row, "mode_advances"), (n) => n === 15 || n === 60 || n === 1440),
      autoSpeak: flag(row, "auto_speak"),
      siren: flag(row, "siren"),
      isDefault: flag(row, "is_default"),
    },
  }))
}

function scheduleOf(row: SqlRow): ScheduleInput {
  return {
    localDate: text(row, "local_date"),
    localTime: text(row, "local_time"),
    timezone: text(row, "timezone"),
    repeatRule: text(row, "repeat_rule") as RepeatRule,
    repeatDays: parseJsonNumbers(text(row, "repeat_days"), (n) => n >= 1 && n <= 7),
    status: text(row, "status") as ReminderStatus,
    completedOccurrence: textOrNull(row, "completed_occurrence"),
  }
}

export function toReminderDto(row: SqlRow, mode: ModeDto, now = new Date()): ReminderDto {
  const schedule = scheduleOf(row)
  const open = currentOpen(schedule, DateTime.fromJSDate(now))
  let occurrenceAt: string | null = null
  let occurrenceKey: string | null = null
  if (open) {
    occurrenceAt = open.at.toUTC().toISO()
    occurrenceKey = open.key
  } else if (schedule.completedOccurrence) {
    const completed = DateTime.fromFormat(schedule.completedOccurrence, "yyyy-MM-dd'T'HH:mm", {
      zone: schedule.timezone,
    })
    occurrenceAt = completed.isValid ? completed.toUTC().toISO() : null
    occurrenceKey = schedule.completedOccurrence
  }
  return {
    id: text(row, "id"),
    title: text(row, "title"),
    note: textOrNull(row, "note"),
    localDate: schedule.localDate,
    localTime: schedule.localTime,
    timezone: schedule.timezone,
    repeatRule: schedule.repeatRule,
    repeatDays: schedule.repeatDays,
    status: schedule.status,
    snoozeUntil: textOrNull(row, "snooze_until"),
    completedAt: textOrNull(row, "completed_at"),
    occurrenceAt,
    occurrenceKey,
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
    lessonId: textOrNull(row, "lesson_id"),
    activeMinutes: row.active_minutes == null ? null : int(row, "active_minutes"),
    mode,
  }
}

export async function listReminders(db: AppDb, userId: string, now = new Date()): Promise<ReminderDto[]> {
  await ensureModes(db, userId)
  return (await loadJoined(db, userId)).map((item) => toReminderDto(item.reminder, item.mode, now))
}

/** Reminders generated from timetable lessons (hidden from the main list). */
export async function listLessonReminders(db: AppDb, userId: string, now = new Date()): Promise<ActiveReminder[]> {
  await ensureModes(db, userId)
  return (await loadJoined(db, userId, undefined, "lessons")).map((item) => ({
    ...toReminderDto(item.reminder, item.mode, now),
    lastNagAt: textOrNull(item.reminder, "last_nag_at"),
  }))
}

export async function getReminder(db: AppDb, userId: string, id: string, now = new Date()): Promise<ReminderDto | null> {
  const [item] = await loadJoined(db, userId, id)
  return item ? toReminderDto(item.reminder, item.mode, now) : null
}

export async function normalizeReminderWrite(
  input: Partial<ReminderWrite> & { modeId?: string },
  db: AppDb,
  userId: string,
): Promise<{ ok: true; value: ReminderWrite } | { ok: false; error: string }> {
  const title = (input.title ?? "").trim().replace(/\s+/g, " ")
  if (!title) return { ok: false, error: "Введите, что сделать" }
  if (title.length > 120) return { ok: false, error: "Название длиннее 120 букв" }
  const note = (input.note ?? "").trim()
  if (note.length > 500) return { ok: false, error: "Заметка длиннее 500 букв" }
  const localDate = (input.localDate ?? "").trim()
  const localTime = (input.localTime ?? "").trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) return { ok: false, error: "Выберите дату" }
  if (!/^\d{2}:\d{2}$/.test(localTime)) return { ok: false, error: "Выберите время" }
  const timezone = (input.timezone ?? "").trim()
  if (!timezone || !isValidZone(timezone)) return { ok: false, error: "Неизвестный часовой пояс" }
  const repeatRule = input.repeatRule
  if (!repeatRule || !["none", "daily", "weekly", "monthly", "custom"].includes(repeatRule)) {
    return { ok: false, error: "Выберите, как повторять задачу" }
  }
  const repeatDays = [...new Set((input.repeatDays ?? []).filter((day) => day >= 1 && day <= 7))].sort(
    (a, b) => a - b,
  )
  if (repeatRule === "custom" && repeatDays.length === 0) {
    return { ok: false, error: "Выберите хотя бы один день" }
  }
  const probe = firstOccurrence({
    localDate,
    localTime,
    timezone,
    repeatRule,
    repeatDays,
    status: "active",
    completedOccurrence: null,
  })
  if (!probe.isValid) return { ok: false, error: "Такой даты нет" }
  const modeId = input.modeId?.trim() || (await defaultMode(db, userId)).id
  if (!await getMode(db, userId, modeId)) return { ok: false, error: "Режим не найден" }
  return {
    ok: true,
    value: {
      title,
      note: note || null,
      localDate,
      localTime,
      timezone,
      repeatRule,
      repeatDays: repeatRule === "custom" ? repeatDays : [],
      modeId,
    },
  }
}

export async function createReminder(
  db: AppDb,
  userId: string,
  input: Partial<ReminderWrite>,
  now = new Date(),
): Promise<{ ok: true; reminder: ReminderDto } | { ok: false; error: string }> {
  await ensureModes(db, userId)
  const checked = await normalizeReminderWrite(input, db, userId)
  if (!checked.ok) return checked
  const id = crypto.randomUUID()
  const stamp = now.toISOString()
  const value = checked.value
  await db.prepare(
    `INSERT INTO reminders (
      id, user_id, mode_id, title, note, local_date, local_time, timezone,
      repeat_rule, repeat_days, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
  ).run(
    id,
    userId,
    value.modeId,
    value.title,
    value.note,
    value.localDate,
    value.localTime,
    value.timezone,
    value.repeatRule,
    JSON.stringify(value.repeatDays),
    stamp,
    stamp,
  )
  const reminder = await getReminder(db, userId, id, now)
  if (!reminder) return { ok: false, error: "Не удалось сохранить напоминание" }
  return { ok: true, reminder }
}

export async function updateReminder(
  db: AppDb,
  userId: string,
  id: string,
  input: Partial<ReminderWrite>,
  now = new Date(),
): Promise<{ ok: true; reminder: ReminderDto } | { ok: false; error: string; status: number }> {
  const existing = await getReminder(db, userId, id, now)
  if (!existing) return { ok: false, error: "Напоминание не найдено", status: 404 }
  const checked = await normalizeReminderWrite({ ...existing, ...input, modeId: input.modeId ?? existing.mode.id }, db, userId)
  if (!checked.ok) return { ...checked, status: 400 }
  const value = checked.value
  const scheduleChanged =
    existing.localDate !== value.localDate ||
    existing.localTime !== value.localTime ||
    existing.timezone !== value.timezone ||
    existing.repeatRule !== value.repeatRule ||
    JSON.stringify(existing.repeatDays) !== JSON.stringify(value.repeatDays)
  const stamp = now.toISOString()
  await withTx(db, async () => {
    if (scheduleChanged) {
      await db.prepare(`DELETE FROM notification_log WHERE reminder_id = ?`).run(id)
    }
    await db.prepare(
      `UPDATE reminders SET
        mode_id = ?, title = ?, note = ?, local_date = ?, local_time = ?, timezone = ?,
        repeat_rule = ?, repeat_days = ?,
        status = CASE WHEN ? = 1 THEN 'active' ELSE status END,
        snooze_until = CASE WHEN ? = 1 THEN NULL ELSE snooze_until END,
        completed_occurrence = CASE WHEN ? = 1 THEN NULL ELSE completed_occurrence END,
        completed_at = CASE WHEN ? = 1 THEN NULL ELSE completed_at END,
        last_nag_at = CASE WHEN ? = 1 THEN NULL ELSE last_nag_at END,
        updated_at = ?
      WHERE id = ? AND user_id = ?`,
    ).run(
      value.modeId,
      value.title,
      value.note,
      value.localDate,
      value.localTime,
      value.timezone,
      value.repeatRule,
      JSON.stringify(value.repeatDays),
      scheduleChanged ? 1 : 0,
      scheduleChanged ? 1 : 0,
      scheduleChanged ? 1 : 0,
      scheduleChanged ? 1 : 0,
      scheduleChanged ? 1 : 0,
      stamp,
      id,
      userId,
    )
  })
  const reminder = await getReminder(db, userId, id, now)
  if (!reminder) return { ok: false, error: "Напоминание не найдено", status: 404 }
  return { ok: true, reminder }
}

export async function deleteReminder(db: AppDb, userId: string, id: string): Promise<boolean> {
  const result = await db.prepare(`DELETE FROM reminders WHERE id = ? AND user_id = ?`).run(id, userId)
  return Number(result.changes) > 0
}

export type ActionResult =
  | { ok: true; already: boolean; reminder: ReminderDto; followup: string | null }
  | { ok: false; error: string; status: number }

export async function completeReminder(
  db: AppDb,
  userId: string,
  id: string,
  occurrenceKey: string | null,
  now = new Date(),
): Promise<ActionResult> {
  return await withTx(db, async () => {
    const [item] = await loadJoined(db, userId, id)
    if (!item) return { ok: false as const, error: "Напоминание не найдено", status: 404 }
    const schedule = scheduleOf(item.reminder)
    if (schedule.status === "done") {
      return {
        ok: true as const,
        already: true,
        reminder: toReminderDto(item.reminder, item.mode, now),
        followup: null,
      }
    }
    const open = currentOpen(schedule, DateTime.fromJSDate(now))
    if (!open) {
      return {
        ok: true as const,
        already: true,
        reminder: toReminderDto(item.reminder, item.mode, now),
        followup: null,
      }
    }
    if (occurrenceKey && occurrenceKey !== open.key) {
      return {
        ok: true as const,
        already: true,
        reminder: toReminderDto(item.reminder, item.mode, now),
        followup: null,
      }
    }
    const stamp = now.toISOString()
    const finished = schedule.repeatRule === "none"
    await db.prepare(
      `UPDATE reminders SET
        completed_occurrence = ?,
        status = ?,
        completed_at = ?,
        snooze_until = NULL,
        last_nag_at = NULL,
        updated_at = ?
      WHERE id = ? AND user_id = ?`,
    ).run(open.key, finished ? "done" : "active", finished ? stamp : null, stamp, id, userId)
    const reminder = await getReminder(db, userId, id, now)
    if (!reminder) return { ok: false as const, error: "Напоминание не найдено", status: 404 }
    const followup =
      reminder.status === "active" && reminder.occurrenceAt
        ? whenLabel(reminder.occurrenceAt, reminder.timezone, now)
        : null
    return { ok: true as const, already: false, reminder, followup }
  })
}

export async function snoozeReminder(
  db: AppDb,
  userId: string,
  id: string,
  minutes: number,
  now = new Date(),
): Promise<ActionResult> {
  if (!SNOOZE_MINUTES.has(minutes)) {
    return { ok: false, error: "Выберите, на сколько отложить", status: 400 }
  }
  const existing = await getReminder(db, userId, id, now)
  if (!existing) return { ok: false, error: "Напоминание не найдено", status: 404 }
  if (existing.status === "done") {
    return { ok: false, error: "Это напоминание уже сделано", status: 409 }
  }
  const until = new Date(now.getTime() + minutes * 60 * 1000).toISOString()
  await db.prepare(`UPDATE reminders SET snooze_until = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
    until,
    now.toISOString(),
    id,
    userId,
  )
  const reminder = await getReminder(db, userId, id, now)
  if (!reminder) return { ok: false, error: "Напоминание не найдено", status: 404 }
  return { ok: true, already: false, reminder, followup: null }
}

export type ActiveReminder = ReminderDto & {
  lastNagAt: string | null
}

export async function listActiveForTick(db: AppDb, userId: string, now = new Date()): Promise<ActiveReminder[]> {
  await ensureModes(db, userId)
  const joined = await loadJoined(db, userId, undefined, "all")
  return joined
    .filter((item) => text(item.reminder, "status") === "active")
    .map((item) => ({
      ...toReminderDto(item.reminder, item.mode, now),
      lastNagAt: textOrNull(item.reminder, "last_nag_at"),
    }))
}

export async function hasNotification(
  db: AppDb,
  reminderId: string,
  occurrenceKey: string,
  kind: "advance" | "advance_skipped" | "due",
  advanceMinutes: number | null,
): Promise<boolean> {
  if (kind === "due") {
    const row = await db
      .prepare(
        `SELECT 1 AS ok FROM notification_log WHERE reminder_id = ? AND occurrence_key = ? AND kind = 'due'`,
      )
      .get(reminderId, occurrenceKey)
    return Boolean(row)
  }
  const row = await db
    .prepare(
      `SELECT 1 AS ok FROM notification_log
       WHERE reminder_id = ? AND occurrence_key = ? AND advance_minutes = ?
         AND kind IN ('advance', 'advance_skipped')`,
    )
    .get(reminderId, occurrenceKey, advanceMinutes)
  return Boolean(row)
}

export async function recordNotification(
  db: AppDb,
  input: {
    reminderId: string
    occurrenceKey: string
    kind: string
    advanceMinutes: number | null
    slot?: string | null
    sentAt: string
  },
): Promise<boolean> {
  try {
    await db.prepare(
      `INSERT INTO notification_log (id, reminder_id, occurrence_key, kind, advance_minutes, slot, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      input.reminderId,
      input.occurrenceKey,
      input.kind,
      input.advanceMinutes,
      input.slot ?? null,
      input.sentAt,
    )
    return true
  } catch {
    return false
  }
}

export async function forgetNotification(
  db: AppDb,
  reminderId: string,
  occurrenceKey: string,
  kind: string,
  advanceMinutes: number | null,
  slot: string | null,
) {
  if (kind === "nag") {
    await db.prepare(
      `DELETE FROM notification_log WHERE reminder_id = ? AND occurrence_key = ? AND kind = 'nag' AND slot = ?`,
    ).run(reminderId, occurrenceKey, slot)
    return
  }
  if (kind === "due") {
    await db.prepare(`DELETE FROM notification_log WHERE reminder_id = ? AND occurrence_key = ? AND kind = 'due'`).run(
      reminderId,
      occurrenceKey,
    )
    return
  }
  await db.prepare(
    `DELETE FROM notification_log WHERE reminder_id = ? AND occurrence_key = ? AND kind = ? AND advance_minutes = ?`,
  ).run(reminderId, occurrenceKey, kind, advanceMinutes)
}

export async function markNag(db: AppDb, reminderId: string, sentAt: string, clearSnooze: boolean) {
  if (clearSnooze) {
    await db.prepare(`UPDATE reminders SET last_nag_at = ?, snooze_until = NULL, updated_at = ? WHERE id = ?`).run(
      sentAt,
      sentAt,
      reminderId,
    )
    return
  }
  await db.prepare(`UPDATE reminders SET last_nag_at = ?, updated_at = ? WHERE id = ?`).run(sentAt, sentAt, reminderId)
}

export async function clearSnooze(db: AppDb, reminderId: string, sentAt: string) {
  await db.prepare(`UPDATE reminders SET snooze_until = NULL, updated_at = ? WHERE id = ?`).run(sentAt, reminderId)
}

export type PushSub = {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

export async function listSubscriptions(db: AppDb, userId: string): Promise<PushSub[]> {
  const rows = await db
    .prepare(`SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?`)
    .all(userId)
  return rows.map((row) => ({
    id: text(row, "id"),
    endpoint: text(row, "endpoint"),
    p256dh: text(row, "p256dh"),
    auth: text(row, "auth"),
  }))
}

export async function countSubscriptions(db: AppDb, userId: string): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?`).get(userId)
  return Number(row?.n ?? 0)
}

export async function saveSubscription(
  db: AppDb,
  userId: string,
  input: { endpoint: string; p256dh: string; auth: string; expirationTime: number | null },
  userAgent: string | null,
) {
  const now = new Date().toISOString()
  await db.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, expiration_time, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       expiration_time = excluded.expiration_time,
       user_agent = excluded.user_agent`,
  ).run(
    crypto.randomUUID(),
    userId,
    input.endpoint,
    input.p256dh,
    input.auth,
    input.expirationTime,
    userAgent,
    now,
  )
}

export async function deleteSubscriptionByEndpoint(db: AppDb, endpoint: string) {
  await db.prepare(`DELETE FROM push_subscriptions WHERE endpoint = ?`).run(endpoint)
}

export async function deleteSubscriptionById(db: AppDb, id: string) {
  await db.prepare(`DELETE FROM push_subscriptions WHERE id = ?`).run(id)
}

export async function knownUserIds(db: AppDb): Promise<string[]> {
  const rows = (await db
    .prepare(
      `SELECT user_id FROM modes
       UNION SELECT user_id FROM reminders
       UNION SELECT user_id FROM push_subscriptions`,
    )
    .all())
  const ids = new Set(rows.map((row) => text(row, "user_id")).filter(Boolean))
  ids.add(currentUserId())
  return [...ids]
}
