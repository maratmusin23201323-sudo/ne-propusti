import { DateTime } from "luxon"
import type { RepeatRule } from "./types"

export type ScheduleInput = {
  localDate: string
  localTime: string
  timezone: string
  repeatRule: RepeatRule
  repeatDays: number[]
  status: "active" | "done"
  completedOccurrence: string | null
}

export type Occurrence = {
  key: string
  at: DateTime
}

const KEY_FORMAT = "yyyy-MM-dd'T'HH:mm"

export function occurrenceKey(dt: DateTime): string {
  return dt.toFormat(KEY_FORMAT)
}

export function parseKey(key: string, zone: string): DateTime {
  return DateTime.fromFormat(key, KEY_FORMAT, { zone })
}

export function isValidZone(zone: string): boolean {
  return DateTime.now().setZone(zone).isValid
}

function timeParts(time: string): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(time)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return { hour, minute }
}

function atTime(day: DateTime, time: string): DateTime {
  const parts = timeParts(time)
  if (!parts) return DateTime.invalid("bad time")
  return day.set({
    hour: parts.hour,
    minute: parts.minute,
    second: 0,
    millisecond: 0,
  })
}

function weekdays(input: ScheduleInput, start: DateTime): number[] {
  if (input.repeatRule === "weekly") return [start.weekday]
  return [...new Set(input.repeatDays.filter((day) => day >= 1 && day <= 7))].sort((a, b) => a - b)
}

export function firstOccurrence(input: ScheduleInput): DateTime {
  const start = DateTime.fromISO(`${input.localDate}T${input.localTime}`, {
    zone: input.timezone,
  })
  if (!start.isValid) return start
  if (start.toFormat("yyyy-MM-dd") !== input.localDate || start.toFormat("HH:mm") !== input.localTime) {
    return DateTime.invalid("rolled date")
  }
  if (input.repeatRule !== "custom") return start
  const days = weekdays(input, start)
  if (days.length === 0) return DateTime.invalid("no days")
  if (days.includes(start.weekday)) return start
  for (let offset = 1; offset <= 7; offset++) {
    const candidate = atTime(start.plus({ days: offset }), input.localTime)
    if (days.includes(candidate.weekday)) return candidate
  }
  return DateTime.invalid("no days")
}

export function nextAfter(input: ScheduleInput, after: DateTime): DateTime | null {
  if (input.repeatRule === "none") return null
  const start = firstOccurrence(input)
  if (!start.isValid) return null
  const local = after.setZone(input.timezone)

  if (input.repeatRule === "daily") {
    let day = atTime(local, input.localTime)
    if (!day.isValid) return null
    if (day <= local) day = day.plus({ days: 1 })
    return day < start ? start : day
  }

  if (input.repeatRule === "weekly" || input.repeatRule === "custom") {
    const days = weekdays(input, start)
    for (let offset = 0; offset <= 14; offset++) {
      const day = atTime(local.plus({ days: offset }), input.localTime)
      if (day <= local || day < start) continue
      if (days.includes(day.weekday)) return day
    }
    return null
  }

  const startDay = DateTime.fromISO(input.localDate, { zone: input.timezone }).day
  const monthStart = local.startOf("month")
  for (let offset = 0; offset < 18; offset++) {
    const month = monthStart.plus({ months: offset })
    const occ = atTime(month.set({ day: Math.min(startDay, month.daysInMonth ?? 28) }), input.localTime)
    if (occ > local && occ >= start) return occ
  }
  return null
}

export function latestOnOrBefore(input: ScheduleInput, now: DateTime): DateTime | null {
  const start = firstOccurrence(input)
  const zonedNow = now.setZone(input.timezone)
  if (!start.isValid || start > zonedNow) return null
  if (input.repeatRule === "none") return start

  if (input.repeatRule === "daily") {
    let day = atTime(zonedNow, input.localTime)
    if (day > zonedNow) day = day.minus({ days: 1 })
    if (day < start) return null
    return day
  }

  if (input.repeatRule === "weekly" || input.repeatRule === "custom") {
    const days = weekdays(input, start)
    for (let offset = 0; offset <= 14; offset++) {
      const day = atTime(zonedNow.minus({ days: offset }), input.localTime)
      if (day > zonedNow) continue
      if (day < start) return null
      if (days.includes(day.weekday)) return day
    }
    return null
  }

  const startDay = DateTime.fromISO(input.localDate, { zone: input.timezone }).day
  for (let offset = 0; offset <= 2; offset++) {
    const month = zonedNow.startOf("month").minus({ months: offset })
    const occ = atTime(month.set({ day: Math.min(startDay, month.daysInMonth ?? 28) }), input.localTime)
    if (occ <= zonedNow && occ >= start) return occ
  }
  return null
}

export function previousOccurrence(input: ScheduleInput, occurrence: DateTime): DateTime | null {
  if (input.repeatRule === "none") return null
  const latest = latestOnOrBefore(input, occurrence.minus({ seconds: 1 }))
  if (!latest) return null
  return latest
}

export function currentOpen(input: ScheduleInput, now: DateTime): Occurrence | null {
  if (input.status === "done") return null
  const start = firstOccurrence(input)
  if (!start.isValid) return null
  const zonedNow = now.setZone(input.timezone)

  if (input.repeatRule === "none") {
    if (input.completedOccurrence) return null
    return { key: occurrenceKey(start), at: start }
  }

  let cursor = start
  if (input.completedOccurrence) {
    const completedAt = parseKey(input.completedOccurrence, input.timezone)
    if (!completedAt.isValid) return null
    const next = nextAfter(input, completedAt)
    if (!next) return null
    cursor = next
  }

  if (cursor.toMillis() > zonedNow.toMillis()) {
    return { key: occurrenceKey(cursor), at: cursor }
  }

  const latest = latestOnOrBefore(input, zonedNow)
  if (!latest) return { key: occurrenceKey(cursor), at: cursor }
  if (input.completedOccurrence && occurrenceKey(latest) <= input.completedOccurrence) {
    const next = nextAfter(input, latest)
    if (!next) return null
    return { key: occurrenceKey(next), at: next }
  }
  return { key: occurrenceKey(latest), at: latest }
}
