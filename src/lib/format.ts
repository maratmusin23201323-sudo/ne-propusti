import { advancePhrase, intervalPhrase, plural } from "./modes"
import type { ReminderDto } from "./types"

export type DerivedState = "upcoming" | "overdue" | "snoozed" | "done"

export function deriveState(reminder: Pick<ReminderDto, "status" | "snoozeUntil" | "occurrenceAt">, now: number): DerivedState {
  if (reminder.status === "done" || !reminder.occurrenceAt) return "done"
  if (reminder.snoozeUntil && Date.parse(reminder.snoozeUntil) > now) return "snoozed"
  if (Date.parse(reminder.occurrenceAt) <= now) return "overdue"
  return "upcoming"
}

function ymd(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date)
}

function shiftYmd(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number)
  const shifted = new Date(Date.UTC(year, month - 1, day + days))
  return shifted.toISOString().slice(0, 10)
}

function capitalize(value: string): string {
  if (!value) return value
  return value.charAt(0).toLocaleUpperCase("ru") + value.slice(1)
}

export function clockLabel(iso: string, timeZone: string): string {
  const formatted = new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso))
  return formatted.replace(/[\s\u202f\u00a0]/g, "")
}

export function dayLabel(iso: string, timeZone: string, now: Date): string {
  const target = ymd(new Date(iso), timeZone)
  const today = ymd(now, timeZone)
  if (target === today) return "Сегодня"
  if (target === shiftYmd(today, 1)) return "Завтра"
  if (target === shiftYmd(today, -1)) return "Вчера"
  const formatted = new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date(iso))
  return capitalize(formatted)
}

export function whenLabel(iso: string, timeZone: string, now: Date): string {
  return `${dayLabel(iso, timeZone, now)} в ${clockLabel(iso, timeZone)}`
}

export function relativePhrase(iso: string, now: Date): string {
  const diff = new Date(iso).getTime() - now.getTime()
  const future = diff >= 0
  const minutes = Math.round(Math.abs(diff) / 60000)
  if (minutes < 1) return future ? "Сейчас" : "Только что"
  if (minutes < 60) {
    const word = plural(minutes, "минуту", "минуты", "минут")
    return future ? `через ${minutes} ${word}` : `${minutes} ${word} назад`
  }
  if (minutes < 60 * 36) {
    const hours = Math.max(1, Math.round(minutes / 60))
    const word = plural(hours, "час", "часа", "часов")
    return future ? `через ${hours} ${word}` : `${hours} ${word} назад`
  }
  const days = Math.max(1, Math.round(minutes / (60 * 24)))
  const word = plural(days, "день", "дня", "дней")
  return future ? `через ${days} ${word}` : `${days} ${word} назад`
}

export function todayHeading(now: Date, timeZone: string): string {
  const formatted = new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(now)
  return capitalize(formatted)
}

export function speechLine(reminder: ReminderDto, now: Date): string {
  const bits = [reminder.title.trim()]
  if (reminder.note?.trim()) bits.push(reminder.note.trim())
  const state = deriveState(reminder, now.getTime())
  if (state === "overdue") bits.push("Пора сделать")
  if (reminder.occurrenceAt) bits.push(whenLabel(reminder.occurrenceAt, reminder.timezone, now))
  if (state === "snoozed" && reminder.snoozeUntil) {
    bits.push(`Отложено до ${clockLabel(reminder.snoozeUntil, reminder.timezone)}`)
  }
  bits.push(intervalPhrase(reminder.mode.nagIntervalMinutes))
  if (reminder.mode.advanceMinutes.length > 0) {
    bits.push(`Предупреждение ${advancePhrase(reminder.mode.advanceMinutes)}`)
  }
  return bits.join(". ")
}

export function cardPace(reminder: ReminderDto): string {
  return `${reminder.mode.name} · ${intervalPhrase(reminder.mode.nagIntervalMinutes).toLowerCase()}`
}
